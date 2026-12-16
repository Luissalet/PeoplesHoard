import assert from "node:assert/strict";
import { test } from "node:test";
import { bootServer } from "./helpers.js";
import { startFakeHub } from "./fake-hub.js";
import { resumeMilestoneChanges } from "../server/milestones.js";
import { parseIcs } from "../server/hoard-commons/ics.js";
import { addDays, today } from "../server/dates.js";

const request = (key, day) => ({
  v: 1, request_id: `receive-${key}`, flow_id: "synthetic-flow",
  origin: { uri: "hoard://talos/digest/sample", locator: `agreement:${key}`, revision: "1" },
  scope: { sphere: "personal" }, project: { uri: "hoard://atlas/project/sample", revision: "1" },
  payload: { key, caption: "Cita de ejemplo", start: `${day}T12:00:00+01:00`, state: "planned" },
});

test("receiving and updating a milestone preserves its native reminder and its receipt", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const initial = request("first", day);
  const { body: inserted } = await server.agent("agenda_put_milestone", initial);
  assert.equal(inserted.status, "done");
  assert.deepEqual((await server.agent("agenda_put_milestone", initial)).body, inserted);
  assert.deepEqual((await server.agent("family_delivery_get", { request_id: initial.request_id })).body, inserted);
  const next = addDays(day, 1);
  const { body: updated } = await server.agent("agenda_put_milestone", {
    ...initial, request_id: "receive-first-revised", payload: { ...initial.payload, start: `${next}T12:00:00+01:00` },
  });
  assert.equal(updated.result.uri, inserted.result.uri);
  assert.notEqual(updated.result.revision, inserted.result.revision);
  const { body: upcoming } = await server.call("GET", "/api/upcoming");
  assert.equal(upcoming.milestones.length, 1);
  assert.equal(upcoming.milestones[0].start, `${next}T12:00:00+01:00`);
  const { body: agenda } = await server.call("GET", `/api/family/agenda?from=${day}&to=${next}`, undefined, { Authorization: `Bearer ${server.token}` });
  assert.match(agenda.items[0].url, /#\/agenda\?marcar=reminder-/);
});

test("moving and cancelling equal captions update the correct origins and a retry keeps its request id", async (t) => {
  const hub = await startFakeHub();
  const hubBefore = process.env.HOARD_HUB_URL;
  process.env.HOARD_HUB_URL = hub.url;
  const server = await bootServer();
  t.after(async () => {
    await server.stop();
    await hub.stop();
    if (hubBefore === undefined) delete process.env.HOARD_HUB_URL;
    else process.env.HOARD_HUB_URL = hubBefore;
  });
  const calls = [];
  hub.state.tools["talos.agenda_apply_change"] = (request) => {
    calls.push(request);
    if (calls.length === 1) return { __error: { status: 503, error: "Simulated connection loss" } };
    return { status: "done", request_id: request.request_id,
      result: { ...request.payload.original, revision: "2" }, outputs: [], details: {} };
  };
  const day = today();
  const first = request("first", day);
  const second = request("second", day);
  const create = async (input) => (await server.agent("agenda_put_milestone", input)).body.result.uri.split("/").at(-1);
  const firstId = await create(first);
  const secondId = await create(second);
  assert.notEqual(firstId, secondId);
  const next = addDays(day, 1);
  const change = async (body) => (await server.agent("agenda_change_milestone", body)).body.milestone;
  assert.equal((await change({ id: firstId, due: next })).delivery.status, "failed");
  assert.equal((await change({ id: firstId })).delivery.result.revision, "2");
  const cancelled = await change({ id: secondId, state: "cancelled" });
  assert.equal(cancelled.state, "cancelled");
  assert.deepEqual(calls.map(({ payload }) => [payload.key, payload.state, payload.start]), [
    ["first", "planned", `${next}T12:00:00+01:00`], ["first", "planned", `${next}T12:00:00+01:00`],
    ["second", "cancelled", `${day}T12:00:00+01:00`],
  ]);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(cancelled.delivery.result, { ...second.origin, revision: "2" });
});

