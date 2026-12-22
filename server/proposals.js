// What agents propose to change on a person's card, kept apart until the person who owns the book keeps or discards each change.
// The store, the routes, the tools and the page's marks are the family's (hoard-commons/fam-proposals.js); this module says how
// a card is read as a document and how one value of it is written, always with the functions the pages use.
//
// Places: name, nickname, circles, birthday, location, how_met, summary, notes, contact_every_days, archived, and the lists
// facts/<id>/key|value, aliases/<id>/kind|value, dates/<id>/label|date|yearly, gifts/<id>/idea|url|budget|status,
// reminders/<id>/text|due|kind|done. An empty path is the card itself: a proposed new person.
import * as people from "./people.js";
import * as aliases from "./aliases.js";
import * as facts from "./facts.js";
import * as gifts from "./gifts.js";
import * as personDates from "./person-dates.js";
import * as reminders from "./reminders.js";
import { onCard } from "./vcard.js";
import { db, dataDir, onClose, transaction } from "./db.js";
import { AFTER, createProposals, MISSING, splitPath } from "./hoard-commons/fam-proposals.js";

const FIELDS = ["name", "nickname", "circles", "birthday", "location", "how_met", "summary", "notes", "contact_every_days", "archived"];
const EMPTY = { name: "", nickname: "", circles: [], birthday: null, location: "", how_met: "", summary: "", notes: "", contact_every_days: null, archived: false };
const pick = (row, keys) => Object.fromEntries(["id", ...keys].map((k) => [k, row[k] ?? null]));

// name -> how one of its items is listed, added (gives the row), changed and taken out
const LISTS = {
  facts: { table: "facts", keys: ["key", "value"], list: facts.listFacts, add: (id, v) => facts.addFact(id, v), update: facts.updateFact, remove: facts.deleteFact },
  aliases: { table: "aliases", keys: ["kind", "value"], list: aliases.listAliases, add: (id, v) => aliases.addAlias(id, v), update: aliases.updateAlias, remove: aliases.deleteAlias },
  dates: { table: "person_dates", keys: ["label", "date", "yearly"], list: personDates.listPersonDates, add: (id, v) => personDates.addPersonDate(id, v).date,
    update: personDates.updatePersonDate, remove: personDates.deletePersonDate },
  gifts: { table: "gift_ideas", keys: ["idea", "url", "budget", "status"], list: (id) => gifts.listGifts({ person_id: id, status: "all", limit: 1000 }),
    add: (id, { status, ...v }) => { const { gift } = gifts.addGift(id, v); return status && status !== gift.status ? gifts.updateGift(gift.id, { status }) : gift; },
    update: gifts.updateGift, remove: gifts.deleteGift },
  reminders: { table: "reminders", keys: ["text", "due", "kind", "done"], list: (id) => reminders.listReminders({ person_id: id }),
    add: (id, { done, ...v }) => { const row = reminders.createReminder({ person_id: id, ...v }); return done ? reminders.updateReminder(row.id, { done }) : row; },
    update: reminders.updateReminder, remove: reminders.deleteReminder },
};

const byId = (a, b) => (a.id < b.id ? -1 : 1);       // these lists have no order of their own

export function load(id) {
  const person = people.getPerson(id);
  if (!person) return null;
  return { ...Object.fromEntries(FIELDS.map((k) => [k, person[k]])),
    ...Object.fromEntries(Object.entries(LISTS).map(([name, l]) => [name, l.list(id).map((row) => pick(row, l.keys)).sort(byId)])) };
}

const missing = (what) => Object.assign(new Error(`No existe: ${what}.`), { status: 404, code: "not_found", expose: true });
const clean = (value) => Object.fromEntries(Object.entries(value).filter(([k, v]) => k !== "id" && v !== null));

/** Add an item and leave it with the id it was proposed with, so that later changes of the proposal still find it. */
function addItem(list, personId, wanted, value) {
  const row = list.add(personId, clean(value));
  const free = /^[0-9a-f-]{36}$/.test(wanted) && !db().prepare(`SELECT 1 FROM ${list.table} WHERE id = ?`).get(wanted);
  if (!free) return row.id;
  db().prepare(`UPDATE ${list.table} SET id = ? WHERE id = ?`).run(wanted, row.id);
  return wanted;
}

