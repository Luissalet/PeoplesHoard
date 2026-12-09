import { test } from "node:test";
import assert from "node:assert/strict";
import { bootServer } from "./helpers.js";
import { addDays, today } from "../server/dates.js";

test("a contact follow-up is deferred across agendas and clears when a new contact is logged", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const next = addDays(day, 7);
  const { body: person } = await server.call("POST", "/api/people", { name: "Persona inventada", contact_every_days: 14 });
  const upcoming = async () => (await server.call("GET", "/api/upcoming")).body;
  assert.ok((await upcoming()).daily.some((row) => row.person_id === person.id));

  const { body } = await server.agent("upsert_person", { person: person.id, followup_on: next });
  assert.equal(body.person.followup_on, next);
  const deferred = await upcoming();
  assert.ok(!deferred.daily.some((row) => row.person_id === person.id));
  assert.deepEqual(deferred.deferred_followups.map(({ due }) => due), [next]);

  const family = await server.call("GET", `/api/family/agenda?from=${day}&to=${next}`, undefined, { Authorization: `Bearer ${server.token}` });
  assert.deepEqual(family.body.items.map(({ start }) => start), [next]);
  await server.call("POST", `/api/people/${person.id}/interactions`, { channel: "call", at: new Date(Date.now() + 1000).toISOString() });
  assert.deepEqual((await upcoming()).deferred_followups, []);
  const { body: contact } = await server.call("GET", `/api/people/${person.id}`);
  assert.equal(contact.followup_on, null);
});
