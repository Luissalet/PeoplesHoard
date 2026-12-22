// What comes, day by day, and beside it the people it is time to talk to.
import React, { useEffect, useReducer, useState } from "react";
import { longList } from "../../../server/hoard-commons/fast.js";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Cara, Dialogo, Menu, Page, Section, useAction } from "../components/ui.jsx";
import { Ic } from "../components/icons.jsx";
import { L, locale } from "../lang.js";
import { FamilyLinks } from "../family-links.js";
import { dateLabel, daysAgoLabel } from "../format.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";

const NUDGE_STATUS = { sent: "enviados", nothing: "nada nuevo que enviar", hub_down: "el Hub no contesta; se volverá a intentar", off: "apagados en Ajustes", events_off: "eventos apagados (HOARD_EVENTS=0)" };
const Long = longList(React);
const STATES = { planned: "Prevista", done: "Hecha", cancelled: "Cancelada" };
const REPEAT = { weekly: "cada semana", fortnightly: "cada dos semanas" };
const WINDOWS = [[7, "7 días"], [14, "14 días"], [30, "30 días"], [90, "90 días"], [365, "Un año"]];

const localValue = (value) => { const d = new Date(value); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const hour = (value) => new Date(value).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
const foldText = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const uriOf = (source) => source.uri + (source.locator ? `#${encodeURIComponent(source.locator)}` : "");

/** «Hoy», «Mañana», «jue 24 dic». */
function dayName(date, today) {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 864e5);
  if (days === 0) return L("Hoy", "Today");
  if (days === 1) return L("Mañana", "Tomorrow");
  return new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short", ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) }).replace(/[,.]/g, "").replace(/ de /g, " ");
}

function ReminderForm({ today, item = null, milestone = null, onSave, onClose, busy }) {
  const [form, setForm] = useState(() => {
    if (item) return { text: item.text, due: item.due, kind: REPEAT[item.kind] ? item.kind : "custom" };
    if (!milestone) return { text: "", due: today, kind: "custom" };
    const before = new Date(milestone.start); before.setDate(before.getDate() - 1);
    return { text: milestone.caption, due: [localValue(before).slice(0, 10), today].sort().at(-1), kind: "custom" };
  });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <Dialogo title={item ? L("Editar el recordatorio", "Edit the reminder") : L("Nuevo recordatorio", "New reminder")} onClose={onClose}>
      <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await onSave({ ...form, ...(milestone && { milestone_id: milestone.id }) })) onClose(); }}>
        <label className="h-dato"><span>{L("Qué", "What")}</span><input className="h-campo" value={form.text} onChange={set("text")} required autoFocus maxLength={2000} /></label>
        <label className="h-dato"><span>{L("Día", "Day")}</span><input className="h-campo" type="date" value={form.due} onChange={set("due")} required /></label>
        <label className="h-dato"><span>{L("Se repite", "Repeats")}</span><select className="h-sel" value={form.kind} onChange={set("kind")}><option value="custom">{L("No", "No")}</option><option value="weekly">{L("Cada semana", "Every week")}</option><option value="fortnightly">{L("Cada dos semanas", "Every two weeks")}</option></select></label>
        <div className="h-pie"><button type="button" className="h-btn" onClick={onClose}>{L("Cancelar", "Cancel")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{L("Guardar", "Save")}</button></div>
      </form>
    </Dialogo>
  );
}

function MoveForm({ item, onSave, onClose, busy }) {
  const [move, setMove] = useState({ start: localValue(item.start), end: item.end ? localValue(item.end) : "" });
  const start = (value) => setMove((f) => { const by = Date.parse(value) - Date.parse(f.start); return { start: value, end: f.end && Number.isFinite(by) ? localValue(Date.parse(f.end) + by) : f.end }; });
  return (
    <Dialogo title={L("Mover la cita", "Move the appointment")} onClose={onClose}>
      <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await onSave({ milestone_start: new Date(move.start).toISOString(), milestone_end: move.end ? new Date(move.end).toISOString() : null })) onClose(); }}>
        <label className="h-dato"><span>{L("Empieza", "Starts")}</span><input className="h-campo" type="datetime-local" value={move.start} onChange={(e) => start(e.target.value)} required /></label>
        <label className="h-dato"><span>{L("Acaba", "Ends")}</span><input className="h-campo" type="datetime-local" value={move.end} onChange={(e) => setMove({ ...move, end: e.target.value })} /></label>
        <div className="h-pie"><button type="button" className="h-btn" onClick={onClose}>{L("Cancelar", "Cancel")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{L("Mover", "Move")}</button></div>
      </form>
    </Dialogo>
  );
}

