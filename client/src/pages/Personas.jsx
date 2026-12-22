// The address book: the people on the left, the one you are looking at on the right. On a phone, one at a time.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { longList } from "../../../server/hoard-commons/fast.js";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Cara, Dialogo, Menu, useAction } from "../components/ui.jsx";
import { Ic } from "../components/icons.jsx";
import { L } from "../lang.js";
import { changesLabel, useProposed } from "../components/Proposals.jsx";
import { daysUntilBirthday } from "../format.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";
import DuplicatePeople from "../components/DuplicatePeople.jsx";
import { VcardImport } from "../components/CrmExtras.jsx";
import Persona from "./Persona.jsx";

const ORDERS = { name: ["Nombre", "Name"], contact: ["Más tiempo sin hablar", "Longest without talking"], recent: ["Último contacto", "Last contact"], birthday: ["Próximo cumpleaños", "Next birthday"] };
const Long = longList(React);
const wide = () => window.matchMedia("(min-width: 761px)").matches;

/** «hoy», «25 d», «4 m», «2 a»: how long ago, short enough for a list. */
export function since(days) {
  if (days === null || days === undefined) return "";
  if (days === 0) return L("hoy", "today");
  if (days < 60) return `${days} d`;
  if (days < 730) return `${Math.floor(days / 30)} m`;
  return `${Math.floor(days / 365)} ${L("a", "y")}`;
}

function NewPerson({ notify, onDone, onClose }) {
  const [form, setForm] = useState({ name: "", nickname: "", circles: "", location: "" });
  const [run, busy] = useAction(notify);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useCopilotContext(() => ({ editors: [{ kind: "person-new", object_id: null, dirty: Object.values(form).some((v) => v.trim()), fields: form }] }));
  const submit = async (e) => {
    e.preventDefault();
    const circles = form.circles.split(",").map((c) => c.trim()).filter(Boolean);
    const made = await run(() => api.people.create({ ...form, circles }), L("Persona creada", "Person created"));
    if (made) onDone(made);
  };
  return (
    <Dialogo title={L("Nueva persona", "New person")} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="h-dato"><span>{L("Nombre", "Name")}</span><input className="h-campo" value={form.name} onChange={set("name")} required maxLength={120} autoFocus /></label>
        <label className="h-dato"><span>{L("Apodo", "Nickname")}</span><input className="h-campo" value={form.nickname} onChange={set("nickname")} maxLength={80} /></label>
        <label className="h-dato"><span>{L("Círculos", "Circles")}</span><input className="h-campo" value={form.circles} onChange={set("circles")} placeholder={L("familia, amigos", "family, friends")} /></label>
        <label className="h-dato"><span>{L("Vive en", "Lives in")}</span><input className="h-campo" value={form.location} onChange={set("location")} maxLength={120} /></label>
        <div className="h-pie"><button type="button" className="h-btn" onClick={onClose}>{L("Cancelar", "Cancel")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{L("Crear persona", "Create person")}</button></div>
      </form>
    </Dialogo>
  );
}

function Row({ person, on, onOpen, picking, picked, onPick, restore, changes }) {
  const soon = daysUntilBirthday(person.birthday);
  const late = person.contact_every_days && (person.days_since_contact === null || person.days_since_contact > person.contact_every_days);
  const open = person.open.i_owe + person.open.owed_to_me;
  const inner = <>
    <Cara person={person} />
    <span className="h-crece"><span className="medio">{person.name}</span>{person.nickname && <span className="t3 f1 apodo">{person.nickname}</span>}</span>
    {soon !== null && soon <= 14 && !changes && <small className="aqui fila cumple" title={soon === 0 ? L("Cumple hoy", "Birthday today") : L(`Cumple en ${soon} días`, `Birthday in ${soon} days`)}><Ic n="regalo" />{soon === 0 ? L("hoy", "today") : `${soon} d`}</small>}
    {changes > 0 && <small title={L("Lo que propone un agente, por decidir", "What an agent proposes, to decide")}>{changes} {L(changes === 1 ? "cambio" : "cambios", changes === 1 ? "change" : "changes")}</small>}
    {open > 0 && <small className={person.open.overdue ? "mal" : ""} title={`${person.open.i_owe} ${L("le debes", "you owe")}, ${person.open.owed_to_me} ${L("te debe", "they owe")}`}>{open} {L(open === 1 ? "pendiente" : "pendientes", "open")}</small>}
    <small className={`hace ${late ? "mal" : ""}`} title={late ? L(`Querías hablar cada ${person.contact_every_days} días`, `You wanted to talk every ${person.contact_every_days} days`) : L("Desde el último contacto", "Since the last contact")}>{since(person.days_since_contact)}</small>
  </>;
  if (picking) return <label className="h-fila persona"><input type="checkbox" className="h-cas" checked={picked} onChange={onPick} aria-label={L(`Seleccionar a ${person.name}`, `Select ${person.name}`)} />{inner}</label>;
  return (
    <a href={`#/personas/${person.id}`} className="h-fila persona" aria-current={on ? "true" : undefined} tabIndex={on ? 0 : -1} data-person={person.id} data-hoard-thing={`hoard://people/person/${person.id}`} data-hoard-type="contact" data-hoard-title={person.name}
      onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); onOpen(person.id); }}>
      {inner}
      {person.archived && <button type="button" className="h-btn h-btn-s" onClick={(e) => { e.preventDefault(); e.stopPropagation(); restore(person.id); }}>{L("Recuperar", "Restore")}</button>}
    </a>
  );
}

