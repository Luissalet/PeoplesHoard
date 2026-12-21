// x-family.open: the Hub's own resolver turns each URI this app uses in the family into a page that shows it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { bootServer } from "./helpers.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HUB = process.env.HOARD_HUB_DIR || path.resolve(ROOT, "..", "Hoard Hub");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "faustus-plugin.json"), "utf8"));

// [uri, path expected under the app's address]
const CASES = [
  ["hoard://people/person/p%201", "/#/personas/p%201?marcar=person-p%201"],
  ["hoard://people/context/c1", "/#/contextos/c1?marcar=context-c1"],
  ["hoard://people/commitment/k1", "/#/abrir/commitment/k1"],
  ["hoard://people/gift/g1", "/#/abrir/gift/g1"],
  ["hoard://people/context-item/i1", "/#/abrir/context-item/i1"],
  ["hoard://people/alias/a1", "/#/abrir/alias/a1"],
  ["hoard://people/fact/f1", "/#/abrir/fact/f1"],
  ["hoard://people/interaction/i1", "/#/abrir/interaction/i1"],
  ["hoard://people/reminder/r1", "/#/abrir/reminder/r1"],
  ["hoard://people/person-date/d1", "/#/abrir/person-date/d1"],
  ["hoard://people/birthday/p1", "/#/abrir/birthday/p1"],
];

const RESOLVER = `
import json, sys
sys.path.insert(0, sys.argv[1])
from hoard_link.hub.open_uri import declared_patterns, resolve
data = json.loads(sys.stdin.read())
family = data["manifest"].get("x-family") or {}
patterns, errors = declared_patterns(family)
apps = [{"id": data["manifest"]["id"], "name": data["manifest"]["name"], "url": "http://app.test", "state": "running",
         "launchable": True, "family": family}]
print(json.dumps({"patterns": len(patterns), "errors": errors, "results": [resolve(c[0], c[1], apps) for c in data["cases"]]}))
`;

function hubResolve(t, cases) {
  const python = [".venv/Scripts/python.exe", ".venv/bin/python", "venv/Scripts/python.exe", "venv/bin/python"]
    .map((rel) => path.join(HUB, rel)).find((p) => fs.existsSync(p));
  if (!python || !fs.existsSync(path.join(HUB, "hoard_link", "hub", "open_uri.py"))) {
    t.skip("the Hub repository (with its venv) is not next to this one; set HOARD_HUB_DIR");
    return null;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "people-open-uri-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "resolve_with_hub.py"), RESOLVER);
  const out = spawnSync(python, [path.join(dir, "resolve_with_hub.py"), HUB], { input: JSON.stringify({ manifest, cases }), encoding: "utf8", cwd: dir, timeout: 120000 });
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout);
}

test("every declared pattern is valid for the Hub", (t) => {
  const answer = hubResolve(t, []);
  if (!answer) return;
  assert.deepEqual(answer.errors, []);
  assert.equal(answer.patterns, manifest["x-family"].open.length);
  assert.equal(answer.patterns, CASES.length);
});

test("each URI opens the page that shows it", (t) => {
  const answer = hubResolve(t, [...CASES.map(([uri]) => [uri, null]), ["hoard://people/migration/personal-v1", null]]);
  if (!answer) return;
  CASES.forEach(([uri, expected], i) => {
    assert.ok(answer.results[i].ok && answer.results[i].exact, uri);
    assert.equal(answer.results[i].url, `http://app.test${expected}`, uri);
  });
  assert.equal(answer.results[CASES.length].exact, false);
});

test("every supported item kind has one stable manifest address", () => {
  const patternTypes = manifest["x-family"].open.filter((p) => !p.locator).map(({ uri }) => uri.split("/")[3]).sort();
  const expectedTypes = CASES.map(([uri]) => uri.split("/")[3]).sort();
  assert.deepEqual(patternTypes, expectedTypes);
});

