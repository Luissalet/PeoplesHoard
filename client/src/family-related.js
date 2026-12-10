import { createElement, useEffect, useRef } from "react";
import { loadUriLinks } from "./family-links.js";

export const RELATED_SCRIPT = "/api/family/related.js";
export const RELATED_TAG = "hoard-related";

export const personUri = (id) => "hoard://people/person/"
  + encodeURIComponent(String(id)).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

const WORDS = {
  es: {
    private: "Elemento privado: no se consulta la memoria.",
    limitedName: "Añade un nombre completo para buscar en la memoria central.",
    slow: "Sigue buscando…",
    stopped: "La memoria central no está en marcha.",
    failed: "La memoria central no ha podido contestar.",
  },
  en: {
    private: "Private item: the memory is not asked.",
    limitedName: "Add a full name to search central memory.",
    slow: "Still looking…",
    stopped: "The central memory is not running.",
    failed: "The central memory could not answer.",
  },
};

export function familyLanguage(doc = globalThis.document) {
  return doc?.documentElement.lang.toLowerCase().startsWith("en") ? "en" : "es";
}

export const relatedAttributes = (person, lang = familyLanguage()) => ({
  uri: personUri(person.id),
  lang,
  limit: "6",
  "private-label": WORDS[lang].private,
});

export function loadRelatedElement(doc = globalThis.document) {
  if (!doc || globalThis.customElements?.get(RELATED_TAG)) return false;
  if (doc.querySelector(`script[src="${RELATED_SCRIPT}"]`)) return false;
  const script = doc.createElement("script");
  script.type = "module";
  script.src = RELATED_SCRIPT;
  doc.head.append(script);
  return true;
}

export function FamilyRelated({ person, onCount }) {
  const panel = useRef(null);
  const slowStatus = useRef(null);
  const lang = familyLanguage();
  useEffect(() => {
    const element = panel.current;
    const status = slowStatus.current;
    const words = WORDS[lang];
    let slowTimer;
    let openHandle;
    let linkRoot;
    let live = true;
    const onState = ({ detail: { state } }) => {
      clearTimeout(slowTimer);
      status.textContent = "";
      const root = element.shadowRoot;
      // The bundled element exposes the state event. It does not expose the results or reason in its event yet.
      const { items = [], reason, detail } = element._data || {};
      onCount?.(state === "ready" ? items.length : 0);
      if (state === "loading") {
        slowTimer = setTimeout(() => { status.textContent = words.slow; }, 1200);
      }
      const note = root?.querySelector(".note");
      if (state === "declined" && detail === "name_too_short" && note) note.textContent = words.limitedName;
      if (state === "unavailable" && note) note.textContent = reason === "memory_unavailable" ? words.stopped : words.failed;
      if (state === "ready") {
        const byUri = new Map(items.map((item) => [item.uri, item]));
        root.querySelectorAll("a[data-uri]").forEach((anchor) => {
          const locator = byUri.get(anchor.dataset.uri)?.locator;
          if (locator) anchor.dataset.hoardLocator = locator;
          anchor.dataset.hoardUri = anchor.dataset.uri;
        });
      }
    };
    const onOpen = (event) => {
      const anchor = event.composedPath().find((node) => node.dataset?.hoardUri);
      if (!anchor || event.button > 1) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const tab = event.button === 1 || event.ctrlKey || event.metaKey;
      loadUriLinks().then((links) => {
        if (!live || !links || !anchor.isConnected) return;
        linkRoot ??= document.createElement("span");
        openHandle ??= links.enhance(linkRoot, { lang, describe: false, fallback: "tab" });
        openHandle.open(anchor, { tab });
      });
    };
    element.addEventListener("hoard-related-state", onState);
    element.addEventListener("click", onOpen, true);
    element.addEventListener("auxclick", onOpen, true);
    loadRelatedElement();
    return () => {
      live = false;
      clearTimeout(slowTimer);
      openHandle?.disconnect();
      element.removeEventListener("hoard-related-state", onState);
      element.removeEventListener("click", onOpen, true);
      element.removeEventListener("auxclick", onOpen, true);
    };
  }, [lang, onCount]);

  return createElement("div", {
    id: "family-related", className: "mt-4 family-related", "data-testid": "family-related",
    ...(person.archived ? { "data-private": "" } : {}),
  },
    createElement(RELATED_TAG, { ...relatedAttributes(person, lang), ref: panel }),
    createElement("p", { ref: slowStatus, className: "help family-related-status", role: "status" }));
}
