// GET /api/upcoming and the `upcoming` agent tool: birthdays in the window,
// reminders due, and people overdue for contact ("neglected").
import { listPeople } from "./people.js";
import { listReminders } from "./reminders.js";
import { listCommitments } from "./commitments.js";
import { nextBirthday, daysSince, today, addDays, localDate } from "./dates.js";
import { upcomingPersonDates } from "./person-dates.js";
import { coolingContacts, coolingDays } from "./nudges.js";
import { upcomingContextItems } from "./contexts.js";
import { listMilestones } from "./milestones.js";

export function upcomingReport({ days = 30 } = {}) {
  const window = Math.max(1, Math.min(365, Number(days) || 30));
  const from = today();
  const people = listPeople({ archived: "false" });
  const byId = new Map(people.map((p) => [p.id, p]));

  const birthdays = [];
  for (const p of people) {
    if (!p.birthday) continue;
    const nb = nextBirthday(p.birthday, from);
    if (nb && nb.daysUntil <= window) {
      birthdays.push({
        person_id: p.id,
        name: p.name,
        nickname: p.nickname,
        date: nb.date,
        days_until: nb.daysUntil,
        turning_age: nb.turningAge,
      });
    }
  }
  birthdays.sort((a, b) => a.days_until - b.days_until);

  const milestones = listMilestones();
  const milestoneIds = new Set(milestones.map((item) => item.id));
  const reminders = listReminders({ done: false, due_before: addDays(from, window) })
    .filter((r) => !milestoneIds.has(r.id))
    .map((r) => ({ ...r, person_name: r.person_id ? byId.get(r.person_id)?.name || null : null }));

  const neglected = [];
  for (const p of people) {
    if (!p.contact_every_days || p.followup_on > from) continue;
    const since = daysSince(p.last_contact_at, from);
    if (since === null || since > p.contact_every_days) {
      neglected.push({
        person_id: p.id,
        name: p.name,
        nickname: p.nickname,
        days_since_contact: since,
        contact_every_days: p.contact_every_days,
        overdue_by: since === null ? null : since - p.contact_every_days,
      });
    }
  }
  neglected.sort((a, b) => (b.overdue_by ?? Infinity) - (a.overdue_by ?? Infinity));

  const horizon = addDays(from, window);
  const commitments = listCommitments({ status: "open", today: from }).filter((c) => c.overdue || (c.due && c.due <= horizon));

  // special dates (anniversaries and the like) in the same window, and the people a relationship is cooling with (no cadence)
  const dates = upcomingPersonDates({ from, days: window });
  const cooling = coolingContacts({ today: from });
  const deferred = people.filter((p) => p.followup_on).map((p) => ({
    person_id: p.id, name: p.name, due: p.followup_on,
  }));
  const contacts = new Map([...neglected, ...cooling, ...deferred.filter((p) => p.due <= from)]
    .map((p) => [p.person_id, p]));
  // plans and pending things kept in a context, with their day inside the window
  const contextItems = upcomingContextItems({ today: from, days: window });
  const plans = contextItems.filter((item) => item.days_until >= 0);
  const daily = [
    ...reminders.filter((r) => r.due <= from).map((r) => ({
      kind: "reminder", id: r.id, title: r.text, due: r.due, person_id: r.person_id, person_name: r.person_name,
      reminder_kind: r.kind,
      ...(r.origin && { origin: r.origin }),
    })),
    ...commitments.filter((c) => c.due && c.due <= from).map((c) => ({
      kind: "commitment", id: c.id, title: c.text, due: c.due, person_id: c.person_id,
      person_name: c.person_name, direction: c.direction,
    })),
    ...contextItems.filter((item) => item.days_until <= 0).map((item) => ({
      kind: "context-item", id: item.id, title: item.text, due: item.due, person_id: item.person_id,
      person_name: item.context_name,
    })),
  ].sort((a, b) => a.due.localeCompare(b.due));
  daily.push(
    ...milestones.filter((m) => m.state === "planned" && localDate(m.start) === from).map((m) => ({
      kind: "milestone", id: m.id, title: m.caption, due: from,
    })),
    ...birthdays.filter((b) => b.days_until === 0).map((b) => ({ kind: "birthday", id: b.person_id, person_id: b.person_id, title: b.name })),
    ...dates.filter((d) => d.days_until === 0).map((d) => ({ kind: "date", id: d.id, person_id: d.person_id, title: d.label, person_name: d.name })),
    ...[...contacts.values()].map((p) => ({ kind: "followup", id: p.person_id, person_id: p.person_id, title: p.name })),
  );

  return { days: window, as_of: from, daily, birthdays, dates, reminders, milestones, neglected, cooling, cooling_days: coolingDays(), commitments, plans,
    deferred_followups: deferred.filter((p) => p.due > from).sort((a, b) => a.due.localeCompare(b.due)),
    summary: summarize(birthdays, reminders, neglected, commitments, dates, cooling, plans) };
}

function summarize(birthdays, reminders, neglected, commitments, dates = [], cooling = [], plans = []) {
  const parts = [
    birthdays.length ? `${birthdays.length} cumpleaños próximos` : "sin cumpleaños próximos",
    ...(dates.length ? [`${dates.length} ${dates.length === 1 ? "fecha señalada" : "fechas señaladas"}`] : []),
    ...(plans.length ? [`${plans.length} ${plans.length === 1 ? "plan apuntado" : "planes apuntados"}`] : []),
    reminders.length ? `${reminders.length} ${reminders.length === 1 ? "recordatorio pendiente" : "recordatorios pendientes"}` : "sin recordatorios pendientes",
    neglected.length ? `${neglected.length} ${neglected.length === 1 ? "persona con la que toca hablar" : "personas con las que toca hablar"}` : "nadie abandonado",
    ...(cooling.length ? [`${cooling.length} ${cooling.length === 1 ? "relación que se enfría" : "relaciones que se enfrían"}`] : []),
    commitments.length ? `${commitments.length} ${commitments.length === 1 ? "compromiso vencido o próximo" : "compromisos vencidos o próximos"}` : "sin compromisos vencidos ni próximos",
  ];
  return `${parts.join(", ")}.`;
}
