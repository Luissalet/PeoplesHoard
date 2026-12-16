import { z } from "zod";
import { db, transaction, uid } from "./db.js";
import { addDays, daysBetween, localDate } from "./dates.js";
import { createReminder, updateReminder } from "./reminders.js";
import { call } from "./hoard-link.js";

const ref = z.object({ uri: z.string(), locator: z.string().optional(), revision: z.string() });
export const milestoneState = z.enum(["planned", "done", "cancelled"]);
export const milestoneTime = z.string().refine((value) => Number.isFinite(Date.parse(value)));
// person: the other person of a commitment (by name); the appointment is tied to that contact when exactly one has that name.
const payload = z.object({ key: z.string(), caption: z.string(), start: milestoneTime, end: milestoneTime.optional(),
  owner: ref.optional(), state: milestoneState, person: z.string().max(200).optional(),
  direction: z.enum(["i_owe", "owed_to_me"]).optional(), quote: z.string().max(1000).optional() });

/** The contact a commitment names: only an exact name or nickname that one person has, never a guess. */
function personNamed(name) {
  const text = String(name || "").trim();
  if (!text) return null;
  const rows = db().prepare("SELECT id FROM people WHERE name = ? COLLATE NOCASE OR nickname = ? COLLATE NOCASE").all(text, text);
  return rows.length === 1 ? rows[0].id : null;
}
export const milestoneRequest = z.object({
  v: z.literal(1), request_id: z.string(), flow_id: z.string(), origin: ref,
  scope: z.object({ sphere: z.string(), project: z.string().optional(), world: z.string().optional() }),
  project: ref, payload,
});

const select = `SELECT m.*, r.text AS caption, (
  SELECT COALESCE(o.response, '{"status":"pending"}') FROM agenda_change_outbox o
  WHERE o.reminder_id = m.reminder_id
  ORDER BY CASE WHEN json_extract(o.response, '$.status') = 'done' THEN 1 ELSE 0 END,
    CASE WHEN json_extract(o.response, '$.status') = 'done' THEN -o.rowid ELSE o.rowid END LIMIT 1
) AS delivery FROM agenda_milestones m JOIN reminders r ON r.id = m.reminder_id`;
const present = (row) => row ? { id: row.reminder_id, revision: String(row.revision), caption: row.caption,
  ...JSON.parse(row.record), delivery: row.delivery ? JSON.parse(row.delivery) : null } : null;
export const milestonePath = (id) => `/#/agenda?marcar=${encodeURIComponent(`reminder-${id}`)}`;

