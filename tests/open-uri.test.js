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
  ["hoard://people/person/p%201", "/#/personas/p%201"],
  ["hoard://people/context/c1", "/#/contextos/c1"],
  ["hoard://people/commitment/k1", "/#/abrir/commitment/k1"],
  ["hoard://people/gift/g1", "/#/abrir/gift/g1"],
  ["hoard://people/context-item/i1", "/#/abrir/context-item/i1"],
  ["hoard://people/alias/a1", "/#/abrir/alias/a1"],
  ["hoard://people/fact/f1", "/#/abrir/fact/f1"],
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
  assert.equal(answer.patterns, 7);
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

test("the interface knows the routes the patterns use", () => {
  const app = fs.readFileSync(path.join(ROOT, "client", "src", "App.jsx"), "utf8");
  for (const route of ['route.path === "abrir" && route.param && route.sub', 'route.path === "personas" && route.param', 'route.path === "contextos" && route.param']) {
    assert.ok(app.includes(route), route);
  }
  assert.ok(app.includes('route.query.get("marcar")'));
  const refs = [["components/Commitments.jsx", "commitment-"], ["components/PersonSections.jsx", "gift-"], ["components/PersonSections.jsx", "alias-"],
    ["components/PersonSections.jsx", "fact-"], ["pages/Contexto.jsx", "context-item-"]];
  for (const [file, prefix] of refs) assert.ok(fs.readFileSync(path.join(ROOT, "client", "src", file), "utf8").includes(`data-ref={\`${prefix}\${`), `${file} ${prefix}`);
});

let s;
before(async () => { s = await bootServer(); });
after(async () => { await s.stop(); });

test("locate finds the person or the context of each item", async () => {
  const person = (await s.call("POST", "/api/people", { name: "Persona Inventada" })).body;
  const alias = (await s.call("POST", `/api/people/${person.id}/aliases`, { kind: "email", value: "inventada@example.test" })).body;
  const fact = (await s.call("POST", `/api/people/${person.id}/facts`, { key: "le gusta", value: "el mar" })).body;
  const gift = (await s.call("POST", `/api/people/${person.id}/gifts`, { idea: "Un libro inventado" })).body.gift;
  const commitment = (await s.call("POST", "/api/commitments", { direction: "i_owe", person_id: person.id, text: "Devolver un libro inventado" })).body.commitment;
  const loose = (await s.call("POST", "/api/commitments", { direction: "owed_to_me", text: "Algo sin persona" })).body.commitment;
  const card = (await s.call("GET", `/api/people/${person.id}/context`)).body;
  const item = (await s.call("POST", `/api/contexts/${card.context.id}/items`, { kind: "wish", text: "Una lámpara inventada" })).body.item;
  for (const [kind, row] of [["alias", alias], ["fact", fact], ["gift", gift], ["commitment", commitment]]) {
    const got = await s.call("GET", `/api/locate/${kind}/${encodeURIComponent(row.id)}`);
    assert.equal(got.status, 200, kind);
    assert.deepEqual(got.body, { kind, id: row.id, person_id: person.id }, kind);
  }
  assert.equal((await s.call("GET", `/api/locate/commitment/${encodeURIComponent(loose.id)}`)).body.person_id, null);
  const located = await s.call("GET", `/api/locate/context-item/${encodeURIComponent(item.id)}`);
  assert.deepEqual(located.body, { kind: "context-item", id: item.id, context_id: card.context.id });
  assert.equal((await s.call("GET", "/api/locate/gift/nope")).status, 404);
  assert.equal((await s.call("GET", "/api/locate/person/nope")).status, 404);
});