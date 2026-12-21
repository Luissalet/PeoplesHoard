// What a person's page repeats: ways to reach them, facts, what you talked about, reminders and gift ideas. Each keeps its
// own small form and calls back into Persona.jsx to reload the record after a write.
import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { Menu, Section, useAction } from "./ui.jsx";
import { Ic } from "./icons.jsx";
import { L, locale } from "../lang.js";
import { CHANNELS, ALIAS_KINDS, dateLabel } from "../format.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";
import { interactionBody, interactionTime } from "../interaction-time.js";
import { FamilyLinks } from "../family-links.js";

/** The «+» beside a title that opens its form. */
export const Abrir = ({ on, label, onClick }) => <button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i" aria-expanded={on} title={label} aria-label={label} onClick={onClick}><Ic n={on ? "cerrar" : "mas"} /></button>;

/** A value that is edited in place and saved on leaving. */
function Valor({ value, onSave, label, max }) {
  const [draft, setDraft] = useState(null);
  const leave = async () => { const next = draft; if (next === null || !next.trim() || next === value) return setDraft(null); if (await onSave(next.trim())) setDraft(null); };
  return <textarea rows={1} className="h-campo suave linea" aria-label={label} maxLength={max} value={draft ?? value} onChange={(e) => setDraft(e.target.value)} onBlur={leave}
    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } if (e.key === "Escape") { setDraft(null); e.stopPropagation(); } }} />;
}

export function Contacto({ person, reload, notify }) {
  const [form, setForm] = useState(null);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: form?.value.trim() ? [{ kind: "alias-new", object_id: null, person_id: person.id, dirty: true, fields: form }] : [] }));
  const add = async (e) => { e.preventDefault(); if (await run(() => api.aliases.add(person.id, form))) { setForm(null); reload(); } };
  const remove = async (a) => { if (await run(() => api.aliases.remove(a.id))) { notify({ kind: "ok", text: L("Borrado", "Deleted"), undo: () => api.aliases.add(person.id, { kind: a.kind, value: a.value }).then(reload) }); reload(); } };
  return (
    <Section data-proposal-path="aliases" title={L("Contacto", "Contact")} aside={<Abrir on={!!form} label={L("Añadir correo, teléfono o usuario", "Add e-mail, phone or handle")} onClick={() => setForm(form ? null : { kind: "phone", value: "" })} />}>
      {person.aliases.map((a) => (
        <div key={a.id} className="h-dato par" data-ref={`alias-${a.id}`} data-proposal-path={`aliases/${a.id}`}><span>{ALIAS_KINDS[a.kind] || a.kind}</span>
          <span className="fila"><Valor value={a.value} label={ALIAS_KINDS[a.kind]} max={200} onSave={async (value) => { const ok = await run(() => api.aliases.update(a.id, { value })); if (ok) reload(); return ok; }} />
            <button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i quita" onClick={() => remove(a)} aria-label={L(`Borrar ${a.value}`, `Delete ${a.value}`)} title={L("Borrar", "Delete")}><Ic n="cerrar" /></button></span></div>
      ))}
      {!person.aliases.length && !form && <p className="vac">{L("Con un correo o un teléfono, sus mensajes se reconocen solos", "With an e-mail or a phone, their messages are recognised")}</p>}
      {form && <form className="mini-f" onSubmit={add}>
        <select className="h-sel" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label={L("Tipo", "Kind")}>{Object.entries(ALIAS_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input className="h-campo" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} maxLength={200} required autoFocus aria-label={L("Valor", "Value")} />
        <button type="submit" className="h-btn" disabled={busy}>{L("Añadir", "Add")}</button>
      </form>}
    </Section>
  );
}

