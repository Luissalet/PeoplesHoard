// What People's Hoard has for the rest of the family: people, contexts, commitments, gift ideas and reminders, each with a
// look at its content and the formats it can leave in (hoard-commons/materials.js; the kinds and formats are in faustus-plugin.json).
import crypto from "node:crypto";
import { db } from "./db.js";
import { daysSince, today } from "./dates.js";
import { findPeople, getPerson, getPersonFull } from "./people.js";
import { getContext, getItem, listItems, contextCard, contextMembers, ITEM_KIND_LABELS } from "./contexts.js";
import { getCommitment, listCommitments } from "./commitments.js";
import { getGift, listGifts } from "./gifts.js";
import { getReminder } from "./reminders.js";
import { exportPeopleVcard } from "./vcard.js";
import { photoFile } from "./photos.js";
import { buildIcs } from "./hoard-commons/ics.js";
import { installMaterials, thing, image, text, facts, table, link, content, data, url, file } from "./hoard-commons/materials.js";

const hash = (...parts) => `r-${crypto.createHash("sha1").update(JSON.stringify(parts)).digest("hex").slice(0, 16)}`;
const dayWords = (day) => (day ? new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");
const uri = (kind, id) => `hoard://people/${kind}/${encodeURIComponent(id)}`;
const ago = (days) => (days === null || days === undefined ? "" : days === 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`);
const owes = (c) => (c.direction === "i_owe" ? `Se lo debes a ${c.person_name || "alguien"}` : `Te lo debe ${c.person_name || "alguien"}`);

// ------------------------------------------------------------------- things --
function people(q) {
  if (!q.wants("person")) return [];
  const found = q.text ? new Set(findPeople(q.text, { limit: 200 }).map((p) => p.id)) : null;
  const rows = q.id ? db().prepare("SELECT * FROM people WHERE id = ?").all(q.id)
    : db().prepare("SELECT * FROM people WHERE archived = 0 ORDER BY updated_at DESC LIMIT ?").all(found ? 5000 : q.limit);
  const inside = (sql) => {
    const map = new Map();
    for (const r of q.id ? db().prepare(`${sql} WHERE person_id = ?`).all(q.id) : db().prepare(sql).all()) map.set(r.person_id, (map.get(r.person_id) || "") + `|${r.a}:${r.b}`);
    return map;
  };
  const handles = inside("SELECT person_id, kind AS a, value AS b FROM aliases");
  const known = inside("SELECT person_id, key AS a, value AS b FROM facts");
  return rows.filter((p) => !found || found.has(p.id)).map((p) => {
    const circles = JSON.parse(p.circles || "[]");
    const last = daysSince(p.last_contact_at);
    return thing("person", p.id, p.name, {
      updated: p.updated_at, created: p.created_at, matched: !!found,
      revision: hash(p.name, p.nickname, circles, p.birthday, p.location, p.how_met, p.summary, p.notes, p.photo, handles.get(p.id), known.get(p.id)),
      summary: [circles.join(", "), p.location, last === null ? "" : `último contacto ${ago(last)}`].filter(Boolean).join(" · "),
      formats: ["contact/vcf", "contact/json", "text/markdown", ...(p.photo ? [photoFile(p.id)?.type].filter(Boolean) : [])],
    });
  });
}

function contexts(q) {
  if (!q.wants("context")) return [];
  const rows = q.id ? db().prepare("SELECT * FROM contexts WHERE id = ?").all(q.id)
    : db().prepare(`SELECT c.* FROM contexts c WHERE c.kind = 'group' OR EXISTS (SELECT 1 FROM context_items i WHERE i.context_id = c.id)
      ORDER BY c.updated_at DESC LIMIT ?`).all(q.limit);
  const members = { get: (id) => db().prepare("SELECT 1 FROM context_members WHERE context_id = ? LIMIT 1").get(id) };
  const items = db().prepare("SELECT id, kind, text, url, budget, due, status FROM context_items WHERE context_id = ? ORDER BY created_at");
  return rows.map((c) => {
    const inside = items.all(c.id);
    const open = inside.filter((i) => i.status === "open");
    const next = open.filter((i) => i.due && i.due >= today()).sort((a, b) => a.due.localeCompare(b.due))[0];
    const name = c.person_id ? getPerson(c.person_id)?.name || c.name : c.name;
    return thing("context", c.id, name, { updated: c.updated_at, created: c.created_at, revision: hash(name, c.notes, inside),
      summary: [`${open.length} ${open.length === 1 ? "cosa apuntada" : "cosas apuntadas"}`, next && `${next.text}, ${dayWords(next.due)}`].filter(Boolean).join(" · "),
      formats: ["text/markdown", ...(open.some((i) => i.due) ? ["deadline/ics"] : []), ...(c.person_id || members.get(c.id) ? ["contact/vcf"] : [])] });
  });
}

function commitments(q) {
  if (!q.wants("commitment")) return [];
  const rows = q.id ? [getCommitment(q.id)].filter(Boolean)
    : db().prepare("SELECT id FROM commitments WHERE status = 'open' OR updated_at > ? ORDER BY updated_at DESC LIMIT ?")
      .all(new Date(Date.now() - 60 * 864e5).toISOString(), q.limit).map((r) => getCommitment(r.id));
  return rows.map((c) => thing("commitment", c.id, c.text, { updated: c.updated_at, created: c.created_at,
    revision: hash(c.text, c.direction, c.person_name, c.due, c.due_text, c.status),
    summary: [owes(c), c.status === "done" ? "cumplido" : c.status === "dropped" ? "descartado" : c.due ? `para el ${dayWords(c.due)}` : c.due_text].filter(Boolean).join(" · "),
    formats: ["task/json", "text/plain", ...(c.due ? ["deadline/json", "deadline/ics"] : [])] }));
}

function gifts(q) {
  if (!q.wants("gift")) return [];
  const rows = q.id ? [getGift(q.id)].filter(Boolean) : listGifts({ status: "all", limit: Math.min(1000, q.limit) });
  return rows.map((g) => thing("gift", g.id, g.idea, { updated: g.updated_at, created: g.created_at, revision: hash(g.idea, g.url, g.budget, g.status),
    summary: [`Para ${g.person_name}`, g.budget !== null && `hasta ${g.budget} €`, g.status === "bought" && "comprado", g.status === "dropped" && "descartado"].filter(Boolean).join(" · "),
    formats: ["product/json", ...(g.url ? ["link/url"] : []), "text/plain"] }));
}

function reminders(q) {
  if (!q.wants("reminder")) return [];
  // appointments that another app keeps here (agenda_milestones) are that app's things
  const rows = q.id ? [getReminder(q.id)].filter(Boolean)
    : db().prepare(`SELECT id FROM reminders WHERE (done = 0 OR due > date('now', '-30 days'))
      AND id NOT IN (SELECT reminder_id FROM agenda_milestones) ORDER BY created_at DESC LIMIT ?`).all(q.limit).map((r) => getReminder(r.id));
  return rows.map((r) => thing("reminder", r.id, r.text, { updated: r.created_at, created: r.created_at, revision: hash(r.text, r.due, r.kind, r.done),
    summary: [dayWords(r.due), r.person_id && getPerson(r.person_id)?.name, r.done && "hecho"].filter(Boolean).join(" · ") }));
}

function contextItems(q) {
  if (!q.wants("context-item")) return [];
  const rows = q.id ? [getItem(q.id)].filter(Boolean) : listItems({ status: "open", limit: Math.min(2000, q.limit) });
  return rows.map((i) => thing("context-item", i.id, i.text, { updated: i.updated_at, created: i.created_at, revision: hash(i.kind, i.text, i.url, i.budget, i.due, i.status),
    summary: [ITEM_KIND_LABELS[i.kind], getContext(i.context_id)?.name, i.due && dayWords(i.due)].filter(Boolean).join(" · "),
    formats: ["text/plain", ...(i.url ? ["link/url"] : []), ...(i.due ? ["deadline/ics"] : [])] }));
}

export const things = (q) => [...people(q), ...contexts(q), ...commitments(q), ...gifts(q), ...reminders(q), ...contextItems(q)];

// ----------------------------------------------------------------- content --
export function personMarkdown(id) {
  const p = getPersonFull(id, { interactionsLimit: 12 });
  if (!p) return null;
  const lines = [`# ${p.name}`, ""];
  const head = [p.nickname && `Apodo: ${p.nickname}`, p.circles.length && `Círculos: ${p.circles.join(", ")}`, p.birthday && `Cumpleaños: ${p.birthday.startsWith("--") ? p.birthday.slice(2) : dayWords(p.birthday)}`,
    p.location && `Vive en: ${p.location}`, p.how_met && `Os conocisteis: ${p.how_met}`, p.last_contact_at && `Último contacto: ${dayWords(p.last_contact_at)}`].filter(Boolean);
  if (head.length) lines.push(...head.map((l) => `- ${l}`), "");
  if (p.summary) lines.push(p.summary, "");
  const block = (title, rows) => { if (rows.length) lines.push(`## ${title}`, "", ...rows.map((r) => `- ${r}`), ""); };
  block("Datos", p.facts.map((f) => `${f.key}: ${f.value}`));
  block("Fechas señaladas", p.dates.map((d) => `${d.label}: ${d.date.replace(/^--/, "")}`));
  block("Pendiente", listCommitments({ person: id }).map((c) => `${c.direction === "i_owe" ? "Le debes" : "Te debe"}: ${c.text}${c.due ? ` (${dayWords(c.due)})` : ""}`));
  block("Últimos contactos", p.interactions.filter((i) => i.summary).map((i) => `${dayWords(i.at)}: ${i.summary}`));
  if (p.notes.trim()) lines.push("## Notas", "", p.notes.trim(), "");
  return `${lines.join("\n").trim()}\n`;
}

export function contextMarkdown(id) {
  const card = contextCard(id);
  if (!card) return null;
  const lines = [`# ${card.context.name}`, ""];
  if (card.members.length) lines.push(`Con ${card.members.map((m) => m.name).join(", ")}.`, "");
  if (card.context.notes) lines.push(card.context.notes, "");
  for (const [kind, items] of Object.entries(card.items)) {
    if (!items.length) continue;
    lines.push(`## ${ITEM_KIND_LABELS[kind]}`, "", ...items.map((i) => `- ${i.text}${i.due ? ` (${dayWords(i.due)})` : ""}${i.budget !== null ? `, hasta ${i.budget} €` : ""}${i.url ? ` <${i.url}>` : ""}`), "");
  }
  return `${lines.join("\n").trim()}\n`;
}

const calendar = (events, name) => buildIcs(events.map((e) => ({ all_day: true, ...e })), { name, prodid: "-//People's Hoard//Calendar Export//ES" });

export function preview(ref) {
  if (ref.kind === "person") {
    const p = getPersonFull(ref.id, { interactionsLimit: 6 });
    if (!p) return null;
    const photo = photoFile(p.id);
    const open = listCommitments({ person: p.id });
    return [
      photo && image(photo.path, p.name),
      facts([[["Círculos", "Circles"], p.circles.join(", ")], [["Vive en", "Lives in"], p.location], [["Cumpleaños", "Birthday"], p.birthday ? (p.birthday.startsWith("--") ? dayWords(`2000${p.birthday.slice(1)}`).replace(/ de 2000$/, "") : dayWords(p.birthday)) : ""],
        [["Último contacto", "Last contact"], ago(p.days_since_contact)], ...p.aliases.filter((a) => ["email", "phone"].includes(a.kind)).slice(0, 3).map((a) => [a.kind === "email" ? ["Correo", "E-mail"] : ["Teléfono", "Phone"], a.value]),
        ...p.facts.slice(0, 5).map((f) => [f.key, f.value])]),
      open.length ? table(["Quién", "Qué", "Para cuándo"], open.map((c) => [c.direction === "i_owe" ? "Le debes" : "Te debe", c.text, c.due || c.due_text || ""])) : null,
      (p.summary || p.interactions.length) ? text([p.summary, ...p.interactions.filter((i) => i.summary).map((i) => `- ${dayWords(i.at)}: ${i.summary}`)].filter(Boolean).join("\n\n"), { format: "markdown" }) : null,
    ].filter((b) => b && (b.as !== "facts" || b.items.length));
  }
  if (ref.kind === "context") { const md = contextMarkdown(ref.id); return md && [text(md, { format: "markdown" })]; }
  if (ref.kind === "commitment") {
    const c = getCommitment(ref.id);
    return c && [facts([[["Quién", "Who"], owes(c)], [["Para cuándo", "Due"], c.due ? dayWords(c.due) : c.due_text], [["Estado", "Status"], c.status === "done" ? "Cumplido" : c.status === "dropped" ? "Descartado" : c.overdue ? "Vencido" : "Pendiente"]]),
      text([c.text, c.source.quote && `«${c.source.quote}»`].filter(Boolean).join("\n\n"))];
  }
  if (ref.kind === "gift") {
    const g = getGift(ref.id);
    return g && [g.url && link(g.url, g.idea), facts([[["Idea", "Idea"], g.idea], [["Para", "For"], g.person_name], [["Hasta", "Up to"], g.budget === null ? "" : `${g.budget} €`]])].filter(Boolean);
  }
  if (ref.kind === "context-item") {
    const i = getItem(ref.id);
    return i && [i.url && link(i.url, i.text), text(i.text), facts([[["Qué es", "Kind"], ITEM_KIND_LABELS[i.kind]], [["En", "In"], getContext(i.context_id)?.name], [["Día", "Day"], dayWords(i.due)], [["Hasta", "Up to"], i.budget === null ? "" : `${i.budget} €`]])].filter(Boolean);
  }
  const r = ref.kind === "reminder" ? getReminder(ref.id) : null;
  return r && [facts([[["Día", "Day"], dayWords(r.due)], [["Con", "With"], r.person_id ? getPerson(r.person_id)?.name : ""], [["Estado", "Status"], r.done ? "Hecho" : "Pendiente"]]), text(r.text)];
}

export function material(ref, type) {
  if (ref.kind === "person") {
    const p = getPersonFull(ref.id);
    if (!p) return null;
    if (type === "contact/vcf") return content(exportPeopleVcard({ person_ids: [p.id] }).text);
    if (type === "text/markdown") return content(personMarkdown(p.id));
    if (type === "contact/json") {
      const of = (kind) => p.aliases.filter((a) => a.kind === kind).map((a) => a.value);
      return data({ uri: uri("person", p.id), name: p.name, nickname: p.nickname, emails: of("email"), phones: of("phone"), whatsapp: of("whatsapp"), birthday: p.birthday, location: p.location,
        circles: p.circles, summary: p.summary, notes: p.notes, facts: Object.fromEntries(p.facts.map((f) => [f.key, f.value])), dates: p.dates.map((d) => ({ label: d.label, date: d.date, yearly: d.yearly })) });
    }
    const photo = photoFile(p.id);
    return photo && photo.type === type ? file(photo.path, type) : null;
  }
  if (ref.kind === "context") {
    const card = contextCard(ref.id);
    if (!card) return null;
    if (type === "text/markdown") return content(contextMarkdown(ref.id));
    if (type === "contact/vcf") {
      const ids = card.context.person_id ? [card.context.person_id] : contextMembers(ref.id).map((m) => m.id);
      return ids.length ? content(exportPeopleVcard({ person_ids: ids }).text) : null;
    }
    const dated = Object.values(card.items).flat().filter((i) => i.due);
    return dated.length ? content(calendar(dated.map((i) => ({ uid: `context-${i.id}@peoples-hoard.local`, start: i.due, summary: i.text })), card.context.name)) : null;
  }
  if (ref.kind === "commitment") {
    const c = getCommitment(ref.id);
    if (!c) return null;
    const title = `${c.text}${c.person_name ? ` (${c.person_name})` : ""}`;
    if (type === "text/plain") return content(`${owes(c)}: ${c.text}${c.due ? `, para el ${dayWords(c.due)}` : ""}`);
    if (type.startsWith("deadline/") && !c.due) return null;
    if (type === "deadline/ics") return content(calendar([{ uid: `commitment-${c.id}@peoples-hoard.local`, start: c.due, summary: title }], c.text));
    return data({ uri: uri("commitment", c.id), title: c.text, due: c.due, due_text: c.due_text, status: c.status, direction: c.direction, person: c.person_name,
      person_uri: c.person_id ? uri("person", c.person_id) : null, quote: c.source.quote });
  }
  if (ref.kind === "gift") {
    const g = getGift(ref.id);
    if (!g) return null;
    if (type === "link/url") return g.url ? url(g.url) : null;
    if (type === "text/plain") return content(g.idea);
    return data({ uri: uri("gift", g.id), title: g.idea, name: g.idea, url: g.url, price_max: g.budget, currency: "EUR", person: g.person_name, status: g.status });
  }
  if (ref.kind === "context-item") {
    const i = getItem(ref.id);
    if (!i) return null;
    if (type === "text/plain") return content(i.text);
    if (type === "link/url") return i.url ? url(i.url) : null;
    return i.due ? content(calendar([{ uid: `context-${i.id}@peoples-hoard.local`, start: i.due, summary: i.text }], i.text)) : null;
  }
  const r = ref.kind === "reminder" ? getReminder(ref.id) : null;
  if (!r) return null;
  if (type === "text/plain") return content(r.text);
  if (type === "deadline/ics") return content(calendar([{ uid: `reminder-${r.id}@peoples-hoard.local`, start: r.due, summary: r.text }], r.text));
  const who = r.person_id ? getPerson(r.person_id) : null;
  return data({ uri: uri("reminder", r.id), title: r.text, date: r.due, due: r.due, done: r.done, person: who?.name || "", person_uri: who ? uri("person", who.id) : null });
}

export const installPeopleMaterials = (app) => installMaterials(app, { app: "people", things, preview, material });
