// What the family calendar changes in People: a date moved, something done, a name corrected, a reminder written there.
// Everything goes through the same functions as the pages, and each change says what puts it back.
import { agendaError } from "./hoard-link.js";
import { getCommitment, updateCommitment } from "./commitments.js";
import { getItem, updateItem } from "./contexts.js";
import { today } from "./dates.js";
import { getMilestone } from "./milestones.js";
import { getPerson, resolvePersonRef, updatePerson } from "./people.js";
import { createReminder, deleteReminder, getReminder, updateReminder } from "./reminders.js";

const gone = () => agendaError("gone", "Eso ya no está en People", "That is no longer in People");
const cannot = () => agendaError("fixed", "Eso no se cambia desde el calendario", "That is not changed from the calendar");
const dayOf = (when) => String(when).slice(0, 10);

/** «Llamar a Marta»: the reminder hangs from Marta when there is only one. */
function personIn(c) {
  const words = c.person || c.title.replace(/^\s*(?:llamar|escribir|felicitar|hablar|ver|quedar|call|text|write to|meet)\s+(?:a|con|with)?\s*/i, "");
  if (words === c.title) return null;
  return resolvePersonRef(words).person?.id || null;                                    // nobody, or several: the words say it
}

function reminder(c) {
  const before = getReminder(c.ref);
  if (!before) throw gone();
  const meeting = getMilestone(c.ref);
  if (c.action === "move") {
    if (meeting) {
      const back = { action: "move", start: meeting.start, ...(meeting.end && { end: meeting.end }) };
      updateReminder(c.ref, c.allDay ? { due: dayOf(c.start) } : { milestone_start: new Date(c.start).toISOString(), ...(c.end && { milestone_end: new Date(c.end).toISOString() }) });
      return { undo: back };
    }
    updateReminder(c.ref, { due: dayOf(c.start), ...(c.raw.reopen && { done: false }) });
    return { undo: { action: "move", start: before.due } };
  }
  if (c.action === "rename") {
    updateReminder(c.ref, { text: c.title });
    return { undo: { action: "rename", title: before.text } };
  }
  if (c.action === "done") {
    const after = updateReminder(c.ref, { done: true });
    return { undo: after.done ? { action: "reopen" } : { action: "move", start: before.due } };   // one that repeats went on to its next day
  }
  if (c.action === "reopen") {
    updateReminder(c.ref, { done: false });
    return { undo: { action: "done" } };
  }
  if (meeting) throw cannot();
  deleteReminder(c.ref);
  return { undo: { action: "add", kind: "reminder", title: before.text, start: before.due, person_id: before.person_id, repeat: before.kind } };
}

function commitment(c) {
  const before = getCommitment(c.ref);
  if (!before) throw gone();
  if (c.action === "move") {
    updateCommitment(c.ref, { due: dayOf(c.start) });
    return { undo: { action: "move", start: before.due } };
  }
  if (c.action === "done" || c.action === "reopen") {
    updateCommitment(c.ref, { status: c.action === "done" ? "done" : "open" });
    return { undo: { action: c.action === "done" ? "reopen" : "done" } };
  }
  throw cannot();
}

function plan(c) {
  const before = getItem(c.ref);
  if (!before) throw gone();
  if (c.action === "move") {
    updateItem(c.ref, { due: dayOf(c.start) });
    return { undo: { action: "move", start: before.due } };
  }
  if (c.action === "done" || c.action === "reopen") {
    updateItem(c.ref, { status: c.action === "done" ? "done" : "open" });
    return { undo: { action: c.action === "done" ? "reopen" : "done" } };
  }
  throw cannot();
}

/** «Hablar con Marta»: putting it off is putting off the next contact. */
function followup(c) {
  const id = c.ref.split(":")[0], person = getPerson(id);
  if (!person) throw gone();
  if (c.action !== "move") throw cannot();
  updatePerson(id, { followup_on: c.raw.followup_on === null ? null : dayOf(c.start) });
  return { undo: { action: "move", start: person.followup_on || today(), ...(!person.followup_on && { followup_on: null }) } };
}

export async function changeAgenda(c) {
  if (c.action === "add") {
    const made = createReminder({ text: c.title, due: dayOf(c.start), person_id: c.raw.person_id || personIn(c), ...(c.raw.repeat && { kind: c.raw.repeat }) });
    return { id: `people:reminder:${made.id}`, uri: `hoard://people/reminder/${made.id}`, undo: { id: `people:reminder:${made.id}`, action: "remove" } };
  }
  const kind = c.id.split(":")[1], run = { reminder, commitment, context: plan, followup }[kind];
  if (!run) throw cannot();
  return run(c);
}
