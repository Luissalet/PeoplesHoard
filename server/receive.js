// What other apps hand over as data: a contact, a task or a deadline. Nobody agrees on field names, so each value is looked
// for under the names in use, in Spanish and in English.
import { createHash } from "node:crypto";
import { z } from "zod";
import { db, transaction } from "./db.js";
import { importCard } from "./vcard.js";
import { isValidBirthday, today } from "./dates.js";
import { createReminder } from "./reminders.js";
import { capture } from "./contexts.js";
import { addCommitment } from "./commitments.js";
import { resolvePersonRef } from "./people.js";
import { parseDate } from "./hoard-commons/dates.js";
import { parseIcs } from "./hoard-commons/ics.js";

const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The first value under any of `names`, looked for in the object and in the objects it wraps ({ contact: {…} }). */
function pick(source, names) {
  for (const scope of [source, ...Object.values(source).filter(isObject)]) {
    for (const name of names) if (scope[name] !== undefined && scope[name] !== null && scope[name] !== "") return scope[name];
  }
  return undefined;
}
const words = (v) => (v === undefined ? "" : typeof v === "string" || typeof v === "number" ? String(v).trim() : isObject(v) ? words(v.name ?? v.title ?? v.text ?? v.value) : "");
const several = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(words).filter(Boolean);
/** A day out of an ISO date, an instant with its zone or words; null when there is none. */
export function dayOf(value) {
  if (value === undefined || value === null || value === "") return null;
  const text = words(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return isValidBirthday(text) ? text : null;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:/.test(text)) {
    const when = new Date(text);
    return Number.isNaN(when.getTime()) ? null : `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}`;
  }
  const found = parseDate(text, { today: today() });
  return found?.iso ?? found?.date ?? (typeof found === "string" ? found : null);
}

// ---------------------------------------------------------------- contacts --
export const contactInput = z.object({
  contact: z.record(z.string(), z.any()).describe("The contact as the other app keeps it: name, nickname, email(s), phone(s), birthday, location or city, circles or tags, company, role, notes"),
  uri: z.string().max(2048).optional().describe("hoard:// address it came from"),
});

export function receiveContact(input) {
  const { contact } = contactInput.parse(input);
  const name = words(pick(contact, ["name", "full_name", "fullName", "display_name", "nombre", "title"]))
    || [pick(contact, ["first_name", "given_name"]), pick(contact, ["last_name", "family_name"])].map(words).filter(Boolean).join(" ");
  const emails = several(pick(contact, ["emails", "email", "mail", "correo", "correos"]));
  const phones = several(pick(contact, ["phones", "phone", "tel", "telephone", "mobile", "telefono", "teléfono", "telefonos"]));
  if (!name && !emails.length && !phones.length) fail("El contacto no trae nombre, correo ni teléfono.");
  const birthday = words(pick(contact, ["birthday", "birthdate", "born", "cumpleaños"]));
  const card = {
    uid: "", name: (name || emails[0] || phones[0]).slice(0, 120), nickname: words(pick(contact, ["nickname", "apodo"])), emails, phones,
    birthday: isValidBirthday(birthday) ? birthday : null, anniversary: null,
    location: words(pick(contact, ["location", "city", "ciudad", "place", "address"])),
    circles: several(pick(contact, ["circles", "circulos", "groups", "tags"])).slice(0, 30),
    org: words(pick(contact, ["organisation", "organization", "org", "company", "empresa"])), title: words(pick(contact, ["role", "job", "job_title", "position", "puesto"])),
    note: words(pick(contact, ["summary", "note", "notes", "notas", "bio"])),
  };
  return importCard(card);
}

// ------------------------------------------------------ tasks and deadlines --
export const agendaInput = z.object({
  item: z.record(z.string(), z.any()).optional().describe("The task or deadline as data: title or text, due or date, person, direction"),
  ics: z.string().max(2e6).optional().describe("The same as iCalendar text; each event becomes a reminder"),
  title: z.string().trim().max(2000).optional(),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.").optional().describe("The day, when the item does not say it"),
  person: z.string().trim().max(200).optional().describe("Person id or name"),
  uri: z.string().max(2048).optional().describe("hoard:// address it came from; the same one is not saved twice"),
});

const DAY_NAMES = ["due", "due_date", "due_at", "deadline", "date", "day", "start", "starts_at", "when", "expires", "expires_at", "end", "fecha", "vence", "plazo"];

function known(ref) {
  const row = db().prepare("SELECT id FROM reminders WHERE origin = ? AND done = 0").get(ref);
  return row ? db().prepare("SELECT * FROM reminders WHERE id = ?").get(row.id) : null;
}

/** One entry of the agenda. With a person and a direction it is a commitment; with a day, a reminder; without one, a pending thing. */
function place({ text, due, person, direction, uri, key }) {
  const who = person ? resolvePersonRef(person).person : null;
  if (who && ["i_owe", "owed_to_me"].includes(direction)) {
    const made = addCommitment({ direction, person_id: who.id, text, due, source_kind: "manual", source_ref: uri || "" }, uri ? { dedupe: `receive:${key}` } : {});
    return { kind: "commitment", id: made.commitment.id, title: text, due, created: made.created !== false };
  }
  if (!due) {
    const made = capture({ text: text.slice(0, 500), kind: "pending", ...(who ? { person: who.id } : {}), source: "family" });
    return { kind: "context-item", id: made.item.id, title: text, due: null, created: made.created !== false };
  }
  const origin = uri ? JSON.stringify({ uri, key }) : null;
  const again = origin ? known(origin) : null;
  if (again) {
    if (again.due !== due || again.text !== text) db().prepare("UPDATE reminders SET due = ?, text = ? WHERE id = ?").run(due, text, again.id);
    return { kind: "reminder", id: again.id, title: text, due, created: false };
  }
  const reminder = createReminder({ person_id: who?.id ?? null, due, text });
  if (origin) db().prepare("UPDATE reminders SET origin = ? WHERE id = ?").run(origin, reminder.id);
  return { kind: "reminder", id: reminder.id, title: text, due, created: true };
}

export function receiveAgenda(input) {
  const data = agendaInput.parse(input);
  const uri = data.uri || "";
  const rows = [];
  if (data.ics) {
    for (const event of parseIcs(data.ics)) {
      const due = dayOf(event.start);
      if (due && event.summary) rows.push({ text: event.summary.slice(0, 2000), due, person: data.person, uri, key: event.uid || `${event.summary}|${due}` });
    }
    if (!rows.length) fail("El calendario no trae ninguna cita con fecha.");
  } else {
    const item = data.item || {};
    const text = (words(pick(item, ["title", "text", "summary", "name", "task", "titulo", "título", "asunto"])) || data.title || "").slice(0, 2000);
    if (!text) fail("Falta decir qué hay que apuntar.");
    rows.push({ text, due: data.due || dayOf(pick(item, DAY_NAMES)), person: data.person || words(pick(item, ["person_id", "person", "with", "persona", "contact"])),
      direction: words(pick(item, ["direction"])), uri, key: createHash("sha1").update(uri || text).digest("hex").slice(0, 16) });
  }
  const items = transaction(() => rows.slice(0, 500).map(place)).map((i) => ({ ...i, uri: `hoard://people/${i.kind}/${i.id}` }));
  return { items, count: items.length, first: items[0] };
}
