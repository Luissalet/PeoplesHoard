// «Enlaces de la familia» in People: the open/describe routes and the script (server/hoard-commons/fam-open.js), mounted
// before the single page app and behind the request guard, and the blocks of the person card that link the URIs of the
// notes and the timeline (never for an archived person). The hub is a fake; all data is invented.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bootServer } from "./helpers.js";
import { startFakeHub } from "./fake-hub.js";
import { forget } from "../server/hoard-commons/fam-open.js";
import { FamilyLinks, FamilyLinksOf, urisIn } from "../client/src/family-links.js";

const URI = "hoard://kafka/document/41";
let s, hub;

before(async () => {
  hub = await startFakeHub();
  process.env.HOARD_HUB_URL = hub.url;
  process.env.HOARD_EVENTS = "0";
  s = await bootServer();
});
after(async () => {
  await s.stop();
  await hub.stop();
  delete process.env.HOARD_HUB_URL;
  delete process.env.HOARD_EVENTS;
});
beforeEach(() => {
  forget();
  hub.state.opens.length = 0;
  hub.state.open = null;
  hub.state.apps = null;
});

test("GET /api/family/open resolves through the hub with this app's token", async () => {
  hub.state.open = { ok: true, url: "http://127.0.0.1:5200/#/documentos/41?p=3", app: "kafka", state: "running", exact: true, action: "open" };
  const r = await s.call("GET", `/api/family/open?uri=${encodeURIComponent(URI)}&locator=page%3A3`);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.ok, r.body.url, r.body.exact, r.body.app], [true, "http://127.0.0.1:5200/#/documentos/41?p=3", true, "kafka"]);
  assert.deepEqual(hub.state.opens, [{ uri: URI, locator: "page:3" }]);
});

test("a malformed URI is refused before anyone is asked", async () => {
  for (const path of ["/api/family/open?uri=not%20a%20uri", "/api/family/open/describe?uri=http%3A%2F%2Fx"]) {
    const r = await s.call("GET", path);
    assert.equal(r.status, 400, path);
    assert.deepEqual(r.body, { ok: false, reason: "bad_uri" });
  }
  assert.equal(hub.state.opens.length, 0);
});

test("describe names the app and type even without the memory", async () => {
  const r = await s.call("GET", `/api/family/open/describe?uri=${encodeURIComponent(URI)}`);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.uri, r.body.app, r.body.kind, r.body.id, r.body.known], [URI, "kafka", "document", "41", false]);
});

test("the script is served (not the page) and the routes sit before the single page app", async () => {
  const js = await fetch(`${s.base}/api/family/uri-links.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type"), /javascript/);
  const text = await js.text();
  assert.equal(text, fs.readFileSync(new URL("../server/hoard-commons/uri-links.js", import.meta.url), "utf8"));
  const app = fs.readFileSync(new URL("../server/app.js", import.meta.url), "utf8");
  assert.ok(app.indexOf("installOpen(app)") > 0 && app.indexOf("installOpen(app)") < app.indexOf("installSpa(app"));
});

test("the routes sit behind the request guard", async () => {
  const url = new URL(s.base);
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: url.hostname, port: url.port, path: `/api/family/open?uri=${encodeURIComponent(URI)}`,
      headers: { host: "evil.example", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" } },
    (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
    req.on("error", reject);
    req.end();
  });
  assert.ok(status >= 400, String(status));
  assert.equal(hub.state.opens.length, 0);
});

test("the blocks: linked text, the URIs of a field being edited, and nothing linked for an archived person", () => {
  assert.deepEqual(urisIn(`Ver ${URI}#page:3, y luego ${URI}#page:3. Y hoard://links/link/7.`), [`${URI}#page:3`, "hoard://links/link/7"]);
  assert.deepEqual(urisIn("sin enlaces"), []);
  const linked = renderToStaticMarkup(createElement(FamilyLinks, { text: `Habló de ${URI}`, className: "x" }));
  assert.equal(linked, `<p data-family-links="" class="x">Habló de ${URI}</p>`);
  const off = renderToStaticMarkup(createElement(FamilyLinks, { text: `Habló de ${URI}`, off: true }));
  assert.match(off, /data-hoard-links="off"/);
  assert.equal(renderToStaticMarkup(createElement(FamilyLinksOf, { text: "Nota sin enlaces", label: "Enlaces" })), "");
  const of = renderToStaticMarkup(createElement(FamilyLinksOf, { text: `Nota con ${URI}. Fin`, label: "Enlaces de las notas" }));
  assert.match(of, new RegExp(`data-links-of=""[^>]*>Enlaces de las notas: ${URI.replace(/[/.]/g, "\\$&")}</p>`));
  const page = fs.readFileSync(new URL("../client/src/pages/Persona.jsx", import.meta.url), "utf8");
  assert.match(page, /<FamilyLinksOf text=\{notesDraft \?\? person\.notes\} label="Enlaces de las notas" off=\{!!person\.archived\} \/>/);
  const sections = fs.readFileSync(new URL("../client/src/components/PersonSections.jsx", import.meta.url), "utf8");
  assert.match(sections, /<FamilyLinks text=\{i\.summary\} off=\{!!person\.archived\}/);
  const history = fs.readFileSync(new URL("../client/src/components/InteractionHistory.jsx", import.meta.url), "utf8");
  assert.match(history, /off=\{!!row\.person_archived\}/);
});