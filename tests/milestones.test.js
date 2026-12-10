import assert from "node:assert/strict";
import { test } from "node:test";
import { bootServer } from "./helpers.js";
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
