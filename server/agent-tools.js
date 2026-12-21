// Tools exposed to the assistant. One list drives /api/agent/call and the
// MCP bridge (server/mcp.js). Descriptions end with a "Sinónimos:" line of
// Spanish words for the client's tool index.
import { z } from "zod";
import * as people from "./people.js";
import * as aliases from "./aliases.js";
import * as facts from "./facts.js";
import * as interactions from "./interactions.js";
import * as reminders from "./reminders.js";
import { deliveryGet, milestoneRequest, milestoneState, putMilestone } from "./milestones.js";
import { upcomingReport } from "./upcoming.js";
import { daysSince } from "./dates.js";
import { personBrief } from "./brief.js";
import * as commitments from "./commitments.js";
import { peopleFromMinutes } from "./meetings.js";
import { commitmentsFromMessages, MAX_BATCH } from "./whatsapp.js";
import { runMailSync } from "./mailsync.js";
import * as gifts from "./gifts.js";
import { findDuplicatePeople } from "./duplicates.js";
import { exportPeopleVcard, vcardSelection, importPeopleVcard, vcardImportInput } from "./vcard.js";
import * as personDates from "./person-dates.js";
import { nudgesReport } from "./nudges.js";
import { prepareToMeet } from "./prepare.js";
import * as contexts from "./contexts.js";
import { centralPeople, observeSearch } from "./mopple-shadow.js";
import { receiveContact, receiveAgenda, contactInput, agendaInput } from "./receive.js";
import { setPhotoFromFile, clearPhoto } from "./photos.js";
import * as shared from "./shared-things.js";

export const AGENT_INSTRUCTIONS = `People's Hoard is the user's private address book: who people are, what to remember about them, and when they last spoke.
Resolve ambiguous names by asking the user which person they mean — never guess when find_people or get_person returns several candidates; two people can share a first name.
Never invent facts, birthdays or relationships. Only record what the user actually told you, with add_fact, add_alias or upsert_person.
When logging an interaction from a chat or e-mail, summarize the gist in one short line with log_interaction; never paste the private message content itself.
If the book may hold the same person twice, find_duplicate_people lists likely pairs; it never merges, so ask the user before merge_people.\nBirthdays without a known year are fine: store them as --MM-DD (month and day only).
Call find_people or get_person before writing, so a fact, alias or interaction lands on the right person.
Who the person is goes in "summary" ("vecina del cuarto", "compañero del máster", "amigo de la infancia") and their group in "circles" (familia, amigos, trabajo, vecinos, ...); tastes, children, jobs and similar go in facts. When the user describes a new person, fill summary and circles in the same upsert_person call.
merge_people and delete_person are irreversible: confirm with the user before calling them.
Commitments are promises: "i_owe" is what the user must do for someone, "owed_to_me" is what someone owes the user. Record one with commitment_add only when the user said it (or confirms it), with the person and, if given, the day; never invent a deadline: pass due_text in the user's words ("el viernes") and let the server turn it into a date. Before saying what is pending, call commitments_digest or commitments_list; when the user asks how to catch up with someone, prepare_person_chat already lists the open commitments both ways. Promises made in WhatsApp chats come in with commitments_from_messages (the caller hands over the messages it read; this app never reads WhatsApp itself and keeps no message text except the sentence that makes each promise). Firm commitments that Talos found in a meeting (its scribe_requirements, format commitments) come in with commitments_import_talos: only firm commitments are imported, proposals (podríamos, could, conditionals), questions, decisions and requirements are rejected with the reason, and the same source reference is never imported twice. Meeting minutes from Funes come in with commitments_ingest_minutes (give the session id) and text the user pastes goes through commitments_extract_text: both only propose, and commitments_review shows what waits for a decision (a name that matches nobody, several people with the same name): ask the user before resolving it.
people_from_minutes puts "Reunión: <title>" on the timeline of each attendee of a meeting who is in the book (it takes the id of the minutes, which Funes announces); it never creates people, and attendees it cannot match are returned as unmatched or ambiguous. contacts_sync_mail reads from the hub the mail sent by the people in the book and keeps only the date, the channel and the subject as the last contact; it never reads or stores a body.
Gift ideas: save one with gift_idea_add when the user mentions something a person would like (or they say what to give); list them with gift_ideas; gift_watch asks Tantalus to watch the idea's price or stock. Some days before a birthday the saved ideas reach the daily digest by themselves.
Special dates besides the birthday (an anniversary, a saint's day) go in with person_date_add, only when the user gives the day. people_nudges says what deserves attention today (commitments due or overdue, birthdays and special dates this week, people a relationship is cooling with); the same lines reach the daily digest on their own. Before the user sees someone, prepare_to_meet writes a short catch-up with the family model (prepare_person_chat is the same material as data). import_people_vcard reads a .vcf: call it first with apply false, show what it would do, and apply only after the user agrees.
Contexts are the living card of a person or of a group (the house, the team, the people from the course): gift ideas and wishes, plans with a day and how many days before to be reminded, pending and promised things, tastes and places. When the user drops an idea in passing ("apunta que a Marta le gustaría…", "no olvidar reservar para el cumpleaños de…"), use context_capture with the text and the person or context: it files it in one call and creates the person's context the first time. Read a card with context_get before answering what is pending with someone or what to give them; context_item_add is for a full item (kind, page, budget, day, days before to remind); context_item_update marks it done or dropped. A capture with no person and no context lands in "Sin asignar" so nothing is lost.`;

const fail = (message, opts = {}) => {
  throw Object.assign(new Error(message), { status: 400, ...opts });
};

function resolveOrFail(ref) {
  const { person, candidates } = people.resolvePersonRef(ref);
  if (person) return person;
  if (candidates.length) fail(`No sé a quién te refieres con "${ref}". ¿Es alguna de estas personas?`, { candidates });
  fail(`No encuentro a "${ref}" en la agenda.`);
}

// `timeoutMs` (in the hints) is how long the MCP bridge waits for the reply; the default suits instant tools.
const tool = (name, description, schema, { timeoutMs, ...hints }, run) => ({
  name,
  description,
  schema,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false, ...hints },
  ...(timeoutMs ? { timeoutMs } : {}),
  run,
});
const RO = { readOnlyHint: true, idempotentHint: true };

const personRef = z.string().trim().min(1).max(200).describe("Person id, exact name or a close match");

export const LINK_HEALTH = "people_link_health";

