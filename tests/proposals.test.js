// Changes proposed on a person's card: nothing is written until it is kept, one by one.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { bootServer } from "./helpers.js";
import { COMMON_TOOLS } from "../server/hoard-commons/fam-proposals.js";

let s;
let ana;
before(async () => {
  s = await bootServer();
  ana = (await s.agent("upsert_person", { person: "Persona Uno", location: "Valencia", notes: "Le gusta el café. Trabaja de noche." })).body.person;
  await s.agent("add_fact", { person: ana.id, key: "le gusta", value: "el senderismo" });
});
after(async () => { await s.stop(); });

const propose = (name, args, headers = {}) => s.call("POST", "/api/agent/call", { name, arguments: args }, { Authorization: `Bearer ${s.token}`, "X-Hoard-Mode": "propose", ...headers });
const card = async (id = ana.id) => (await s.call("GET", `/api/people/${id}`)).body;
const proposal = async (id) => (await s.call("GET", `/api/family/proposals/${id}`)).body;
const decide = async (id, body) => (await s.call("POST", `/api/family/proposals/${id}/decide`, body)).body;

test("the common tools are in the catalogue, marked as such", async () => {
  const { tools } = (await s.call("GET", "/api/agent/tools")).body;
  assert.deepEqual(tools.filter((t) => t["x-common"] === "proposals").map((t) => t.name),
    Object.keys(COMMON_TOOLS));
});

test("an agent's writes wait on the card and are kept or discarded one by one", async () => {
  const before = await card();
  const opened = (await s.agent("proposal_open", { uri: `hoard://people/person/${ana.id}`, request: "Pon al día la ficha", agent: "prueba" })).body;
  const pid = opened.id;
  const branch = { "X-Hoard-Proposal": pid };
  const first = await propose("upsert_person", { person: ana.id, location: "Bilbao", notes: "Le gusta el té. Trabaja de noche." }, branch);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.person.location, "Bilbao", "the agent gets the tool's own answer");
  assert.equal(first.body.proposal.applied, false);
  await propose("add_fact", { person: ana.id, key: "trabaja en", value: "un hospital" }, branch);
  await propose("add_reminder", { person: ana.id, text: "Preguntar por el turno", due: "2027-01-15" }, branch);
  const seen = await propose("get_person", { person: ana.id }, branch);
  assert.equal(seen.body.location, "Bilbao", "its reads see its own changes");
  assert.deepEqual(await card(), before, "nothing was written");

  const whole = await proposal(pid);
  const at = (path) => whole.changes.find((c) => c.path.startsWith(path));
  assert.deepEqual(whole.changes.map((c) => [c.op, c.path.split("/")[0]]).sort(), [["insert", "facts"], ["insert", "reminders"], ["set", "location"], ["set", "notes"]]);
  assert.equal(at("notes").before, before.notes);
  assert.equal(whole.url, `/#/personas/${ana.id}`);

  const out = await decide(pid, { keep: [at("notes").id, at("facts").id], discard: [at("reminders").id] });
  assert.equal(out.ok, true, JSON.stringify(out));
  let now = await card();
  assert.equal(now.notes, "Le gusta el té. Trabaja de noche.");
  assert.equal(now.location, "Valencia");
  assert.deepEqual(now.facts.map((f) => f.value).sort(), ["el senderismo", "un hospital"]);
  assert.equal(now.facts.some((f) => f.id === at("facts").path.split("/")[1]), true, "the fact keeps the id it was proposed with");
  assert.equal(now.reminders.length, 0);

  await s.call("PATCH", `/api/people/${ana.id}`, { location: "Sevilla" });
  const stale = (await proposal(pid)).changes.find((c) => c.path === "location");
  assert.deepEqual([stale.status, stale.stale_reason, stale.current], ["stale", "changed", "Sevilla"]);
  await decide(pid, { keep: [stale.id] });
  assert.equal((await card()).location, "Sevilla", "what the person wrote stays");

  assert.equal((await s.call("POST", `/api/family/proposals/${pid}/undo`, { changes: [at("facts").id] })).status, 200);
  now = await card();
  assert.deepEqual(now.facts.map((f) => f.value), ["el senderismo"]);
});

test("a proposed person does not exist until kept, and later writes about them find them", async () => {
  const made = await propose("upsert_person", { person: "Persona Dos", circles: ["trabajo"] }, { "X-Agent-Session": "s-2" });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const id = made.body.person.id;
  const pid = made.body.proposal.id;
  await propose("add_alias", { person: id, kind: "email", value: "dos@example.com" }, { "X-Hoard-Proposal": pid });
  assert.equal((await s.call("GET", `/api/people/${id}`)).status, 404);
  const whole = await proposal(pid);
  assert.equal(whole.uri, `hoard://people/person/${id}`);
  await decide(pid, { keep: "all" });
  const now = await card(id);
  assert.deepEqual([now.name, now.circles, now.aliases.map((a) => a.value)], ["Persona Dos", ["trabajo"], ["dos@example.com"]]);
  const found = await s.agent("find_people", { query: "persona dos" });
  assert.equal(found.body.candidates[0].id, id, "and the search finds them");
  await s.call("POST", `/api/family/proposals/${pid}/undo`, { changes: whole.changes.map((c) => c.id) });
  assert.equal((await s.call("GET", `/api/people/${id}`)).status, 404);
});

test("a tool that does more than the card waits whole and runs when it is kept", async () => {
  const wrong = await propose("log_interaction", { person: ana.id, summary: "x", channel: "paloma" });
  assert.deepEqual([wrong.status, wrong.body.code], [400, "invalid_arguments"], "a call that could never run is refused at once");
  const asked = await propose("log_interaction", { person: ana.id, summary: "Llamada sobre el turno", channel: "call" });
  assert.equal(asked.body.proposed, true, JSON.stringify(asked.body));
  const interactions = (await card()).interactions?.length ?? 0;
  const pid = asked.body.proposal.id;
  const change = (await proposal(pid)).changes.find((c) => c.n === asked.body.proposal.changes[0]);
  assert.deepEqual([change.op, change.tool], ["call", "log_interaction"]);
  await decide(pid, { keep: [change.id] });
  assert.equal((await card()).interactions.length, interactions + 1);
});
