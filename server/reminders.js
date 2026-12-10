// Reminders, optionally tied to a person. `kind` is a hint for the UI/agent
// (birthday/followup/custom); nothing here auto-creates birthday reminders —
// those are computed live in upcoming.js from the birthday field.
import { z } from "zod";
import { db, uid, now, transaction } from "./db.js";
import { getMilestone, recordMilestoneChange, sendMilestoneChanges } from "./milestones.js";
import { addDays, daysBetween, localDate, today } from "./dates.js";

export const reminderPeriods = { weekly: 7, fortnightly: 14 };
export const REMINDER_KINDS = ["birthday", "followup", "custom", ...Object.keys(reminderPeriods)];
const dueField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.");
const timeField = z.string().refine((value) => Number.isFinite(Date.parse(value)));

export const reminderInput = z.object({
  person_id: z.string().nullable().default(null),
  due: dueField,
  text: z.string().trim().min(1).max(2000),
  kind: z.enum(REMINDER_KINDS).default("custom"),
});
export const reminderPatch = z.object({
  due: dueField.optional(),
  text: z.string().trim().min(1).max(2000).optional(),
  kind: z.enum(REMINDER_KINDS).optional(),
  done: z.boolean().optional(),
  expected_due: dueField.optional(),
  milestone_state: z.enum(["planned", "done", "cancelled"]).optional(),
  milestone_start: timeField.optional(),
  milestone_end: timeField.nullable().optional(),
  retry_milestone: z.boolean().optional(),
});

function row(r) {
  if (!r) return null;
  const { origin, ...fields } = r;
  return { ...fields, done: !!r.done, ...(origin && { origin: JSON.parse(origin) }) };
}

export function listReminders({ person_id, done, due_before, due_after } = {}) {
  const clauses = [];
  const params = [];
  if (person_id !== undefined) {
    clauses.push("person_id = ?");
    params.push(person_id);
  }
  if (done !== undefined) {
    clauses.push("done = ?");
    params.push(done ? 1 : 0);
  }
  if (due_before) {
    clauses.push("due <= ?");
    params.push(due_before);
  }
  if (due_after) {
    clauses.push("due >= ?");
    params.push(due_after);
  }
  const sql = `SELECT * FROM reminders${clauses.length ? ` WHERE ${clauses.join(" AND ")}` : ""} ORDER BY due`;
  return db().prepare(sql).all(...params).map(row);
}

export function getReminder(id) {
  return row(db().prepare("SELECT * FROM reminders WHERE id = ?").get(id));
}

export function createReminder(input) {
  const milestone = input.milestone_id ? getMilestone(input.milestone_id) : null;
  if (input.milestone_id && !milestone) throw Object.assign(new Error("No existe esa cita."), { status: 404 });
  const data = reminderInput.parse(milestone ? {
    ...input, text: input.text ?? milestone.caption,
    due: input.due ?? [today(), addDays(localDate(milestone.start), -1)].sort().at(-1),
  } : input);
  const source = milestone?.delivery?.status === "done" ? milestone.delivery.result : undefined;
  const origin = milestone ? { ...milestone.origin, ...source } : null;
  if (data.person_id && !db().prepare("SELECT 1 FROM people WHERE id = ?").get(data.person_id))
    throw Object.assign(new Error("La persona no existe."), { status: 400 });
  const id = uid();
  db()
    .prepare("INSERT INTO reminders (id, person_id, due, text, done, kind, created_at, origin) VALUES (?, ?, ?, ?, 0, ?, ?, ?)")
    .run(id, data.person_id, data.due, data.text, data.kind, now(), origin ? JSON.stringify(origin) : null);
  return getReminder(id);
}

export function updateReminder(id, patch, { fromOrigin = false, waitForDelivery = false } = {}) {
  const current = getReminder(id);
  if (!current) return null;
  const data = reminderPatch.parse(patch);
  const milestone = fromOrigin ? null : getMilestone(id);
  const next = { ...current, ...data };
  if (milestone && data.milestone_state) next.done = data.milestone_state !== "planned";
  if (milestone && data.milestone_start) next.due = localDate(data.milestone_start);
  const period = reminderPeriods[next.kind];
  if (!milestone && data.done && period) {
    const asOf = today();
    if (data.expected_due ? data.expected_due !== current.due : current.due > asOf) return current;
    const elapsed = Math.max(0, daysBetween(next.due, asOf));
    next.due = addDays(next.due, (Math.floor(elapsed / period) + 1) * period);
    next.done = false;
  }
  transaction(() => {
    db().prepare("UPDATE reminders SET due = ?, text = ?, kind = ?, done = ? WHERE id = ?")
      .run(next.due, next.text, next.kind, next.done ? 1 : 0, id);
    if (milestone) recordMilestoneChange(milestone, next, data);
  });
  const reminder = getReminder(id);
  if (!milestone) return reminder;
  const transfer = sendMilestoneChanges(id);
  if (waitForDelivery) return transfer.then((updated) => ({ ...reminder, milestone: updated }));
  transfer.catch(() => {});
  return { ...reminder, milestone: getMilestone(id) };
}

export function completeReminder(id, due) {
  return updateReminder(id, { done: true, expected_due: due });
}

export function deleteReminder(id) {
  return db().prepare("DELETE FROM reminders WHERE id = ?").run(id).changes > 0;
}
