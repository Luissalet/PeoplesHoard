// What People adds to the family's gestures (Space, Ctrl K, the tray): its own orders, and opening its own things in place.
import { api } from "./api.js";

const ROUTES = {
  person: (id) => `#/personas/${encodeURIComponent(id)}`, context: (id) => `#/contextos/${encodeURIComponent(id)}`,
  commitment: (id) => `#/abrir/commitment/${encodeURIComponent(id)}`, gift: (id) => `#/abrir/gift/${encodeURIComponent(id)}`,
  reminder: (id) => `#/abrir/reminder/${encodeURIComponent(id)}`, "context-item": (id) => `#/abrir/context-item/${encodeURIComponent(id)}`,
};
const own = (thing) => thing.app === "people" || String(thing.uri).startsWith("hoard://people/");
const all = (kind) => (things) => things.length > 0 && things.every((t) => own(t) && t.kind === kind);
const one = (kind) => (things) => things.length === 1 && all(kind)(things);
const go = (hash) => { window.location.hash = hash; };
const ask = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));

export function installPeopleGestures(notify, refresh) {
  const done = async (work, text) => { try { await work; notify({ kind: "ok", text }); refresh(); window.dispatchEvent(new Event("people:changed")); } catch (e) { notify({ kind: "error", text: e.message }); } };
  window.hoardGestures = Object.assign(window.hoardGestures || {}, {
    ctrlK: true,
    open: (thing) => { if (!own(thing) || !ROUTES[thing.kind]) return false; go(ROUTES[thing.kind](thing.id)); return true; },
    actions: [
      { id: "talked", title: { es: "He hablado hoy", en: "We talked today" }, icon: "note", keywords: "contacto llamada visto", when: all("person"), run: (things) => done(Promise.all(things.map((t) => api.interactions.add(t.id, { channel: "other", summary: "" }))), "Apuntado") },
      { id: "prepare", title: { es: "Prepárame para quedar", en: "Prepare me to meet them" }, icon: "person", keywords: "quedar reunión puesta al día", when: one("person"), run: ([t]) => { go(ROUTES.person(t.id)); setTimeout(() => ask("people:prepare", t.id), 350); } },
      { id: "owe", title: { es: "Apuntar un compromiso", en: "Note a commitment" }, icon: "plus", keywords: "debo prometer promesa", when: one("person"), run: ([t]) => { go(ROUTES.person(t.id)); setTimeout(() => ask("people:commit", t.id), 350); } },
      { id: "vcf", title: { es: "Descargar .vcf", en: "Download .vcf" }, icon: "save", keywords: "exportar contacto vcard", when: all("person"), run: (things) => done(api.people.downloadVcard(things.map((t) => t.id)), "Contacto descargado") },
      { id: "archive", title: { es: "Archivar", en: "Archive" }, icon: "down", when: all("person"), run: (things) => done(Promise.all(things.map((t) => api.people.update(t.id, { archived: true }))), "Archivada") },
      { id: "fulfil", title: { es: "Marcar cumplido", en: "Mark as fulfilled" }, icon: "ok", keywords: "hecho compromiso", when: all("commitment"), run: (things) => done(Promise.all(things.map((t) => api.commitments.update(t.id, { status: "done" }))), "Cumplido") },
      { id: "deliver", title: { es: "Entregar por correo", en: "Deliver by mail" }, icon: "open", keywords: "enviar mandar adjuntar", when: one("commitment"), run: ([t]) => ask("people:deliver", t.id) },
      { id: "remind-done", title: { es: "Marcar hecho", en: "Mark as done" }, icon: "ok", when: all("reminder"), run: (things) => done(Promise.all(things.map((t) => api.reminders.update(t.id, { done: true }))), "Hecho") },
      { id: "new-person", title: { es: "Nueva persona", en: "New person" }, icon: "plus", when: (things) => !things.length || own(things[0]), weight: -1, run: () => { go("#/personas"); setTimeout(() => ask("people:new"), 200); } },
      { id: "go-agenda", title: { es: "Ir a Agenda", en: "Go to Agenda" }, icon: "note", weight: -2, run: () => go("#/agenda") },
      { id: "go-commitments", title: { es: "Ir a Compromisos", en: "Go to Commitments" }, icon: "ok", weight: -2, run: () => go("#/compromisos") },
      { id: "go-contexts", title: { es: "Ir a Contextos", en: "Go to Contexts" }, icon: "app", weight: -2, run: () => go("#/contextos") },
      { id: "go-history", title: { es: "Buscar en el historial", en: "Search the history" }, icon: "search", weight: -2, run: () => go("#/personas?panel=historial") },
    ],
  });
  const provide = () => window.hoardGestures.provide?.("people", async (text) => (text.trim().length < 2 ? [] : (await api.people.list({ q: text, archived: "all" })).slice(0, 8)
    .map((p) => ({ group: { es: "Personas", en: "People" }, title: p.name, detail: p.circles.join(", "), icon: "person", always: true, run: () => go(ROUTES.person(p.id)) }))));
  if (window.hoardGestures.provide) provide(); else document.addEventListener("hoard-gestures", provide, { once: true });
}

/** The shared palette, from the bar's button. */
export const openPalette = () => window.hoardGestures?.palette?.({});
/** Open a thing of any app where it lives. */
export function openThing(thing) {
  if (!window.hoardGestures?.openThing) throw new Error("No se ha podido abrir en su app.");
  return window.hoardGestures.openThing(thing);
}
