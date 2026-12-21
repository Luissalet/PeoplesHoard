// What agents propose and nobody has decided yet: how many changes each card has waiting, and the card of a person who only
// exists as a proposal. The marks on the fields of an open card are in Persona.jsx; the shared script draws them.
import React, { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { L, english } from "../lang.js";

/** Served by this app: the marks and buttons of what an agent proposes. */
export const PROPOSALS = "/api/family/proposals.js";
export const personUri = (id) => `hoard://people/person/${id}`;
const EVERY = 20000;

/** person id -> { id, name, pending } of the cards with changes waiting, kept up to date. */
export function useProposed() {
  const [cards, setCards] = useState(() => new Map());
  useEffect(() => {
    let live = true;
    const read = () => api.proposals().then(({ proposals = [] }) => {
      if (!live) return;
      const found = new Map(), base = personUri("");
      for (const p of proposals) {
        const id = p.uri?.startsWith(base) ? p.uri.slice(base.length) : "";
        if (id && p.counts?.pending) found.set(id, { id, name: p.title || L("Persona nueva", "New person"), pending: p.counts.pending + (found.get(id)?.pending || 0) });
      }
      setCards((now) => (JSON.stringify([...now]) === JSON.stringify([...found]) ? now : found));
    }, () => {});
    read();
    const timer = setInterval(() => { if (!document.hidden) read(); }, EVERY);
    document.addEventListener("hoard-proposal-applied", read);
    document.addEventListener("visibilitychange", read);
    return () => { live = false; clearInterval(timer); document.removeEventListener("hoard-proposal-applied", read); document.removeEventListener("visibilitychange", read); };
  }, []);
  return cards;
}

export const changesLabel = (n) => L(`${n} ${n === 1 ? "cambio" : "cambios"} por decidir`, `${n} ${n === 1 ? "change" : "changes"} to decide`);

/** A person somebody proposes to add, with what would be written. `children` when nothing proposes them; `onMade` once kept. */
export function ProposedPerson({ id, onMade, children }) {
  const [found, setFound] = useState(null);
  const made = useRef(onMade);
  made.current = onMade;
  useEffect(() => {
    let live = true;
    const uri = personUri(id);
    import(/* @vite-ignore */ PROPOSALS).then(() => api.proposals({ uri })).then(({ proposals = [] }) => { if (live) setFound(proposals.length > 0); }, () => { if (live) setFound(false); });
    const heard = (e) => { if (e.detail?.uri === uri) made.current(); };
    document.addEventListener("hoard-proposal-applied", heard);
    return () => { live = false; document.removeEventListener("hoard-proposal-applied", heard); };
  }, [id]);
  if (found === null) return <div className="h-vacio" role="status">{L("Cargando", "Loading")}</div>;
  if (!found) return children;
  return (
    <div className="pagina">
      <header className="h-herr"><h1 className="corta">{L("Persona nueva", "New person")}</h1></header>
      <div className="h-rueda"><div className="hoja-a"><hoard-proposal uri={personUri(id)} lang={english() ? "en" : "es"} /></div></div>
    </div>
  );
}