test("bad item addresses never resolve to a People detail", (t) => {
  const invalid = ["hoard://people/gift/%2F", "hoard://people/gift/..",
    "hoard://other/gift/g1", "hoard://people/gift/g1/extra"];
  const answer = hubResolve(t, invalid.map((uri) => [uri, null]));
  if (!answer) return;
  for (const result of answer.results) assert.notEqual(result.exact, true);
});

let s;
before(async () => { s = await bootServer(); });
after(async () => { await s.stop(); });

test("locate finds the person or the context of each item", async () => {
  const person = (await s.call("POST", "/api/people", { name: "Persona Inventada", birthday: "--04-03" })).body;
  const alias = (await s.call("POST", `/api/people/${person.id}/aliases`, { kind: "email", value: "inventada@example.test" })).body;
  const fact = (await s.call("POST", `/api/people/${person.id}/facts`, { key: "le gusta", value: "el mar" })).body;
  const gift = (await s.call("POST", `/api/people/${person.id}/gifts`, { idea: "Un libro inventado" })).body.gift;
  const commitment = (await s.call("POST", "/api/commitments", { direction: "i_owe", person_id: person.id, text: "Devolver un libro inventado" })).body.commitment;
  const loose = (await s.call("POST", "/api/commitments", { direction: "owed_to_me", text: "Algo sin persona" })).body.commitment;
  const card = (await s.call("GET", `/api/people/${person.id}/context`)).body;
  const item = (await s.call("POST", `/api/contexts/${card.context.id}/items`, { kind: "wish", text: "Una lámpara inventada" })).body.item;
  const interaction = (await s.call("POST", `/api/people/${person.id}/interactions`, { channel: "call", summary: "Una conversación inventada" })).body;
  const reminder = (await s.call("POST", `/api/people/${person.id}/reminders`, { text: "Recordatorio", due: "2027-01-02" })).body;
  const date = (await s.call("POST", `/api/people/${person.id}/dates`, { label: "Fecha señalada", date: "--01-02", yearly: true })).body.date;
  for (const [kind, row] of [["alias", alias], ["fact", fact], ["gift", gift], ["commitment", commitment],
    ["interaction", interaction], ["reminder", reminder], ["person-date", date], ["birthday", person]]) {
    const got = await s.call("GET", `/api/locate/${kind}/${encodeURIComponent(row.id)}`);
    assert.equal(got.status, 200, kind);
    assert.deepEqual(got.body, { kind, id: row.id, person_id: person.id }, kind);
  }
  assert.equal((await s.call("GET", `/api/locate/commitment/${encodeURIComponent(loose.id)}`)).body.person_id, null);
  const located = await s.call("GET", `/api/locate/context-item/${encodeURIComponent(item.id)}`);
  assert.deepEqual(located.body, { kind: "context-item", id: item.id, context_id: card.context.id });
  assert.equal((await s.call("GET", "/api/locate/gift/nope")).status, 404);
  for (const kind of ["person", "constructor", "__proto__"]) {
    assert.equal((await s.call("GET", `/api/locate/${kind}/nope`)).status, 404);
  }

  await s.call("PATCH", `/api/commitments/${loose.id}`, { status: "done" });
  const selected = (await s.call("GET", `/api/commitments?status=open&include=${loose.id}`)).body.commitments;
  assert.equal(selected.find((row) => row.id === loose.id).status, "done");
  const otherPerson = (await s.call("POST", "/api/people", { name: "Otra Persona" })).body;
  const otherList = (await s.call("GET", `/api/commitments?person=${otherPerson.id}&include=${commitment.id}`)).body.commitments;
  assert.deepEqual(otherList, []);

  const general = (await s.call("POST", "/api/reminders", { text: "Recordatorio general", due: "2027-01-02" })).body;
  const finished = (await s.call("PATCH", `/api/reminders/${general.id}`, { done: true })).body;
  assert.equal((await s.call("GET", `/api/locate/reminder/${general.id}`)).body.person_id, null);
  assert.deepEqual((await s.call("GET", `/api/reminders/${general.id}`)).body, finished);
  await s.call("DELETE", `/api/reminders/${general.id}`);
  assert.equal((await s.call("GET", `/api/reminders/${general.id}`)).status, 404);
});