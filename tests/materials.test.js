import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.js";
import { close } from "../server/db.js";
import { callTool, TOOLS } from "../server/agent-tools.js";
import { checkTools, probe, readDeclaration } from "../server/hoard-commons/materials.js";
import { toolCatalogue } from "./tool-catalogue.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let server, base, token, dir;
const ask = async (route) => { const r = await fetch(base + route, { headers: { authorization: `Bearer ${token}` } }); return { status: r.status, body: await r.json() }; };
const material = (uri, type) => ask(`/api/family/material?uri=${encodeURIComponent(uri)}&type=${encodeURIComponent(type)}`);

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "people-materials-"));
  const made = createApp({ dataDir: dir, serveStatic: false });
  token = made.token;
  await new Promise((done) => { server = made.app.listen(0, "127.0.0.1", done); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); close(); fs.rmSync(dir, { recursive: true, force: true }); });

const declaration = readDeclaration(JSON.parse(fs.readFileSync(new URL("../faustus-plugin.json", import.meta.url), "utf8")));

test("the manifest's materials are valid and every tool they name takes what they give it", () => {
  assert.deepEqual(declaration.errors, []);
  assert.deepEqual(checkTools(declaration, toolCatalogue(TOOLS)), []);
});

test("a contact from another app fills the person it matches and creates the one it does not", async () => {
  const made = await callTool("contact_receive", { contact: { nombre: "Berta Lago", correo: "berta@ejemplo.es", empresa: "Taller Lago", ciudad: "Vigo" } });
  assert.equal(made.action, "create");
  assert.equal(made.person.location, "Vigo");
  const again = await callTool("contact_receive", { contact: { full_name: "B. Lago", email: "Berta@ejemplo.es", phone: "+34 600 100 200", birthday: "1990-04-05", city: "Lugo" } });
  assert.equal(again.person_id, made.person_id);
  assert.equal(again.person.birthday, "1990-04-05");
  assert.equal(again.person.location, "Vigo", "what the book already says stays");
});

test("a deadline becomes one reminder that follows its origin, a task without a day waits unassigned", async () => {
  const uri = "hoard://kafka/deadline/9";
  const one = await callTool("agenda_receive", { item: { title: "Presentar la declaración", deadline: "2027-01-20" }, uri });
  const two = await callTool("agenda_receive", { item: { title: "Presentar la declaración", deadline: "2027-01-25" }, uri });
  assert.equal(two.first.id, one.first.id);
  assert.equal((await ask(`/api/reminders/${one.first.id}`)).body.due, "2027-01-25");
  assert.equal((await callTool("agenda_receive", { item: { text: "Pintar la valla" } })).first.kind, "context-item");
  const ics = (await material(one.first.uri, "deadline/ics")).body.text;
  assert.match(ics, /DTSTART;VALUE=DATE:20270125/);
  assert.equal((await callTool("agenda_receive", { ics, uri: "hoard://people/reminder/otro" })).first.due, "2027-01-25");
});

test("a photo travels with the contact and the person's revision follows the content, not the last contact", async () => {
  const { person } = await callTool("upsert_person", { name: "Ciro Paz" });
  const uri = `hoard://people/person/${person.id}`;
  const revision = async () => (await ask(`/api/family/things?uri=${encodeURIComponent(uri)}`)).body.things[0].revision;
  const first = await revision();
  await callTool("log_interaction", { person: person.id, summary: "Café" });
  assert.equal(await revision(), first);
  const file = path.join(dir, "cara.png");
  fs.writeFileSync(file, PNG);
  await callTool("person_photo_set", { person: person.id, path: file });
  assert.notEqual(await revision(), first);
  const photo = await fetch(`${base}/api/people/${person.id}/photo`);
  assert.match(photo.headers.get("content-type"), /^image\//);
  const card = (await material(uri, "contact/vcf")).body.text;
  assert.match(card, /PHOTO:data:image\//);
  await callTool("delete_person", { id: person.id });
  assert.equal(fs.readdirSync(path.join(dir, "photos")).length, 0);
  const back = await callTool("import_people_vcard", { text: card, apply: true });
  assert.ok((await ask(`/api/people/${back.items[0].person_id}`)).body.photo);
});

test("a drawing in SVG is a photo too, with or without a program that turns it into pixels", async () => {
  const { person } = await callTool("upsert_person", { name: "Delia Roca" });
  const uri = `hoard://people/person/${person.id}`;
  const file = path.join(dir, "retrato.svg");
  fs.writeFileSync(file, '<?xml version="1.0"?>\n<!-- a face -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><circle cx="4" cy="4" r="3"/></svg>');
  const before = process.env.FFMPEG_PATH;
  process.env.FFMPEG_PATH = path.join(dir, "no-such-program");
  try { await callTool("person_photo_set", { person: person.id, path: file }); } finally { if (before === undefined) delete process.env.FFMPEG_PATH; else process.env.FFMPEG_PATH = before; }
  const photo = await fetch(`${base}/api/people/${person.id}/photo`);
  assert.match(photo.headers.get("content-type"), /^image\/svg\+xml/);
  assert.match(photo.headers.get("content-security-policy"), /sandbox/);
  const { formats } = (await ask(`/api/family/things?uri=${encodeURIComponent(uri)}`)).body.things[0];
  assert.ok(formats.includes("image/svg"));
  assert.equal((await material(uri, "image/svg")).status, 200);
  assert.match((await material(uri, "contact/vcf")).body.text.replace(/\r?\n /g, ""), /PHOTO:data:image\/svg\+xml;base64,/);
  await assert.rejects(async () => { fs.writeFileSync(file, "<html><svg></svg></html>"); const r = await callTool("person_photo_set", { person: person.id, path: file }); if (r.error) throw new Error(r.error); });
  await callTool("delete_person", { id: person.id });
});

test("a product becomes a gift idea with its page and its price", async () => {
  const { gift } = await callTool("gift_idea_add", { person: "Berta Lago", product: { name: "Molinillo", url: "https://ejemplo.es/m", price: "39,90 €" } });
  assert.deepEqual([gift.idea, gift.url, gift.budget], ["Molinillo", "https://ejemplo.es/m", 39.9]);
});

test("every kind lists, previews and exports in all its formats", async () => {
  await callTool("commitment_add", { direction: "i_owe", person: "Berta Lago", text: "Enviarle el presupuesto", due: "2027-02-01" });
  await callTool("context_capture", { text: "Cena con Berta", person: "Berta Lago", kind: "plan", due: "2027-01-09", url: "https://ejemplo.es/cena" });
  assert.deepEqual(await probe(base, token, declaration, () => {}), []);
});
