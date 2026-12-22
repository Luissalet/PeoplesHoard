// «Related across the family» on a person card: what the other apps of the family know about this person.
//
// The question is built here, on the server, from the stored person; whatever the page sends besides the person's
// URI is ignored. Only a stored full name leaves the app: never the summary, the notes, the aliases (phones,
// e-mails, handles), the facts, dates, places, circles or the timeline. The scope is imposed: always the sphere the
// family memory's importer files People in (personal), whatever `scope` the request carries. An archived person is
// private: the memory is not asked (the page marks the block with data-private as well, so it does not even ask here).
import {
  related, relatedScript, declined, fold, STOPWORDS, RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH, DEFAULT_LIMIT, MAX_LIMIT,
} from "./hoard-commons/fam-related.js";
import { openTarget } from "./hoard-commons/fam-open.js";
import { installKnown, known, note, PATH as KNOWN_PATH } from "./hoard-commons/fam-known.js";
import { getPerson } from "./people.js";
import { personIdOf, personUri, SCOPE } from "./mopple-shadow.js";

export { RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH };
export const RELATED_SCOPE = Object.freeze({ ...SCOPE });

const one = (v) => (Array.isArray(v) ? v[0] : v);

/** A bare first name or a contact identifier makes a poor search and may leak private data. */
export function relatedQuery(person) {
  const title = String(person.name || "").trim();
  if (!/^[\p{L}\p{M} .’'-]+$/u.test(title)) return null;
  const terms = new Set((fold(title).match(/\p{L}{2,}/gu) || []).filter((word) => !STOPWORDS.has(word)));
  if (terms.size < 2) return null;
  return { uri: personUri(person.id), title, text: null, scope: { ...RELATED_SCOPE } };
}

function localAddress(value, hostname) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const ownHost = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
      && (host === ownHost || host === "localhost" || host === "::1" || /^127\./.test(host));
  } catch {
    return false;
  }
}

/** The person a request is about: `uri` (hoard://people/person/<id>) or `person` (<id>); null when it names nobody. */
export function personOfRequest(query = {}) {
  const uri = String(one(query.uri) || "").trim();
  const id = uri ? personIdOf(uri) : String(one(query.person) || "").trim() || null;
  return id ? getPerson(id) : null;
}

/**
 * GET /api/family/related, /api/family/related/open and /api/family/related.js, and what the memory already knows about the
 * person (/api/family/known), asked with the same few words. Call it before installSpa.
 * `ask` / `open` default to the shared package's related() / openTarget() (tests pass fakes only when they must).
 */
export function installPersonRelated(app, { ask = related, open = openTarget, tell = known, write = note, timeoutS = 5 } = {}) {
  app.get(RELATED_PATH, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const person = personOfRequest(req.query || {});
    // refused on purpose (the element stays silent, with its private-label, and offers no Retry): nobody named, or an
    // archived person (private: the memory is not asked)
    if (!person) return res.json(declined("unknown_person"));
    if (person.archived) return res.json(declined("archived"));
    const query = relatedQuery(person);
    if (!query) return res.json(declined("name_too_short"));
    const wanted = Number(one(req.query.limit));
    const limit = Number.isFinite(wanted) && wanted > 0 ? Math.min(MAX_LIMIT, Math.trunc(wanted)) : DEFAULT_LIMIT;
    const answer = await ask({ ...query, limit, timeoutS });
    const apps = answer.apps.map((app) => ({
      ...app, url: localAddress(app.url, req.hostname) ? app.url : "",
    }));
    res.json({ ...answer, apps });
  });
  app.get(RELATED_PATH + OPEN_SUFFIX, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const target = await open(one(req.query.uri), one(req.query.locator) || null, { timeoutS });
    res.json(target.ok && !localAddress(target.url, req.hostname) ? { ok: false, reason: "nonlocal_target" } : target);
  });
  app.get(SCRIPT_PATH, (req, res) => {
    res.set("Cache-Control", "no-cache").type("application/javascript").send(relatedScript());
  });
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});
  app.post(KNOWN_PATH, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { uri, parts, limit, lang } = body(req), person = personOfRequest({ uri });
    const query = person && !person.archived ? relatedQuery(person) : null;
    return res.json(query ? await tell({ uri: query.uri, title: query.title, scope: query.scope, parts, limit, lang, timeoutS: 2.5 }) : { ok: false, reason: "declined" });
  });
  app.post(`${KNOWN_PATH}/note`, async (req, res) => {
    const { uri, text } = body(req), person = personOfRequest({ uri });
    return res.set("Cache-Control", "no-store").json(person && !person.archived ? await write(personUri(person.id), text, { about: person.name }) : { ok: false, reason: "declined" });
  });
  installKnown(app, { scope: { ...RELATED_SCOPE } });             // the element's script and settling a figure; the two above win
  return { installed: true, path: RELATED_PATH, script: SCRIPT_PATH };
}