export function Datos({ person, reload, notify }) {
  const [form, setForm] = useState(null);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: form && (form.key.trim() || form.value.trim()) ? [{ kind: "fact-new", object_id: null, person_id: person.id, dirty: true, fields: form }] : [] }));
  const add = async (e) => { e.preventDefault(); if (await run(() => api.facts.add(person.id, form))) { setForm({ key: "", value: "" }); reload(); } };
  const remove = async (f) => { if (await run(() => api.facts.remove(f.id))) { notify({ kind: "ok", text: L("Borrado", "Deleted"), undo: () => api.facts.add(person.id, { key: f.key, value: f.value }).then(reload) }); reload(); } };
  const times = person.facts.reduce((map, f) => map.set(f.key.toLowerCase(), (map.get(f.key.toLowerCase()) || 0) + 1), new Map());
  return (
    <Section data-proposal-path="facts" title={L("Datos", "Facts")} aside={<Abrir on={!!form} label={L("Añadir un dato", "Add a fact")} onClick={() => setForm(form ? null : { key: "", value: "" })} />}>
      {person.facts.map((f) => (
        <div key={f.id} className="h-dato par" data-ref={`fact-${f.id}`} data-hoard-title={f.key} data-proposal-path={`facts/${f.id}`}>
          <span title={times.get(f.key.toLowerCase()) > 1 ? L("Hay varios con este nombre: comprueba cuál vale", "There are several: check which one holds") : undefined}>{f.key}{times.get(f.key.toLowerCase()) > 1 && <b className="aqui"> ?</b>}</span>
          <span className="fila"><Valor value={f.value} label={f.key} max={2000} onSave={async (value) => { const ok = await run(() => api.facts.update(f.id, { value })); if (ok) reload(); return ok; }} />
            <button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i quita" onClick={() => remove(f)} aria-label={L(`Borrar ${f.key}`, `Delete ${f.key}`)} title={L("Borrar", "Delete")}><Ic n="cerrar" /></button></span></div>
      ))}
      {!person.facts.length && !form && <p className="vac">{L("Trabajo, hijos, alergias, gustos", "Work, children, allergies, likes")}</p>}
      {form && <form className="mini-f" onSubmit={add}>
        <input className="h-campo" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder={L("le gusta", "likes")} maxLength={80} required autoFocus aria-label={L("Qué", "What")} />
        <input className="h-campo" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder={L("el senderismo", "hiking")} maxLength={2000} required aria-label={L("Valor", "Value")} />
        <button type="submit" className="h-btn" disabled={busy}>{L("Añadir", "Add")}</button>
      </form>}
    </Section>
  );
}

const day = (iso) => new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short" });

