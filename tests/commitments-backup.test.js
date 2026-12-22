// The backup file carries commitments (with who and why) and a restore into an empty book brings them back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../server/db.js";
import { bootServer } from "./helpers.js";

test("export carries commitments and import restores them with their people and status", async () => {
  const source = await bootServer();
  const marta = (await source.call("POST", "/api/people", { name: "Marta Lozano" })).body;
  await source.call("POST", "/api/commitments", { direction: "i_owe", person_id: marta.id, text: "Mandarle las fotos", due: "2031-05-02", source_kind: "text", source_ref: "x", source_quote: "te las mando" });
  const done = (await source.call("POST", "/api/commitments", { direction: "owed_to_me", person_id: marta.id, text: "Devolverme el libro" })).body.commitment;
  await source.call("PATCH", `/api/commitments/${done.id}`, { status: "done" });
  await source.call("POST", "/api/commitments", { direction: "i_owe", person_name_raw: "El del taller", text: "Pagar la factura" });
  const backup = (await source.call("GET", "/api/export")).body;
  assert.equal(backup.commitments.length, 3);
  await source.stop();

  const fresh = await bootServer();
  try {
    const result = await fresh.call("POST", "/api/import", backup);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.commitments, 3);
    const restored = (await fresh.call("GET", "/api/commitments?status=all")).body.commitments;
    assert.equal(restored.length, 3);
    const photos = restored.find((c) => c.text === "Mandarle las fotos");
    assert.equal(photos.person_name, "Marta Lozano");
    assert.equal(photos.due, "2031-05-02");
    assert.deepEqual(photos.source, { kind: "text", ref: "x", quote: "te las mando" });
    assert.equal(restored.find((c) => c.text === "Devolverme el libro").status, "done");
    assert.equal(restored.find((c) => c.text === "Pagar la factura").person_name, "El del taller");
    // an old backup without commitments still imports
    const { commitments, ...old } = backup;
    assert.equal((await fresh.call("POST", "/api/import", old)).status, 200);
  } finally {
    await fresh.stop();
  }
});

test("the backup brings back what is kept beside a person and how a commitment was delivered", async () => {
  const source = await bootServer();
  const marta = (await source.call("POST", "/api/people", { name: "Marta Lozano" })).body;
  const promised = (await source.call("POST", "/api/commitments", { direction: "i_owe", person_id: marta.id, text: "Mandarle el contrato" })).body.commitment;
  await source.call("POST", `/api/people/${marta.id}/things`, { uri: "hoard://kafka/document/d_1", title: "Contrato", type: "document", note: "El del piso" });
  db().prepare("INSERT INTO commitment_deliveries (id, commitment_id, uri, title, state, to_address, created_at) VALUES ('x', ?, 'hoard://kafka/document/d_1', 'Contrato', 'sent', 'marta@example.com', '2026-12-20T10:00:00Z')").run(promised.id);
  const backup = (await source.call("GET", "/api/export")).body;
  await source.stop();

  const fresh = await bootServer();
  try {
    const { body } = await fresh.call("POST", "/api/import", backup);
    assert.deepEqual([body.person_things, body.commitment_deliveries], [1, 1], JSON.stringify(body));
    const again = (await fresh.call("GET", "/api/export")).body;
    assert.deepEqual([again.person_things[0].title, again.person_things[0].note, again.person_things[0].person_id], ["Contrato", "El del piso", again.people[0].id]);
    assert.deepEqual([again.commitment_deliveries[0].commitment_id, again.commitment_deliveries[0].state], [again.commitments[0].id, "sent"]);
  } finally { await fresh.stop(); }
});
