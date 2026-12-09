// «Related across the family» on the person card: the shared <hoard-related> element, fed with the person's URI only.
// The server builds the question itself from the stored name and nickname (server/related.js), so the page sends no
// text, no title and no scope. An archived person is private: the block carries data-private and the element asks
// nothing (it watches that attribute, so archiving or restoring needs no remount; the server declines it as well). Plain React.createElement (no JSX) so the Node tests can render it without a build.
import { createElement, useEffect } from "react";

export const RELATED_SCRIPT = "/api/family/related.js";
export const RELATED_TAG = "hoard-related";

/** The URI the family memory's importer gives a person (Python's quote(str(id), safe="")). */
export const personUri = (id) => "hoard://people/person/"
  + encodeURIComponent(String(id)).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** Whether the memory may be asked about this person at all. */
export const isPrivatePerson = (person) => Boolean(person && person.archived);

/** The element's attributes: the URI, the interface language and how many entries; nothing about the person. */
export const relatedAttributes = (person) => ({ uri: personUri(person.id), lang: "es", limit: "6",
  "private-label": PRIVATE_LABEL });

/** What the panel says for an archived person (private: nothing is asked). */
export const PRIVATE_LABEL = "Persona archivada: no se consulta en la familia.";

/** Loads the element's script once (served by this app's own server). */
export function loadRelatedElement(doc = globalThis.document) {
  if (!doc || globalThis.customElements?.get(RELATED_TAG)) return false;
  if (doc.querySelector(`script[src="${RELATED_SCRIPT}"]`)) return false;
  const script = doc.createElement("script");
  script.type = "module";
  script.src = RELATED_SCRIPT;
  doc.head.append(script);
  return true;
}

export function FamilyRelated({ person }) {
  useEffect(() => { loadRelatedElement(); }, []);
  const hidden = isPrivatePerson(person);
  // one element for every person: it asks again when its uri changes and watches data-private on the block
  return createElement("div", { className: "mt-4 family-related", "data-testid": "family-related", ...(hidden ? { "data-private": "" } : {}) },
    createElement(RELATED_TAG, relatedAttributes(person)));
}