/** What you have talked about, newest first by year, with the line to note today's on top. */
export function Historia({ person, reload, notify }) {
  const blank = { channel: person.interactions[0]?.channel || "whatsapp", summary: "", local_at: "" };
  const [form, setForm] = useState(blank);
  const [other, setOther] = useState(false);
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState(null);
  const [run, busy] = useAction(notify);
  const time = interactionTime(form.local_at);
  useCopilotContext(() => ({ editors: form.summary.trim() || form.local_at ? [{ kind: "interaction-new", object_id: null, person_id: person.id, dirty: true, fields: { ...form, ...(time ? { at: time.at, time_zone: time.time_zone, utc_offset: time.utc_offset } : {}) } }] : [] }));
  const add = async (e) => {
    e.preventDefault();
    if (await run(() => api.interactions.add(person.id, interactionBody(form)), L("Apuntado", "Noted"))) { setForm({ ...blank, channel: form.channel }); setOther(false); reload(); }
  };
  const remove = async (i) => { if (await run(() => api.interactions.remove(i.id))) { notify({ kind: "ok", text: L("Borrado", "Deleted"), undo: () => api.interactions.add(person.id, { channel: i.channel, summary: i.summary, at: i.at }).then(reload) }); reload(); } };
  const rows = all ? person.interactions : person.interactions.slice(0, 12);
  const year = (iso) => new Date(iso).getFullYear();
  return (
    <Section title={L("Lo que habéis hablado", "What you talked about")} aside={person.interactions.length > 0 && <span className="t3 f1 num">{person.interactions.length}</span>}>
      <form className="apunta" onSubmit={add}>
        <select className="h-sel" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} aria-label={L("Por dónde", "Channel")}>{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input className="h-campo" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} maxLength={2000} placeholder={L("De qué habéis hablado", "What you talked about")} aria-label={L("De qué habéis hablado", "What you talked about")} />
        {other ? <input type="datetime-local" className="h-campo cuando" value={form.local_at} onChange={(e) => setForm({ ...form, local_at: e.target.value })} aria-label={L("Cuándo", "When")} title={time ? `${time.label}, ${time.time_zone} (${time.utc_offset})` : undefined} autoFocus />
          : <button type="button" className="h-btn h-btn-0" onClick={() => setOther(true)}>{L("Hoy", "Today")}</button>}
        <button type="submit" className="h-btn" disabled={busy}>{L("Apuntar", "Note")}</button>
      </form>
      <ol className="hist">
        {rows.map((i, n) => (
          <React.Fragment key={i.id}>
            {(n === 0 ? year(i.at) !== new Date().getFullYear() : year(i.at) !== year(rows[n - 1].at)) && <li className="anyo">{year(i.at)}</li>}
            <li className="h-linea" data-ref={`interaction-${i.id}`} data-hoard-title={L("Contacto", "Contact")}>
              <time dateTime={i.at} title={new Date(i.at).toLocaleString(locale())}>{day(i.at)}</time>
              <Ic n={i.channel} />
              {editing?.id === i.id
                ? <form className="fila crece" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.interactions.update(i.id, { summary: editing.summary }))) { setEditing(null); reload(); } }}>
                  <input className="h-campo" value={editing.summary} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} autoFocus onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }} aria-label={L("De qué hablasteis", "What it was about")} /><button type="submit" className="h-btn">{L("Guardar", "Save")}</button></form>
                : <><FamilyLinks as="span" className="crece wrap-anywhere" text={i.summary || CHANNELS[i.channel]} off={!!person.archived} />
                  <Menu className="h-btn h-btn-0 h-btn-s h-btn-i quita" label={L("Opciones", "Options")} items={[{ label: L("Editar", "Edit"), onSelect: () => setEditing({ id: i.id, summary: i.summary }) }, { label: L("Borrar", "Delete"), danger: true, onSelect: () => remove(i) }]} /></>}
            </li>
          </React.Fragment>
        ))}
      </ol>
      {!all && person.interactions.length > rows.length && <button type="button" className="h-btn h-btn-0" onClick={() => setAll(true)}>{L(`Ver ${person.interactions.length - rows.length} anteriores`, `Show ${person.interactions.length - rows.length} earlier`)}</button>}
    </Section>
  );
}

const REPEAT = { custom: ["Una vez", "Once"], weekly: ["Cada semana", "Every week"], fortnightly: ["Cada dos semanas", "Every two weeks"] };