export default function Personas({ id, mark, circle, archived }) {
  const { refresh, notify } = useApp();
  const [q, setQ] = useState("");
  const [order, setOrder] = useState(() => localStorage.getItem("people:order") || "name");
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [duplicates, setDuplicates] = useState(false);
  const [importing, setImporting] = useState(false);
  const [picked, setPicked] = useState(null);
  const [run, busy] = useAction(notify);
  const request = useRef(0), list = useRef(null), painted = useRef(null);
  const proposed = useProposed();
  const filter = archived ? "true" : "false";

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const rows = await api.people.list({ q, circle, archived: filter });
      if (mine !== request.current) return;
      setPeople(rows); setFailed(false);
    } catch { if (mine === request.current) setFailed(true); }
  }, [q, circle, filter]);
  useEffect(() => { const t = setTimeout(load, q ? 140 : 0); return () => { clearTimeout(t); request.current += 1; }; }, [load, q]);
  useEffect(() => { setPicked(null); }, [q, circle, filter]);
  useCopilotRefresh(() => { load(); });
  useCopilotContext(() => ({ view: { filters: Object.fromEntries(Object.entries({ q, circle, archived: archived && "true" }).filter(([, v]) => v)) } }));

  const rows = useMemo(() => {
    if (!people || q) return people || [];
    const by = { name: (a, b) => a.name.localeCompare(b.name, "es"), contact: (a, b) => (b.days_since_contact ?? 1e6) - (a.days_since_contact ?? 1e6), recent: (a, b) => (a.days_since_contact ?? 1e6) - (b.days_since_contact ?? 1e6),
      birthday: (a, b) => (daysUntilBirthday(a.birthday) ?? 999) - (daysUntilBirthday(b.birthday) ?? 999) };
    return [...people].sort(by[order] || by.name);
  }, [people, order, q]);
  const shown = id || (wide() ? rows[0]?.id : null) || null;

  const open = useCallback((personId, focus = false) => {
    const query = new URLSearchParams(Object.entries({ circulo: circle, ver: archived ? "archivo" : "" }).filter(([, v]) => v));
    window.location.hash = `#/personas/${personId}${query.size ? `?${query}` : ""}`;
    if (focus) requestAnimationFrame(() => requestAnimationFrame(() => list.current?.querySelector(`[data-person="${personId}"]`)?.focus({ preventScroll: true })));
  }, [circle, archived]);
  const back = () => { window.location.hash = circle ? `#/personas?circulo=${encodeURIComponent(circle)}` : archived ? "#/personas?ver=archivo" : "#/personas"; };
  useEffect(() => {
    if (shown) painted.current?.show(rows.findIndex((p) => p.id === shown));
  }, [shown, rows]);
  const keys = (e) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || !rows.length) return;
    e.preventDefault();
    const at = rows.findIndex((p) => p.id === shown);
    const next = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
    painted.current?.show(next);
    open(rows[next].id, true);
  };
  useEffect(() => { const make = () => setCreating(true); window.addEventListener("people:new", make); window.addEventListener("people:changed", load); return () => { window.removeEventListener("people:new", make); window.removeEventListener("people:changed", load); }; }, [load]);
  const restore = async (personId) => { if (await run(() => api.people.update(personId, { archived: false }), L("Recuperada", "Restored"))) { load(); refresh(); } };
  const changed = useCallback(() => { load(); refresh(); }, [load, refresh]);

  return (
    <div className="agenda" data-ve={id ? "ficha" : "lista"}>
      <section className="lista" aria-label={L("Personas", "People")}>
        <div className="h-herr">
          <input className="h-campo" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={circle || (archived ? L("Buscar entre las archivadas", "Search archived") : L("Buscar persona", "Search people"))} aria-label={L("Buscar persona", "Search people")}
            onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); list.current?.querySelector("[data-person]")?.focus(); } }} />
          <button type="button" className="h-btn h-btn-1 h-btn-i" onClick={() => setCreating(true)} title={L("Nueva persona", "New person")} aria-label={L("Nueva persona", "New person")}><Ic n="mas" /></button>
          <Menu items={[
            ...Object.entries(ORDERS).map(([key, label]) => ({ label: L(...label), key: order === key ? "✓" : "", onSelect: () => { setOrder(key); localStorage.setItem("people:order", key); } })),
            null,
            { label: L("Buscar duplicados", "Find duplicates"), onSelect: () => setDuplicates(true) },
            { label: L("Importar contactos", "Import contacts"), onSelect: () => setImporting(true) },
            { label: L("Exportar contactos", "Export contacts"), onSelect: () => setPicked(new Set()) },
          ]} />
        </div>
        {picked && (
          <div className="h-aviso">
            <span className="h-crece">{picked.size ? `${picked.size} ${L("elegidas", "chosen")}` : L("Elige a quién exportar", "Choose whom to export")}</span>
            <button type="button" className="h-btn h-btn-0 h-btn-s" onClick={() => setPicked(new Set(rows.map((p) => p.id)))}>{L("Todas", "All")}</button>
            <button type="button" className="h-btn h-btn-s" disabled={!picked.size || busy} onClick={async () => { if (await run(() => api.people.downloadVcard([...picked]), L("Contactos descargados", "Contacts downloaded"))) setPicked(null); }}>{L("Descargar .vcf", "Download .vcf")}</button>
            <button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i" onClick={() => setPicked(null)} aria-label={L("Cancelar", "Cancel")}><Ic n="cerrar" /></button>
          </div>
        )}
        <div ref={list} className="h-rueda filas" onKeyDown={keys} data-hoard-list="">
          {failed && <div className="h-vacio" role="alert"><b>{L("No se han podido cargar las personas", "People could not be loaded")}</b><button type="button" className="h-btn" onClick={load}>{L("Reintentar", "Retry")}</button></div>}
          {people && !rows.length && !failed && (
            <div className="h-vacio"><b>{q ? L(`Nadie con «${q}»`, `Nobody matches “${q}”`) : archived ? L("Nadie archivado", "Nobody archived") : L("Todavía no hay nadie", "Nobody yet")}</b>
              {q ? <button type="button" className="h-btn" onClick={() => setQ("")}>{L("Borrar la búsqueda", "Clear the search")}</button> : !archived && <span className="fila"><button type="button" className="h-btn" onClick={() => setCreating(true)}>{L("Nueva persona", "New person")}</button><button type="button" className="h-btn" onClick={() => setImporting(true)}>{L("Importar contactos", "Import contacts")}</button></span>}
            </div>
          )}
          {people && !q && !circle && !archived && !picked && [...proposed.values()].filter((card) => !people.some((person) => person.id === card.id)).map((card) => (
            <a key={card.id} href={`#/personas/${card.id}`} className="h-fila persona" aria-current={card.id === shown ? "true" : undefined}><Cara person={card} /><span className="h-crece medio">{card.name}</span><small>{changesLabel(card.pending)}</small></a>))}
          <Long items={rows} size={36} list={painted}>{(person) => <Row key={person.id} person={person} changes={proposed.get(person.id)?.pending} on={person.id === shown} onOpen={open} restore={restore} picking={!!picked} picked={picked?.has(person.id)}
            onPick={() => setPicked((prev) => { const next = new Set(prev); if (!next.delete(person.id)) next.add(person.id); return next; })} />}</Long>
        </div>
      </section>
      <section className="ficha">
        {shown ? <Persona key={shown} id={shown} mark={mark} onBack={back} onChange={changed} /> : null}
      </section>
      {creating && <NewPerson notify={notify} onClose={() => setCreating(false)} onDone={(made) => { setCreating(false); changed(); open(made.id); }} />}
      {duplicates && <Dialogo wide title={L("Posibles duplicados", "Possible duplicates")} onClose={() => setDuplicates(false)}><DuplicatePeople visible onOpen={() => setDuplicates(false)} /></Dialogo>}
      {importing && <Dialogo wide title={L("Importar contactos", "Import contacts")} onClose={() => setImporting(false)}><VcardImport notify={notify} onDone={() => { setImporting(false); changed(); }} /></Dialogo>}
    </div>
  );
}
