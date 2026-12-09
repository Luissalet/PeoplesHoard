import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import { Toast } from "./components/ui.jsx";
import { useCopilotRefresh } from "./copilot-hooks.js";
import Personas from "./pages/Personas.jsx";
import Persona from "./pages/Persona.jsx";
import Agenda from "./pages/Agenda.jsx";
import Compromisos from "./pages/Compromisos.jsx";
import Ajustes from "./pages/Ajustes.jsx";
import Contextos from "./pages/Contextos.jsx";
import Contexto from "./pages/Contexto.jsx";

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

/** #/abrir/<kind>/<id> (what a hoard://people/<kind>/<id> URI opens when the URI does not carry its person): asks who owns the
 * item and opens that page with the item marked (?marcar=<kind>-<id>). */
function OpenItem({ kind, id }) {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    api.locate(kind, id)
      .then((r) => {
        if (!live) return;
        const mark = `?marcar=${encodeURIComponent(`${kind}-${id}`)}`;
        if (r.context_id) window.location.replace(`#/contextos/${encodeURIComponent(r.context_id)}${mark}`);
        else if (r.person_id) window.location.replace(`#/personas/${encodeURIComponent(r.person_id)}${mark}`);
        else window.location.replace(`#/compromisos${mark}`);
      })
      .catch(() => { if (live) setMissing(true); });
    return () => { live = false; };
  }, [kind, id]);
  return <p className="help p-8" role={missing ? "alert" : "status"}>{missing ? "Ese elemento ya no existe." : "Buscando…"}</p>;
}

/** ?marcar=<kind>-<id>: once the page shows the element with that data-ref, mark it and bring it into view (waits up to 8 s). */
function useMarkFromRoute(route) {
  const target = route.query.get("marcar");
  useEffect(() => {
    if (!target) return undefined;
    let done = false;
    const apply = () => {
      const el = [...document.querySelectorAll("[data-ref]")].find((node) => node.getAttribute("data-ref") === target);
      if (!el || done) return;
      done = true;
      document.querySelectorAll(".item-marked").forEach((node) => { node.classList.remove("item-marked"); node.removeAttribute("aria-current"); });
      el.classList.add("item-marked");
      el.setAttribute("aria-current", "true");
      el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "center", behavior: "instant" });
      // sections that load after it (history, related, brief) move it: bring it back while the page settles
      for (const ms of [300, 800, 1500]) timers.push(setTimeout(() => { if (el.isConnected) el.scrollIntoView({ block: "center", behavior: "instant" }); }, ms));
    };
    const timers = [];
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    apply();
    const stop = setTimeout(() => observer.disconnect(), 8000);
    return () => { observer.disconnect(); clearTimeout(stop); timers.forEach(clearTimeout); };
  }, [target, route.path, route.param]);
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
  useMarkFromRoute(route);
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
  else if (route.path === "personas" && route.param) content = <Persona key={route.param} id={route.param} />;
  else if (route.path === "agenda") content = <Agenda />;
  else if (route.path === "compromisos") content = <Compromisos />;
  else if (route.path === "contextos" && route.param) content = <Contexto key={route.param} id={route.param} />;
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