export function Recordatorios({ person, reload, notify }) {
  const [form, setForm] = useState(null);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: form && (form.due || form.text.trim()) ? [{ kind: "reminder-new", object_id: null, person_id: person.id, dirty: true, fields: form }] : [] }));
  const add = async (e) => { e.preventDefault(); if (await run(() => api.reminders.add(person.id, form))) { setForm(null); reload(); } };
  const toggle = async (r) => { if (await run(() => api.reminders.update(r.id, { done: !r.done }))) reload(); };
  const remove = async (r) => { if (await run(() => api.reminders.remove(r.id))) { notify({ kind: "ok", text: L("Borrado", "Deleted"), undo: () => api.reminders.add(person.id, { due: r.due, text: r.text, kind: r.kind }).then(reload) }); reload(); } };
  const open = person.reminders.filter((r) => !r.done), done = person.reminders.filter((r) => r.done);
  const row = (r) => (
    <li key={r.id} className="h-linea" data-ref={`reminder-${r.id}`} data-hoard-title={r.text} data-hoard-thing={`hoard://people/reminder/${r.id}`} data-hoard-type="deadline" tabIndex={0} data-proposal-path={`reminders/${r.id}`}>
      <input type="checkbox" className="h-cas" checked={r.done} onChange={() => toggle(r)} aria-label={L(`Marcar «${r.text}» como ${r.done ? "pendiente" : "hecho"}`, `Mark “${r.text}” as ${r.done ? "pending" : "done"}`)} />
      <span className="crece"><FamilyLinks as="span" className={`wrap-anywhere ${r.done ? "t3 line-through" : ""}`} text={r.text} off={!!person.archived} />
        <span className="block t3 f1">{dateLabel(r.due)}{REPEAT[r.kind] && r.kind !== "custom" ? `, ${L(...REPEAT[r.kind]).toLowerCase()}` : ""}</span></span>
      <button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i quita" onClick={() => remove(r)} aria-label={L(`Borrar «${r.text}»`, `Delete “${r.text}”`)} title={L("Borrar", "Delete")}><Ic n="cerrar" /></button>
    </li>
  );
  return (
    <Section data-proposal-path="reminders" title={L("Recordatorios", "Reminders")} aside={<Abrir on={!!form} label={L("Añadir un recordatorio", "Add a reminder")} onClick={() => setForm(form ? null : { due: "", text: "", kind: "custom" })} />}>
      {form && <form className="mini-f ancha" onSubmit={add}>
        <input className="h-campo" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder={L("Qué recordar", "What to remember")} maxLength={2000} required autoFocus aria-label={L("Qué recordar", "What to remember")} />
        <span className="fila"><input type="date" className="h-campo" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} required aria-label={L("Día", "Day")} />
          <select className="h-sel" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label={L("Repetición", "Repeat")}>{Object.entries(REPEAT).map(([k, v]) => <option key={k} value={k}>{L(...v)}</option>)}</select></span>
        <button type="submit" className="h-btn" disabled={busy}>{L("Añadir", "Add")}</button>
      </form>}
      <ul>{open.map(row)}</ul>
      {!open.length && !form && <p className="vac">{L("Ninguno pendiente", "None pending")}</p>}
      {done.length > 0 && <details><summary className="t3 f1">{done.length} {L(done.length === 1 ? "hecho" : "hechos", "done")}</summary><ul>{done.map(row)}</ul></details>}
    </Section>
  );
}

const WATCH_PROBLEMS = {
  hub_down: "El Hub no contesta.", tool_missing: "Esta versión de Tantalus no sabe vigilar productos.",
  tantalus_unavailable: "Tantalus está apagado.", tantalus_error: "Tantalus no ha podido crear el vigilante.",
};