export function listMilestones() {
  return db().prepare(select).all().map(present).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export function getMilestone(id) {
  return present(db().prepare(`${select} WHERE m.reminder_id = ?`).get(id));
}

export function deliveryGet(requestId) {
  const found = db().prepare("SELECT response FROM agenda_deliveries WHERE request_id = ?").get(requestId);
  return found ? JSON.parse(found.response) : { status: "missing", request_id: requestId };
}

export function recordMilestoneChange(item, next, patch) {
  const { id, revision, caption, delivery, ...record } = item;
  const offset = daysBetween(localDate(item.start), next.due);
  const shift = (value) => value && offset ? addDays(value.slice(0, 10), offset) + value.slice(10) : value;
  const start = patch.milestone_start ?? shift(item.start);
  let end = shift(item.end);
  if (patch.milestone_end !== undefined) end = patch.milestone_end ?? undefined;
  else if (patch.milestone_start && item.end) end = new Date(Date.parse(item.end) + Date.parse(start) - Date.parse(item.start)).toISOString();
  const state = patch.milestone_state ?? (patch.done === undefined ? item.state : patch.done ? "done" : "planned");
  if (state === item.state && Date.parse(start) === Date.parse(item.start) && (end ? Date.parse(end) : null) === (item.end ? Date.parse(item.end) : null)) return;
  const updated = Number(revision) + 1;
  const request = {
    v: 1, request_id: uid(), flow_id: item.flow_id,
    origin: { uri: `hoard://people/reminder/${id}`, revision: String(updated) },
    scope: item.scope, project: item.project,
    payload: { key: item.key, start, end, state, original: item.origin },
  };
  db().prepare("UPDATE agenda_milestones SET record = ?, revision = ? WHERE reminder_id = ?")
    .run(JSON.stringify({ ...record, start, end, state }), updated, id);
  db().prepare("INSERT INTO agenda_change_outbox (request_id, reminder_id, request) VALUES (?, ?, ?)")
    .run(request.request_id, id, JSON.stringify(request));
}

const sending = new Map();
export function sendMilestoneChanges(id) {
  if (sending.has(id)) return sending.get(id);
  const work = (async () => {
    const pending = db().prepare(`SELECT request_id, request, response FROM agenda_change_outbox WHERE reminder_id = ?
      AND (response IS NULL OR json_extract(response, '$.status') <> 'done') ORDER BY rowid LIMIT 1`);
    for (let entry = pending.get(id); entry; entry = pending.get(id)) {
      const request = JSON.parse(entry.request);
      const app = /^hoard:\/\/([^/]+)/.exec(request.payload.original.uri)?.[1];
      const previous = entry.response && JSON.parse(entry.response);
      const checking = previous?.status === "pending" && previous.job_id;
      let response = !app ? null : checking
        ? await call(app, "family_delivery_get", { request_id: request.request_id }, { timeoutMs: 10000 })
        : await call(app, "agenda_apply_change", request, { timeoutMs: 10000 });
      if (app && checking && response?.ok && response.result?.status === "missing") {
        response = await call(app, "agenda_apply_change", request, { timeoutMs: 10000 });
      }
      const result = response?.ok && ["done", "pending", "failed"].includes(response.result?.status)
        ? response.result : checking ? previous
          : { status: "failed", request_id: entry.request_id, code: "origin_unavailable", retryable: true };
      db().prepare("UPDATE agenda_change_outbox SET response = ? WHERE request_id = ?").run(JSON.stringify(result), entry.request_id);
      if (result.status !== "done") break;
    }
    return getMilestone(id);
  })().finally(() => sending.delete(id));
  sending.set(id, work);
  return work;
}

export async function resumeMilestoneChanges() {
  const pending = db().prepare(`SELECT reminder_id FROM agenda_change_outbox WHERE rowid IN (
    SELECT MIN(rowid) FROM agenda_change_outbox
    WHERE response IS NULL OR json_extract(response, '$.status') <> 'done' GROUP BY reminder_id
  ) AND COALESCE(json_extract(response, '$.retryable'), 1) <> 0`).all();
  await Promise.all(pending.map(({ reminder_id }) => sendMilestoneChanges(reminder_id)));
}

export function putMilestone(request) {
  const { request_id, flow_id, origin, scope, project, payload: item } = request;
  const serialized = JSON.stringify(request);
  return transaction(() => {
    const saved = db().prepare("SELECT request, response FROM agenda_deliveries WHERE request_id = ?").get(request_id);
    if (saved && saved.request !== serialized) return { status: "failed", request_id, code: "request_mismatch", retryable: false };
    if (saved) {
      const receipt = JSON.parse(saved.response);
      if (getMilestone(receipt.result?.uri?.split("/").at(-1))) return receipt;
      // The appointment was deleted here and the origin sends it again: the receipt names one that is gone.
      db().prepare("DELETE FROM agenda_deliveries WHERE request_id = ?").run(request_id);
    }

    const previous = db().prepare(`${select} WHERE m.origin_uri = ? AND m.milestone_key = ?`).get(origin.uri, item.key);
    const changes = { text: item.caption, due: localDate(item.start), done: item.state !== "planned" };
    const personId = personNamed(item.person);
    const reminder = previous ? updateReminder(previous.reminder_id, changes, { fromOrigin: true })
      : createReminder({ ...changes, person_id: personId });
    if (previous) {
      // The origin corrected who it is with: the appointment changes contact. Otherwise a contact chosen here stays.
      const sameName = (JSON.parse(previous.record).person || "").trim().toLowerCase() === (item.person || "").trim().toLowerCase();
      db().prepare(`UPDATE reminders SET person_id = ? WHERE id = ?${sameName ? " AND person_id IS NULL" : ""}`).run(personId, reminder.id);
    }
    if (!previous && changes.done) updateReminder(reminder.id, { done: true });
    const revision = (previous?.revision || 0) + 1;
    const { caption, ...details } = item;
    const record = JSON.stringify({ ...details, origin, scope, project, flow_id });
    db().prepare(`INSERT INTO agenda_milestones (reminder_id, origin_uri, milestone_key, revision, record)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(reminder_id) DO UPDATE SET revision = excluded.revision, record = excluded.record`)
      .run(reminder.id, origin.uri, item.key, revision, record);

    const result = { uri: `hoard://people/reminder/${reminder.id}`, locator: `reminder-${reminder.id}`, revision: String(revision) };
    const response = { status: "done", request_id, result, outputs: [result], details: { key: item.key, original: origin, url: milestonePath(reminder.id) } };
    db().prepare("INSERT INTO agenda_deliveries VALUES (?, ?, ?)").run(request_id, serialized, JSON.stringify(response));
    return response;
  });
}