test("the background pass resumes accepted changes by checking their original receipt", async (t) => {
  const hub = await startFakeHub();
  const before = process.env.HOARD_HUB_URL;
  process.env.HOARD_HUB_URL = hub.url;
  const server = await bootServer();
  t.after(async () => {
    await server.stop();
    await hub.stop();
    if (before === undefined) delete process.env.HOARD_HUB_URL;
    else process.env.HOARD_HUB_URL = before;
  });
  const initial = request("background", today());
  const { body: inserted } = await server.agent("agenda_put_milestone", initial);
  const id = inserted.result.uri.split("/").at(-1);
  hub.state.tools["talos.agenda_apply_change"] = ({ request_id }) => ({ status: "pending", request_id, job_id: "synthetic-job" });
  const { body: change } = await server.agent("agenda_change_milestone", { id, state: "done" });
  assert.equal(change.milestone.delivery.status, "pending");
  hub.state.tools["talos.family_delivery_get"] = ({ request_id }) => ({
    status: "done", request_id, result: { ...initial.origin, revision: "2" }, outputs: [], details: {},
  });
  await resumeMilestoneChanges();
  await resumeMilestoneChanges();
  assert.deepEqual(hub.state.calls.map(({ tool }) => tool), ["agenda_apply_change", "family_delivery_get"]);
  const { body: agenda } = await server.call("GET", "/api/upcoming");
  assert.deepEqual(agenda.milestones[0].delivery.result, { ...initial.origin, revision: "2" });
});

test("the daily agenda selects today's planned milestones without emitting them as plain reminders", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const closed = request("closed", day);
  const { body: planned } = await server.agent("agenda_put_milestone", request("today", day));
  await server.agent("agenda_put_milestone", request("tomorrow", addDays(day, 1)));
  await server.agent("agenda_put_milestone", { ...closed, payload: { ...closed.payload, state: "cancelled" } });
  const { body: agenda } = await server.agent("upcoming", {});
  assert.deepEqual(agenda.daily, [{ kind: "milestone", id: planned.result.uri.split("/").at(-1), title: "Cita de ejemplo", due: day }]);
  assert.equal(agenda.milestones.length, 3);
  assert.deepEqual(agenda.reminders, []);
});

test("a new start keeps the native reminder and shifts its end, which can then be edited", async (t) => {
  const hub = await startFakeHub();
  const before = process.env.HOARD_HUB_URL;
  process.env.HOARD_HUB_URL = hub.url;
  const server = await bootServer();
  t.after(async () => {
    await server.stop();
    await hub.stop();
    if (before === undefined) delete process.env.HOARD_HUB_URL;
    else process.env.HOARD_HUB_URL = before;
  });
  const day = today();
  const initial = request("schedule", day);
  initial.payload.end = `${day}T13:00:00+01:00`;
  hub.state.tools["talos.agenda_apply_change"] = ({ request_id, payload }) => ({
    status: "done", request_id, result: { ...payload.original, revision: "2" }, outputs: [], details: {},
  });
  const { body: inserted } = await server.agent("agenda_put_milestone", initial);
  const id = inserted.result.uri.split("/").at(-1);
  const start = `${day}T15:00:00+01:00`;
  const patch = async (args) => (await server.agent("agenda_change_milestone", { id, ...args })).body.milestone;
  const shifted = await patch({ start });
  assert.equal(shifted.id, id);
  assert.equal(shifted.start, start);
  assert.equal(Date.parse(shifted.end) - Date.parse(shifted.start), 60 * 60 * 1000);
  const end = `${day}T17:00:00+01:00`;
  assert.equal((await patch({ end })).end, end);
  assert.equal(hub.state.calls.at(-1).arguments.payload.end, end);
  assert.equal((await patch({ end: null })).end, undefined);
});

