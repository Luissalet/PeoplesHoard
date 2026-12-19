import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../server/app.js";
import { close } from "../server/db.js";

test("all link health route variants are passive on an empty profile", async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "people-link-"));
  const events = [];
  const request = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (new URL(url).pathname === "/api/events") {
      events.push(JSON.parse(options.body));
      return Promise.resolve(new Response("{}", { status: 200 }));
    }
    return request(url, options);
  });
  const previousEvents = process.env.HOARD_EVENTS;
  process.env.HOARD_EVENTS = "1";
  t.after(() => {
    if (previousEvents === undefined) delete process.env.HOARD_EVENTS;
    else process.env.HOARD_EVENTS = previousEvents;
  });
  const { app, token } = createApp({ dataDir, serveStatic: false });
  const server = await new Promise(resolve => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const { tools } = await (await fetch(base + "/api/agent/tools")).json();
  const probe = tools.find(row => row.name === "people_link_health");
  assert.equal(probe.annotations.readOnlyHint, true);
  assert.deepEqual(probe.inputSchema.required ?? [], []);
  const body = JSON.stringify({ name: probe.name, arguments: {} });
  const headers = { "content-type": "application/json" };
  assert.equal((await fetch(base + "/api/agent/call", { method: "POST", headers, body })).status, 401);
  assert.deepEqual(events, []);
  for (const route of ["/api/agent/call", "/api/agent/call/", "/api/agent/CALL", "/api/agent/CALL/"]) {
    const result = await fetch(base + route, {
      method: "POST", headers: { ...headers, authorization: "Bearer " + token }, body,
    });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { ok: true, app: "people", status: "ready" });
  }
  assert.deepEqual(events, []);
  const regularCall = await fetch(base + "/api/agent/call", {
    method: "POST", headers: { ...headers, authorization: "Bearer " + token },
    body: JSON.stringify({ name: "nonexistent_test_tool", arguments: {} }),
  });
  assert.equal(regularCall.status, 404);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "agent.call");
});