/** An appointment another app keeps here: changes go back to it. */
function Milestone({ item, busy, onUpdate, onRemind, dated = false }) {
  const [moving, setMoving] = useState(false);
  const delivered = item.delivery?.status === "done" ? item.delivery.result : null;
  const status = item.delivery?.status, planned = item.state === "planned";
  return (
    <li className="h-linea" data-ref={`reminder-${item.id}`} data-hoard-title={item.caption} data-hoard-thing={uriOf({ ...item.origin, ...delivered })}>
      <input type="checkbox" className="h-cas" checked={item.state === "done"} disabled={busy} onChange={() => onUpdate(item.id, { milestone_state: item.state === "done" ? "planned" : "done" })} aria-label={L(`Marcar «${item.caption}»`, `Mark “${item.caption}”`)} />
      <span className="crece wrap-anywhere">
        <span className={item.state === "cancelled" ? "t3 line-through" : ""}>{item.caption}</span>
        <span className="block t3 f1"><time dateTime={item.start}>{dated ? `${dateLabel(localValue(item.start).slice(0, 10))}, ` : ""}{hour(item.start)}</time>{item.end && <> a <time dateTime={item.end}>{hour(item.end)}</time></>}{item.person && <>, {item.direction === "owed_to_me" ? "se encarga" : "para"} {item.person}</>}{!planned && `, ${STATES[item.state].toLowerCase()}`}</span>
        {item.quote && <span className="block cita f1 mt-1">«{item.quote}»</span>}
        <FamilyLinks as="span" className="block t3 f1" text={`${delivered ? "Confirmada en" : "De"} ${uriOf({ ...item.origin, ...delivered })}`} />
        {(status === "pending" || status === "failed") && <span className="block f1 aqui" role="status">{status === "pending" ? "Falta que lo confirme su app" : item.delivery.retryable ? "Guardado aquí; se volverá a enviar a su app" : "Su app no ha aceptado el cambio"} <button type="button" className="enl" disabled={busy} onClick={() => onUpdate(item.id, { retry_milestone: true })}>Reintentar</button></span>}
      </span>
      <Menu className="h-btn h-btn-0 h-btn-s h-btn-i quita" label={L("Opciones", "Options")} items={[
        ...(planned ? [{ label: L("Mover", "Move"), onSelect: () => setMoving(true) }, { label: L("Cancelar la cita", "Cancel it"), onSelect: () => onUpdate(item.id, { milestone_state: "cancelled" }) }] : [{ label: L("Reabrir", "Reopen"), onSelect: () => onUpdate(item.id, { milestone_state: "planned" }) }]),
        { label: L("Añadir un recordatorio", "Add a reminder"), onSelect: () => onRemind(item) }]} />
      {moving && <MoveForm item={item} busy={busy} onClose={() => setMoving(false)} onSave={(patch) => onUpdate(item.id, patch)} />}
    </li>
  );
}

