// «Related across the family» on the person card: the three routes, the minimal question (stored full name only),
// the imposed scope, the archived person who is never asked about, the guard, and the card mounting the element.
// The family memory is a fake hub; every person, note and number here is invented.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bootServer } from "./helpers.js";
import { startFakeHub } from "./fake-hub.js";
import { OWNERS } from "../server/hoard-commons/fam-services.js";
import { forget } from "../server/hoard-commons/fam-related.js";
import { relatedQuery } from "../server/related.js";
import { FamilyRelated, personUri, relatedAttributes } from "../client/src/family-related.js";

const RECALL = `${OWNERS.know}.mopple_recall`;
const SECRETS = ["Nota privadísima", "Resumen confidencial", "600 111 222", "ulpiano@example.test", "Villaficticia", "1971-04-04",
  "colecciona sellos", "Reunión en el muelle"];
let s, hub, ulpiano, archived;
const recalls = () => hub.state.calls.filter((c) => c.tool === "mopple_recall");
const hit = (uri, title, extra = {}) => ({ uri, title, kind: "note", snippet: `${title} con Zebraquark`, scope: { sphere: "personal" }, ...extra });

before(async () => {
  hub = await startFakeHub();
  process.env.HOARD_HUB_URL = hub.url;
  process.env.HOARD_EVENTS = "0";
  s = await bootServer();
  const made = await s.call("POST", "/api/people", { name: "Ulpiano Zebraquark", nickname: "Ulpi", summary: "Resumen confidencial",
    notes: "Nota privadísima", location: "Villaficticia", birthday: "1971-04-04", how_met: "Reunión en el muelle" });
  ulpiano = made.body.person ?? made.body;
  await s.call("POST", `/api/people/${ulpiano.id}/aliases`, { kind: "phone", value: "+34 600 111 222" });
  await s.call("POST", `/api/people/${ulpiano.id}/aliases`, { kind: "email", value: "ulpiano@example.test" });
  await s.call("POST", `/api/people/${ulpiano.id}/facts`, { key: "afición", value: "colecciona sellos" });
  await s.call("POST", `/api/people/${ulpiano.id}/interactions`, { channel: "call", summary: "Reunión en el muelle" });
  const other = await s.call("POST", "/api/people", { name: "Casilda Oculta", notes: "Nota privadísima", archived: true });
  archived = other.body.person ?? other.body;
});
after(async () => {
  await s.stop();
  await hub.stop();
  delete process.env.HOARD_HUB_URL;
  delete process.env.HOARD_EVENTS;
});
beforeEach(() => {
  forget();
  hub.state.calls.length = 0;
  hub.state.opens.length = 0;
  hub.state.tools = {};
  hub.state.apps = null;
  hub.state.open = null;
});

test("what the memory knows about a person is asked with the same few words, and never about an archived one", async () => {
  hub.state.tools[`${OWNERS.know}.mopple_known`] = () => ({ ok: true, names: [], facts: [{ text: "Vive cerca del muelle" }], notes: [] });
  hub.state.tools[`${OWNERS.know}.mopple_note`] = () => ({ ok: true, id: "n1" });
  const asked = await s.call("POST", "/api/family/known", { uri: personUri(ulpiano.id), title: "Otro título", text: "Nota privadísima", lang: "es" });
  assert.equal(asked.body.facts[0].text, "Vive cerca del muelle");
  const [call] = hub.state.calls.filter((c) => c.tool === "mopple_known");
  assert.equal(call.arguments.title, "Ulpiano Zebraquark");
  assert.equal(call.arguments.scope.sphere, "personal");
  assert.ok(!SECRETS.some((secret) => JSON.stringify(call.arguments).includes(secret)) && !JSON.stringify(call.arguments).includes("Otro título"));
  assert.deepEqual((await s.call("POST", "/api/family/known", { uri: personUri(archived.id) })).body, { ok: false, reason: "declined" });
  assert.equal((await s.call("POST", "/api/family/known/note", { uri: personUri(ulpiano.id), text: "Le gusta el muelle" })).body.ok, true);
  assert.equal((await s.call("POST", "/api/family/known/note", { uri: personUri(archived.id), text: "x" })).body.reason, "declined");
  assert.equal(hub.state.calls.length, 2);
  assert.equal((await fetch(`${s.base}/api/family/known.js`)).headers.get("content-type").split(";")[0], "application/javascript");
});

test("the question about a person is only its URI, full name and the personal sphere", () => {
  const q = relatedQuery({ ...ulpiano, notes: "Nota privadísima", summary: "Resumen confidencial" });
  assert.deepEqual(Object.keys(q).sort(), ["scope", "text", "title", "uri"]);
  assert.deepEqual(q, { uri: personUri(ulpiano.id), title: "Ulpiano Zebraquark", text: null, scope: { sphere: "personal" } });
  assert.equal(relatedQuery({ id: "x", name: "Nereo Fictapar", nickname: "  " }).text, null);
  assert.equal(personUri("a b/c'd"), "hoard://people/person/a%20b%2Fc%27d");
});

