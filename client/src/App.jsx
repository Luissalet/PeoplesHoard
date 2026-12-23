import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import { ItemLoadError, Page, Toast, useAction } from "./components/ui.jsx";
import { useCopilotRefresh } from "./copilot-hooks.js";
import { FamilyLinks } from "./family-links.js";
import { dateLabel } from "./format.js";
import Personas from "./pages/Personas.jsx";
import Persona from "./pages/Persona.jsx";
import Agenda from "./pages/Agenda.jsx";
import Compromisos from "./pages/Compromisos.jsx";
import Ajustes from "./pages/Ajustes.jsx";
import Contextos from "./pages/Contextos.jsx";
import Contexto from "./pages/Contexto.jsx";
import { ProposalsPanel, useProposals, reminderUri } from "./components/Proposals.jsx";

const PAGES = [
  { path: "personas", label: "Personas", icon: "M16 11a3 3 0 100-6 3 3 0 000 6zM8 11a3 3 0 100-6 3 3 0 000 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15c2.5 0 6 1.5 6 5" },
  { path: "agenda", label: "Agenda", icon: "M7 3v3M17 3v3M4 9h16M5 6h14a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1z" },
  { path: "compromisos", label: "Compromisos", icon: "M9 12l2 2 4-4M12 3a9 9 0 100 18 9 9 0 000-18z" },
  { path: "contextos", label: "Contextos", icon: "M4 5h16M4 12h10M4 19h7M17 15l3 3-3 3" },
  { path: "ajustes", label: "Ajustes", icon: "M12 8a4 4 0 100 8 4 4 0 000-8zM4 12h2m12 0h2M12 4v2m0 12v2" },
];

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

function readRoute() {
  const [path, query = ""] = window.location.hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean).map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  return { path: parts[0] || "personas", param: parts[1] || null, sub: parts[2] || null, query: new URLSearchParams(query) };
}

function OpenItem({ kind, id }) {
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api.locate(kind, id)
      .then((r) => {
        if (!live) return;
        const mark = `?marcar=${encodeURIComponent(`${kind}-${id}`)}`;
        const owner = r.context_id ? `contextos/${encodeURIComponent(r.context_id)}`
          : r.person_id ? `personas/${encodeURIComponent(r.person_id)}`
          : kind === "reminder" ? `agenda/recordatorio/${encodeURIComponent(id)}` : "compromisos";
        window.location.replace(`#/${owner}${mark}`);
      })
      .catch((failure) => { if (live) setError(failure); });
    return () => { live = false; };
  }, [kind, id, attempt]);
  if (error) {
    const [back, backLabel] = kind === "context-item" ? ["#/contextos", "Volver a Contextos"]
      : kind === "commitment" ? ["#/compromisos", "Volver a Compromisos"]
      : kind === "reminder" ? ["#/agenda", "Volver a la agenda"] : [];
    return <ItemLoadError missing={error.status === 404} back={back} backLabel={backLabel}
      retry={() => { setError(null); setAttempt((n) => n + 1); }} />;
  }
  return <p className="help p-8" role="status">Buscando…</p>;
}