function Archive({ items, ...rest }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [arrival, setArrival] = useState(() => new URLSearchParams(window.location.hash.split("?")[1]).get("marcar"));
  useEffect(() => {
    const change = () => setArrival(new URLSearchParams(window.location.hash.split("?")[1]).get("marcar"));
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const words = foldText(query.trim()).split(/\s+/).filter(Boolean);
  const shown = items.filter((item) => {
    if (arrival === `reminder-${item.id}`) return true;
    if (state !== "all" && !(state === "unsent" ? ["pending", "failed"].includes(item.delivery?.status) : item.state === state)) return false;
    const text = foldText([item.caption, item.key, item.origin.uri, item.origin.locator].join(" "));
    return words.every((word) => text.includes(word));
  });
  return (
    <Section title={L("Citas de otras apps", "Appointments of other apps")} aside={<>
      <input type="search" className="h-campo" style={{ width: 180 }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={L("Buscar cita", "Search")} aria-label={L("Buscar entre las citas de otras apps", "Search the appointments of other apps")} />
      <select className="h-sel" style={{ width: 130 }} value={state} onChange={(e) => setState(e.target.value)} aria-label={L("Estado de la cita", "Appointment state")}><option value="all">Todas</option><option value="planned">Previstas</option><option value="done">Hechas</option><option value="cancelled">Canceladas</option><option value="unsent">Sin confirmar</option></select></>}>
      {shown.length ? <ul>{shown.map((item) => <Milestone key={item.id} item={item} dated {...rest} />)}</ul> : <p className="vac">{L("Ninguna con ese filtro", "None with that filter")}</p>}
    </Section>
  );
}

export default function Agenda() {
  const { notify } = useApp();
  const [days, setDays] = useState(30);
  const [report, setReport] = useState(null);
  const [failed, setFailed] = useState(false);
  const [nudges, setNudges] = useState(null);
  const [form, setForm] = useState(null); // { item?, milestone? }
  const [defer, setDefer] = useState(null);
  const [version, reload] = useReducer((n) => n + 1, 0);
  const [run, busy] = useAction(notify);

  useEffect(() => {
    let live = true;
    setFailed(false);
    api.upcoming(days).then((next) => { if (live) setReport(next); }, () => { if (live) setFailed(true); });
    api.nudges.get().then((next) => { if (live) setNudges(next); }, () => { if (live) setNudges(null); });
    return () => { live = false; };
  }, [days, version]);
  const waiting = report?.milestones?.some((item) => item.delivery?.status === "pending" || (item.delivery?.status === "failed" && item.delivery.retryable));
  useEffect(() => { if (!waiting) return undefined; const t = setInterval(reload, 1500); return () => clearInterval(t); }, [waiting]);
  useCopilotRefresh(reload);
  useEffect(() => { window.addEventListener("people:changed", reload); return () => window.removeEventListener("people:changed", reload); }, []);
  useCopilotContext(() => ({ view: { days } }));

  const act = async (work, text, undo) => { const out = await run(work); if (out) { notify({ kind: "ok", text: typeof text === "function" ? text(out) : text, ...(undo ? { undo: () => undo(out).then(reload) } : {}) }); reload(); } return !!out; };
  const talked = (id) => act(() => api.interactions.add(id, { channel: "other", summary: "" }), L("Apuntado", "Noted"), (out) => api.interactions.remove(out.id));
  const update = async (id, patch) => { const out = await run(() => api.reminders.update(id, patch)); if (out) reload(); return !!out; };
  const complete = (r) => act(() => api.reminders.update(r.id, { done: true, expected_due: r.due }), (out) => (REPEAT[out.kind] ? `Hecho. El siguiente, el ${dateLabel(out.due)}` : L("Hecho", "Done")), (out) => (REPEAT[out.kind] ? api.reminders.update(r.id, { due: r.due }) : api.reminders.update(r.id, { done: false })));

  if (!report) return <Page title={L("Agenda", "Agenda")}>{failed ? <div className="h-vacio" role="alert"><b>No se ha podido cargar la agenda</b><button type="button" className="h-btn" onClick={reload}>Reintentar</button></div> : <p className="vac" role="status">{L("Cargando", "Loading")}</p>}</Page>;

  const today = report.as_of;
  const milestones = new Map((report.milestones || []).map((item) => [item.id, item]));
  const near = (item) => { const at = localValue(item.start).slice(0, 10); return item.state === "planned" && at >= today && (Date.parse(at) - Date.parse(today)) / 864e5 <= days; };
  const shownToday = new Set(report.daily.filter((i) => i.kind === "milestone").map((i) => i.id));
  // everything with a day, in one list
  const entries = [
    ...report.birthdays.map((b) => ({ key: `b${b.person_id}`, day: b.date, order: 0, icon: "regalo", title: b.name, href: `#/personas/${b.person_id}`, detail: b.turning_age != null ? L(`cumple ${b.turning_age}`, `turns ${b.turning_age}`) : L("cumpleaños", "birthday"), uri: `hoard://people/person/${b.person_id}` })),
    ...(report.dates || []).map((d) => ({ key: `d${d.id}${d.date}`, day: d.date, order: 0, icon: "agenda", title: d.name, href: `#/personas/${d.person_id}`, detail: `${d.label.toLowerCase()}${d.years ? `, ${d.years} ${d.years === 1 ? "año" : "años"}` : ""}`, uri: `hoard://people/person/${d.person_id}` })),
    ...report.reminders.filter((r) => !milestones.has(r.id)).map((r) => ({ key: `r${r.id}`, day: r.due, order: 2, reminder: r, uri: `hoard://people/reminder/${r.id}` })),
    ...(report.commitments || []).map((c) => ({ key: `c${c.id}`, day: c.due, order: 1, commitment: c, uri: `hoard://people/commitment/${c.id}` })),
    ...(report.plans || []).map((p) => ({ key: `p${p.id}`, day: p.due, order: 1, plan: p, uri: `hoard://people/context-item/${p.id}` })),
    ...[...milestones.values()].filter((m) => shownToday.has(m.id) || near(m)).map((m) => ({ key: `m${m.id}`, day: localValue(m.start).slice(0, 10), order: 0, at: m.start, milestone: m })),
  ].filter((e) => e.day);
  const groups = new Map();
  for (const e of entries.sort((a, b) => a.day.localeCompare(b.day) || a.order - b.order || String(a.at || "").localeCompare(String(b.at || "")))) {
    const key = e.day < today ? "late" : e.day;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const listed = new Set(entries.filter((e) => e.milestone).map((e) => e.milestone.id));
  const others = [...milestones.values()].filter((m) => !listed.has(m.id));
  const late = (e) => (e.day < today ? <span className="mal">{dateLabel(e.day)}</span> : null);

  const row = (e) => {
    if (e.milestone) return <Milestone key={e.key} item={e.milestone} busy={busy} onUpdate={update} onRemind={(m) => setForm({ milestone: m })} />;
    const thing = { "data-hoard-thing": e.uri, "data-hoard-title": e.title || e.reminder?.text || e.commitment?.text || e.plan?.text, tabIndex: 0 };
    if (e.reminder) { const r = e.reminder; return (
      <li key={e.key} className="h-linea" {...thing}>
        <input type="checkbox" className="h-cas" checked={false} disabled={busy} onChange={() => complete(r)} aria-label={L(`Marcar «${r.text}» como hecho`, `Mark “${r.text}” as done`)} />
        <span className="crece"><FamilyLinks as="span" className="wrap-anywhere" text={r.text} /><span className="block t3 f1">{late(e)}{late(e) && (r.person_name || REPEAT[r.kind]) ? ", " : ""}{r.person_name && <a className="enl" href={`#/personas/${r.person_id}`}>{r.person_name}</a>}{REPEAT[r.kind] && `${r.person_name ? ", " : ""}${REPEAT[r.kind]}`}{r.origin?.uri && <FamilyLinks as="span" text={` ${uriOf(r.origin)}`} />}</span></span>
        <Menu className="h-btn h-btn-0 h-btn-s h-btn-i quita" label={L("Opciones", "Options")} items={[{ label: L("Editar", "Edit"), onSelect: () => setForm({ item: r }) }, ...(REPEAT[r.kind] ? [{ label: L("Dejar de repetir", "Stop repeating"), onSelect: () => update(r.id, { kind: "custom" }) }] : []),
          { label: L("Borrar", "Delete"), danger: true, onSelect: () => act(() => api.reminders.remove(r.id), L("Borrado", "Deleted"), () => api.reminders.addGeneral({ person_id: r.person_id, due: r.due, text: r.text, kind: r.kind })) }]} />
      </li>); }
    if (e.commitment) { const c = e.commitment; return (
      <li key={e.key} className="h-linea" {...thing} data-testid="agenda-commitment">
        <input type="checkbox" className="h-cas" checked={false} disabled={busy} onChange={() => act(() => api.commitments.update(c.id, { status: "done" }), L("Cumplido", "Fulfilled"), () => api.commitments.update(c.id, { status: "open" }))} aria-label={L(`Marcar «${c.text}» como cumplido`, `Mark “${c.text}” as fulfilled`)} />
        <span className="crece">{c.text}<span className="block t3 f1">{late(e)}{late(e) && ", "}{c.direction === "i_owe" ? L("se lo debes a", "you owe it to") : L("te lo debe", "owed by")} {c.person_id ? <a className="enl" href={`#/personas/${c.person_id}`}>{c.person_name}</a> : c.person_name || L("alguien", "someone")}</span></span>
        <a className="h-btn h-btn-0 h-btn-s quita" href={`#/abrir/commitment/${c.id}`}>{L("Ver", "View")}</a>
      </li>); }
    if (e.plan) { const p = e.plan; return (
      <li key={e.key} className="h-linea" {...thing}>
        <input type="checkbox" className="h-cas" checked={false} disabled={busy} onChange={() => act(() => api.contexts.updateItem(p.id, { status: "done" }), L("Hecho", "Done"), () => api.contexts.updateItem(p.id, { status: "open" }))} aria-label={L(`Marcar «${p.text}» como hecho`, `Mark “${p.text}” as done`)} />
        <span className="crece">{p.text}<span className="block t3 f1">{late(e)}{late(e) && ", "}<a className="enl" href={`#/contextos/${p.context_id}`}>{p.context_name}</a></span></span>
      </li>); }
    return <li key={e.key} className="h-linea" {...thing}><Ic n={e.icon} /><span className="crece"><a className="enl" href={e.href}>{e.title}</a> <span className="t3">{e.detail}</span></span></li>;
  };
  const contact = (n, text) => (
    <li key={n.person_id} className="h-linea" data-hoard-thing={`hoard://people/person/${n.person_id}`} data-hoard-title={n.name} tabIndex={0}>
      <Cara person={{ id: n.person_id, name: n.name, photo: n.photo }} size={28} />
      <span className="crece"><a className="enl" href={`#/personas/${n.person_id}`}>{n.name}</a><span className="block t3 f1">{text}</span></span>
      <Menu className="h-btn h-btn-0 h-btn-s h-btn-i quita" label={L("Opciones", "Options")} items={[{ label: L("Aplazar", "Postpone"), onSelect: () => setDefer({ id: n.person_id, name: n.name, due: "" }) }]} />
      <button type="button" className="h-btn h-btn-s" disabled={busy} onClick={() => talked(n.person_id)}>{L("Ya hemos hablado", "We talked")}</button>
    </li>
  );
  const cooling = report.cooling || [];

  return (
    <Page title={L("Agenda", "Agenda")} actions={<>
      <select className="h-sel" style={{ width: 104 }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label={L("Cuántos días", "How many days")}>{WINDOWS.map(([n, label]) => <option key={n} value={n}>{label}</option>)}</select>
      <a className="h-btn no-m" href="/api/calendar.ics" download="people.ics">{L("Descargar .ics", "Download .ics")}</a>
      <button type="button" className="h-btn h-btn-1" onClick={() => setForm({})}>{L("Nuevo recordatorio", "New reminder")}</button></>}>
      <div className="ag">
        <div>
          {[...groups].map(([key, items]) => (
            <section key={key} className="dia"><h2 className={key === "late" ? "mal" : ""}>{key === "late" ? L("Sin hacer", "Overdue") : dayName(key, today)}</h2><Long as="ul" items={items}>{row}</Long></section>
          ))}
          {!groups.size && <div className="h-vacio"><b>{L(`Nada en ${days} días`, `Nothing in ${days} days`)}</b><button type="button" className="h-btn" onClick={() => setForm({})}>{L("Nuevo recordatorio", "New reminder")}</button></div>}
          {others.length > 0 && <Archive items={others} busy={busy} onUpdate={update} onRemind={(m) => setForm({ milestone: m })} />}
        </div>
        <aside>
          <Section title={L("Toca hablar", "Time to talk")}>
            {report.neglected.length ? <ul>{report.neglected.map((n) => contact(n, L(`${daysAgoLabel(n.days_since_contact)}, querías cada ${n.contact_every_days} días`, `${n.days_since_contact} days, you wanted every ${n.contact_every_days} days`)))}</ul> : <p className="vac">{L("Nadie", "Nobody")}</p>}
          </Section>
          {cooling.length > 0 && <Section title={L("Hace mucho", "It has been long")}><ul data-testid="agenda-cooling">{cooling.slice(0, 12).map((c) => contact(c, daysAgoLabel(c.days_since_contact)))}</ul>{cooling.length > 12 && <p className="vac">{L(`y ${cooling.length - 12} más`, `and ${cooling.length - 12} more`)}</p>}</Section>}
          {report.deferred_followups.length > 0 && <Section title={L("Aplazadas", "Postponed")}><ul>{report.deferred_followups.map((d) => (
            <li key={d.person_id} className="h-linea"><span className="crece"><a className="enl" href={`#/personas/${d.person_id}`}>{d.name}</a><span className="block t3 f1">{L("hasta el", "until")} {dateLabel(d.due)}</span></span>
              <button type="button" className="h-btn h-btn-s" disabled={busy} onClick={() => act(() => api.people.update(d.person_id, { followup_on: null }), L("Vuelve a avisar", "Reminding again"))}>{L("Retomar ahora", "Resume now")}</button></li>))}</ul></Section>}
          {nudges && <Section title={L("Avisos en el resumen del día", "Notices in the daily digest")}><p className="t2 f1" data-testid="nudges-status">{nudges.enabled ? L(`${nudges.items.length} hoy, ${nudges.pending} sin enviar`, `${nudges.items.length} today, ${nudges.pending} unsent`) : L("Apagados en Ajustes", "Off in Settings")}{nudges.last_run ? `. ${L("Último envío", "Last sent")}: ${new Date(nudges.last_run.at).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })}, ${NUDGE_STATUS[nudges.last_run.status] || nudges.last_run.status}` : ""}</p>
            {nudges.pending > 0 && <button type="button" className="h-btn h-btn-s mt-2" disabled={busy} onClick={async () => { const out = await run(() => api.nudges.send()); if (out) { setNudges(out.report); notify({ kind: out.result.status === "hub_down" ? "error" : "ok", text: out.result.status === "sent" ? `Enviados: ${out.result.sent}` : `Avisos: ${NUDGE_STATUS[out.result.status] || out.result.status}` }); } }}>{L("Enviar ahora", "Send now")}</button>}</Section>}
        </aside>
      </div>
      {form && <ReminderForm today={today} item={form.item} milestone={form.milestone} busy={busy} onClose={() => setForm(null)} onSave={(data) => act(() => (form.item ? api.reminders.update(form.item.id, data) : api.reminders.addGeneral(data)), L("Guardado", "Saved"))} />}
      {defer && <Dialogo title={L(`Aplazar a ${defer.name}`, `Postpone ${defer.name}`)} onClose={() => setDefer(null)}><form className="form" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.people.update(defer.id, { followup_on: defer.due }), L("Aplazada", "Postponed"), () => api.people.update(defer.id, { followup_on: null }))) setDefer(null); }}>
        <label className="h-dato"><span>{L("Avisar el", "Remind on")}</span><input type="date" className="h-campo" value={defer.due} min={today} onChange={(e) => setDefer({ ...defer, due: e.target.value })} required autoFocus /></label>
        <div className="h-pie"><button type="button" className="h-btn" onClick={() => setDefer(null)}>{L("Cancelar", "Cancel")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{L("Aplazar", "Postpone")}</button></div></form></Dialogo>}
    </Page>
  );
}
