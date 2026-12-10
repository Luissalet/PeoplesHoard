// «Enlaces de la familia»: a hoard://<app>/<type>/<id> written in the notes, the summary or the timeline becomes a
// compact link «app · título» that opens the exact place in the app that owns it. The shared script is served by this
// app's own server at /api/family/uri-links.js (server/hoard-commons/fam-open.js installOpen), which also resolves,
// describes and opens the URIs. Only the URI leaves the page (to this app's server); never the text around it. An
// archived person is not looked up: its blocks carry data-hoard-links="off" and the script is not asked.
// Plain React.createElement (no JSX) so the Node tests can render it without a build.
import { createElement, useEffect, useRef } from "react";

export const LINKS_SCRIPT = "/api/family/uri-links.js";
let loading = null;

/** Loads the shared script once; resolves to its `hoardLinks` (or null when the route is missing). */
export function loadUriLinks() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.hoardLinks) return Promise.resolve(window.hoardLinks);
  if (!loading) {
    loading = import(/* @vite-ignore */ LINKS_SCRIPT)
      .then((module) => module.hoardLinks || window.hoardLinks || null)
      .catch(() => { loading = null; return null; });
  }
  return loading;
}

// The shape the script links (it decides; this only finds the URIs of a field being edited).
const SEG = "[^\\s/#<>\"'`()\\[\\]{}|\\\\^«»“”]+";
const URI_RE = new RegExp(`(?<![A-Za-z0-9_.+-])hoard://[a-z0-9][a-z0-9_-]{0,63}/${SEG}(?:/${SEG})+(?:#[^\\s<>"'\`()\\[\\]{}|\\\\^«»“”]*)?`, "g");

/** The distinct family URIs written in a text (trailing punctuation is not part of one), at most `max`. */
export function urisIn(text, max = 12) {
  const found = [];
  for (const match of String(text || "").matchAll(URI_RE)) {
    const uri = match[0].replace(/[.,;:!?…*~]+$/, "");
    if (uri && !found.includes(uri)) found.push(uri);
    if (found.length >= max) break;
  }
  return found;
}

function Enhanced({ tag, off, children, ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    if (off) return undefined;
    let live = true;
    let handle = null;
    loadUriLinks().then((links) => { if (live && links && ref.current) handle = links.enhance(ref.current); });
    return () => { live = false; if (handle) handle.disconnect(); };
  }, [off]);
  return createElement(tag, { ref, "data-family-links": "", ...(off ? { "data-hoard-links": "off" } : {}), ...props }, children);
}

/** A block whose text may hold family URIs. The script splits the text nodes it links, so the block is created again
 * whenever its text changes (React never updates a node the script split). `off`: plain text, nothing is asked. */
export function FamilyLinks({ text, as = "p", off = false, ...props }) {
  if (off || !urisIn(text, 1).length) {
    return createElement(as, { "data-family-links": "", ...(off ? { "data-hoard-links": "off" } : {}), ...props }, text);
  }
  return createElement(Enhanced, { key: `${off ? "off" : "on"}|${text}`, tag: as, off, ...props }, text);
}

/** Under a field being edited (a textarea is never linked): the family URIs it holds, as links. Nothing without any. */
export function FamilyLinksOf({ text, label, off = false }) {
  const uris = urisIn(text);
  if (!uris.length) return null;
  return createElement(FamilyLinks, { text: `${label}: ${uris.join("  ")}`, off, className: "help mt-1 break-words", "data-links-of": "" });
}