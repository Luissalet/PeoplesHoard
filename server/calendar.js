// Downloadable iCalendar snapshot of the address book's dated events.
import { listPeople } from "./people.js";
import { listReminders, reminderPeriods } from "./reminders.js";
import { listMilestones, milestonePath } from "./milestones.js";
import { getPublicUrl } from "./agenda.js";
import { listCommitments } from "./commitments.js";
import { parseBirthday, today } from "./dates.js";
import { upcomingPersonDates } from "./person-dates.js";
import { upcomingContextItems } from "./contexts.js";
import { parseIso } from "./hoard-commons/dates.js";
import { buildIcs } from "./hoard-commons/ics.js";

function nextRealBirthday(birthday, from) {
  const parsed = parseBirthday(birthday);
  if (!parsed) return null;
  const mmdd = `${String(parsed.month).padStart(2, "0")}-${String(parsed.day).padStart(2, "0")}`;
  for (let year = Number(from.slice(0, 4)); year <= Number(from.slice(0, 4)) + 4; year++) {
    const date = `${year}-${mmdd}`;
    if (date >= from && !Number.isNaN(Date.parse(`${date}T00:00:00Z`))
        && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date) return date;
  }
  return null;
}

/** The address book's dated events as one iCalendar text (the family's buildIcs: CRLF, folded at 75 octets, escaped). Birthdays repeat yearly. */
export function calendarFeed({ from = today(), generatedAt = new Date() } = {}) {
  const events = [];
  const people = listPeople({ archived: "false" });
  const byId = new Map(people.map((person) => [person.id, person]));
  let birthdays = 0, reminders = 0, commitments = 0;
  for (const person of people) {
    if (!person.birthday) continue;
    const date = nextRealBirthday(person.birthday, from);
    if (!date) continue;
    events.push({ uid: `birthday-${person.id}@peoples-hoard.local`, start: date, all_day: true, rrule: "FREQ=YEARLY", summary: `Cumpleaños de ${person.name}` });
    birthdays++;
  }
  let dates = 0;
  for (const d of upcomingPersonDates({ from, days: 366 })) {
    events.push({ uid: `date-${d.id}@peoples-hoard.local`, start: d.date, all_day: true, ...(d.yearly ? { rrule: "FREQ=YEARLY" } : {}),
      summary: `${d.label} · ${d.name}` });
    dates++;
  }
  const milestones = listMilestones();
  const milestoneIds = new Set(milestones.map((item) => item.id));
  for (const item of milestones) {
    if (item.state !== "planned") continue;
    events.push({ uid: `reminder-${item.id}@peoples-hoard.local`, start: item.start, end: item.end, summary: item.caption,
      url: getPublicUrl() + milestonePath(item.id), categories: ["Cita"] });
  }
  for (const reminder of listReminders({ done: false })) {
    if (milestoneIds.has(reminder.id) || parseIso(reminder.due) !== reminder.due) continue;
    const person = byId.get(reminder.person_id);
    const period = reminderPeriods[reminder.kind];
    events.push({ uid: `reminder-${reminder.id}@peoples-hoard.local`, start: reminder.due, all_day: true, summary: reminder.text,
      ...(period && { rrule: `FREQ=WEEKLY;INTERVAL=${period / 7}` }),
      ...(person ? { description: `Contacto: ${person.name}` } : {}) });
    reminders++;
  }
  for (const c of listCommitments({ status: "open" })) {
    if (!c.due || parseIso(c.due) !== c.due) continue;
    const person = c.person_id ? byId.get(c.person_id) : null;
    const who = person?.name || c.person_name;
    const summary = c.direction === "i_owe" ? `Debo${who ? ` a ${who}` : ""}: ${c.text}` : `${who || "Alguien"} me debe: ${c.text}`;
    events.push({ uid: `commitment-${c.id}@peoples-hoard.local`, start: c.due, all_day: true, summary, categories: ["Compromiso"] });
    commitments++;
  }
  // plans and pending things kept in a context, on their day
  let plans = 0;
  for (const item of upcomingContextItems({ from, days: 366 })) {
    if (item.kind !== "plan" && item.kind !== "pending") continue;
    events.push({ uid: `context-${item.id}@peoples-hoard.local`, start: item.due, all_day: true,
      summary: `${item.text} · ${item.context_name}`, categories: ["Contexto"] });
    plans++;
  }
  const text = buildIcs(events, { name: "People's Hoard", prodid: "-//People's Hoard//Calendar Export//ES", now: generatedAt });
  return { text, birthdays, dates, reminders, commitments, plans };
}
