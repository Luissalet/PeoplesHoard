import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.js";
import { close } from "../server/db.js";
import { callTool } from "../server/agent-tools.js";
import * as family from "../server/hoard-link.js";

// a hub with two things, one that converts, and a mail account
const mails = [];
let hub, app, base, dir, polls = 0;
const THINGS = [
  { uri: "hoard://kafka/document/7", app: "kafka", app_name: "Kafka", title: "Contrato con Berta Lago", type: "document", summary: "3 páginas", updated: "2026-12-01T10:00:00Z" },
  { uri: "hoard://people/person/x", app: "people", title: "Berta Lago", type: "contact", updated: "2026-12-02T10:00:00Z" },
];
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "people-things-"));
  const pdf = path.join(dir, "Contrato.pdf");
  fs.writeFileSync(pdf, "%PDF-1.4");
  hub = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const url = new URL(req.url, "http://x"), body = raw ? JSON.parse(raw) : {};
      const say = (status, data) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
      if (url.pathname === "/api/things") return say(200, { ok: true, things: THINGS });
      if (url.pathname === "/api/things/one") return say(200, { ok: true, ...THINGS[0] });
      if (url.pathname === "/api/things/material") {
        if (url.searchParams.get("type") === "document/docx") return say(406, { ok: false, reason: "no_format", formats: ["document/pdf"] });
        return say(200, { ok: true, title: "Contrato con Berta Lago", name: "Contrato.pdf", type: "document/pdf", path: pdf });
      }
      if (url.pathname === "/api/materials/convert") return say(200, polls++ ? { ok: true, id: "c1", state: "done", result: { path: pdf, title: "Contrato", type: "document/docx" } } : { ok: true, id: "c1", state: "running" });
      if (url.pathname === "/api/mail/compose") { mails.push(body); return say(200, { ok: true, state: "drafted" }); }
      return say(404, { ok: false });
    });
  });
  await new Promise((done) => { hub.listen(0, "127.0.0.1", done); });
  const made = createApp({ dataDir: dir, serveStatic: false });
  family.configure({ app: "people", dataDir: dir, hub: `http://127.0.0.1:${hub.address().port}` });
  await new Promise((done) => { app = made.app.listen(0, "127.0.0.1", done); });
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); hub.close(); close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("things of other apps are found by name, kept beside the person and follow a merge", async () => {
  const { person } = await callTool("upsert_person", { name: "Berta Lago" });
  const seen = await callTool("person_things", { person: person.id });
  assert.deepEqual(seen.found.map((t) => t.uri), ["hoard://kafka/document/7"], "her own card is not one of the things between you");
  await callTool("person_things", { action: "keep", person: person.id, uri: "hoard://kafka/document/7", note: "el firmado" });
  const after = await (await fetch(`${base}/api/people/${person.id}/things`)).json();
  assert.equal(after.kept[0].title, "Contrato con Berta Lago");
  assert.equal(after.kept[0].note, "el firmado");
  assert.equal(after.found.length, 0);
  const { person: twin } = await callTool("upsert_person", { name: "Berta L." });
  await callTool("merge_people", { keep_id: twin.id, drop_id: person.id });
  assert.equal((await callTool("person_things", { person: twin.id })).kept.length, 1);
});

test("a commitment is delivered with the thing attached, in the format asked for, as a draft", async () => {
  const { person } = await callTool("upsert_person", { name: "Darío Mena" });
  const { commitment } = await callTool("commitment_add", { direction: "i_owe", person: person.id, text: "Mandarle el contrato" });
  await assert.rejects(callTool("commitment_deliver", { id: commitment.id, uri: "hoard://kafka/document/7" }), /Falta el correo de Darío Mena/);
  await callTool("add_alias", { person: person.id, kind: "email", value: "dario@ejemplo.es" });
  const out = await callTool("commitment_deliver", { id: commitment.id, uri: "hoard://kafka/document/7", format: "document/docx", done: true });
  assert.equal(out.status, "draft");
  assert.equal(out.commitment.status, "done");
  assert.deepEqual([mails[0].to, mails[0].mode, path.basename(mails[0].attachments[0])], [["dario@ejemplo.es"], "draft", "Contrato.pdf"]);
  assert.match(mails[0].body, /^Hola, Darío:/);
  assert.equal((await callTool("person_things", { person: person.id })).kept[0].uri, "hoard://kafka/document/7");
});

test("what someone owes is asked for, and it closes with what they gave", async () => {
  const { person } = await callTool("upsert_person", { name: "Eva Roldán" });
  await callTool("add_alias", { person: person.id, kind: "email", value: "eva@ejemplo.es" });
  const { commitment } = await callTool("commitment_add", { direction: "owed_to_me", person: person.id, text: "Enviarme los planos" });
  const asked = await callTool("commitment_deliver", { id: commitment.id });
  assert.match(asked.message, /¿Cómo vas con esto\? «Enviarme los planos»/);
  const settled = await callTool("commitment_done", { id: commitment.id, uri: "hoard://kafka/document/7" });
  assert.equal(settled.commitment.status, "done");
  assert.equal(settled.delivery.state, "handed");
});
