// What agents propose and nobody has decided yet. The list of changes is the shared script's element (served by this app),
// which takes the colours of the page; here it only gets its panel and the list of people is told how many wait.
import React, { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { Section } from "./ui.jsx";

const SCRIPT = "/api/family/proposals.js";
export const personUri = (id) => `hoard://people/person/${id}`;
export const reminderUri = (id) => `hoard://people/reminder/${id}`;

/** The proposals with changes waiting (of one thing, or of all), kept up to date. null while the first answer is not in. */
export function useProposals(uri) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    let live = true;
    setFound(null);
    const read = () => api.proposals(uri ? { uri } : {}).then(
      ({ proposals = [] }) => { if (live) setFound(proposals.filter((p) => p.counts?.pending)); },
      () => { if (live) setFound((now) => now || []); });
    read();
    const timer = setInterval(() => { if (!document.hidden) read(); }, 20000);
    document.addEventListener("hoard-proposal-applied", read);
    return () => { live = false; clearInterval(timer); document.removeEventListener("hoard-proposal-applied", read); };
  }, [uri]);
  return found;
}

export const changesLabel = (n) => `${n} ${n === 1 ? "cambio" : "cambios"} por decidir`;

/** The panel of one thing: nothing while there is nothing waiting. `focus` brings it into view (the address of a proposal). */
export function ProposalsPanel({ uri, found, focus, onApplied }) {
  const box = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => { setSeen(false); }, [uri]);
  useEffect(() => { if (found?.length) setSeen(true); }, [found]);
  useEffect(() => {
    if (!seen) return;
    import(/* @vite-ignore */ SCRIPT).catch(() => {});
  }, [seen]);
  useEffect(() => { if (seen && focus) box.current?.scrollIntoView({ block: "start" }); }, [seen, focus]);
  useEffect(() => {
    const heard = (e) => { if (e.detail?.uri === uri) onApplied(); };
    document.addEventListener("hoard-proposal-applied", heard);
    return () => document.removeEventListener("hoard-proposal-applied", heard);
  }, [uri, onApplied]);
  // once shown it stays, so that the last decision can still be undone
  if (!seen) return null;
  return (
    <div className="mb-4" ref={box} data-testid="proposals">
      <Section title="Propuestas"><hoard-proposal uri={uri} lang="es" style={{ "--hoard-tecla": "var(--hoard-elevated)" }} /></Section>
    </div>
  );
}