test("GET /api/family/related asks the memory with the stored full name only, in the imposed scope, and groups by app", async () => {
  hub.state.tools[RECALL] = () => ({ hits: [
    hit(personUri(ulpiano.id), "Ulpiano Zebraquark", { kind: "person" }),          // the person itself
    hit("hoard://people/fact/9", "Otro dato de People"),                           // this app
    hit("hoard://links/link/7", "Artículo sobre Zebraquark"),
    hit("hoard://talos/minutes/3", "Acta con Ulpi", { locator: "t=95" }),
    hit("hoard://links/link/8", "Otro enlace Zebraquark"),
    hit("hoard://kafka/document/5", "Documento de trabajo", { scope: { sphere: "work" } }), // another scope
  ] });
  hub.state.apps = [{ id: "links", name: "Links's Hoard", url: "http://127.0.0.1:5999" }];
  // the page tries to send more: a title, an excerpt and another scope; all of it is ignored
  const qs = new URLSearchParams({ uri: personUri(ulpiano.id), title: "Nota privadísima", text: "600 111 222 Villaficticia", scope: "work", limit: "6" });
  const r = await s.call("GET", `/api/family/related?${qs}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(recalls().length, 1);
  const args = recalls()[0].arguments;
  assert.equal(args.query, "Ulpiano Zebraquark");
  assert.deepEqual(args.scope, { sphere: "personal" });
  const sent = JSON.stringify(hub.state.calls);
  for (const secret of SECRETS) assert.ok(!sent.includes(secret), `sent ${secret}`);
  assert.ok(!sent.includes("+34"), "a phone number left the app");
  assert.deepEqual(r.body.items.map((i) => i.uri), ["hoard://links/link/7", "hoard://links/link/8", "hoard://talos/minutes/3"]);
  assert.deepEqual(r.body.apps.map((a) => [a.app, a.name, a.count]), [["links", "Links's Hoard", 2], ["talos", "Talos", 1]]);
});

test("a note or a phone number in the query fails this test (the guard on what leaves the app)", async () => {
  hub.state.tools[RECALL] = () => ({ hits: [] });
  const patched = await s.call("PATCH", `/api/people/${ulpiano.id}`, { notes: "Nota privadísima 600 111 222" });
  assert.ok(patched.status < 300, JSON.stringify(patched.body));
  const r = await s.call("GET", `/api/family/related?uri=${encodeURIComponent(personUri(ulpiano.id))}&text=${encodeURIComponent("Nota privadísima 600 111 222")}`);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.items.length, 0);
  const args = recalls()[0].arguments;
  assert.ok(!/nota|privad|600|111|222/i.test(args.query), args.query);
  assert.deepEqual(Object.keys(args.scope), ["sphere"]);
});

test("an archived person is declined on purpose: the memory is not asked", async () => {
  hub.state.tools[RECALL] = () => ({ hits: [hit("hoard://links/link/7", "No debería verse")] });
  const r = await s.call("GET", `/api/family/related?uri=${encodeURIComponent(personUri(archived.id))}&title=x`);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.ok, r.body.items, r.body.reason, r.body.detail], [false, [], "declined", "archived"]);
  assert.equal(recalls().length, 0);
});

test("no person, an unknown person or a URI of another app asks nothing and is declined (no Retry)", async () => {
  hub.state.tools[RECALL] = () => ({ hits: [] });
  for (const qs of ["title=Ulpiano", "uri=hoard%3A%2F%2Fpeople%2Fperson%2Fnadie", "uri=hoard%3A%2F%2Flinks%2Flink%2F7&title=Ulpiano"]) {
    const r = await s.call("GET", `/api/family/related?${qs}`);
    assert.equal(r.status, 200, qs);
    assert.deepEqual([r.body.ok, r.body.reason, r.body.detail], [false, "declined", "unknown_person"], qs);
  }
  assert.equal(recalls().length, 0);
});

test("the memory failing answers ok:false with a reason, quickly", async () => {
  hub.state.tools[RECALL] = () => ({ __error: { status: 503, error: "memory is restarting" } });
  const r = await s.call("GET", `/api/family/related?person=${encodeURIComponent(ulpiano.id)}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
  assert.ok(["memory_error", "memory_unavailable", "timeout", "error"].includes(r.body.reason), r.body.reason);
});

test("open relays the hub's /api/open; the element's script is served", async () => {
  hub.state.open = { url: "http://127.0.0.1:5999/#/link/7", app: "links", state: "running", exact: true };
  const r = await s.call("GET", "/api/family/related/open?uri=hoard%3A%2F%2Flinks%2Flink%2F7&locator=p%3D2");
  assert.deepEqual([r.body.ok, r.body.url, r.body.exact], [true, "http://127.0.0.1:5999/#/link/7", true]);
  assert.deepEqual(hub.state.opens, [{ uri: "hoard://links/link/7", locator: "p=2" }]);
  const js = await fetch(`${s.base}/api/family/related.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type"), /javascript/);
  const text = await js.text();
  assert.equal(text, fs.readFileSync(new URL("../server/hoard-commons/related.js", import.meta.url), "utf8"));
  assert.match(text, /customElements\.define\(TAG, HoardRelated\)/);
});

test("phone and email nicknames never reach the memory or the bus", async () => {
  process.env.HOARD_EVENTS = "1";
  try {
    hub.state.tools[RECALL] = () => ({ hits: [] });
    for (const nickname of ["600 111 222", "private@example.test", "@handle"]) {
      forget();
      await s.call("PATCH", `/api/people/${ulpiano.id}`, { nickname });
      const result = await s.call("GET", `/api/family/related?person=${ulpiano.id}`);
      assert.equal(result.body.ok, true);
      assert.equal(recalls().at(-1).arguments.query, "Ulpiano Zebraquark");
      assert.ok(!JSON.stringify(hub.state).includes(nickname));
    }
  } finally {
    process.env.HOARD_EVENTS = "0";
  }
});

test("incomplete names and contact identifiers in the name field are declined", async () => {
  hub.state.tools[RECALL] = () => ({ hits: [] });
  for (const name of ["Ulpiano", "Ulpiano de la", "Ulpiano Ulpiano", "Ulpiano private@example.test", "Ulpiano 100"]) {
    const { body: person } = await s.call("POST", "/api/people", { name });
    const result = await s.call("GET", `/api/family/related?person=${person.id}`);
    assert.deepEqual([result.body.reason, result.body.detail], ["declined", "name_too_short"], name);
  }
  assert.equal(recalls().length, 0);
});

test("a reply after 2.5 seconds succeeds and the warm lookup reuses it", async () => {
  hub.state.tools[RECALL] = async () => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return { hits: [] };
  };
  const path = `/api/family/related?person=${ulpiano.id}`;
  assert.equal((await s.call("GET", path)).body.ok, true);
  assert.equal((await s.call("GET", path)).body.cached, true);
  assert.equal(recalls().length, 1);
});

test("related links strip destinations outside the local web", async () => {
  for (const url of ["https://outside.example", "file:///example", "javascript:void(0)", "http://localhost@outside.example"]) {
    forget();
    hub.state.apps = [{ id: "links", name: "Enlaces de prueba", url }];
    hub.state.tools[RECALL] = () => ({ hits: [hit("hoard://links/link/7", "Ejemplo sintético")] });
    hub.state.open = { ok: true, app: "links", url, exact: true };
    const related = await s.call("GET", `/api/family/related?person=${ulpiano.id}`);
    assert.equal(related.body.apps[0].url, "", url);
    const resolved = await s.call("GET", "/api/family/related/open?uri=hoard%3A%2F%2Flinks%2Flink%2F7");
    assert.equal(resolved.body.ok, false, url);
    assert.equal(resolved.body.url, undefined, url);
  }
});

test("the routes sit behind the request guard", async () => {
  hub.state.tools[RECALL] = () => ({ hits: [] });
  const url = new URL(s.base);
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: url.hostname, port: url.port, path: `/api/family/related?person=${ulpiano.id}`,
      headers: { host: "evil.example", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" } },
    (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    req.on("error", reject);
    req.end();
  });
  assert.ok(status >= 400, String(status));
  assert.equal(recalls().length, 0);
});

test("the person card mounts <hoard-related> with the URI only, and marks an archived person private", () => {
  const html = renderToStaticMarkup(createElement(FamilyRelated, { person: ulpiano }));
  assert.match(html, /<hoard-related uri="hoard:\/\/people\/person\/[^"]+" lang="es" limit="6" private-label="Elemento privado: no se consulta la memoria\."><\/hoard-related>/);
  assert.ok(!html.includes("data-private"));
  for (const word of ["Ulpiano", "Ulpi", "Zebraquark"]) assert.ok(!html.includes(word), word);
  assert.deepEqual(Object.keys(relatedAttributes(ulpiano)), ["uri", "lang", "limit", "private-label"]);
  assert.equal(relatedAttributes(ulpiano, "en")["private-label"], "Private item: the memory is not asked.");
  assert.ok(!/ title=/.test(html) && !html.includes(" key="));
  const hidden = renderToStaticMarkup(createElement(FamilyRelated, { person: { ...ulpiano, archived: true } }));
  assert.match(hidden, /data-private=""/);
});
