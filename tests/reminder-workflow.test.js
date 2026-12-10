import assert from "node:assert/strict";
import { test } from "node:test";
import { bootServer } from "./helpers.js";
import { addDays, today } from "../server/dates.js";
import { parseIcs } from "../server/hoard-commons/ics.js";

test("a repeated reminder advances once along its cadence and keeps its calendar identity", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const due = addDays(day, -15);
  const { body: { reminder } } = await server.agent("add_reminder", { due, text: "Revisión inventada", kind: "fortnightly" });
  const calendar = async () => parseIcs(await (await fetch(`${server.base}/api/calendar.ics`)).text())[0];
  const first = await calendar();
  assert.equal(first.rrule, "FREQ=WEEKLY;INTERVAL=2");
  const patch = { done: true, expected_due: due };
  const { body: advanced } = await server.call("PATCH", `/api/reminders/${reminder.id}`, patch);
  assert.equal(advanced.id, reminder.id);
  assert.equal(advanced.due, addDays(day, 13));
  assert.equal(advanced.done, false);
  assert.deepEqual((await server.call("PATCH", `/api/reminders/${reminder.id}`, patch)).body, advanced);
  assert.deepEqual((await server.agent("complete_reminder", { id: reminder.id, due })).body.reminder, advanced);
  const next = await calendar();
  assert.equal(next.uid, first.uid);
  assert.equal(next.start, advanced.due);
  const { body: exported } = await server.call("GET", "/api/export");
  assert.deepEqual(exported.reminders, [advanced]);
  await server.call("PATCH", `/api/reminders/${reminder.id}`, { kind: "custom" });
  assert.equal((await calendar()).rrule, "");
});

test("rescheduling a reminder updates today's list and its existing entry in the family agenda", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const due = addDays(day, 2);
  const { body: reminder } = await server.call("POST", "/api/reminders", { due: day, text: "Preparar una llamada" });
  const family = async () => (await server.call("GET", `/api/family/agenda?from=${day}&to=${due}`,
    undefined, { Authorization: `Bearer ${server.token}` })).body.items;
  const [original] = await family();
  const { body: moved } = await server.agent("reminder_reschedule", { id: reminder.id, due });
  assert.equal(moved.reminder.id, reminder.id);
  assert.equal(moved.reminder.due, due);
  const { body: report } = await server.call("GET", "/api/upcoming");
  assert.deepEqual(report.daily, []);
  assert.equal(report.reminders[0].due, due);
  assert.deepEqual(await family(), [{ ...original, start: due }]);
});
