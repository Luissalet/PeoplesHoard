import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import { ItemLoadError, Page, Toast, useAction } from "./components/ui.jsx";
import { Ic } from "./components/icons.jsx";
import { L } from "./lang.js";
import { toggleTheme } from "./theme.js";
import { installPeopleGestures, openPalette } from "./gestures.js";
import { useCopilotRefresh } from "./copilot-hooks.js";
import { FamilyLinks } from "./family-links.js";
import { dateLabel } from "./format.js";
import Personas from "./pages/Personas.jsx";
import InteractionHistory from "./components/InteractionHistory.jsx";
import Agenda from "./pages/Agenda.jsx";
import Compromisos from "./pages/Compromisos.jsx";
import Ajustes from "./pages/Ajustes.jsx";
import Contextos from "./pages/Contextos.jsx";

const PAGES = [
  { path: "personas", label: ["Personas", "People"], icon: "personas" },
  { path: "agenda", label: ["Agenda", "Agenda"], icon: "agenda" },
  { path: "compromisos", label: ["Compromisos", "Commitments"], icon: "compromisos" },
  { path: "contextos", label: ["Contextos", "Contexts"], icon: "contextos" },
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
  return <p className="h-vacio" role="status">Buscando…</p>;
}

function GeneralReminder({ id }) {
  const { notify } = useApp();
  const [reminder, setReminder] = useState(null);
  const [error, setError] = useState(null);
  const [run, busy] = useAction(notify);
  const load = useCallback(async () => {
    setError(null);
    try { setReminder(await api.reminders.get(id)); }
    catch (failure) { setError(failure); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (error) return <ItemLoadError missing={error.status === 404} retry={load} back="#/agenda" backLabel="Volver a la agenda" />;
  if (!reminder) return <p className="h-vacio" role="status">Buscando…</p>;
  const toggle = async () => {
    const result = await run(() => api.reminders.update(id, { done: !reminder.done }));
    if (result) setReminder(result);
  };
  return (
    <Page title={L("Recordatorio", "Reminder")}
      actions={<a href="#/agenda" className="h-btn">Volver a la agenda</a>}>
      <section className="sec" data-ref={`reminder-${id}`} data-hoard-title={reminder.text}>
        <p className="t3">{dateLabel(reminder.due)}</p>
        <FamilyLinks text={reminder.text} className="wrap-anywhere" />
        <label className="mt-3 flex items-center gap-2">
          <input type="checkbox" className="h-cas" checked={reminder.done} disabled={busy} onChange={toggle} /> Hecho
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
  useEffect(() => { installPeopleGestures(notify, refresh); }, [notify, refresh]);
  const value = useMemo(() => ({ ...(state || {}), ready: !!state, refresh, notify }), [state, refresh, notify]);

  const pending = (state?.commitments?.overdue || 0) + (state?.commitments?.pending_review || 0);
  const total = state?.people ?? 0;
  const section = route.query.get("panel") || route.path === "ajustes" ? "" : PAGES.some((p) => p.path === route.path) ? route.path : "personas";
  let content = null;
  if (route.path === "abrir" && route.param && route.sub) content = <OpenItem key={`${route.param}/${route.sub}`} kind={route.param} id={route.sub} />;
  else if (route.path === "agenda" && route.param === "recordatorio" && route.sub) content = <GeneralReminder key={route.sub} id={route.sub} />;
  else if (route.path === "agenda") content = <Agenda />;
  else if (route.path === "compromisos") content = <Compromisos targetId={mark.startsWith("commitment-") ? mark.slice("commitment-".length) : null} />;
  else if (route.path === "contextos") content = <Contextos id={route.param} mark={mark} />;
  else if (route.path === "ajustes") content = <Ajustes />;
  else if (route.path === "personas" && !route.param && route.query.get("panel") === "historial") content = <InteractionHistory notify={notify} />;
  else content = <Personas id={route.path === "personas" ? route.param : null} mark={mark} circle={route.query.get("circulo") || ""} archived={route.query.get("ver") === "archivo"} />;

  return (
    <AppContext.Provider value={value}>
      <div className="h-app" data-sin="inspector">
        <header className="h-barra h-arriba">
          <span className="marca"><i className="h-canal" />People</span>
          <button type="button" className="h-btn hacer" onClick={openPalette} aria-label={L("Buscar o hacer", "Search or do")}>
            <Ic n="buscar" /><span className="crece">{L("Buscar o hacer", "Search or do")}</span><kbd className="h-tecl">Ctrl K</kbd>
          </button>
          <button type="button" className="h-btn h-btn-0 h-btn-i" onClick={toggleTheme} title={L("Claro u oscuro", "Light or dark")} aria-label={L("Claro u oscuro", "Light or dark")}><Ic n="tema" /></button>
          <a href="#/ajustes" className="h-btn h-btn-0 h-btn-i" aria-current={route.path === "ajustes" ? "page" : undefined} title={L("Ajustes", "Settings")} aria-label={L("Ajustes", "Settings")}><Ic n="ajustes" /></a>
        </header>
        <aside className="h-lateral h-panel">
          <nav className="grupo" aria-label={L("Secciones", "Sections")}>
            {PAGES.map((p) => (
              <a key={p.path} href={`#/${p.path}`} className="h-fila" aria-current={p.path === section ? "true" : undefined}>
                <Ic n={p.icon} /><span className="h-crece">{L(...p.label)}</span>
                {p.path === "compromisos" && pending > 0 && <small className="aqui" data-testid="nav-badge" title={L(`${state.commitments.overdue} vencidos, ${state.commitments.pending_review} por revisar`, `${state.commitments.overdue} overdue, ${state.commitments.pending_review} to review`)}>{pending}</small>}
              </a>
            ))}
          </nav>
          {state?.circles?.length > 0 && (
            <div className="grupo" role="group" aria-label={L("Filtrar por círculo", "Filter by circle")}>
              <h3>{L("Círculos", "Circles")}</h3>
              {state.circles.map((c) => {
                const on = route.path === "personas" && route.query.get("circulo") === c.name;
                return <a key={c.name} href={on ? "#/personas" : `#/personas?circulo=${encodeURIComponent(c.name)}`} className="h-fila" aria-current={on ? "true" : undefined}><span className="h-crece">{c.name}</span><small>{c.count}</small></a>;
              })}
            </div>
          )}
          <div className="grupo">
            <a href="#/personas?panel=historial" className="h-fila" aria-current={route.query.get("panel") === "historial" ? "true" : undefined}><Ic n="historial" /><span className="h-crece">{L("Historial", "History")}</span></a>
            <a href="#/personas?ver=archivo" className="h-fila" aria-current={route.query.get("ver") === "archivo" ? "true" : undefined}><Ic n="archivo" /><span className="h-crece">{L("Archivadas", "Archived")}</span></a>
          </div>
        </aside>
        <main className="h-centro">
          <p className="sr-only" role="status">{arrival}</p>
          {error && (
            <div className="h-aviso" role="alert"><span className="h-crece">No se pudo cargar el estado: {error}</span><button type="button" className="h-btn h-btn-0 h-btn-s" onClick={refresh}>Reintentar</button></div>
          )}
          {state ? content : !error && <p className="h-vacio">{L("Cargando", "Loading")}</p>}
        </main>
        <footer className="h-estado h-barra h-abajo">
          {state && <span>{total} {total === 1 ? L("persona", "person") : L("personas", "people")}</span>}
          {state?.commitments && <a href="#/compromisos">{state.commitments.open} {L("compromisos abiertos", "open commitments")}{state.commitments.overdue ? `, ${state.commitments.overdue} ${L("vencidos", "overdue")}` : ""}</a>}
          {state?.commitments?.pending_review > 0 && <a href="#/compromisos" className="aqui">{state.commitments.pending_review} {L("por revisar", "to review")}</a>}
        </footer>
        <nav className="nav-m h-barra h-abajo" aria-label={L("Secciones", "Sections")}>
          {PAGES.map((p) => <a key={p.path} href={`#/${p.path}`} aria-current={p.path === section ? "page" : undefined}><Ic n={p.icon} />{L(...p.label)}</a>)}
        </nav>
      </div>
      <Toast message={toast} onClose={() => setToast(null)} />
    </AppContext.Provider>
  );
}