export const TOOLS = [
  tool(LINK_HEALTH,
    "Check the HTTP tool connection. Comprobar la conexión HTTP de herramientas.\nSinónimos: sonda HTTP, salud del enlace",
    z.strictObject({}), RO, () => ({ ok: true, app: "people", status: "ready" })),
  tool("export_people_vcard",
    "Export selected stored contacts as vCard 4.0 text (.vcf).\nDoes not modify records or send anything externally. Pass explicit person_ids from find_people/get_person. Includes name, nickname, phone and email aliases, birthday (also without year), location and circles. No inferred names, phone types or dates; no journal notes or interaction history. Returns UTF-8 content, count and filename.\nSinónimos: exportar contactos, descargar vcf, vCard, llevar contactos a una agenda",
    vcardSelection, RO, exportPeopleVcard),
  tool(
    "find_people",
    "Search the address book by name, nickname or alias (fuzzy).\nSearch the address book by name, nickname or alias: fuzzy, accent-insensitive, matches partial names anywhere in the word. Returns candidates ranked by score; ask the user when more than one is plausible.\nSinónimos: quién es, buscar persona, contacto, amigo, familia, compañero de",
    z.object({ query: z.string().trim().min(1).max(200), limit: z.number().int().min(1).max(30).default(8) }),
    RO,
    async ({ query, limit }) => {
      const started = performance.now();
      const centralIds = await centralPeople(query);
      const candidates = people.findPeople(query, { limit, centralIds });
      // knowledge.backend = shadow: the same question is also asked to Mopple in the background, only to compare (a no-op in local)
      observeSearch({ query, ids: candidates.map((p) => p.id), limit, localMs: performance.now() - started });
      return { candidates };
    },
  ),

  tool(
    "get_person",
    "Full record of one person: facts, interactions, reminders, last contact.\nGet the full record for one person: facts, last 10 interactions, open reminders, open commitments both ways and days since last contact. Accepts an id or a name; ambiguous names return candidates instead of guessing.\nSinónimos: quién es, ficha de, contacto, información sobre",
    z.object({ person: personRef }),
    RO,
    ({ person: ref }) => {
      const person = resolveOrFail(ref);
      const full = people.getPersonFull(person.id, { interactionsLimit: 10 });
      return {
        ...full,
        reminders: full.reminders.filter((r) => !r.done),
        days_since_last_contact: daysSince(person.last_contact_at),
        open_commitments: commitments.openCommitmentsFor(person.id),
      };
    },
  ),

  tool(
    "prepare_person_chat",
    "Prepare a sourced catch-up brief before speaking to someone.\nReturns a compact person brief with facts, five recent interactions, all open reminders, open commitments both ways (what I owe them, what they owe me) and source ids. as_of is today's local date; days_until_due is positive for future reminders and negative for overdue ones. Flags differing values under the same fact key instead of deciding which is current. Recomputed after every edit.\nSinónimos: preparar conversación, antes de hablar, puesta al día, qué recuerdo de",
    z.object({ person: personRef }),
    RO,
    ({ person: ref }) => personBrief(resolveOrFail(ref).id),
  ),

  tool(
    "upsert_person",
    "Create or update a person; partial fields.\nCreate or update a person. With person set, updates the matching id or exact name (ambiguous exact names return candidates); without a match, or without person, creates a new person from name. All fields besides name are partial and only change what you pass.\nSinónimos: nuevo contacto, añade a mi agenda, actualiza los datos de, guarda a",
    z.object({
      person: z.string().trim().max(200).optional().describe("Existing person id or exact name; omit to always create"),
      name: z.string().trim().min(1).max(120).optional(),
      nickname: z.string().trim().max(80).optional(),
      circles: z.array(z.string().trim().min(1).max(40)).max(30).optional().describe('e.g. ["familia","amigos","trabajo"]'),
      birthday: z.string().nullable().optional().describe("YYYY-MM-DD, or --MM-DD if the year is unknown"),
      location: z.string().trim().max(120).optional(),
      how_met: z.string().trim().max(2000).optional(),
      summary: z.string().trim().max(4000).optional().describe("One paragraph: who this is"),
      notes: z.string().max(20000).optional(),
      contact_every_days: z.number().int().positive().max(3650).nullable().optional().describe("Desired contact cadence in days"),
      archived: z.boolean().optional().describe("Set false to restore an archived person"),
      followup_on: people.followupDate.optional().describe("Reschedule a contact follow-up to YYYY-MM-DD or clear the override with null"),
    }),
    { idempotentHint: true },
    ({ person: ref, ...patch }) => people.upsertPerson(ref, patch),
  ),

  tool(
    "add_alias",
    "Add a contact handle (WhatsApp name, e-mail, phone) to a person.\nAdd a contact handle to a person (WhatsApp display name, e-mail, phone or other identifier) so future messages from that handle resolve to them. Idempotent: the same kind+value on the same person is a no-op; on someone else it fails.\nSinónimos: apunta el whatsapp de, guarda el teléfono de, guarda el correo de, apodo en",
    z.object({ person: personRef, kind: z.enum(people.ALIAS_KINDS).default("other"), value: z.string().trim().min(1).max(200) }),
    { idempotentHint: true },
    ({ person: ref, kind, value }) => ({ alias: aliases.addAlias(resolveOrFail(ref).id, { kind, value }) }),
  ),

  tool(
    "add_fact",
    'Record a key/value fact about a person (job, kids, likes).\nRecord a free-form fact about a person as a key/value pair: job, kids, allergies, likes, dislikes... Idempotent on the same key+value ("trabaja en" / "Acme").\nSinónimos: apunta que, le gusta, no le gusta, trabaja en, alergia a, hijos de, cumpleaños de su',
    z.object({ person: personRef, key: z.string().trim().min(1).max(80), value: z.string().trim().min(1).max(2000) }),
    { idempotentHint: true },
    ({ person: ref, key, value }) => ({ fact: facts.addFact(resolveOrFail(ref).id, { key, value }) }),
  ),

  tool(
    "log_interaction",
    "Log a message, call or meeting with a person (one-line summary).\nLog a contact with a person (message, call or meeting) and update when you last spoke. Summarize in one short line — never paste the private message content.\nSinónimos: hace cuánto no hablo con, he hablado con, hablé con, quedé con, llamé a, escribí a",
    z.object({
      person: personRef,
      channel: z.enum(interactions.CHANNELS).default("other"),
      summary: z.string().trim().max(2000).default(""),
      at: z.string().optional().describe("ISO datetime; default now"),
    }),
    {},
    ({ person: ref, channel, summary, at }) => ({
      interaction: interactions.createInteraction(resolveOrFail(ref).id, { channel, summary, at, source: "agent" }),
    }),
  ),

  tool(
    "add_reminder",
    "Create a reminder due on a date, optionally tied to a person.\nUse kind weekly or fortnightly for a repeating reminder.\nSinónimos: recuérdame, avísame el, recordatorio semanal, apunta para recordar",
    z.object({
      person: z.string().trim().max(200).optional(),
      due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD."),
      text: z.string().trim().min(1).max(2000),
      kind: z.enum(reminders.REMINDER_KINDS).default("custom"),
    }),
    {},
    ({ person: ref, due, text, kind }) => ({
      reminder: reminders.createReminder({ person_id: ref ? resolveOrFail(ref).id : null, due, text, kind }),
    }),
  ),

  tool(
    "complete_reminder",
    "Mark a reminder as done by id.\nA repeating reminder advances to its next occurrence. Pass the due date you are completing to finish an occurrence early or retry safely.\nSinónimos: ya lo hice, hecho, completado, marca el recordatorio",
    z.object({ id: z.string().min(1), due: reminders.reminderPatch.shape.due }),
    { idempotentHint: true },
    ({ id, due }) => {
      const reminder = reminders.completeReminder(id, due);
      if (!reminder) fail("Ese recordatorio no existe.", { status: 404 });
      return { reminder };
    },
  ),

  tool("reminder_reschedule",
    "Move a reminder to another day.\nKeeps the reminder id, source and recurrence. The new date is reflected in the family agenda.\nSinónimos: cambia el día del recordatorio, aplaza el aviso",
    z.object({ id: z.string().min(1), due: reminders.reminderInput.shape.due }), { idempotentHint: true },
    ({ id, due }) => {
      const reminder = reminders.updateReminder(id, { due });
      if (!reminder) fail("Ese recordatorio no existe.", { status: 404 });
      return { reminder };
    }),

  tool(
    "upcoming",
    "Today's agenda and what is coming in the next N days.\nThe daily list contains overdue and due work, today's birthdays and special dates, and contact follow-ups. The rest of the report looks ahead N days (default 30).\nSinónimos: hoy, cumpleaños, felicitar, hace cuánto no hablo con, qué tengo pendiente, próximos días, agenda",
    z.object({ days: z.number().int().min(1).max(365).default(30) }),
    RO,
    ({ days }) => upcomingReport({ days }),
  ),

  tool("agenda_put_milestone",
    "Put a family milestone in the agenda.\nThe origin URI and key identify the native reminder across revisions. Reusing the request id returns the saved receipt.\nSinónimos: trae este hito, refleja esta cita, agenda de la familia",
    milestoneRequest, { idempotentHint: true }, putMilestone),

  tool("family_delivery_get",
    "Retrieve the receipt for a family delivery.\nSinónimos: estado de entrega, recuperar entrega",
    z.object({ request_id: z.string() }), RO, ({ request_id }) => deliveryGet(request_id)),

  tool("agenda_change_milestone",
    "Move, complete or cancel a family milestone and send the change back.\nPass its reminder id and the new local day, start and optional end, or state. Changing only start keeps the duration. Use null to clear the end. Calling with only id checks or retries delivery.\nSinónimos: cambia la hora, mueve esta cita, cancela en el origen, completa el hito",
    z.object({ id: z.string(), due: reminders.reminderPatch.shape.due, state: milestoneState.optional(),
      start: reminders.reminderPatch.shape.milestone_start, end: reminders.reminderPatch.shape.milestone_end }),
    { idempotentHint: true },
    ({ id, due, state, start, end }) => reminders.updateReminder(id, {
      ...(due !== undefined && { due }), ...(state !== undefined && { milestone_state: state }),
      ...(start !== undefined && { milestone_start: start }), ...(end !== undefined && { milestone_end: end }),
    }, { waitForDelivery: true })),

  tool("agenda_remind_about_milestone",
    "Create a reminder attached to a family milestone's origin.\nDefaults to the appointment title and the day before, or today if the day before has passed.\nSinónimos: recuérdame la cita, recordatorio del acuerdo, avísame de la reserva",
    z.object({ id: z.string(), due: reminders.reminderPatch.shape.due, text: reminders.reminderPatch.shape.text, kind: reminders.reminderPatch.shape.kind }),
    {}, ({ id, due, text, kind }) => ({ reminder: reminders.createReminder({ milestone_id: id, due, text, kind }) })),

  tool(
    "list_people",
    "List active or archived people, optionally filtered by circle, up to limit.\nSinónimos: contactos, archivadas, agenda, mis amigos, mi familia, mis compañeros de",
    z.object({
      circle: z.string().max(40).optional(), archived: z.enum(["active", "archived", "all"]).default("active"),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    RO,
    ({ circle, archived, limit }) => ({
      people: people.listPeople({ circle, archived: archived === "all" ? "all" : String(archived === "archived") }).slice(0, limit),
    }),
  ),

  // ------------------------------------------------------------ commitments --

  tool(
    "commitments_list",
    "List commitments (promises) both ways: who I owe and who owes me.\nList commitments, filtered by person, direction (i_owe | owed_to_me), status (open by default, done, dropped or all), overdue and due_before (YYYY-MM-DD). Each one has its person, text, due day or due_text, source (meeting, chat, text, manual) and overdue flag.\nSinónimos: qué me deben, qué debo, qué prometí, pendientes con, compromisos, promesas, vencidos",
    z.object({
      person: z.string().trim().max(200).optional().describe("Person id or name"),
      direction: z.enum(commitments.DIRECTIONS).optional().describe("i_owe = I must do it; owed_to_me = they must"),
      status: z.enum([...commitments.STATUSES, "all"]).default("open"),
      overdue: z.boolean().optional(),
      due_before: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.").optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
    RO,
    ({ person, limit, ...filters }) => ({
      commitments: commitments.listCommitments({ ...filters, person: person ? resolveOrFail(person).id : undefined, limit }),
    }),
  ),

  tool(
    "commitment_add",
    "Record a promise: I owe someone something, or they owe me (compromiso, prometí, me debe).\nRecord a commitment. direction i_owe = the user must do it for the person; owed_to_me = the person must do it for the user. person is an id or name (several matches return candidates; a name not in the book is kept as written, with a warning). Give due (YYYY-MM-DD) or, better, due_text in the user's words (\"el viernes\", \"en dos semanas\"); a day that cannot be worked out stays as words. source_quote keeps what was said. With source_ref a repeat of the same text is a no-op.\nSinónimos: le prometí, me prometió, quedé en, me comprometí a, me debe, apunta que le debo, tengo que entregarle",
    z.object({
      direction: z.enum(commitments.DIRECTIONS),
      text: z.string().trim().min(1).max(2000).describe("What is promised, in one line"),
      person: z.string().trim().max(200).optional(),
      due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.").optional(),
      due_text: z.string().trim().max(120).optional().describe('The deadline as said: "el martes", "antes de fin de mes"'),
      source_kind: z.enum(["chat", "manual", "text", "mail"]).default("chat"),
      source_ref: z.string().trim().max(200).optional().describe("A stable id of the origin (a message id) to avoid duplicates"),
      source_quote: z.string().trim().max(1000).optional().describe("The words that make the promise"),
    }),
    {},
    (args) => commitments.addCommitmentByRef(args),
  ),

  tool(
    "commitment_update",
    "Change a commitment: text, day, person or direction (cambiar compromiso).\nChange one commitment by id; only the fields you pass change. A new due_text is turned into a day when it names one. Returns the commitment as it is now.\nSinónimos: cambia la fecha de, pospón, aplaza, corrige el compromiso, ahora es para el",
    z.object({
      id: z.string().min(1),
      text: z.string().trim().min(1).max(2000).optional(),
      person: z.string().trim().max(200).optional(),
      direction: z.enum(commitments.DIRECTIONS).optional(),
      due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.").nullable().optional(),
      due_text: z.string().trim().max(120).optional(),
    }),
    { idempotentHint: true },
    ({ id, ...patch }) => {
      const commitment = commitments.updateCommitmentByRef(id, patch);
      if (!commitment) fail("Ese compromiso no existe.", { status: 404 });
      return { commitment };
    },
  ),

  tool(
    "commitment_done",
    "Mark a commitment as fulfilled (cumplido, hecho, ya se lo di).\nMark one commitment done by id and stamp when. uri (a hoard:// address) notes the thing it was fulfilled with and keeps it beside the person. Idempotent. Returns the commitment.\nSinónimos: ya se lo envié, ya cumplí, me lo ha dado, ya me pagó, está hecho, cumplido",
    z.object({ id: z.string().min(1), uri: z.string().max(2048).optional(), title: z.string().max(300).optional() }),
    { idempotentHint: true },
    async ({ id, uri, title }) => {
      if (uri) return (await shared.settleWith(id, { uri, title })) || fail("Ese compromiso no existe.", { status: 404 });
      const commitment = commitments.completeCommitment(id);
      if (!commitment) fail("Ese compromiso no existe.", { status: 404 });
      return { commitment };
    },
  ),

  tool(
    "commitment_drop",
    "Drop a commitment that no longer applies (cancelado, ya no hace falta).\nMark one commitment dropped by id: it stays in the history but leaves the open lists. Not the same as done. Returns the commitment.\nSinónimos: cancela el compromiso, ya no hace falta, déjalo, olvídalo, anula",
    z.object({ id: z.string().min(1) }),
    { idempotentHint: true },
    ({ id }) => {
      const commitment = commitments.dropCommitment(id);
      if (!commitment) fail("Ese compromiso no existe.", { status: 404 });
      return { commitment };
    },
  ),

  tool(
    "commitments_review",
    "List or settle proposed commitments waiting for a decision (revisar propuestas).\nThe review queue holds what could not be recorded safely: a name that matches nobody or several people, a promise between two third parties, an owner nobody said, and proposals from pasted text. action list (default) shows them with candidates. action resolve needs id and decision accept or discard; accept needs the person (person = id or name) or create_person (true, or the name) or no_person; direction, text, due and due_text may correct the proposal. Ask the user before resolving. Returns the commitment made.\nSinónimos: propuestas pendientes, qué falta por revisar, acepta la propuesta, descarta, cola de revisión",
    z.object({
      action: z.enum(["list", "resolve"]).default("list"),
      id: z.string().optional().describe("Review item id (resolve)"),
      decision: z.enum(["accept", "discard"]).optional(),
      person: z.string().trim().max(200).optional(),
      create_person: z.union([z.boolean(), z.string().trim().min(1).max(120)]).optional(),
      no_person: z.boolean().optional(),
      direction: z.enum(commitments.DIRECTIONS).optional(),
      text: z.string().trim().min(1).max(2000).optional(),
      due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.").nullable().optional(),
      due_text: z.string().trim().max(120).optional(),
    }),
    {},
    ({ action, id, decision, person, ...rest }) => {
      if (action === "list") return { review: commitments.listReview(), pending: commitments.pendingReviewCount() };
      if (!id || !decision) fail("Para resolver indica id y decision (accept o discard).");
      const body = { action: decision, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) };
      if (person) body.person_id = resolveOrFail(person).id;
      const out = commitments.resolveReview(id, body);
      if (!out) fail("Esa propuesta no existe.", { status: 404 });
      return { ...out, pending: commitments.pendingReviewCount() };
    },
  ),

  tool(
    "commitments_ingest_minutes",
    "Turn the minutes of a recorded meeting into commitments (acta, reunión, Funes).\nAsks Funes, via the hub, for a session's minutes (writes them if needed; can take minutes) and records the action items: the user's are i_owe, others' are owed_to_me. Uncertain ones (no owner, a name matching nobody or several people) go to commitments_review. Safe to repeat. status: ingested, or no_model, hub_down, tool_missing, unknown_session, funes_error (with detail). Also runs by itself when Funes announces minutes.\nSinónimos: compromisos de la reunión, qué quedó pendiente en la reunión, acta de la reunión, tareas de la reunión",
    z.object({
      session_id: z.string().trim().min(1).max(100).describe("Funes session id of the meeting. A promise of the user with no matching person goes to commitments_review"),
      regenerate: z.boolean().default(false).describe("Ask Funes to write the minutes again"),
      replace: z.boolean().default(false).describe("First drop what an earlier reading of this meeting made and the user has not touched (still open, never edited), then read the minutes again: use it to redo a meeting after a fix"),
    }),
    { openWorldHint: true, timeoutMs: 16 * 60 * 1000 },
    ({ session_id, regenerate, replace }) => commitments.ingestFromFunes(session_id, { regenerate, replace }),
  ),

  tool(
    "commitments_import_talos",
    "Import the firm commitments Talos found in a meeting (importar compromisos de Talos).\nTakes the `commitments` of Talos's scribe_requirements (format commitments) or the `items` of its plain format. Only firm commitments are imported; proposals (podríamos, could, conditionals), questions, decisions and requirements come back in `rejected` with the reason. Own promises are i_owe, a named owner is owed_to_me; owner otros or an unclear name go to commitments_review. Deduplicated by the source reference: safe to repeat.\nSinónimos: importar compromisos de la reunión, compromisos de Talos, pasar los compromisos de la reunión a la agenda, qué prometimos en la reunión",
    z.object({
      commitments: z.array(z.record(z.string(), z.any())).min(1).max(500).describe("Items as Talos returns them: { kind: \"commitment\", firm: true, text, owner (yo | a name | otros), counterpart, due (YYYY-MM-DD), due_text, source: { ref (required, the dedupe key), session_id, title, start_s, quote, at? } }"),
      meeting: z.object({
        title: z.string().max(200).optional(), at: z.string().max(40).optional().describe("Meeting date or start (ISO); with source.start_s it dates each promise"),
        session_id: z.string().max(100).optional(),
      }).optional(),
    }),
    { openWorldHint: false },
    ({ commitments: list, meeting }) => commitments.importFromTalos({ commitments: list, meeting }),
  ),

  tool(
    "commitments_extract_text",
    "Propose commitments from pasted text (a mail, a chat); they wait for review (extraer compromisos).\nThe local model reads the text and proposes promises, each with the exact quote that supports it; proposals without a literal quote are dropped. Nothing is recorded: they go to commitments_review. status is proposed, or no_model, hub_down, error. person_hint names the other person when the text does not.\nSinónimos: qué me ha pedido, qué me prometió en este correo, saca las tareas de este mensaje, detecta compromisos",
    z.object({ text: z.string().min(12).max(40000), person_hint: z.string().trim().max(120).optional() }),
    { openWorldHint: true, timeoutMs: 4 * 60 * 1000 },
    ({ text, person_hint }) => commitments.extractFromText({ text, person_hint: person_hint || "" }),
  ),

  tool(
    "commitments_from_messages",
    "Record the promises found in a batch of chat messages (WhatsApp): te lo mando el lunes, me debes la factura.\nTakes messages the caller already read and finds promises with fixed Spanish and English rules (promise verb plus a day). Each becomes a commitment (source whatsapp) with the sentence, due day if named, person and direction i_owe or owed_to_me. Questions, conditionals, hedges, negations, quoted text and group chats are ignored; doubtful cases go to commitments_review. Safe to repeat.\nSinónimos: compromisos de whatsapp, me prometió por whatsapp, qué le debo por mensajes, promesas en el chat, deudas en whatsapp",
    z.object({
      messages: z.array(z.record(z.string(), z.any())).min(1).max(MAX_BATCH).describe("Chat messages the caller already read, each { id, chat_id, contact_name, phone, sender: me | them, text, timestamp (ISO or epoch), is_group?, name_unverified? (true when the chat is only identified by a nickname: a name match then goes to review) }. i_owe when the user promised or the other person says the user owes; owed_to_me the other way round. A contact nobody in the book matches keeps the name as written; the message time is kept and the person is matched by phone, then by name; a name matching several people goes to commitments_review, as do a number in nobody's card whose name fits one person, an ironic message and a «mañana» typed between 00:00 and 05:59."),
      refine: z.boolean().default(false).describe("Also send the TEXT of messages the rules found nothing in to the model the hub has configured (the Sparks or the global model); its findings only go to the review queue, and if the hub or model is unavailable those messages are not marked as read and are tried again on the next call. Without refine no message text is sent to any model, and the event bus only ever gets the action in plain words («Mandar algo»), never the message."),
      reprocess: z.boolean().default(false).describe("Read messages again even if they were read before (the same promise is still never recorded twice)"),
    }),
    { openWorldHint: true, timeoutMs: 4 * 60 * 1000 },
    (args) => commitmentsFromMessages(args),
  ),

  tool(
    "commitments_digest",
    "What is overdue and due soon, in words: you owe X, X owes you (qué debo, qué me deben).\nOverdue and upcoming commitments for the next N days (default 7), grouped by person, with ready-to-say lines (\"Le debes a Marta: …\", \"Pedro te debe: …\") and how many proposals await review.\nSinónimos: a quién le debo algo, quién me debe algo, qué tengo pendiente con la gente, resumen de compromisos, qué vence esta semana",
    z.object({ days: z.number().int().min(1).max(365).default(7) }),
    RO,
    ({ days }) => commitments.commitmentsDigest({ days }),
  ),

  tool(
    "people_from_minutes",
    "Log a meeting on the timeline of each attendee in the book (acta, reunión, asistentes).\nTakes the id of a meeting's minutes (Funes announces it), asks Funes through the hub who was there (minutes_get) and writes \"Reunión: <title>\" on that day for every attendee matched by name, alias or e-mail. Nothing is created: attendees that match nobody come back as unmatched, several people as ambiguous. Idempotent per meeting and person. status is ok, or hub_down, tool_missing, unknown_minutes, no_model, not_ready, funes_error. Happens by itself when Funes announces new minutes.\nSinónimos: con quién me reuní, apunta la reunión a los asistentes, quién estuvo en la reunión, reunión con, asistentes del acta",
    z.object({
      minutes_id: z.string().trim().min(1).max(100).describe("Id of the minutes (the session id Funes announces in funes.minutes.ready)"),
      generate: z.boolean().default(false).describe("Ask Funes to write the minutes when none are stored (can take minutes)"),
    }),
    { idempotentHint: true, openWorldHint: true, timeoutMs: 16 * 60 * 1000 },
    ({ minutes_id, generate }) => peopleFromMinutes(minutes_id, { generate }),
  ),

  tool(
    "contacts_sync_mail",
    "Update each person's last contact from the mail the hub has from them (correo, último contacto).\nTells the hub which addresses matter (the e-mails of the people in the book), reads the mail sent by them since last time and keeps, per person, the date, the channel (email) and the subject as a one-line note; never the body, and it claims nothing. Runs by itself every 30 minutes while the app is up, only when the hub's mail gateway is on. status is ok (read, logged, skipped), or off, mail_unavailable, no_addresses, register_failed, read_failed.\nSinónimos: última vez que me escribió, actualiza los contactos desde el correo, sincronizar correo, cuándo hablamos por correo",
    z.object({ force: z.boolean().default(false).describe("Run even if mail sync is switched off in the settings") }),
    { idempotentHint: true, openWorldHint: true, timeoutMs: 4 * 60 * 1000 },
    ({ force }) => runMailSync({ force }),
  ),

  tool(
    "gift_idea_add",
    "Save a gift idea for a person (regalo, idea de regalo).\nSave a gift idea for a person with an optional page (url) and budget. The same idea for the same person is not saved twice. Some days before the person's birthday the saved ideas reach the daily digest; gift_watch asks Tantalus to watch its price.\nSinónimos: idea de regalo para, le regalaría, regalo de cumpleaños, qué regalarle, apunta un regalo",
    z.object({
      person: personRef,
      idea: z.string().trim().max(300).optional().describe("What to give, in a few words; not needed with product"),
      url: z.string().trim().max(2000).optional().describe("A page where it can be bought"),
      budget: z.number().nonnegative().optional().describe("The most the user wants to pay"),
      product: z.record(z.string(), z.any()).optional().describe("A product as another app keeps it (title, url, price): fills idea, page and budget"),
    }),
    { idempotentHint: true },
    ({ person: ref, product, ...given }) => gifts.addGift(resolveOrFail(ref).id, gifts.giftFromProduct(product, given)),
  ),

  tool(
    "gift_ideas",
    "List saved gift ideas, for one person or everyone (ideas de regalo).\nGift ideas still to give (status idea, the default), bought, dropped or all, newest first, each with its page, budget and whether Tantalus is watching it.\nSinónimos: qué le puedo regalar, ideas de regalo, lista de regalos, regalos pendientes, qué le regalo a",
    z.object({
      person: z.string().trim().max(200).optional().describe("Person id or name; omit for everyone"),
      status: z.enum([...gifts.GIFT_STATUSES, "all"]).default("idea"),
      limit: z.number().int().min(1).max(500).default(100),
    }),
    RO,
    ({ person, status, limit }) => ({ gifts: gifts.listGifts({ person_id: person ? resolveOrFail(person).id : undefined, status, limit }) }),
  ),

  tool(
    "gift_watch",
    "Ask Tantalus to watch a gift idea's price or stock (vigilar un regalo).\nCreates a watcher in Tantalus through the hub from the idea's text, page and budget (the price limit) and keeps its id; asking again answers the same watcher. status is ok, or hub_down, tool_missing, tantalus_unavailable, tantalus_error.\nSinónimos: vigila ese regalo, avísame si baja de precio, controla el precio del regalo, vigilar la idea",
    z.object({ idea_id: z.string().trim().min(1).max(100) }),
    { idempotentHint: true, openWorldHint: true, timeoutMs: 90000 },
    async ({ idea_id }) => {
      const out = await gifts.watchGift(idea_id);
      if (!out) fail("Esa idea de regalo no existe.", { status: 404 });
      return out;
    },
  ),

  tool(
    "find_duplicate_people",
    "Find people who are probably the same person twice (read-only).\nFind pairs of people that look like duplicates: similar names (word sets, initials), the same e-mail or phone written differently, the same birthday. Returns the pairs with a score, the reasons and which one to keep (the one with more history). It only suggests: ask the user, then call merge_people.\nSinónimos: duplicados, contactos repetidos, misma persona dos veces, limpiar agenda, personas parecidas",
    z.object({
      min_score: z.number().min(0.3).max(1).default(0.7).describe("Lowest similarity to report (0.7 by default)"),
      limit: z.number().int().min(1).max(100).default(20),
      include_archived: z.boolean().default(false),
    }),
    RO,
    ({ min_score, limit, include_archived }) => findDuplicatePeople({ minScore: min_score, limit, includeArchived: include_archived }),
  ),

  tool(
    "merge_people",
    "Merge two duplicate people into one (irreversible; confirm first).\nMerge two duplicate people into one: facts, aliases, interactions, reminders and commitments move to keep_id; circles are combined; drop_id is deleted. Irreversible; confirm with the user first.\nSinónimos: fusionar, están duplicados, es la misma persona, unir contactos",
    z.object({ keep_id: z.string().min(1), drop_id: z.string().min(1) }),
    { destructiveHint: true },
    ({ keep_id, drop_id }) => ({ person: people.mergePeople(keep_id, drop_id) }),
  ),

  tool(
    "delete_person",
    "Delete a person and everything linked (irreversible; confirm first).\nDelete a person and everything linked to them (aliases, facts, interactions, reminders); their commitments stay, with the name as written. Irreversible; confirm with the user first.\nSinónimos: borra a, elimina el contacto de, quita de mi agenda",
    z.object({ id: z.string().min(1) }),
    { destructiveHint: true, idempotentHint: true },
    ({ id }) => {
      const person = people.getPerson(id);
      if (!person) fail("Esa persona no existe.", { status: 404 });
      people.deletePerson(id);
      return { deleted: person };
    },
  ),
];

TOOLS.push(
  tool("person_date_add",
    "Save a special date of a person: anniversary, saint's day (fecha señalada).\nSave a dated occasion of a person besides the birthday: label and date YYYY-MM-DD, or --MM-DD when the year is unknown. yearly true (default) repeats it every year and counts the years when the year is known; yearly false is a one-off day and needs the year. The same label and day is not saved twice. It shows on the agenda, the calendar export and the daily digest a week before and on the day.\nSinónimos: aniversario, santo, fecha importante, apunta que el día, recuérdame la fecha de",
    z.object({
      person: personRef,
      label: z.string().trim().min(1).max(120).describe('e.g. "Aniversario de boda", "Santo"'),
      date: z.string().trim().describe("YYYY-MM-DD, or --MM-DD if the year is unknown"),
      yearly: z.boolean().default(true),
    }),
    { idempotentHint: true },
    ({ person, ...input }) => personDates.addPersonDate(resolveOrFail(person).id, input),
  ),
  tool("person_date_remove",
    "Remove a special date of a person by id (borrar fecha señalada).\nDelete one special date by its id (from get_person dates or person_date_add). Returns whether it existed.\nSinónimos: quita la fecha, borra el aniversario, ya no es una fecha señalada",
    z.object({ id: z.string().min(1) }),
    { destructiveHint: true, idempotentHint: true },
    ({ id }) => ({ removed: personDates.deletePersonDate(id) }),
  ),
  tool("people_nudges",
    "What deserves attention today: due commitments, birthdays, people cooling off.\nRead-only. Commitments due today or overdue (both ways), reminders for today, birthdays and special dates within a week, and people the user has not talked to for cooling_days days (no cadence of their own, at least two past contacts). Each line says whether it already went to the daily digest (sent).\nSinónimos: avisos, qué tengo que recordar hoy, a quién debería llamar, se está enfriando, hace mucho que no hablo con",
    z.object({}),
    RO,
    () => nudgesReport(),
  ),
  tool("prepare_to_meet",
    "Write a short catch-up before seeing someone, with the family model (prepárame).\nGathers the last contacts, facts, open commitments both ways, reminders, gift ideas and the next birthday or special date of one person and has the family model (through the hub) write 3-7 lines plus an opening question. status ok with text; without a model status no_model or hub_down and only the outline (the same data as lines).\nSinónimos: prepárame para ver a, voy a quedar con, qué tengo pendiente con, ponme al día de",
    z.object({ person: personRef }),
    { readOnlyHint: true, timeoutMs: 180000 },
    ({ person }) => prepareToMeet(resolveOrFail(person).id),
  ),
  tool("import_people_vcard",
    "Import contacts from a .vcf (vCard) text; preview first, then apply.\nMatches each card by this app's UID, any e-mail or phone, or a unique exact name; otherwise creates a person. It only fills what is empty (birthday, nickname, place), adds missing circles, e-mails and phones, and keeps organisation, job title and note as facts. A handle that belongs to someone else is reported in conflicts, never moved. apply false (default) changes nothing.\nSinónimos: importar contactos, cargar vcf, pasar contactos del móvil, importar agenda",
    vcardImportInput,
    {},
    importPeopleVcard,
  ),
  tool("context_list",
    "List the contexts (one living card per person or group) with how much is open in each.\nRead-only. A context gathers what must not be forgotten about a person or a group: gift ideas and wishes, plans with a day, pending and promised things, tastes and places. q filters by name; kind is person or group.\nSinónimos: contextos, fichas por persona, qué tengo apuntado de, grupos, la casa, el equipo",
    z.object({ q: z.string().trim().max(120).default(""), kind: z.enum([...contexts.CONTEXT_KINDS, ""]).default(""), limit: z.number().int().min(1).max(500).default(200) }),
    RO,
    ({ q, kind, limit }) => ({ contexts: contexts.listContexts({ q, kind, limit }) }),
  ),
  tool("context_get",
    "Read one context card: open items by kind, done ones, dates, commitments and last contact.\nRead-only. Accepts the context id, its name, or the name of the person it belongs to (a person's context is created the first time it is read). Returns the items grouped by kind (idea, wish, plan, pending, taste, place, note), the next birthday and special dates, the open commitments both ways and how long since the last contact.\nSinónimos: ficha de, qué tengo apuntado de, qué le puedo regalar, qué tengo pendiente con, contexto de",
    z.object({ context: z.string().trim().min(1).max(200).describe("Context id, context name, or the name of the person") }),
    RO,
    ({ context }) => {
      const found = contexts.resolveContextRef(context);
      if (!found.context) {
        if (found.candidates.length) fail(`No sé a qué contexto te refieres con "${context}". ¿Es alguno de estos?`, { candidates: found.candidates });
        fail(`No encuentro el contexto "${context}".`);
      }
      return contexts.contextCard(found.context.id);
    },
  ),
  tool("context_create",
    "Create a context for a group of people, or open the one of a person.\nA group context has a name (la casa, el equipo, los del pádel) and optional members given by name or id; the same name is not created twice. kind person opens (or returns) the context of that person and needs person. Nothing is deleted and no person is created.\nSinónimos: crea un contexto, abre la ficha de, grupo nuevo, contexto para",
    contexts.contextInput,
    { idempotentHint: true },
    (input) => contexts.createContext(input),
  ),
  tool("context_capture",
    "Quick capture: file an idea, a wish, a plan or a pending thing with only its text.\nThe fastest way to note something in passing: text plus the person or the context it belongs to (a person's context is created the first time). kind defaults to idea; due (YYYY-MM-DD) and remind_days_before make it come back in the daily digest that many days before (21 by default). Without person and without context it lands in the «Sin asignar» context so nothing is lost. The same open item is not saved twice.\nSinónimos: apunta que, no olvidar, idea para, regalo para, recuérdame, guarda esta idea, lista de deseos",
    z.object({
      text: z.string().trim().min(1).max(500),
      kind: z.enum(contexts.ITEM_KINDS).default("idea"),
      person: personRef.optional(),
      context: z.string().trim().min(1).max(200).optional(),
      url: z.string().trim().max(2000).optional(),
      budget: z.number().nonnegative().max(1e9).nullable().optional(),
      due: z.string().trim().max(10).nullable().optional().describe("YYYY-MM-DD"),
      remind_days_before: z.number().int().min(0).max(365).nullable().optional(),
      source: z.string().trim().max(40).default("manual"),
    }),
    {},
    (input) => contexts.capture(input),
  ),
  tool("context_item_add",
    "Add a full item to a context: kind, page, budget, day and days before to be reminded.\nUse it when the user gives more than the text (a link, a price limit, a day). kind is idea, wish, plan, pending, taste, place or note. due is YYYY-MM-DD; remind_days_before is how many days before that day the daily digest should say it (21 by default when a day is given). The same open item is not saved twice.\nSinónimos: añade a la ficha, apunta el plan, pendiente de, le gusta, restaurante para, deseo",
    z.object({ context: z.string().trim().min(1).max(200) }).and(contexts.itemInput),
    {},
    ({ context, ...input }) => {
      const found = contexts.resolveContextRef(context);
      if (!found.context) {
        if (found.candidates.length) fail(`No sé a qué contexto te refieres con "${context}". ¿Es alguno de estos?`, { candidates: found.candidates });
        fail(`No encuentro el contexto "${context}".`);
      }
      return contexts.addItem(found.context.id, input);
    },
  ),
  tool("context_item_update",
    "Change an item of a context or mark it done or dropped.\nOnly the fields given change: text, kind, url, budget, due, remind_days_before, status (open, done, dropped). Marking it done keeps the day it was done.\nSinónimos: ya lo hice, regalado, descartar, cambia la fecha, marca como hecho",
    z.object({ id: z.string().min(1) }).and(contexts.itemPatch),
    { idempotentHint: true },
    ({ id, ...patch }) => {
      const out = contexts.updateItem(id, patch);
      if (!out) fail("Ese elemento no existe.", { status: 404 });
      return out;
    },
  ),
  tool("context_item_remove",
    "Delete an item of a context by id (borrar de la ficha).\nReturns whether it existed. Irreversible.\nSinónimos: borra de la ficha, quita la idea, elimina el pendiente",
    z.object({ id: z.string().min(1) }),
    { destructiveHint: true, idempotentHint: true },
    ({ id }) => ({ removed: contexts.deleteItem(id) }),
  ),
  tool("context_upcoming",
    "What the contexts have coming: plans and pending things with a day, and who is waiting for a reply.\nRead-only. Items with a day inside their reminder window (remind_days_before, 21 by default) or within the next days, soonest first, each saying whether the reminder is already open (remind_now); plus the contexts marked as awaiting a reply and how many days.\nSinónimos: qué se acerca, planes próximos, cumpleaños y fechas, sin contestar, pendientes con fecha",
    z.object({ days: z.number().int().min(0).max(366).default(60) }),
    RO,
    ({ days }) => ({ items: contexts.upcomingContextItems({ days }), awaiting_reply: contexts.contextNudgeItems().filter((i) => i.key.startsWith("context-reply:")) }),
  ),
);

TOOLS.push(tool("search_interactions",
  "Search the full saved contact history across people, including older conversations.\n"
    + "Read-only. All accent-insensitive q words must occur in summary, saved name or nickname. Optional person_id is an exact id; "
    + "channel narrows the medium. from/to are inclusive ISO instants with explicit UTC offset, not inferred local dates. "
    + "Archived people are excluded unless include_archived=true. Returns exact total, offset/limit, has_more and person ids; "
    + "paginate to read older rows. Only recorded summaries are searched, not message bodies or external services.\n"
    + "Sinónimos: historial de contactos, qué hablamos sobre, conversaciones antiguas, buscar en el historial",
  interactions.interactionSearch, RO, interactions.searchInteractions));

TOOLS.push(tool("export_interactions",
  "Export all matching saved contact history as a complete JSON or UTF-8 CSV file.\n"
    + "Read-only snapshot at call time using the same filters and ordering as search_interactions. No limit/offset: "
    + "every matching row is included, even beyond 100 rows or 20 KB. Returns filename, media_type, count, filters, exported_at "
    + "and complete text. JSON preserves nulls and booleans; CSV includes a UTF-8 BOM, header and quoted fields. "
    + "No external messages are read or sent and no export file is stored on the server.\n"
    + "Sinónimos: exportar historial, descargar contactos registrados, historial CSV, historial JSON",
  interactions.interactionExport, RO, interactions.exportInteractions));

TOOLS.push(
  tool("contact_receive",
    "Save a contact that comes from another app as data (guardar un contacto).\nTakes the contact as that app keeps it (name, e-mails, phones, birthday, city, company, role, notes, in Spanish or English field names). Matches someone already in the book by e-mail, phone or exact name and only fills what is empty; otherwise creates the person. A handle that belongs to someone else is reported in conflicts, never moved.\nSinónimos: pasar contacto a la agenda, guardar este contacto, crear persona desde",
    contactInput, { idempotentHint: true }, receiveContact),
  tool("agenda_receive",
    "Put a task or a deadline from another app in the agenda (apuntar un plazo).\nTakes the task as data (title, due or date, person) or an iCalendar text with one or more events. With a day it becomes a reminder; with a person and a direction (i_owe, owed_to_me), a commitment; without a day, something pending in «Sin asignar». The same uri is not saved twice: a new day moves it.\nSinónimos: pasa este plazo a la agenda, recuérdame esta tarea, importar ics, apunta la fecha",
    agendaInput, { idempotentHint: true }, receiveAgenda),
  tool("person_things",
    "What the user and a person have between them: things of any app (lo que tenéis en común).\naction list (default) returns the things kept beside the person and those the hub finds with their full name or e-mail: documents, photos, trips, meetings, expenses. keep files one by its hoard:// address with an optional note; remove takes one off by its id. The thing itself stays in its app.\nSinónimos: qué tengo con, papeles de, guarda esto junto a, cosas de, documentos con",
    z.object({ action: z.enum(["list", "keep", "remove"]).default("list"), person: personRef.optional(), uri: z.string().max(2048).optional(), title: z.string().max(300).optional(),
      note: z.string().max(500).optional(), id: z.string().optional().describe("remove: the id of the kept thing") }),
    { idempotentHint: true, timeoutMs: 30000 },
    ({ action, person, id, ...input }) => {
      if (action === "remove") return { removed: shared.forgetThing(id || "") };
      if (!person) fail("Falta la persona.");
      const { id: personId } = resolveOrFail(person);
      return action === "keep" ? shared.keepThing(personId, input) : shared.thingsWith(personId);
    }),
  tool("commitment_deliver",
    "Fulfil a promise by mail with the thing attached, or ask for what is owed (entregar un compromiso).\nFor i_owe: takes a thing of any app by its hoard:// address, exports it (or converts it to format through the hub), and writes the mail to the person with it attached. For owed_to_me: writes the mail that asks how it is going. mode draft (default) leaves it in the account's drafts; send only when the user has said to send it. done true also closes the commitment. status: draft, sent, or no_address, hub_down, app_down… with the message so it can be sent another way.\nSinónimos: mándale lo que le prometí, entrega el compromiso, envíale el documento, pregúntale cómo va, reclama lo que me debe",
    shared.deliverInput, { openWorldHint: true, timeoutMs: 4 * 60 * 1000 }, (args) => shared.deliverCommitment(args)),
  tool("person_photo_set",
    "Put a photo on a person's page, or take it off (foto de la persona).\npath is a local JPEG, PNG or WebP file (other formats too when ffmpeg is installed); a smaller copy is kept and the previous photo goes. remove true takes the photo off.\nSinónimos: foto de, ponle cara a, cambia la foto, retrato, avatar",
    z.object({ person: personRef, path: z.string().max(2000).optional(), remove: z.boolean().default(false) }),
    { idempotentHint: true, timeoutMs: 60000 },
    async ({ person: ref, path, remove }) => {
      const { id } = resolveOrFail(ref);
      if (remove) return { person_id: id, removed: clearPhoto(id) };
      if (!path) fail("Falta el archivo de la foto.");
      return { person_id: id, ...(await setPhotoFromFile(id, path)) };
    }),
);

export function findTool(name) {
  return TOOLS.find((t) => t.name === name);
}

export async function callTool(name, args) {
  const t = findTool(name);
  if (!t) throw Object.assign(new Error("Herramienta desconocida."), { status: 404 });
  return await t.run(t.schema.parse(args || {}));
}