test("the downloadable calendar keeps each appointment's instant, exact link and identity", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const event = request("calendar", day);
  event.payload.end = `${day}T13:00:00+01:00`;
  const put = async (input) => (await server.agent("agenda_put_milestone", input)).body;
  const download = async () => parseIcs(await (await fetch(`${server.base}/api/calendar.ics`)).text());
  const receipt = await put(event);
  const items = await download();
  assert.equal(items.length, 1);
  const [first] = items;
  assert.equal(first.all_day, false);
  assert.equal(Date.parse(first.start), Date.parse(event.payload.start));
  assert.equal(Date.parse(first.end), Date.parse(event.payload.end));
  assert.equal(new URL(first.url).hash, receipt.details.url.slice(1));
  await put({ ...event, request_id: "moved-calendar", payload: { ...event.payload, start: `${day}T11:00:00+01:00` } });
  const [moved] = await download();
  assert.equal(moved.uid, first.uid);
  assert.notEqual(moved.start, first.start);
  await put({ ...event, request_id: "cancelled-calendar", payload: { ...event.payload, state: "cancelled" } });
  assert.deepEqual(await download(), []);
});

test("a reminder made from an appointment preserves its origin and defaults to the previous day", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const input = request("followup", addDays(day, 1));
  const { body: inserted } = await server.agent("agenda_put_milestone", input);
  const id = inserted.result.uri.split("/").at(-1);
  const { body: native } = await server.call("POST", "/api/reminders", { milestone_id: id });
  assert.equal(native.due, day);
  assert.equal(native.text, input.payload.caption);
  assert.deepEqual(native.origin, input.origin);
  const { body: agent } = await server.agent("agenda_remind_about_milestone", { id, text: "Preparar la cita" });
  assert.deepEqual(agent.reminder.origin, input.origin);
  const { body: agenda } = await server.call("GET", "/api/upcoming");
  assert.deepEqual(agenda.daily.find((item) => item.id === agent.reminder.id).origin, input.origin);
});

test("a commitment milestone is tied to the one contact it names and keeps one reminder per key", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const person = (await server.agent("upsert_person", { person: "Contacto Sintético" })).body.person;
  const day = today();
  const base = request("commitment", day);
  const input = { ...base, payload: { ...base.payload, person: "contacto sintético", direction: "owed_to_me", quote: "lo envía" } };
  const { body: first } = await server.agent("agenda_put_milestone", input);
  const id = first.result.uri.split("/").at(-1);
  assert.equal((await server.call("GET", `/api/reminders/${id}`)).body.person_id, person.id);
  const { body: moved } = await server.agent("agenda_put_milestone", {
    ...input, request_id: "receive-commitment-moved", payload: { ...input.payload, start: `${addDays(day, 2)}T09:00:00` },
  });
  assert.equal(moved.result.uri, first.result.uri);
  const reminder = (await server.call("GET", `/api/reminders/${id}`)).body;
  assert.equal(reminder.due, addDays(day, 2));
  assert.equal(reminder.person_id, person.id);
  const nobody = request("nobody", day);
  const { body: unknown } = await server.agent("agenda_put_milestone", { ...nobody, payload: { ...nobody.payload, person: "Nadie Conocido" } });
  assert.equal((await server.call("GET", `/api/reminders/${unknown.result.uri.split("/").at(-1)}`)).body.person_id, null);
});

test("a corrected owner moves the appointment to that contact and a deleted one is put back", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const ids = {};
  for (const name of ["Ana Prueba", "Bruno Prueba"]) ids[name] = (await server.call("POST", "/api/people", { name })).body.id;
  const day = addDays(today(), 3);
  const base = request("owner", day);
  const put = async (person, id) => (await server.agent("agenda_put_milestone", {
    ...base, request_id: id, payload: { ...base.payload, person, direction: "owed_to_me", quote: "Yo lo llevo" } })).body;
  const first = await put("Ana Prueba", "owner-1");
  const id = first.result.uri.split("/").at(-1);
  const personOf = async () => (await server.call("GET", `/api/reminders/${id}`)).body.person_id;
  assert.equal(await personOf(), ids["Ana Prueba"]);
  assert.equal((await put("Bruno Prueba", "owner-2")).result.uri, first.result.uri);
  assert.equal(await personOf(), ids["Bruno Prueba"]);
  await server.call("DELETE", `/api/reminders/${id}`);
  const back = await put("Bruno Prueba", "owner-2");
  assert.equal(back.status, "done");
  assert.notEqual(back.result.uri, first.result.uri);
  assert.equal((await server.call("GET", "/api/upcoming")).body.milestones.length, 1);
});