/** Gift ideas of one person: add, mark as given or dropped, ask Tantalus to watch the price, delete. */
export function Regalos({ person, notify }) {
  const [gifts, setGifts] = useState([]);
  const [form, setForm] = useState(null);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: form && (form.idea.trim() || form.url.trim() || form.budget !== "") ? [{ kind: "gift-new", object_id: null, person_id: person.id, dirty: true, fields: form }] : [] }));
  const load = useCallback(async () => {
    try { setGifts((await api.gifts.list({ person: person.id, status: "all" })).gifts); } catch (e) { notify({ kind: "error", text: e.message }); }
  }, [person.id, notify]);
  useEffect(() => { load(); }, [load, person]);
  useCopilotRefresh(() => { load(); });
  const add = async (e) => {
    e.preventDefault();
    if (await run(() => api.gifts.add(person.id, { idea: form.idea, url: form.url, budget: form.budget === "" ? null : Number(form.budget) }))) { setForm(null); load(); }
  };
  const status = async (g, next, text) => { if (await run(() => api.gifts.update(g.id, { status: next }))) { notify({ kind: "ok", text, undo: () => api.gifts.update(g.id, { status: g.status }).then(load) }); load(); } };
  const remove = async (g) => { if (await run(() => api.gifts.remove(g.id))) { notify({ kind: "ok", text: L("Borrada", "Deleted"), undo: () => api.gifts.add(person.id, { idea: g.idea, url: g.url, budget: g.budget }).then(load) }); load(); } };
  const watch = async (g) => {
    const out = await run(() => api.gifts.watch(g.id));
    if (!out) return;
    notify(out.ok ? { kind: "ok", text: out.existing ? "Tantalus ya lo estaba vigilando" : "Tantalus vigila el precio" } : { kind: "error", text: WATCH_PROBLEMS[out.status] || out.detail || "No se ha podido vigilar." });
    load();
  };
  const open = gifts.filter((g) => g.status === "idea"), closed = gifts.filter((g) => g.status !== "idea");
  const row = (g) => (
    <li key={g.id} className="h-linea" data-ref={`gift-${g.id}`} data-hoard-title={g.idea} data-hoard-thing={g.ref} data-hoard-type="product" tabIndex={0} data-proposal-path={`gifts/${g.id}`}>
      <Ic n="regalo" />
      <span className="crece">{g.url ? <a href={g.url} target="_blank" rel="noreferrer noopener" className="enl wrap-anywhere">{g.idea}</a> : <FamilyLinks as="span" className="wrap-anywhere" text={g.idea} off={!!person.archived} />}
        {(g.budget !== null || g.watched || g.status !== "idea") && <span className="block t3 f1">{[g.budget !== null && L(`hasta ${g.budget} €`, `up to €${g.budget}`), g.watched && L("precio vigilado", "price watched"), g.status === "bought" && L("regalado", "given"), g.status === "dropped" && L("descartado", "dropped")].filter(Boolean).join(", ")}</span>}</span>
      <Menu className="h-btn h-btn-0 h-btn-s h-btn-i quita" label={L("Opciones", "Options")} items={[
        ...(g.status === "idea" ? [{ label: L("Ya regalado", "Already given"), onSelect: () => status(g, "bought", L("Regalado", "Given")) }, ...(g.watched ? [] : [{ label: L("Vigilar el precio", "Watch the price"), disabled: busy, onSelect: () => watch(g) }]), { label: L("Descartar", "Drop"), onSelect: () => status(g, "dropped", L("Descartado", "Dropped")) }]
          : [{ label: L("Recuperar", "Restore"), onSelect: () => status(g, "idea", L("Recuperada", "Restored")) }]),
        { label: L("Borrar", "Delete"), danger: true, onSelect: () => remove(g) }]} />
    </li>
  );
  return (
    <Section data-proposal-path="gifts" title={L("Ideas de regalo", "Gift ideas")} aside={<Abrir on={!!form} label={L("Añadir una idea de regalo", "Add a gift idea")} onClick={() => setForm(form ? null : { idea: "", url: "", budget: "" })} />}>
      {form && <form className="mini-f ancha" onSubmit={add}>
        <input className="h-campo" value={form.idea} onChange={(e) => setForm({ ...form, idea: e.target.value })} placeholder={L("Qué le regalarías", "What you would give")} maxLength={300} required autoFocus aria-label={L("Idea", "Idea")} />
        <span className="fila"><input className="h-campo" type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://" maxLength={2000} aria-label={L("Página", "Page")} />
          <input className="h-campo" style={{ width: 92 }} type="number" min="0" step="0.01" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} placeholder={L("máx. €", "max €")} aria-label={L("Precio máximo", "Highest price")} /></span>
        <button type="submit" className="h-btn" disabled={busy}>{L("Añadir", "Add")}</button>
      </form>}
      <ul data-testid="gift-list">{open.map(row)}</ul>
      {!open.length && !form && <p className="vac">{L("Ninguna apuntada", "None noted")}</p>}
      {closed.length > 0 && <details><summary className="t3 f1">{closed.length} {L("regaladas o descartadas", "given or dropped")}</summary><ul>{closed.map(row)}</ul></details>}
    </Section>
  );
}