export function apply(ref, value) {
  const [field, item, key] = ref.parts;
  if (field === undefined) {                               // the card itself
    if (value === MISSING) { people.deletePerson(ref.id); return undefined; }
    return transaction(() => {
      const made = people.createPerson(clean(Object.fromEntries(FIELDS.map((k) => [k, value[k] ?? null]))));
      const id = people.getPerson(ref.id) ? made.id : ref.id;
      if (id !== made.id) { db().prepare("UPDATE people SET id = ? WHERE id = ?").run(id, made.id); db().prepare("DELETE FROM people_fts WHERE person_id = ?").run(made.id); people.reindexPerson(id); }
      for (const [name, list] of Object.entries(LISTS)) for (const row of value[name] ?? []) addItem(list, id, String(row.id), row);
      return id;
    });
  }
  if (!people.getPerson(ref.id)) throw missing("la persona");
  if (FIELDS.includes(field)) { people.updatePerson(ref.id, { [field]: value ?? EMPTY[field] }); return undefined; }
  const list = LISTS[field];
  if (!list || !item || key === AFTER) throw missing(ref.path);
  if (key === undefined && value !== MISSING) return transaction(() => `${field}/${addItem(list, ref.id, item, value)}`);
  if (!list.list(ref.id).some((row) => row.id === item)) throw missing(ref.path);
  if (key === undefined) list.remove(item);
  else list.update(item, { [key]: value });
  return undefined;
}

// ------------------------------------------------ a reminder about nobody --
// One about a person is a line of that person's card. This is the rest, and what another app leaves in the agenda.
export function loadReminder(id) {
  const row = reminders.getReminder(id);
  return row && { text: row.text, due: row.due, kind: row.kind, done: !!row.done, person: row.person_id ?? null };
}

export function applyReminder(ref, value) {
  const [field] = ref.parts;
  if (field === undefined) {
    if (value === MISSING) { reminders.deleteReminder(ref.id); return; }
    transaction(() => {
      const { done, person, ...rest } = value;
      const made = reminders.createReminder({ ...clean(rest), person_id: person && people.getPerson(person) ? person : null });
      db().prepare("UPDATE reminders SET id = ? WHERE id = ?").run(ref.id, made.id);
      if (done) reminders.updateReminder(ref.id, { done });
    });
    return;
  }
  if (!["text", "due", "kind", "done"].includes(field) || !reminders.updateReminder(ref.id, { [field]: value })) throw missing(`recordatorio ${ref.path}`);
}

const REMINDER_NAMES = { text: "Texto", due: "Día", kind: "Repetición", done: "Hecho" };

const NAMES = { name: "nombre", nickname: "apodo", circles: "círculos", birthday: "cumpleaños", location: "ubicación", how_met: "cómo os conocisteis", summary: "resumen",
  notes: "notas", contact_every_days: "hablar cada", archived: "archivada", facts: "Dato", aliases: "Contacto", dates: "Fecha", gifts: "Regalo", reminders: "Recordatorio" };

/** «Dato, trabaja en» or «Notas» for a place of the card. */
export function label(doc, path) {
  const [field, item] = splitPath(path);
  if (!field) return doc?.name || "Persona nueva";
  if (!item) return (NAMES[field] ?? field).replace(/^./, (c) => c.toUpperCase());
  const row = (doc?.[field] ?? []).find((r) => r.id === item);
  const about = row && (row.key || row.label || row.idea || row.text || row.value);
  return about ? `${NAMES[field]}, ${String(about).slice(0, 80)}` : NAMES[field];
}

/** Which cards a tool call is about: the person it names (an id or a name only one person has) or the one it answers with. */
const cardUri = (id) => `hoard://people/person/${id}`;
const reminderUri = (id) => `hoard://people/reminder/${id}`;
const aboutNobody = (id) => { const row = id ? reminders.getReminder(String(id)) : null; return row && !row.person_id ? [reminderUri(row.id)] : []; };

