// «Related across the family» on a person card: what the other apps of the family know about this person.
//
// The question is built here, on the server, from the stored person; whatever the page sends besides the person's
// URI is ignored. Only the name and the nickname leave the app: never the summary, the notes, the aliases (phones,
// e-mails, handles), the facts, dates, places, circles or the timeline. The scope is imposed: always the sphere the
// family memory's importer files People in (personal), whatever `scope` the request carries. An archived person is
// private: the memory is not asked (the page marks the block with data-private as well, so it does not even ask here).
import {
  related, openTarget, relatedScript, declined, RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH, DEFAULT_LIMIT, MAX_LIMIT,
} from "./hoard-commons/fam-related.js";
import { getPerson } from "./people.js";
import { personIdOf, personUri, SCOPE } from "./mopple-shadow.js";

export { RELATED_PATH, OPEN_SUFFIX, SCRIPT_PATH };
export const RELATED_SCOPE = Object.freeze({ ...SCOPE });

const one = (v) => (Array.isArray(v) ? v[0] : v);

/** The whole question about `person` sent to the family memory: its URI, the name as title, the nickname as the only text. */
export function relatedQuery(person) {
  const nickname = String(person.nickname || "").trim();
  return { uri: personUri(person.id), title: String(person.name || "").trim(), text: nickname || null, scope: { ...RELATED_SCOPE } };
}

/** The person a request is about: `uri` (hoard://people/person/<id>) or `person` (<id>); null when it names nobody. */
export function personOfRequest(query = {}) {
  const uri = String(one(query.uri) || "").trim();
  const id = uri ? personIdOf(uri) : String(one(query.person) || "").trim() || null;
  return id ? getPerson(id) : null;
}

/**
 * GET /api/family/related, /api/family/related/open and /api/family/related.js. Call it before installSpa.
 * `ask` / `open` default to the shared package's related() / openTarget() (tests pass fakes only when they must).
 */
export function installPersonRelated(app, { ask = related, open = openTarget, timeoutS = 1.5 } = {}) {
  app.get(RELATED_PATH, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const person = personOfRequest(req.query || {});
    // refused on purpose (the element stays silent, with its private-label, and offers no Retry): nobody named, or an
    // archived person (private: the memory is not asked)
    if (!person) return res.json(declined("unknown_person"));
    if (person.archived) return res.json(declined("archived"));
    const wanted = Number(one(req.query.limit));
    const limit = Number.isFinite(wanted) && wanted > 0 ? Math.min(MAX_LIMIT, Math.trunc(wanted)) : DEFAULT_LIMIT;
    res.json(await ask({ ...relatedQuery(person), limit, timeoutS }));
  });
  app.get(RELATED_PATH + OPEN_SUFFIX, async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await open(one(req.query.uri), one(req.query.locator) || null, { timeoutS }));
  });
  app.get(SCRIPT_PATH, (req, res) => {
    res.set("Cache-Control", "no-cache").type("application/javascript").send(relatedScript());
  });
  return { installed: true, path: RELATED_PATH, script: SCRIPT_PATH };
}
