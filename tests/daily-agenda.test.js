import { test } from "node:test";
import assert from "node:assert/strict";
import { bootServer } from "./helpers.js";
import { addDays, today } from "../server/dates.js";

test("the daily agenda includes today's dates, overdue and due work, and follow-ups through HTTP and MCP", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const { body: person } = await server.call("POST", "/api/people", {
    name: "Persona inventada", birthday: `--${day.slice(5)}`, contact_every_days: 14,
  });
  const { body: due } = await server.call("POST", "/api/reminders", { text: "Recordatorio anterior", due: addDays(day, -1) });
  const { body: future } = await server.call("POST", "/api/reminders", { text: "Recordatorio futuro", due: addDays(day, 1) });
  const { body: { commitment } } = await server.call("POST", "/api/commitments", { text: "Compromiso ficticio", direction: "i_owe", due: day });
  const { body: { context } } = await server.call("POST", "/api/contexts", { name: "Grupo inventado", kind: "group" });
  const { body: { item } } = await server.call("POST", `/api/contexts/${context.id}/items`, { kind: "plan", text: "Plan ficticio", due: day });

  const { body: report } = await server.call("GET", "/api/upcoming?days=7");
  assert.equal(report.as_of, day);
  assert.deepEqual(report.daily.map(({ kind, id }) => [kind, id]), [
    ["reminder", due.id], ["commitment", commitment.id], ["context-item", item.id],
    ["birthday", person.id], ["followup", person.id],
  ]);
  assert.ok(report.reminders.some((reminder) => reminder.id === future.id));

  const { body: agent } = await server.agent("upcoming", { days: 7 });
  assert.deepEqual(agent.daily, report.daily);
});

test("the family agenda links to a specific commitment or plan", async (t) => {
  const server = await bootServer();
  t.after(() => server.stop());
  const day = today();
  const { body: { commitment } } = await server.call("POST", "/api/commitments", { text: "Compromiso ficticio", direction: "i_owe", due: day });
  const { body: { context } } = await server.call("POST", "/api/contexts", { name: "Contexto inventado", kind: "group" });
  const { body: { item } } = await server.call("POST", `/api/contexts/${context.id}/items`, { kind: "plan", text: "Plan ficticio", due: day });

  const { body } = await server.call("GET", `/api/family/agenda?from=${day}&to=${day}`, undefined, { Authorization: `Bearer ${server.token}` });
  const urls = body.items.map((row) => new URL(row.url).hash);
  assert.ok(urls.includes(`#/compromisos?marcar=commitment-${commitment.id}`));
  assert.ok(urls.includes(`#/contextos/${context.id}?marcar=context-item-${item.id}`));
});
