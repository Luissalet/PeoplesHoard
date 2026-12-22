// Builds the Express app. server/index.js boots it; tests call createApp()
// with a temporary data directory and listen on a free port.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { init as initDb } from "./db.js";
import { installRoutes } from "./routes.js";
import { z } from "zod";
import { TOOLS, AGENT_INSTRUCTIONS, LINK_HEALTH } from "./agent-tools.js";
import * as family from "./hoard-link.js";
import { createGuard, makeAgentRoutes, installSpa, installErrorHandlers } from "./hoard-commons/express.js";
import { readOrCreateToken, resolveDataDir as commonDataDir } from "./hoard-commons/server.js";
import { changeAgenda } from "./agenda-change.js";
import { agendaItems } from "./agenda.js";
import { installPersonRelated } from "./related.js";
import { installOpen } from "./hoard-commons/fam-open.js";
import { installPeopleMaterials } from "./family-materials.js";
import { installProposals } from "./hoard-commons/fam-proposals.js";
import { peopleProposals } from "./proposals.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { version } = require("../package.json");

export const ROOT = path.join(__dirname, "..");

export function resolveDataDir(env = process.env) {
  return commonDataDir("PEOPLE", ROOT, env);
}

export function createApp({ dataDir, dataDirConfigured = false, serveStatic = true, allowedHosts = process.env.PEOPLE_ALLOWED_HOSTS } = {}) {
  initDb(dataDir);
  // the token is stable across restarts, so an MCP bridge started earlier keeps working
  const token = readOrCreateToken(path.join(dataDir, "mcp-token"));
  // Hoard Link 0.4: this app on the family bus (agent.call events, calls to
  // siblings through the hub, the hoard_link block in /api/health).
  family.configure({ app: "people", dataDir });
  // What agents propose on a card waits in <data>/proposals.db until it is kept or discarded.
  const proposals = peopleProposals(TOOLS);

  const app = express();
  app.disable("x-powered-by");
  app.use(createGuard({ allowedHosts }));
  app.use(express.json({ limit: "10mb" }));
  installRoutes(app, { version, dataDirConfigured });
  makeAgentRoutes({ app: "people", tools: TOOLS, z, token, instructions: AGENT_INSTRUCTIONS, proposals,
    uncappedTools: ["export_interactions"], recordCall(name, ...details) {
      if (name !== LINK_HEALTH) family.recordCall(name, ...details);
    } }).install(app);
  // The family agenda (birthdays, follow-ups, commitments with a day): the hub asks with this app's own token.
  family.installAgenda(app, (from, to, sphere) => agendaItems(from, to, sphere), { change: changeAgenda });
  // «Related across the family» on the person card: the question is built here from the stored full name.
  installPersonRelated(app);
  // «Enlaces de la familia»: hoard:// URIs in the notes and the timeline open the exact place in the app that owns them
  // (resolve, describe and open relayed with this app's token; the page's script at /api/family/uri-links.js).
  installOpen(app);
  // What this app holds, a look at it and its export, for the hub's shelf and its routes between apps.
  installPeopleMaterials(app);
  installProposals(app, proposals);
  const DIST = path.join(ROOT, "dist");
  if (serveStatic) installSpa(app, DIST, { express }); // also answers a JSON 404 for unknown /api routes
  else app.all(/^\/api(\/.*)?$/, (req, res) => res.status(404).json({ error: "Not found.", code: "not_found" }));
  installErrorHandlers(app);
  return { app, token, version };
}
