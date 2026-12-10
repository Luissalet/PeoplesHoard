import { z } from "zod";
import { db, transaction } from "./db.js";
import { localDate } from "./dates.js";
import { createReminder, updateReminder } from "./reminders.js";

const ref = z.object({ uri: z.string(), locator: z.string().optional(), revision: z.string() });
export const milestoneState = z.enum(["planned", "done", "cancelled"]);
export const milestoneTime = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const payload = z.object({ key: z.string(), caption: z.string(), start: milestoneTime, end: milestoneTime.optional(),
  owner: ref.optional(), state: milestoneState });
export const milestoneRequest = z.object({
  v: z.literal(1), request_id: z.string(), flow_id: z.string(), origin: ref,
  scope: z.object({ sphere: z.string(), project: z.string().optional(), world: z.string().optional() }),
  project: ref, payload,
});

const select = `SELECT m.*, r.text AS caption FROM agenda_milestones m JOIN reminders r ON r.id = m.reminder_id`;
const present = (row) => row ? { id: row.reminder_id, revision: String(row.revision), caption: row.caption, ...JSON.parse(row.record) } : null;
const reminderUrl = (id) => `/#/agenda?marcar=${encodeURIComponent(`reminder-${id}`)}`;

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

export function putMilestone(request) {
  const { request_id, flow_id, origin, scope, project, payload: item } = request;
  const serialized = JSON.stringify(request);
  return transaction(() => {
    const saved = db().prepare("SELECT request, response FROM agenda_deliveries WHERE request_id = ?").get(request_id);
    if (saved) return saved.request === serialized ? JSON.parse(saved.response)
      : { status: "failed", request_id, code: "request_mismatch", retryable: false };

    const previous = db().prepare(`${select} WHERE m.origin_uri = ? AND m.milestone_key = ?`).get(origin.uri, item.key);
    const changes = { text: item.caption, due: localDate(item.start), done: item.state !== "planned" };
    const reminder = previous ? updateReminder(previous.reminder_id, changes) : createReminder(changes);
    if (!previous && changes.done) updateReminder(reminder.id, { done: true });
    const revision = (previous?.revision || 0) + 1;
    const { caption, ...details } = item;
    const record = JSON.stringify({ ...details, origin, scope, project, flow_id });
    db().prepare(`INSERT INTO agenda_milestones (reminder_id, origin_uri, milestone_key, revision, record)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(reminder_id) DO UPDATE SET revision = excluded.revision, record = excluded.record`)
      .run(reminder.id, origin.uri, item.key, revision, record);

    const result = { uri: `hoard://people/reminder/${reminder.id}`, locator: `reminder-${reminder.id}`, revision: String(revision) };
    const response = { status: "done", request_id, result, outputs: [result], details: { key: item.key, original: origin, url: reminderUrl(reminder.id) } };
    db().prepare("INSERT INTO agenda_deliveries VALUES (?, ?, ?)").run(request_id, serialized, JSON.stringify(response));
    return response;
  });
}
