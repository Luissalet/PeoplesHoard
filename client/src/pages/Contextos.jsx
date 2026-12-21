// Contexts: the living card of a person or a group. The list on the left, the open card on the right, and one line on top of
// it to note something in passing.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { ConfirmDialog, Dialogo, ItemLoadError, Menu, Section, useAction } from "../components/ui.jsx";
import { Ic } from "../components/icons.jsx";
import { L } from "../lang.js";
import { FamilyLinks, FamilyLinksOf } from "../family-links.js";
import { CommitmentItem } from "../components/Commitments.jsx";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";
import { dateLabel, daysAgoLabel, daysUntilLabel } from "../format.js";

export const ITEM_KINDS = { idea: "Idea de regalo", wish: "Deseo", plan: "Plan", pending: "Pendiente", taste: "Gusto", place: "Lugar", note: "Nota" };
const GROUPS = [["plan", "Planes", "Plans"], ["pending", "Pendiente", "Pending"], ["idea", "Ideas de regalo", "Gift ideas"], ["wish", "Deseos", "Wishes"], ["taste", "Gustos", "Tastes"], ["place", "Lugares", "Places"], ["note", "Notas sueltas", "Notes"]];
const wide = () => window.matchMedia("(min-width: 761px)").matches;

function ItemForm({ item = null, contextId, onSaved, onClose, notify }) {
  const [form, setForm] = useState({ kind: item?.kind || "idea", text: item?.text || "", url: item?.url || "", budget: item?.budget ?? "", due: item?.due || "", remind_days_before: item?.remind_days_before ?? "" });
  const [run, busy] = useAction(notify);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  useCopilotContext(() => ({ editors: form.text.trim() ? [{ kind: item ? "context-item" : "context-item-new", object_id: item?.id || contextId, dirty: true, fields: form }] : [] }));
  const submit = async (e) => {
    e.preventDefault();
    const body = { ...form, budget: form.budget === "" ? null : Number(form.budget), due: form.due || null, remind_days_before: form.remind_days_before === "" ? null : Number(form.remind_days_before) };
    if (await run(() => (item ? api.contexts.updateItem(item.id, body) : api.contexts.addItem(contextId, body)), L("Guardado", "Saved"))) onSaved();
  };
  return (
    <Dialogo title={item ? L("Editar", "Edit") : L("Añadir al contexto", "Add to the context")} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="h-dato"><span>{L("Qué", "What")}</span><input className="h-campo" value={form.text} onChange={set("text")} maxLength={500} required autoFocus /></label>
        <label className="h-dato"><span>{L("Tipo", "Kind")}</span><select className="h-sel" value={form.kind} onChange={set("kind")}>{Object.entries(ITEM_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="h-dato"><span>{L("Día", "Day")}</span><input className="h-campo" type="date" value={form.due} onChange={set("due")} /></label>
        {form.due && <label className="h-dato"><span>{L("Avisar antes", "Remind before")}</span><input className="h-campo" type="number" min="0" max="365" value={form.remind_days_before} onChange={set("remind_days_before")} placeholder={L("21 días", "21 days")} /></label>}
        <label className="h-dato"><span>{L("Página", "Page")}</span><input className="h-campo" type="url" value={form.url} onChange={set("url")} placeholder="https://" maxLength={2000} /></label>
        <label className="h-dato"><span>{L("Máximo, en euros", "At most, in euros")}</span><input className="h-campo" type="number" min="0" step="0.01" value={form.budget} onChange={set("budget")} /></label>
        <div className="h-pie"><button type="button" className="h-btn" onClick={onClose}>{L("Cancelar", "Cancel")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{L("Guardar", "Save")}</button></div>
      </form>
    </Dialogo>
  );
}

function Item({ item, notify, reload, off }) {
  const [run, busy] = useAction(notify);
  const [editing, setEditing] = useState(false);
  const open = item.status === "open";
  const settle = async (status, text) => { if (await run(() => api.contexts.updateItem(item.id, { status }))) { notify({ kind: "ok", text, undo: () => api.contexts.updateItem(item.id, { status: item.status }).then(reload) }); reload(); } };
  const remove = async () => { if (await run(() => api.contexts.removeItem(item.id))) { notify({ kind: "ok", text: L("Borrado", "Deleted"), undo: () => api.contexts.addItem(item.context_id, { kind: item.kind, text: item.text, url: item.url, budget: item.budget, due: item.due, remind_days_before: item.remind_days_before }).then(reload) }); reload(); } };
  const detail = [item.due && dateLabel(item.due), item.budget !== null && item.budget !== undefined && L(`hasta ${item.budget} €`, `up to €${item.budget}`), !open && (item.status === "done" ? L("hecho", "done") : L("descartado", "dropped"))].filter(Boolean).join(", ");
  return (
    <li className="h-linea" data-testid="context-item" data-ref={`context-item-${item.id}`} data-hoard-title={item.text} data-hoard-thing={`hoard://people/context-item/${item.id}`} data-hoard-type="task" tabIndex={0}>
      <input type="checkbox" className="h-cas" checked={item.status === "done"} disabled={busy} onChange={() => settle(open ? "done" : "open", open ? L("Hecho", "Done") : L("Reabierto", "Reopened"))} aria-label={L(`Marcar «${item.text}» como ${open ? "hecho" : "pendiente"}`, `Mark “${item.text}” as ${open ? "done" : "pending"}`)} />
      <span className={`crece wrap-anywhere ${open ? "" : "t3"}`}>{item.url ? <a href={item.url} target="_blank" rel="noreferrer noopener" className="enl">{item.text}</a> : <FamilyLinks as="span" text={item.text} off={off} />}
        {detail && <span className="block t3 f1">{detail}</span>}</span>
      <Menu className="h-btn h-btn-0 h-btn-s h-btn-i quita" label={L("Opciones", "Options")} items={[...(open ? [{ label: L("Editar", "Edit"), onSelect: () => setEditing(true) }, { label: L("Descartar", "Drop"), onSelect: () => settle("dropped", L("Descartado", "Dropped")) }] : [{ label: L("Reabrir", "Reopen"), onSelect: () => settle("open", L("Reabierto", "Reopened")) }]), { label: L("Borrar", "Delete"), danger: true, onSelect: remove }]} />
      {editing && <ItemForm item={item} notify={notify} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </li>
  );
}

/** Note something in passing: the text, what it is, and where it goes. */
function Apuntar({ contexts, contextId, notify, onDone }) {
  const [form, setForm] = useState({ text: "", kind: "idea", due: "" });
  const [to, setTo] = useState(contextId || "");
  const [run, busy] = useAction(notify);
  useEffect(() => { setTo(contextId || ""); }, [contextId]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  useCopilotContext(() => ({ editors: form.text.trim() ? [{ kind: "context-capture", object_id: null, dirty: true, fields: { ...form, target: to } }] : [] }));
  const submit = async (e) => {
    e.preventDefault();
    if (await run(() => api.contexts.capture({ text: form.text, kind: form.kind, ...(to ? { context: to } : {}), ...(form.due ? { due: form.due } : {}) }), L("Apuntado", "Noted"))) { setForm({ ...form, text: "", due: "" }); onDone(); }
  };
  return (
    <form className="apunta ctx-f" onSubmit={submit} data-testid="context-capture">
      <input className="h-campo" value={form.text} onChange={set("text")} placeholder={L("Apuntar una idea, un plan, algo pendiente", "Note an idea, a plan, something pending")} aria-label={L("Qué apuntar", "What to note")} maxLength={500} required />
      <select className="h-sel" value={form.kind} onChange={set("kind")} aria-label={L("Tipo", "Kind")}>{Object.entries(ITEM_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <input className="h-campo" type="date" value={form.due} onChange={set("due")} aria-label={L("Día", "Day")} />
      <select className="h-sel" value={to} onChange={(e) => setTo(e.target.value)} aria-label={L("Dónde", "Where")}><option value="">{L("Sin asignar", "Unassigned")}</option>{contexts.filter((c) => c.name !== "Sin asignar" || c.id === to).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <button type="submit" className="h-btn" disabled={busy}>{L("Apuntar", "Note")}</button>
    </form>
  );
}

function ContextForm({ context = null, notify, onDone, onClose }) {
  const [form, setForm] = useState({ name: context?.name || "", people: (context?.members || []).map((m) => m.name).join(", ") });
  const [run, busy] = useAction(notify);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const people = form.people.split(",").map((p) => p.trim()).filter(Boolean);
    const out = await run(() => (context ? api.contexts.update(context.id, { name: form.name, people }) : api.contexts.create({ name: form.name, kind: "group", people })), L("Guardado", "Saved"));
    if (out) onDone(out.context || out);
  };
  return (
    <Dialogo title={context ? L("Editar el grupo", "Edit the group") : L("Nuevo contexto", "New context")} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="h-dato"><span>{L("Nombre", "Name")}</span><input className="h-campo" value={form.name} onChange={set("name")} placeholder={L("La casa, el equipo", "The house, the team")} maxLength={120} required autoFocus /></label>
        <label className="h-dato"><span>{L("Con quién", "With whom")}</span><input className="h-campo" value={form.people} onChange={set("people")} placeholder={L("nombres separados por comas", "names separated by commas")} /></label>
        <div className="h-pie"><button type="button" className="h-btn" onClick={onClose}>{L("Cancelar", "Cancel")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{L("Guardar", "Save")}</button></div>
      </form>
    </Dialogo>
  );
}

function Contexto({ id, mark, contexts, notify, onChange, onBack }) {
  const [card, setCard] = useState(null);
  const [error, setError] = useState(null);
  const [notes, setNotes] = useState(null);
  const [form, setForm] = useState(""); // "item" | "edit" | "delete"
  const [run, busy] = useAction(notify);
  const target = mark?.startsWith("context-item-") ? mark.slice("context-item-".length) : null;
  const load = useCallback(async () => { setError(null); try { setCard(await api.contexts.get(id, target)); } catch (e) { setError(e); } }, [id, target]);
  useEffect(() => { load(); }, [load]);
  useCopilotRefresh(() => { load(); });
  useCopilotContext(() => ({ editors: card && notes !== null ? [{ kind: "context-notes", object_id: id, dirty: notes !== card.context.notes, fields: { notes } }] : [] }));
  if (error) return <ItemLoadError missing={error.status === 404} retry={load} back="#/contextos" backLabel="Volver a Contextos" />;
  if (!card) return <p className="h-vacio" role="status">{L("Cargando", "Loading")}</p>;
  const reload = () => { load(); onChange(); };
  const saveNotes = async () => { if (notes === null || notes === card.context.notes) return setNotes(null); const sent = notes; if (await run(() => api.contexts.update(id, { notes: sent }), L("Guardado", "Saved"))) { setNotes((now) => (now === sent ? null : now)); load(); } };
  const reply = async (since) => { if (await run(() => api.contexts.reply(id, since))) reload(); };
  const off = !!card.person?.archived;
  const waiting = card.awaiting_reply_since;
  const unassigned = card.context.name === "Sin asignar";
  return (
    <div className="pagina">
      <header className="h-herr" data-ref={`context-${id}`} data-hoard-title={card.context.name}>
        <button type="button" className="h-btn h-btn-0 h-btn-i solo-m" onClick={onBack} aria-label={L("Volver a la lista", "Back to the list")}><Ic n="atras" /></button>
        <h1 className="corta">{card.context.name}</h1>
        <span className="crece corta t3">{[card.members.map((m) => m.name).join(", "), card.person && L(`último contacto ${daysAgoLabel(card.person.days_since_contact)}`, `last contact ${card.person.days_since_contact} days ago`)].filter(Boolean).join(", ")}</span>
        {card.person && <a href={`#/personas/${card.person.id}`} className="h-btn">{L("Ver su ficha", "See their page")}</a>}
        <Menu items={[
          { label: L("Añadir con todos los datos", "Add with every detail"), icon: "mas", onSelect: () => setForm("item") },
          waiting ? { label: L("Ya he contestado", "I have answered"), disabled: busy, onSelect: () => reply(null) } : { label: L("Le debo una respuesta", "I owe a reply"), disabled: busy, onSelect: () => reply(new Date().toISOString().slice(0, 10)) },
          ...(card.context.kind === "group" && !unassigned ? [{ label: L("Editar el grupo", "Edit the group"), onSelect: () => setForm("edit") }] : []),
          null, { label: L("Borrar el contexto", "Delete the context"), danger: true, onSelect: () => setForm("delete") }]} />
      </header>
      {waiting && <div className="h-aviso"><span className="h-crece">{L(`Sin contestar desde el ${dateLabel(waiting)}, ${card.awaiting_reply_days} ${card.awaiting_reply_days === 1 ? "día" : "días"}`, `Unanswered since ${dateLabel(waiting)}, ${card.awaiting_reply_days} days`)}</span><button type="button" className="h-btn h-btn-s" onClick={() => reply(null)}>{L("Ya he contestado", "I have answered")}</button></div>}
      <div className="h-rueda"><div className="hoja-a">
        <div className="pt-3"><Apuntar contexts={contexts} contextId={id} notify={notify} onDone={reload} /></div>
        <div className="ctx">
          {GROUPS.filter(([kind]) => card.items[kind].length).map(([kind, es, en]) => <Section key={kind} title={L(es, en)}><ul data-testid={`context-group-${kind}`}>{card.items[kind].map((item) => <Item key={item.id} item={item} notify={notify} reload={reload} off={off} />)}</ul></Section>)}
          {card.dates.length > 0 && <Section title={L("Fechas", "Dates")}>{card.dates.map((d) => <div key={`${d.kind}${d.label}${d.date}`} className="h-dato"><span>{d.label}</span><span>{dateLabel(d.date)}, {daysUntilLabel(d.days_until)}{d.years ? `, ${d.years} años` : ""}</span></div>)}</Section>}
          {card.commitments.length > 0 && <Section title={L("Compromisos", "Commitments")}><ul>{card.commitments.map((c) => <CommitmentItem key={c.id} c={c} showPerson={false} showSide onChange={reload} notify={notify} />)}</ul></Section>}
          <Section title={L("Notas", "Notes")}><textarea className="h-campo suave notas" value={notes ?? card.context.notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} rows={3} maxLength={20000} placeholder={L("Lo que conviene recordar", "Worth remembering")} aria-label={L("Notas", "Notes")} /><FamilyLinksOf text={card.context.notes} label={L("Enlaces", "Links")} off={off} /></Section>
          {card.done.length > 0 && <Section><details open={card.done.some((i) => i.id === target)}><summary className="t3 f1">{card.done.length} {L("hechas o descartadas", "done or dropped")}</summary><ul>{card.done.map((item) => <Item key={item.id} item={item} notify={notify} reload={reload} off={off} />)}</ul></details></Section>}
        </div>
      </div></div>
      {form === "item" && <ItemForm contextId={id} notify={notify} onClose={() => setForm("")} onSaved={() => { setForm(""); reload(); }} />}
      {form === "edit" && <ContextForm context={{ ...card.context, members: card.members }} notify={notify} onClose={() => setForm("")} onDone={() => { setForm(""); reload(); }} />}
      <ConfirmDialog open={form === "delete"} title={L(`¿Borrar «${card.context.name}»?`, `Delete “${card.context.name}”?`)} confirmLabel={L("Borrar", "Delete")} text={L("Se borra todo lo apuntado en él. La persona y sus datos se quedan. No se puede deshacer.", "Everything noted in it goes. The person and their facts stay. It cannot be undone.")}
        onConfirm={async () => { setForm(""); if (await run(() => api.contexts.remove(id), L("Borrado", "Deleted"))) { onChange(); onBack(); } }} onCancel={() => setForm("")} />
    </div>
  );
}

export default function Contextos({ id, mark }) {
  const { notify } = useApp();
  const [contexts, setContexts] = useState(null);
  const [soon, setSoon] = useState([]);
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const list = useRef(null);
  const load = useCallback(async () => {
    try { const [all, next] = await Promise.all([api.contexts.list({ q }), api.contexts.upcoming(60)]); setContexts(all.contexts); setSoon(next.items); } catch (e) { notify({ kind: "error", text: e.message }); }
  }, [q, notify]);
  useEffect(() => { const t = setTimeout(load, q ? 140 : 0); return () => clearTimeout(t); }, [load, q]);
  useCopilotRefresh(() => { load(); });
  useCopilotContext(() => ({ view: { filters: q ? { q } : {} } }));
  const rows = contexts || [];
  const shown = id || (wide() ? rows[0]?.id : null) || null;
  const next = new Map();
  for (const item of soon) if (!next.has(item.context_id)) next.set(item.context_id, item);
  const open = (cid, focus) => { window.location.hash = `#/contextos/${cid}`; if (focus) requestAnimationFrame(() => list.current?.querySelector(`[data-ctx="${cid}"]`)?.focus()); };
  const keys = (e) => {
    if (!["ArrowDown", "ArrowUp"].includes(e.key) || !rows.length) return;
    e.preventDefault();
    const at = rows.findIndex((c) => c.id === shown);
    open(rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))].id, true);
  };
  return (
    <div className="agenda" data-ve={id ? "ficha" : "lista"}>
      <section className="lista" aria-label={L("Contextos", "Contexts")}>
        <div className="h-herr">
          <input className="h-campo" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("Buscar contexto", "Search contexts")} aria-label={L("Buscar contexto", "Search contexts")} />
          <button type="button" className="h-btn h-btn-i" onClick={() => setCreating(true)} title={L("Nuevo contexto", "New context")} aria-label={L("Nuevo contexto", "New context")}><Ic n="mas" /></button>
        </div>
        <div ref={list} className="h-rueda filas" onKeyDown={keys} data-testid="context-list">
          {rows.map((c) => (
            <a key={c.id} href={`#/contextos/${c.id}`} data-ctx={c.id} className="h-fila persona" aria-current={c.id === shown ? "true" : undefined} tabIndex={c.id === shown ? 0 : -1} data-hoard-thing={c.ref} data-hoard-title={c.name}>
              <Ic n={c.person_id ? "meet" : "personas"} />
              <span className="h-crece"><span className="medio">{c.name}</span>{next.get(c.id) && <span className="t3 f1 apodo">{next.get(c.id).text}, {daysUntilLabel(next.get(c.id).days_until)}</span>}</span>
              {c.awaiting_reply_since && <small className="aqui">{L("sin contestar", "unanswered")}</small>}<small>{c.open_items || ""}</small>
            </a>
          ))}
          {contexts && !rows.length && <div className="h-vacio"><b>{q ? L(`Ninguno con «${q}»`, `None match “${q}”`) : L("Todavía no hay ninguno", "None yet")}</b><button type="button" className="h-btn" onClick={() => (q ? setQ("") : setCreating(true))}>{q ? L("Borrar la búsqueda", "Clear the search") : L("Nuevo contexto", "New context")}</button></div>}
        </div>
      </section>
      <section className="ficha">
        {shown ? <Contexto key={shown} id={shown} mark={mark} contexts={rows} notify={notify} onChange={load} onBack={() => { window.location.hash = "#/contextos"; }} />
          : contexts && !q && <div className="pagina"><div className="hoja-a pt-3"><Apuntar contexts={[]} notify={notify} onDone={load} /></div></div>}
      </section>
      {creating && <ContextForm notify={notify} onClose={() => setCreating(false)} onDone={(made) => { setCreating(false); load(); if (made?.id) open(made.id); }} />}
    </div>
  );
}