function GeneralReminder({ id }) {
  const { notify } = useApp();
  const [reminder, setReminder] = useState(null);
  const [error, setError] = useState(null);
  const [run, busy] = useAction(notify);
  const proposals = useProposals(reminderUri(id));
  const load = useCallback(async () => {
    setError(null);
    try { setReminder(await api.reminders.get(id)); }
    catch (failure) { setError(failure); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (error?.status === 404 && proposals?.length) {
    return (
      <Page title={proposals[0].title || "Recordatorio"} actions={<a href="#/agenda" className="btn">Volver a la agenda</a>}>
        <ProposalsPanel uri={reminderUri(id)} found={proposals} onApplied={load} />
      </Page>
    );
  }
  if (error) return <ItemLoadError missing={error.status === 404} retry={load} back="#/agenda" backLabel="Volver a la agenda" />;
  if (!reminder) return <p className="help p-8" role="status">Buscando…</p>;
  const toggle = async () => {
    const result = await run(() => api.reminders.update(id, { done: !reminder.done }));
    if (result) setReminder(result);
  };
  return (
    <Page title="Recordatorio" description={dateLabel(reminder.due)}
      actions={<a href="#/agenda" className="btn">Volver a la agenda</a>}>
      <ProposalsPanel uri={reminderUri(id)} found={proposals} onApplied={load} />
      <section className="panel" data-ref={`reminder-${id}`} data-hoard-thing={`hoard://people/reminder/${id}`} data-hoard-type="deadline" data-hoard-title={reminder.text}>
        <FamilyLinks text={reminder.text} className="wrap-anywhere" />
        <label className="mt-3 flex items-center gap-2">
          <input type="checkbox" checked={reminder.done} disabled={busy} onChange={toggle} /> Hecho
        </label>
      </section>
    </Page>
  );
}

function useMarkFromRoute(route) {
  const target = route.query.get("marcar");
  const [arrival, setArrival] = useState("");
  useEffect(() => {
    setArrival("");
    if (!target) return undefined;
    let marked;
    let clearMark;
    let frame;
    const main = document.querySelector("main");
    const observer = new MutationObserver(apply);
    function apply() {
      const element = main.querySelector(`[data-ref="${CSS.escape(target)}"]`);
      if (!element) return;
      observer.disconnect();
      for (let parent = element.parentElement; parent && parent !== main; parent = parent.parentElement) {
        if (parent.tagName === "DETAILS") parent.open = true;
      }
      marked = element;
      element.dataset.hoardArrived = "";
      element.tabIndex = -1;
      frame = requestAnimationFrame(() => {
        element.focus({ preventScroll: true });
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
        element.scrollIntoView({ block: "center", behavior });
        const title = element.dataset.hoardTitle;
        const english = document.documentElement.lang.toLowerCase().startsWith("en");
        setArrival(english
          ? (title ? `Opened from the family: ${title}` : "Opened from the family")
          : (title ? `Abierto desde la familia: ${title}` : "Abierto desde la familia"));
        clearMark = setTimeout(() => { delete element.dataset.hoardArrived; }, 4000);
      });
    }
    observer.observe(main, { childList: true, subtree: true });
    apply();
    const timeout = setTimeout(() => observer.disconnect(), 8000);
    return () => {
      observer.disconnect();
      clearTimeout(timeout);
      clearTimeout(clearMark);
      cancelAnimationFrame(frame);
      if (marked) delete marked.dataset.hoardArrived;
    };
  }, [target, route.path, route.param, route.sub]);
  return arrival;
}

function useHashRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

function Icon({ d }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function App() {
  const route = useHashRoute();
  const arrival = useMarkFromRoute(route);
  const mark = route.query.get("marcar") || "";
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useCopilotRefresh(refresh);   // the assistant finished a turn: the circles and the commitments badge may have changed

  const notify = useCallback((message) => setToast(message), []);
  const value = useMemo(() => ({ ...(state || {}), ready: !!state, refresh, notify }), [state, refresh, notify]);

  let content = null;
  if (route.path === "abrir" && route.param && route.sub) content = <OpenItem key={`${route.param}/${route.sub}`} kind={route.param} id={route.sub} />;
  else if (route.path === "personas" && route.param) content = <Persona key={route.param} id={route.param} mark={mark} proposal={route.query.get("propuesta")} />;
  else if (route.path === "agenda" && route.param === "recordatorio" && route.sub) content = <GeneralReminder key={route.sub} id={route.sub} />;
  else if (route.path === "agenda") content = <Agenda />;
  else if (route.path === "compromisos") content = <Compromisos targetId={mark.startsWith("commitment-") ? mark.slice("commitment-".length) : null} />;
  else if (route.path === "contextos" && route.param) content = <Contexto key={route.param} id={route.param} mark={mark} />;
  else if (route.path === "contextos") content = <Contextos />;
  else if (route.path === "ajustes") content = <Ajustes />;
  else content = <Personas />;

  return (
    <AppContext.Provider value={value}>
      <div className="min-h-dvh md:grid md:grid-cols-[224px_minmax(0,1fr)]">
        <aside className="sticky top-0 z-10 border-b md:h-dvh md:border-b-0 md:border-r" style={{ background: "var(--sidebar)", borderColor: "var(--line)" }}>
          <div className="flex items-center gap-2 px-4 py-3 md:px-5 md:py-5">
            <img src="/icon-192.png" alt="" className="h-8 w-8 rounded-md" width="32" height="32" />
            <div className="leading-tight">
              <div className="text-[15px] font-semibold">People's Hoard</div>
              <div className="help text-[11px]">Agenda personal</div>
            </div>
          </div>
          <nav aria-label="Secciones" className="flex gap-1 overflow-x-auto px-3 pb-2 md:flex-col md:px-3">
            {PAGES.map((p) => (
              <a key={p.path} href={`#/${p.path}`} className="nav-link shrink-0 text-[13px]" aria-current={p.path === route.path ? "page" : undefined}>
                <Icon d={p.icon} />
                {p.label}
                {p.path === "compromisos" && state?.commitments && (state.commitments.pending_review > 0 || state.commitments.overdue > 0) && (
                  <span className="chip chip-warn ml-1" data-testid="nav-badge" title={`${state.commitments.overdue} vencidos · ${state.commitments.pending_review} por revisar`}>
                    {state.commitments.overdue + state.commitments.pending_review}
                  </span>
                )}
              </a>
            ))}
          </nav>
        </aside>
        <main className="min-w-0">
          <p className="sr-only" role="status">{arrival}</p>
          {error && (
            <div className="m-4 rounded-md border p-4 text-[13px]" style={{ background: "var(--danger-bg)", color: "var(--danger-ink)", borderColor: "var(--danger-line)" }} role="alert">
              No se pudo cargar el estado: {error}. <button type="button" className="btn-link" onClick={refresh}>Reintentar</button>
            </div>
          )}
          {state ? content : !error && <p className="help p-8">Cargando…</p>}
        </main>
      </div>
      <Toast message={toast} onClose={() => setToast(null)} />
    </AppContext.Provider>
  );
}
