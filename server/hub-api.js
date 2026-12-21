// The hub's own routes (things, exports, conversions) asked with this app's token. { status, data }; status null: no hub.
import fs from "node:fs";
import * as family from "./hoard-link.js";

export async function hubRequest(path, { method = "GET", body, timeoutMs = 8000 } = {}) {
  const { hub, tokenFile } = family.status();
  let token = "";
  try { token = fs.readFileSync(tokenFile, "utf8").trim(); } catch { /* the hub may accept anonymous reads */ }
  try {
    const res = await fetch(hub + path, { method, signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json().catch(() => null) };
  } catch (error) {
    return { status: null, data: { error: String(error?.message || error) } };
  }
}