function things(name, args, result) {
  if (name === "agenda_receive") return (result?.items ?? []).filter((i) => i.kind === "reminder" && i.created).map((i) => reminderUri(i.id));
  if (/reminder/.test(name) && !args.person) { const alone = aboutNobody(args.reminder_id ?? args.id ?? result?.reminder?.id); if (alone.length) return alone; }
  const found = [];
  if (args.person) { const { person } = people.resolvePersonRef(args.person); if (person) found.push(person.id); }
  for (const [name, list] of [["reminder", LISTS.reminders], ["gift", LISTS.gifts], ["date", LISTS.dates]]) {
    const id = args[`${name}_id`] ?? args.id;
    const row = id ? db().prepare(`SELECT person_id FROM ${list.table} WHERE id = ?`).get(String(id)) : null;
    if (row?.person_id) found.push(row.person_id);
  }
  const made = result?.person?.id ?? ["fact", "alias", "date", "gift", "reminder"].map((k) => result?.[k]?.person_id).find(Boolean);
  if (made) found.push(made);
  return [...new Set(found)].map(cardUri);
}

// Tools that make a whole card or a whole reminder: undoing one takes it away, and never what was already there.
const CREATES = { upsert_person: (r) => (r.created ? "person" : null), add_reminder: (r) => (r.reminder?.person_id ? null : "reminder"), agenda_receive: "reminder" };

// Synchronous and nothing written but the card. Everything else (contacts, commitments, merges, sends) is stored whole.
const REHEARSED = ["get_person", "prepare_person_chat", "upsert_person", "add_fact", "add_alias", "add_reminder", "complete_reminder",
  "person_date_add", "person_date_remove", "gift_idea_add", "reminder_reschedule"];

// How a call stored whole is worded for the person; its arguments are shown under it.
const SAYS = { log_interaction: "Apuntar un contacto", commitment_add: "Apuntar un compromiso", commitment_update: "Cambiar un compromiso",
  commitment_done: "Dar un compromiso por hecho", commitment_drop: "Descartar un compromiso", commitments_review: "Revisar compromisos por confirmar",
  commitments_ingest_minutes: "Tomar los compromisos de un acta", commitments_import_talos: "Tomar los compromisos de una reunión",
  commitments_extract_text: "Sacar los compromisos de un texto", commitments_from_messages: "Sacar los compromisos de unos mensajes",
  people_from_minutes: "Apuntar a los asistentes de un acta", contacts_sync_mail: "Leer del correo el último contacto", gift_watch: "Vigilar el precio de una idea",
  merge_people: "Fusionar dos personas", delete_person: "Borrar a una persona", import_people_vcard: "Importar contactos",
  context_create: "Crear un contexto", context_capture: "Apuntar algo en un contexto", context_item_add: "Añadir algo a un contexto",
  context_item_update: "Cambiar algo de un contexto", context_item_remove: "Quitar algo de un contexto", person_photo_set: "Poner una foto",
  contact_receive: "Guardar un contacto de otra app", agenda_receive: "Guardar una fecha de otra app", agenda_put_milestone: "Poner una fecha en la agenda",
  agenda_change_milestone: "Cambiar una fecha de la agenda", agenda_remind_about_milestone: "Poner un recordatorio de una fecha" };

export function peopleProposals(tools) {
  const proposals = createProposals({ app: "people", dataDir: dataDir(), sandbox: (fn) => transaction(fn) });
  proposals.kind("person", { load, apply, label, whole: true, title: (id) => people.getPerson(id)?.name, url: (id) => `/#/personas/${id}` });
  proposals.kind("reminder", { load: loadReminder, apply: applyReminder, whole: true, label: (doc, path) => (path ? REMINDER_NAMES[path] ?? path : doc?.text || "Recordatorio"),
    title: (id) => reminders.getReminder(id)?.text, url: (id) => `/#/abrir/reminder/${encodeURIComponent(id)}` });
  proposals.tools(tools, { rehearse: REHEARSED, things, says: (name) => SAYS[name], creates: CREATES });
  // A contact that arrives finds its own person: how that card was is known only when it is written.
  onCard((id, created) => proposals.changes.was(cardUri(id), created ? null : load(id)));
  onClose(() => proposals.close());
  return proposals;
}
