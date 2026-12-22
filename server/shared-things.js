// What you and a person have between you: the things of any app kept beside them (a contract, a photo, the plans of a flat),
// what the hub finds under their name, and the delivery of a commitment with the thing it was about.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { db, dataDir, now, uid } from "./db.js";
import { getPerson } from "./people.js";
import { getCommitment, updateCommitment } from "./commitments.js";
import { hubRequest } from "./hub-api.js";
import { mailSend } from "./hoard-commons/fam-services.js";

const fail = (message, extra = {}) => { throw Object.assign(new Error(message), { status: 400, ...extra }); };
const URI = /^hoard:\/\/([a-z0-9][a-z0-9_-]*)\/([^/?#\s]+)\/([^?#\s]+)/i;
const uriField = z.string().trim().max(2048).regex(URI, "Hace falta la dirección hoard:// de una cosa.");
const appOf = (uri) => URI.exec(uri)[1];

// ------------------------------------------------------ kept beside a person --
export const thingInput = z.object({ uri: uriField, title: z.string().trim().max(300).default(""), type: z.string().trim().max(60).default(""), note: z.string().trim().max(500).default("") });

const one = (uri, timeoutMs = 2500) => hubRequest(`/api/things/one?uri=${encodeURIComponent(uri)}`, { timeoutMs }).then(({ status, data }) => (status === 200 ? data?.thing ?? data : null));

export async function keepThing(personId, input) {
  if (!getPerson(personId)) fail("La persona no existe.", { status: 404 });
  const data = thingInput.parse(input);
  if (data.uri === `hoard://people/person/${personId}`) fail("No se puede guardar una persona junto a sí misma.");
  const known = data.title && data.type ? null : await one(data.uri);
  const row = { title: data.title || known?.title || decodeURIComponent(URI.exec(data.uri)[3]), type: data.type || known?.type || "" };
  const had = db().prepare("SELECT id FROM person_things WHERE person_id = ? AND uri = ?").get(personId, data.uri);
  if (had) db().prepare("UPDATE person_things SET title = ?, type = ?, note = CASE WHEN ? = '' THEN note ELSE ? END WHERE id = ?").run(row.title, row.type, data.note, data.note, had.id);
  const id = had?.id || uid();
  if (!had) db().prepare("INSERT INTO person_things (id, person_id, uri, title, type, note, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, personId, data.uri, row.title, row.type, data.note, now());
  return { created: !had, thing: present(db().prepare("SELECT * FROM person_things WHERE id = ?").get(id)) };
}

const present = (r) => r && { id: r.id, person_id: r.person_id, uri: r.uri, app: appOf(r.uri), title: r.title, type: r.type, note: r.note, added_at: r.added_at };
export const keptThings = (personId) => db().prepare("SELECT * FROM person_things WHERE person_id = ? ORDER BY added_at DESC").all(personId).map(present);
export const forgetThing = (id) => db().prepare("DELETE FROM person_things WHERE id = ?").run(id).changes > 0;
export function noteThing(id, note) {
  db().prepare("UPDATE person_things SET note = ? WHERE id = ?").run(z.string().trim().max(500).parse(note), id);
  return present(db().prepare("SELECT * FROM person_things WHERE id = ?").get(id));
}

/** What is kept beside each person and the deliveries of their commitments, for the backup; and back, under the ids the people and
 *  the commitments have now. */
export const exportShared = () => ({ person_things: db().prepare("SELECT * FROM person_things ORDER BY added_at").all(), commitment_deliveries: db().prepare("SELECT * FROM commitment_deliveries ORDER BY created_at").all() });
export function importShared(data, people, commitments) {
  let things = 0, deliveries = 0;
  for (const t of data.person_things || []) {
    const personId = people.get(t.person_id), row = thingInput.safeParse(t);
    if (personId && row.success) things += Number(db().prepare("INSERT OR IGNORE INTO person_things (id, person_id, uri, title, type, note, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(uid(), personId, row.data.uri, row.data.title, row.data.type, row.data.note, String(t.added_at || now())).changes);
  }
  for (const d of data.commitment_deliveries || []) {
    const commitmentId = commitments.get(d.commitment_id);
    if (!commitmentId || !["draft", "sent", "handed"].includes(d.state)) continue;
    db().prepare("INSERT INTO commitment_deliveries (id, commitment_id, uri, title, type, file, to_address, subject, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(uid(), commitmentId, ...["uri", "title", "type", "file", "to_address", "subject"].map((k) => String(d[k] ?? "")), d.state, String(d.created_at || now()));
    deliveries++;
  }
  return { things, deliveries };
}

/**
 * Kept things with what the hub knows of them now (summary, date), and those of other apps where the full name or an e-mail of
 * the person appears. hub: "ok" or "down"; without it, only what is kept here.
 */
export async function thingsWith(personId, { limit = 40 } = {}) {
  const person = getPerson(personId);
  if (!person) return null;
  const kept = keptThings(personId);
  const mails = db().prepare("SELECT value FROM aliases WHERE person_id = ? AND kind = 'email'").all(personId).map((r) => r.value).slice(0, 3);
  // one word is not enough to say it is this person and not another
  const asked = [person.name.trim().split(/\s+/).length > 1 ? person.name : "", ...mails].filter(Boolean);
  const [live, ...answers] = await Promise.all([Promise.all(kept.map((k) => one(k.uri))),
    ...asked.map((q) => hubRequest(`/api/things?q=${encodeURIComponent(q)}&limit=${limit}`, { timeoutMs: 4000 }))]);
  kept.forEach((k, i) => { if (live[i]) Object.assign(k, { title: live[i].title || k.title, type: live[i].type || k.type, summary: live[i].summary || "", updated: live[i].updated || null, app_name: live[i].app_name || "" }); });
  const mine = new Set(kept.map((k) => k.uri));
  const found = new Map();
  for (const { status, data } of answers) for (const t of status === 200 ? data?.things || [] : []) {
    if (t.app === "people" || mine.has(t.uri)) continue;
    found.set(t.uri, { uri: t.uri, app: t.app, app_name: t.app_name || t.app, title: t.title, type: t.type, summary: t.summary || "", updated: t.updated || null });
  }
  return { person: { id: person.id, name: person.name }, kept, found: [...found.values()].sort((a, b) => String(b.updated).localeCompare(String(a.updated))).slice(0, limit),
    hub: !answers.length || answers.some((a) => a.status === 200) ? "ok" : "down" };
}

/** Search the things of every app, for the picker. */
export async function searchThings(q, { limit = 30 } = {}) {
  const { status, data } = await hubRequest(`/api/things?q=${encodeURIComponent(q || "")}&limit=200`, { timeoutMs: 5000 });
  return { hub: status === 200 ? "ok" : "down", things: (status === 200 ? data?.things || [] : []).filter((t) => t.app !== "people").slice(0, limit)
    .map((t) => ({ uri: t.uri, app: t.app, app_name: t.app_name || t.app, title: t.title, type: t.type, summary: t.summary || "", updated: t.updated || null })) };
}

// ------------------------------------------------------- fulfil a commitment --
export const deliverInput = z.object({
  id: z.string().min(1).describe("Commitment id"),
  uri: uriField.optional().describe("hoard:// address of the thing to hand over; without it, a plain message"),
  format: z.string().trim().max(40).optional().describe('How they want it: "document/pdf", "image/png", "mesh/stl"… Converted when the app does not export it itself'),
  to: z.string().trim().max(200).optional().describe("E-mail; by default the first one of the person"),
  subject: z.string().trim().max(300).optional(),
  message: z.string().trim().max(10000).optional(),
  mode: z.enum(["draft", "send"]).default("draft").describe("draft leaves it in the mail account's drafts; send only when the user has said to send it"),
  done: z.boolean().default(false).describe("Also mark the commitment as fulfilled"),
});

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** The thing as something that can be attached or written: { path } | { url } plus title and type. */
async function exported(uri, format, { waitMs = 120000 } = {}) {
  const ask = (type) => hubRequest(`/api/things/material?uri=${encodeURIComponent(uri)}${type ? `&type=${encodeURIComponent(type)}` : ""}`, { timeoutMs: 60000 });
  let { status, data } = await ask(format);
  if (status === null) fail("El Hub no contesta y es quien sabe sacar cosas de las demás apps.", { code: "hub_down", status: 503 });
  if (status === 406 && format) {
    const started = await hubRequest("/api/materials/convert", { method: "POST", body: { uri, to: format }, timeoutMs: 20000 });
    let job = started.data;
    if (started.status !== 200 || !job?.id) fail(`No hay forma de sacarlo como ${format.split("/").pop().toUpperCase()}.`, { code: "no_route", formats: data?.formats || [] });
    for (const until = Date.now() + waitMs; job.state === "running" && Date.now() < until;) {
      await wait(1000);
      job = (await hubRequest(`/api/materials/convert?id=${encodeURIComponent(job.id)}`)).data || job;
    }
    if (job.state !== "done") fail(job.state === "running" ? "La conversión sigue en marcha; vuelve a intentarlo cuando acabe." : `La conversión no ha salido: ${job.error || job.state}.`, { code: "convert_failed", conversion: job.id });
    const made = job.result || {};
    if (made.path || made.url || made.text) data = { ...made, name: made.name || (made.path ? path.basename(made.path) : "") };
    else ({ status, data } = await hubRequest(`/api/things/material?uri=${encodeURIComponent(made.uri || "")}&type=${encodeURIComponent(format)}`, { timeoutMs: 60000 }));
  } else if (status !== 200 || !data?.ok) fail(status === 404 ? "Esa cosa ya no está en su app." : `No se ha podido sacar de su app${data?.error ? `: ${data.error}` : "."}`, { code: data?.reason || "export_failed" });
  if (!data) fail("No se ha podido sacar de su app.", { code: "export_failed" });
  if (data.path || data.url) return { path: data.path || null, url: data.path ? null : data.url, title: data.title || "", name: data.name || "", type: data.type || format || "" };
  const text = data.text ?? (data.json !== undefined ? JSON.stringify(data.json, null, 2) : "");
  if (!text) fail("Su app no ha dado ningún contenido.", { code: "export_failed" });
  const folder = path.join(dataDir(), "deliveries");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, (data.name || "documento.txt").replace(/[<>:|?*/\\"\u0000-\u001f]+/g, " ").trim());
  fs.writeFileSync(file, text, "utf8");
  return { path: file, url: null, title: data.title || "", name: path.basename(file), type: data.type || "" };
}

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
/** The words of the message when nobody wrote them. */
export function defaultMessage(commitment, thing = null) {
  const hello = firstName(commitment.person_name) ? `Hola, ${firstName(commitment.person_name)}:` : "Hola:";
  if (commitment.direction === "owed_to_me") return { subject: commitment.text, message: `${hello}\n\n¿Cómo vas con esto? «${commitment.text}»\n\nGracias.` };
  const link = thing?.url ? `\n\n${thing.url}` : "";
  return { subject: thing?.title || commitment.text, message: `${hello}\n\n${thing ? `Aquí tienes ${thing.title ? `«${thing.title}»` : "lo que te dije"}.` : `Sobre lo que quedamos: ${commitment.text}.`}${link}\n\nUn abrazo` };
}

/** Hand over what was promised (or ask for what is owed) by mail, with the thing attached. */
export async function deliverCommitment(input, { send = mailSend } = {}) {
  const data = deliverInput.parse(input);
  const commitment = getCommitment(data.id);
  if (!commitment) fail("Ese compromiso no existe.", { status: 404 });
  const to = data.to || (commitment.person_id ? db().prepare("SELECT value FROM aliases WHERE person_id = ? AND kind = 'email' ORDER BY created_at LIMIT 1").get(commitment.person_id)?.value : "");
  if (!to) fail(`Falta el correo de ${commitment.person_name || "la persona"}.`, { code: "no_address" });
  const thing = data.uri ? await exported(data.uri, data.format) : null;
  const words = defaultMessage(commitment, thing);
  const subject = data.subject || words.subject, message = data.message || words.message;
  const mail = await send([to], subject, message, { mode: data.mode, attachments: thing?.path ? [thing.path] : [] });
  if (!mail.ok) return { ok: false, status: mail.kind || "mail_error", detail: mail.error || mail.detail || "", to, subject, message, file: thing?.path || null };
  const id = uid();
  const state = data.mode === "send" ? "sent" : "draft";
  db().prepare("INSERT INTO commitment_deliveries (id, commitment_id, uri, title, type, file, to_address, subject, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, commitment.id, data.uri || "", thing?.title || "", thing?.type || "", thing?.name || "", to, subject, state, now());
  if (data.uri && commitment.person_id) await keepThing(commitment.person_id, { uri: data.uri, title: thing.title, type: "" }).catch(() => {});
  const after = data.done ? updateCommitment(commitment.id, { status: "done" }) : getCommitment(commitment.id);
  return { ok: true, status: state, to, subject, message, file: thing?.path || null, commitment: after, delivery: deliveriesOf(commitment.id)[0] };
}

export const deliveriesOf = (commitmentId) => db().prepare("SELECT * FROM commitment_deliveries WHERE commitment_id = ? ORDER BY created_at DESC, rowid DESC").all(commitmentId);

/** Fulfilled with something in hand and no mail: the thing stays noted on the commitment and beside the person. */
export async function settleWith(commitmentId, input) {
  const commitment = getCommitment(commitmentId);
  if (!commitment) return null;
  const data = thingInput.parse(input);
  const kept = commitment.person_id ? (await keepThing(commitment.person_id, data)).thing : { title: data.title, type: data.type };
  db().prepare("INSERT INTO commitment_deliveries (id, commitment_id, uri, title, type, file, to_address, subject, state, created_at) VALUES (?, ?, ?, ?, ?, '', '', '', 'handed', ?)")
    .run(uid(), commitment.id, data.uri, kept.title, kept.type, now());
  return { commitment: updateCommitment(commitment.id, { status: "done" }), delivery: deliveriesOf(commitment.id)[0] };
}

