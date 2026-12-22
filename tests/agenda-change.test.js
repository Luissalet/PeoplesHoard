// The family calendar moves, finishes and writes what People keeps, and every change can be put back.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { bootServer } from "./helpers.js";
import { today, addDays } from "../server/dates.js";
import * as people from "../server/people.js";
import * as commitments from "../server/commitments.js";
import * as reminders from "../server/reminders.js";

let s, ana;
const T = today(), later = addDays(T, 9);
before(async () => {
  s = await bootServer();
  ana = people.createPerson({ name: "Ana Torres", contact_every_days: 10 });
});
after(async () => { await s.stop(); });

const change = async (body, token = s.token) => {
  const r = await fetch(`${s.base}/api/family/agenda/change`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const agenda = async () => (await (await fetch(`${s.base}/api/family/agenda?from=${T}&to=${addDays(T, 40)}`, { headers: { Authorization: `Bearer ${s.token}` } })).json()).items;

test("a reminder moves, is done, is dropped, and each comes back", async () => {
  const r = reminders.createReminder({ text: "Devolver el libro", due: addDays(T, 2) }), id = `people:reminder:${r.id}`;
  assert.equal((await change({ id, action: "move", start: later }, "nope")).status, 401);
  const moved = await change({ id, action: "move", start: later });
  assert.deepEqual([moved.status, reminders.getReminder(r.id).due], [200, later]);
  await change(moved.body.undo);
  assert.equal(reminders.getReminder(r.id).due, addDays(T, 2));
  const done = await change({ id, action: "done" });
  assert.equal(reminders.getReminder(r.id).done, true);
  await change(done.body.undo);
  assert.equal(reminders.getReminder(r.id).done, false);
  const dropped = await change({ id, action: "remove" });
  assert.equal(reminders.getReminder(r.id), null);
  const again = await change(dropped.body.undo);
  assert.equal(reminders.getReminder(again.body.id.split(":")[2]).text, "Devolver el libro");
  assert.equal((await change({ id, action: "done" })).status, 404);
  const weekly = reminders.createReminder({ text: "Regar", due: T, kind: "weekly" });
  const once = await change({ id: `people:reminder:${weekly.id}`, action: "done" });
  assert.equal(reminders.getReminder(weekly.id).due, addDays(T, 7));
  await change(once.body.undo);
  assert.equal(reminders.getReminder(weekly.id).due, T);
});

test("a commitment and a contact that is due move too; a birthday says why it does not", async () => {
  const { commitment } = commitments.addCommitment({ direction: "i_owe", person_id: ana.id, text: "mandar las fotos", due: addDays(T, 3) });
  const item = (await agenda()).find((i) => i.id === `people:commitment:${commitment.id}`);
  assert.deepEqual([item.uri, item.can], [`hoard://people/commitment/${commitment.id}`, ["move", "done"]]);
  const moved = await change({ id: item.id, action: "move", start: later });
  assert.equal(commitments.getCommitment(commitment.id).due, later);
  await change(moved.body.undo);
  assert.equal(commitments.getCommitment(commitment.id).due, addDays(T, 3));
  await change((await change({ id: item.id, action: "done" })).body.undo);
  assert.equal(commitments.getCommitment(commitment.id).status, "open");
  const talk = (await agenda()).find((i) => i.title === "Hablar con Ana Torres");
  const off = await change({ id: talk.id, action: "move", start: later });
  assert.equal(people.getPerson(ana.id).followup_on, later);
  assert.equal((await change(off.body.undo)).status, 200);
  assert.equal(people.getPerson(ana.id).followup_on, null);
  assert.equal((await change({ id: `people:birthday:${ana.id}:2027`, action: "move", start: later })).body.code, "fixed");
});

test("a reminder written in the calendar hangs from the person it names, and taking it back leaves nothing", async () => {
  const made = await change({ action: "add", kind: "reminder", title: "Llamar a Ana Torres", start: later });
  const id = made.body.id.split(":")[2], row = reminders.getReminder(id);
  assert.deepEqual([made.status, row.text, row.due, row.person_id], [200, "Llamar a Ana Torres", later, ana.id]);
  assert.equal((await change(made.body.undo)).status, 200);
  assert.equal(reminders.getReminder(id), null);
});
