// knowledge.backend: the find_people shadow comparison against Mopple (local default, shadow, errors, bounds, id mapping, privacy of the log).
// Mopple is never contacted: every recall is a fake.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { bootServer } from "./helpers.js";
import { getSetting, setSetting } from "../server/db.js";
import * as shadow from "../server/mopple-shadow.js";

let s, calls;
const ids = {};
const logFile = () => path.join(s.dataDir, "mopple-shadow.jsonl");
const rows = () => fs.readFileSync(logFile(), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const find = async (query, limit = 8) => (await s.agent("find_people", { query, limit })).body;
const candidatesOf = (out) => (out.result ?? out).candidates;
// Fictional people only; the surname is a made-up word so the search matches all three.
const PEOPLE = [["a", "Ulpiano Zebraquark", "secret summary alpha"], ["b", "Rosendo Zebraquark", "secret summary beta"], ["c", "Casilda Zebraquark", "secret summary gamma"]];

before(async () => {
  s = await bootServer();
  for (const [key, name, summary] of PEOPLE) {
    const r = await s.call("POST", "/api/people", { name, summary, notes: `private note ${key}` });
    assert.equal(r.status < 300, true, JSON.stringify(r.body));
    ids[key] = (r.body.person ?? r.body).id;
  }
});
after(async () => { shadow.configureForTests(null); await s.stop(); });
beforeEach(() => {
  calls = [];
  setSetting("knowledge.backend", "local");
  fs.rmSync(logFile(), { force: true });
  shadow.configureForTests({ recall: async (...a) => { calls.push(a); return { ok: true, result: { hits: [] } }; }, timeoutMs: 200 });
});

// The importer's rule, written out here on its own: hoard://people/person/<quote(id, safe="")>.
const uriOf = (id) => `hoard://people/person/${encodeURIComponent(id)}`;
const hit = (uri) => ({ uri, kind: "person", title: "Hit Name Text", text: "hit body text" });

test("local (the default) calls nothing, starts nothing and writes nothing", async () => {
  const out = await find("zebraquark");
  assert.equal(candidatesOf(out).length, 3);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(calls.length, 0);
  assert.equal(shadow.currentShadow(), null);
  assert.equal(fs.existsSync(logFile()), false);
  assert.equal(shadow.summary().effective, "local");
  assert.equal(shadow.summary().comparisons, 0);
});

test("shadow answers exactly like local and records one comparison", async () => {
  const before = await find("zebraquark");
  setSetting("knowledge.backend", "shadow");
  shadow.configureForTests({ recall: async (...a) => { calls.push(a); return { ok: true, result: { hits: [hit(uriOf(ids.a)), hit(uriOf(ids.c)), hit(uriOf(ids.a)), hit("hoard://people/alias/x1"), hit("hoard://links/link/zzz")] } }; }, timeoutMs: 200 });
  const during = await find("zebraquark");
  assert.deepEqual(during, before);
  assert.equal(await shadow.currentShadow().drain(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "zebraquark");
  const [row] = rows();
  assert.deepEqual(row.local_ids, candidatesOf(before).map((p) => String(p.id)));
  assert.deepEqual(row.mopple_ids, [String(ids.a), String(ids.c)]);
  assert.equal(row.k, 8);
  assert.equal(row.filtered, false);
  assert.deepEqual(row.unmapped_mopple_uris, ["hoard://people/alias/x1"]);
  assert.deepEqual(row.missing_in_mopple, [String(ids.b)]);
  assert.deepEqual(row.missing_in_local, []);
  assert.equal(row.overlap_at_k, Number((2 / 3).toFixed(4)));
  assert.equal(row.error, "");
  const sum = shadow.summary();
  assert.deepEqual([sum.backend, sum.effective, sum.comparisons, sum.mean_overlap, sum.errors, sum.mopple_reachable, sum.dropped], ["shadow", "shadow", 1, 0.6667, 0, true, 0]);
});

test("Mopple throwing, failing or hanging leaves the local answer unchanged and records the error", async () => {
  const local = await find("zebraquark");
  setSetting("knowledge.backend", "shadow");
  const modes = { throws: async () => { throw new Error("boom"); }, down: async () => ({ ok: false, kind: "hub_down", error: "x" }),
    sync: () => { throw new TypeError("sync"); }, hangs: () => new Promise(() => {}) };
  for (const [name, recall] of Object.entries(modes)) {
    shadow.configureForTests({ recall, timeoutMs: 100 });
    assert.deepEqual(await find("zebraquark"), local, name);
    assert.equal(await shadow.currentShadow().drain(2000), true, name);
    const sum = shadow.summary();
    assert.equal(sum.errors, 1, name);
    assert.equal(sum.mopple_reachable, false, name);
    assert.ok(sum.last_error, name);
    assert.equal(sum.mean_overlap, null, name);
  }
  assert.equal(rows().map((r) => r.error).filter(Boolean).length, 4);
  assert.equal(rows().find((r) => r.error === "timeout")?.mopple_ids.length, 0);
});

test("find_people answers while a shadow recall is waiting", { timeout: 10_000 }, async () => {
  const expected = await find("zebraquark");
  setSetting("knowledge.backend", "shadow");
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  shadow.configureForTests({
    recall: () => { started.resolve(); return gate.promise; },
    timeoutMs: 15_000,
  });
  try {
    const response = find("zebraquark");
    await started.promise;
    assert.deepEqual(await response, expected);
    assert.equal(shadow.summary().comparisons, 0);
  } finally {
    gate.resolve({ ok: true, result: { hits: [] } });
    await shadow.currentShadow()?.drain();
  }
});

test("malformed replies are errors and upstream error text is never persisted", async () => {
  setSetting("knowledge.backend", "shadow");
  const sensitive = "invented confidential name";
  const replies = [
    { ok: true, result: { unexpected: [] } },
    { ok: false, kind: sensitive, error: sensitive },
  ];
  shadow.configureForTests({ recall: async () => replies.shift() });
  for (let i = 0; i < 2; i++) await find("zebraquark");
  assert.equal(await shadow.currentShadow().drain(), true);
  assert.deepEqual(rows().map((row) => row.error), ["bad_response", "recall_failed"]);
  assert.equal(shadow.summary().mean_overlap, null);
  assert.ok(!fs.readFileSync(logFile(), "utf8").includes(sensitive));
});

test("the queue is bounded to 16, drops are counted, and the worker drains the rest", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const sh = new shadow.Shadow(s.dataDir, { recall: async () => { await gate; return { ok: true, result: { hits: [] } }; }, timeoutMs: 5000 });
  const accepted = Array.from({ length: 20 }, (_, i) => sh.submit(`q${i}`, [], 0));
  assert.equal(accepted.filter(Boolean).length, 16);
  assert.equal(sh.summary("shadow").dropped, 4);
  release();
  assert.equal(await sh.drain(), true);
  assert.equal(rows().length, 16);
  assert.equal(sh.summary("shadow").comparisons, 16);
});

test("the log is capped", async () => {
  const sh = new shadow.Shadow(s.dataDir, { recall: async () => ({ ok: true, result: { hits: [] } }), maxLines: 10 });
  for (let i = 0; i < 230; i++) { sh.submit(`q${i}`, [], 0); if (i % 10 === 9) await sh.drain(); }
  await sh.drain();
  const all = rows();
  assert.ok(all.length >= 10 && all.length <= 10 + 200, `kept ${all.length}`);
  assert.equal(all.at(-1).query_sha, createHash("sha256").update("q229").digest("hex").slice(0, 12));
  assert.equal(all.at(-1).query_len, 4);
  assert.ok(all.every((r) => !("query" in r)));
  assert.equal(fs.existsSync(logFile() + ".tmp"), false);
});

test("Mopple URIs map back to local person ids by the importer's rule", () => {
  for (const id of ["abc123", "A_b-9", "x", "p/1 a%b", String(ids.a)]) {
    assert.equal(shadow.personIdOf(uriOf(id)), id, id);
    assert.equal(shadow.personIdOf(shadow.personUri(id)), id, id);
  }
  assert.equal(shadow.personUri("a b/c!"), "hoard://people/person/a%20b%2Fc%21");
  for (const bad of ["hoard://people/alias/a1", "hoard://people/fact/f1", "hoard://people/person/", "hoard://people/person/a/b",
    "hoard://people/person/%E0%A4%A", "hoard://dorian/person/owner", "", null, 7]) assert.equal(shadow.personIdOf(bad), null, String(bad));
  assert.deepEqual(shadow.KINDS, ["person"]);
  assert.deepEqual(shadow.SCOPE, { sphere: "personal" });
});

test("the log holds ids, counts and timings only", async () => {
  setSetting("knowledge.backend", "shadow");
  shadow.configureForTests({ recall: async () => ({ ok: true, result: { hits: [hit(uriOf(ids.b)), hit("hoard://people/alias/h9")] } }), timeoutMs: 200 });
  await find("zebraquark");
  await shadow.currentShadow().drain();
  const text = fs.readFileSync(logFile(), "utf8");
  assert.ok(!text.includes("zebraquark"), "query text persisted");
  assert.equal(rows()[0].query_sha, createHash("sha256").update("zebraquark").digest("hex").slice(0, 12));
  for (const leak of ["Ulpiano", "Rosendo", "Casilda", "secret summary", "private note", "Hit Name", "hit body"]) assert.ok(!text.includes(leak), leak);
  assert.deepEqual(Object.keys(rows()[0]), ["ts", "query_sha", "query_len", "filtered", "local_ids", "mopple_ids", "overlap_at_k", "k", "missing_in_mopple",
    "missing_in_local", "unmapped_mopple_uris", "local_ms", "mopple_ms", "error"]);
});

test("the flag is validated, defaults to local and is reported by /api/health and /api/settings", async () => {
  assert.equal(getSetting("knowledge.backend"), "local");
  assert.equal((await s.call("GET", "/api/health")).body.knowledge.backend, "local");
  assert.equal((await s.call("GET", "/api/settings")).body.knowledge.backend, "local");
  for (const bad of [{ backend: "bogus" }, { backend: 1 }, {}, { backend: "shadow", extra: 1 }]) {
    const r = await s.call("POST", "/api/settings", { knowledge: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  assert.equal(getSetting("knowledge.backend"), "local");
  let r = await s.call("POST", "/api/settings", { knowledge: { backend: "mopple" } });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.knowledge.backend, r.body.knowledge.effective], ["mopple", "mopple"]);
  assert.equal(r.body.knowledge.reads, 0);
  r = await s.call("POST", "/api/settings", { knowledge: { backend: "shadow" } });
  assert.equal(r.body.knowledge.effective, "shadow");
  assert.equal((await s.call("GET", "/api/health")).body.knowledge.backend, "shadow");
  setSetting("knowledge.backend", "garbage");
  assert.equal(shadow.summary().effective, "local");
});

test("mopple hydrates live candidates through the API and agent, keeps exact names first and falls back", async () => {
  setSetting("knowledge.backend", "mopple");
  shadow.configureForTests({ recall: async () => ({ ok: true, result: { hits: [
    hit(uriOf("gone")), hit("hoard://other/person/1"), { ...hit(uriOf(ids.c)), name: "stale" }, hit(uriOf(ids.c))
  ] } }) });
  const result = candidatesOf(await find("lighthouse"));
  assert.deepEqual(result.map((p) => p.id), [ids.c]);
  assert.equal(result[0].name, PEOPLE[2][1]);
  assert.equal(candidatesOf(await find(PEOPLE[0][1], 1))[0].id, ids.a);
  assert.deepEqual((await s.call("GET", "/api/people?q=lighthouse")).body.map((p) => p.id), [ids.c]);
  assert.equal(shadow.summary().reads, 3);
  shadow.configureForTests({ recall: async () => { throw new Error("offline"); } });
  assert.equal(candidatesOf(await find("zebraquark")).length, 3);
  assert.equal(shadow.summary().fallbacks, 1);
});

test("mopple uses local results on empty central answers", async () => {
  const before = await find("zebraquark");
  setSetting("knowledge.backend", "mopple");
  assert.deepEqual(await find("zebraquark"), before);
  assert.equal(await shadow.currentShadow().drain(), true);
  assert.equal(calls.length, 1);
});
