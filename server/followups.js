import { getSetting, now, setSetting } from "./db.js";

const KEY = "followup_schedule";

export function followupSchedule() {
  return getSetting(KEY, {});
}

export function deferredFollowup(person, schedule) {
  const entry = schedule[person.id];
  if (!entry || Date.parse(person.last_contact_at) > Date.parse(entry.scheduled_at)) return null;
  return entry.on;
}

export function deferFollowup(personId, on) {
  const schedule = followupSchedule();
  if (on === null) {
    if (!schedule[personId]) return;
    delete schedule[personId];
  } else schedule[personId] = { on, scheduled_at: now() };
  setSetting(KEY, schedule);
}

export function clearFollowupAfterContact(personId, at) {
  const schedule = followupSchedule();
  const entry = schedule[personId];
  if (entry && Date.parse(at) > Date.parse(entry.scheduled_at)) {
    delete schedule[personId];
    setSetting(KEY, schedule);
  }
}
