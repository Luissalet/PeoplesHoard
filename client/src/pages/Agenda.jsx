import React, { useEffect, useReducer, useState } from "react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Page, Section, Empty, Field, useAction } from "../components/ui.jsx";
import { FamilyLinks } from "../family-links.js";
import { dateLabel, daysAgoLabel, daysUntilLabel, commitmentDue, DIRECTION_LABELS } from "../format.js";

const NUDGE_STATUS = {
  sent: "enviados", nothing: "nada nuevo que enviar", hub_down: "el hub no responde; se reintentará", off: "desactivados en Ajustes",
  events_off: "eventos apagados (HOARD_EVENTS=0)",
};

/** Whole months or days since: «5 meses», «3 semanas». */
function sinceWords(days) {
  if (days < 14) return `${days} ${days === 1 ? "día" : "días"}`;
  if (days < 60) return `${Math.floor(days / 7)} semanas`;
  if (days < 365) return `${Math.floor(days / 30)} meses`;
  return Math.floor(days / 365) === 1 ? "más de un año" : `más de ${Math.floor(days / 365)} años`;
}
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";

const DAILY_LABELS = {
  reminder: "Recordatorio", commitment: "Compromiso", "context-item": "Contexto",
  birthday: "Cumpleaños", date: "Fecha señalada", followup: "Seguimiento",
};

const milestoneDate = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" });
const milestoneStates = { planned: "Previsto", done: "Hecho", cancelled: "Cancelado" };
const recurrence = { weekly: "Cada semana", fortnightly: "Cada dos semanas" };

function localDateTimeValue(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function OriginLink({ source, label = "Origen" }) {
  const uri = source.uri + (source.locator ? `#${encodeURIComponent(source.locator)}` : "");
  return <FamilyLinks className="help" text={`${label}: ${uri}`} />;
}

function MilestoneRow({ item, today, busy, onUpdate, onSaveReminder }) {
  const [move, setMove] = useState(null);
  const [reminding, setReminding] = useState(false);
  const delivered = item.delivery?.status === "done" ? item.delivery.result : null;
  const source = { ...item.origin, ...delivered };
  const status = item.delivery?.status;
  const retrying = status === "failed" && item.delivery.retryable;
  const changeStart = (start) => setMove((form) => {
    const offset = Date.parse(start) - Date.parse(form.start);
    const end = form.end && Number.isFinite(offset) ? localDateTimeValue(Date.parse(form.end) + offset) : form.end;
    return { start, end };
  });
  return <li className="space-y-1 py-3 text-[13px] wrap-anywhere" data-ref={`reminder-${item.id}`} data-hoard-thing={`hoard://people/reminder/${item.id}`} data-hoard-type="deadline" data-hoard-title={item.caption}>
    <div className="font-semibold">{item.caption}</div>
    <div className="help"><time dateTime={item.start}>{milestoneDate.format(new Date(item.start))}</time>
      {item.end && <> – <time dateTime={item.end}>{milestoneDate.format(new Date(item.end))}</time></>} · {milestoneStates[item.state]}
    </div>
    {item.quote && <blockquote className="help m-0">«{item.quote}»</blockquote>}
    {item.person && <div className="help">{item.direction === "owed_to_me" ? "Se encarga" : "Para"} {item.person}</div>}
    <OriginLink source={source} label={delivered ? "Confirmado en origen" : "Origen"} />
    <div className="flex flex-wrap gap-2 pt-1">
      {item.state === "planned" ? <>
        <button type="button" className="btn btn-sm" aria-expanded={!!move} onClick={() => {
          setReminding(false);
          setMove(move ? null : { start: localDateTimeValue(item.start), end: item.end ? localDateTimeValue(item.end) : "" });
        }}>Mover cita</button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onUpdate(item.id, { milestone_state: "done" })}>Completar</button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onUpdate(item.id, { milestone_state: "cancelled" })}>Cancelar cita</button>
      </> : <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onUpdate(item.id, { milestone_state: "planned" })}>Reabrir</button>}
      <button type="button" className="btn btn-sm" aria-expanded={reminding} onClick={() => {
        setMove(null); setReminding(!reminding);
      }}>Añadir recordatorio</button>
    </div>
    {move && <form className="flex flex-wrap items-end gap-2 pt-1" onSubmit={async (event) => {
      event.preventDefault();
      const start = new Date(move.start).toISOString();
      const end = move.end ? new Date(move.end).toISOString() : null;
      if (await onUpdate(item.id, { milestone_start: start, milestone_end: end })) setMove(null);
    }}>
      <Field label="Inicio"><input className="field field-sm max-w-full" type="datetime-local" value={move.start} onChange={(event) => changeStart(event.target.value)} required /></Field>
      <Field label="Fin (opcional)"><input className="field field-sm max-w-full" type="datetime-local" value={move.end} onChange={(event) => setMove((current) => ({ ...current, end: event.target.value }))} /></Field>
      <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>Guardar horario</button>
    </form>}
    {reminding && <ReminderCapture today={today} milestone={item} busy={busy} onSave={onSaveReminder} onCancel={() => setReminding(false)} />}
    {(status === "pending" || status === "failed") && <div className="help flex flex-wrap items-center gap-2" role="status">
      {status === "pending" ? "Pendiente de confirmación en origen." : retrying ? "Cambio guardado. Se reintentará el envío." : "El origen no ha aceptado el cambio."}
      <button type="button" className="btn-link" disabled={busy} onClick={() => onUpdate(item.id, { retry_milestone: true })}>Reintentar ahora</button>
    </div>}
  </li>;
}

const foldMilestoneText = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const arrivalMarker = () => new URLSearchParams(window.location.hash.split("?")[1]).get("marcar");

function MilestoneArchive({ items, today, busy, onUpdate, onSaveReminder }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [arrival, setArrival] = useState(arrivalMarker);
  useEffect(() => {
    const change = () => setArrival(arrivalMarker());
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const words = foldMilestoneText(query.trim()).split(/\s+/).filter(Boolean);
  const filtered = items.filter((item) => {
    if (arrival === `reminder-${item.id}`) return true;
    const matchesState = state === "all" || (state === "unsent"
      ? ["pending", "failed"].includes(item.delivery?.status) : item.state === state);
    if (!matchesState) return false;
    const text = foldMilestoneText([item.caption, item.key, item.origin.uri, item.origin.locator].join(" "));
    return words.every((word) => text.includes(word));
  });
  return <Section className="mb-4" title="Otros hitos de la familia">
    <div className="mb-2 flex flex-wrap items-end gap-2" role="search" aria-label="Hitos de la familia">
      <Field label="Buscar otros hitos" className="min-w-0 flex-1 basis-44">
        <input type="search" className="field field-sm" value={query} onChange={(event) => setQuery(event.target.value)} />
      </Field>
      <Field label="Estado del hito">
        <select className="field field-sm" value={state} onChange={(event) => setState(event.target.value)}>
          <option value="all">Todos</option>
          <option value="planned">Previstos</option>
          <option value="done">Completados</option>
          <option value="cancelled">Cancelados</option>
          <option value="unsent">Pendientes de confirmación</option>
        </select>
      </Field>
    </div>
    {filtered.length ? <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
      {filtered.map((item) => <MilestoneRow key={item.id} item={item} today={today} busy={busy} onUpdate={onUpdate} onSaveReminder={onSaveReminder} />)}
    </ul> : <Empty text="Ningún hito coincide con los filtros." />}
  </Section>;
}

function ReminderCapture({ today, milestone, busy, onSave, onCancel }) {
  const [text, setText] = useState(milestone?.caption ?? "");
  const [kind, setKind] = useState("custom");
  const [due, setDue] = useState(() => {
    if (!milestone) return today;
    const previous = new Date(milestone.start);
    previous.setDate(previous.getDate() - 1);
    return [localDateTimeValue(previous).slice(0, 10), today].sort().at(-1);
  });
  return (
    <form className={`grid items-end gap-2 md:grid-cols-[minmax(0,1fr)_auto_auto_auto] ${milestone ? "pt-2" : "panel mb-4"}`} onSubmit={async (event) => {
      event.preventDefault();
      if (await onSave({ text, due, kind, ...(milestone && { milestone_id: milestone.id }) })) onCancel();
    }}>
      <Field label="Recordatorio" help={milestone ? undefined : "Puedes pegar un enlace de la familia."}>
        <input className="field" value={text} onChange={(event) => setText(event.target.value)} required autoFocus />
      </Field>
      <Field label="Fecha">
        <input className="field" type="date" value={due} onChange={(event) => setDue(event.target.value)} required />
      </Field>
      <Field label="Repetición">
        <select className="field" aria-label="Repetición" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="custom">Una vez</option>
          {Object.entries(recurrence).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>Guardar recordatorio</button>
        <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

function ReminderActions({ item, kind, busy, onComplete, onStopRepeat, onReschedule }) {
  const [due, setDue] = useState(null);
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onComplete(item.id, item.due)}>Hecho</button>
      <button type="button" className="btn btn-sm" aria-expanded={due !== null} onClick={() => setDue(due === null ? item.due : null)}>Cambiar fecha</button>
      {recurrence[kind] && <button type="button" className="btn-link" disabled={busy} onClick={() => onStopRepeat(item.id)}>Dejar de repetir</button>}
    </div>
    {due !== null && <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
      event.preventDefault();
      if (await onReschedule(item.id, due)) setDue(null);
    }}>
      <Field label="Nueva fecha"><input className="field field-sm" type="date" value={due} onChange={(event) => setDue(event.target.value)} required /></Field>
      <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>Guardar fecha</button>
    </form>}
  </div>;
}

function ContactActions({ item, busy, onContact, onDefer }) {
  const [editing, setEditing] = useState(false);
  const [due, setDue] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onContact(item.person_id)}>He hablado hoy</button>
      <button type="button" className="btn btn-sm" aria-expanded={editing} onClick={() => setEditing((open) => !open)}>Aplazar</button>
      {editing && <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
        event.preventDefault();
        if (await onDefer(item.person_id, due)) setEditing(false);
      }}>
        <Field label="Retomar el"><input type="date" className="field field-sm" value={due} onChange={(event) => setDue(event.target.value)} required /></Field>
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>Guardar fecha</button>
      </form>}
    </div>
  );
}

function DailyAgenda({ items, milestones, today, busy, onContact, onDefer, onReminder, onStopRepeat, onReschedule, onCommitment, onMilestone, onSaveReminder }) {
  return (
    <Section title="Hoy" className="mb-4">
      {items.length ? (
        <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
          {items.map((item) => {
            if (item.kind === "milestone") return <MilestoneRow key={item.id} item={milestones.get(item.id)} today={today} busy={busy} onUpdate={onMilestone} onSaveReminder={onSaveReminder} />;
            const person = item.person_id ? `#/personas/${encodeURIComponent(item.person_id)}` : null;
            const href = item.kind === "context-item" || item.kind === "commitment"
              ? `#/abrir/${item.kind}/${encodeURIComponent(item.id)}` : person;
            return (
              <li key={`${item.kind}:${item.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]" data-hoard-thing={["commitment", "context-item", "reminder"].includes(item.kind) ? `hoard://people/${item.kind}/${item.id}` : undefined} data-hoard-title={item.title}>
                <div className="min-w-0 wrap-anywhere">
                  {item.kind === "reminder" ? <FamilyLinks as="span" className="font-semibold" text={item.title} />
                    : href ? <a href={href} className="btn-link font-semibold">{item.title}</a> : <span className="font-semibold">{item.title}</span>}
                  <div className="help">
                    {DAILY_LABELS[item.kind]}
                    {item.direction && ` · ${DIRECTION_LABELS[item.direction]}`}
                    {item.person_name && <> · {item.kind === "reminder" && person ? <a href={person} className="btn-link">{item.person_name}</a> : item.person_name}</>}
                    {item.due && ` · ${dateLabel(item.due)}`}
                    {recurrence[item.reminder_kind] && ` · ${recurrence[item.reminder_kind]}`}
                  </div>
                  {item.origin && <OriginLink source={item.origin} />}
                </div>
                {item.kind === "reminder" && <ReminderActions item={item} kind={item.reminder_kind} busy={busy}
                  onComplete={onReminder} onStopRepeat={onStopRepeat} onReschedule={onReschedule} />}
                {item.kind === "commitment" && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onCommitment(item.id)}>Cumplido</button>}
                {item.kind === "followup" && <ContactActions item={item} busy={busy} onContact={onContact} onDefer={onDefer} />}
              </li>
            );
          })}
        </ul>
      ) : <Empty text="Nada pendiente para hoy." />}
    </Section>
  );
}

export default function Agenda() {
  const { notify } = useApp();
  const [days, setDays] = useState(30);
  const [report, setReport] = useState(null);
  const [agendaError, setAgendaError] = useState(false);
  const [nudges, setNudges] = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [nudgesError, setNudgesError] = useState(false);
  const [agendaVersion, reloadAgenda] = useReducer((version) => version + 1, 0);
  const [nudgesVersion, reloadNudges] = useReducer((version) => version + 1, 0);
  const [run, busy] = useAction(notify);

  useEffect(() => {
    let active = true;
    setAgendaError(false);
    api.upcoming(days).then((next) => {
      if (active) setReport(next);
    }, () => {
      if (active) setAgendaError(true);
    });
    return () => { active = false; };
  }, [days, agendaVersion]);
  useEffect(() => {
    let active = true;
    setNudgesError(false);
    api.nudges.get().then((pending) => {
      if (active) setNudges(pending);
    }, () => {
      if (active) setNudgesError(true);
    });
    return () => { active = false; };
  }, [nudgesVersion]);
  const pendingMilestone = report?.milestones?.some((item) => item.delivery?.status === "pending" ||
    (item.delivery?.status === "failed" && item.delivery.retryable));
  useEffect(() => {
    if (!pendingMilestone) return undefined;
    const timer = setInterval(reloadAgenda, 1500);
    return () => clearInterval(timer);
  }, [pendingMilestone]);
  const load = () => {
    reloadAgenda();
    reloadNudges();
  };
  useCopilotRefresh(load);
  useCopilotContext(() => ({ view: { days } }));

  const talkedToday = async (personId) => {
    const out = await run(() => api.interactions.add(personId, { channel: "other", summary: "Contacto rápido desde la agenda." }), "Apuntado como hablado hoy.");
    if (out) load();
  };
  const deferContact = async (personId, date) => {
    const out = await run(() => api.people.update(personId, { followup_on: date }), date ? "Seguimiento aplazado." : "Seguimiento reactivado.");
    if (out) load();
    return !!out;
  };
  const completeReminder = async (id, due) => {
    const out = await run(() => api.reminders.update(id, { done: true, expected_due: due }));
    if (out) {
      notify({ kind: "ok", text: recurrence[out.kind] ? `Siguiente recordatorio el ${dateLabel(out.due)}.` : "Recordatorio completado." });
      load();
    }
  };
  const stopRepeat = async (id) => {
    const out = await run(() => api.reminders.update(id, { kind: "custom" }), "Repetición desactivada.");
    if (out) load();
  };
  const rescheduleReminder = async (id, due) => {
    const updated = await run(() => api.reminders.update(id, { due }), `Fecha cambiada al ${dateLabel(due)}.`);
    if (updated) load();
    return !!updated;
  };
  const saveReminder = async (data) => {
    const out = await run(() => api.reminders.addGeneral(data), "Recordatorio guardado.");
    if (out) load();
    return !!out;
  };
  const updateMilestone = async (id, patch) => {
    const result = await run(() => api.reminders.update(id, patch));
    if (result) reloadAgenda();
    return !!result;
  };

  const sendNudges = async () => {
    const out = await run(() => api.nudges.send(), null);
    if (!out) return;
    notify({ kind: out.result.status === "hub_down" ? "error" : "ok", text: out.result.status === "sent" ? `Avisos enviados al resumen: ${out.result.sent}.` : `Avisos: ${NUDGE_STATUS[out.result.status] || out.result.status}.` });
    setNudges(out.report);
  };

  const finishCommitment = async (id) => {
    const out = await run(() => api.commitments.update(id, { status: "done" }), "Compromiso cumplido.");
    if (out) load();
  };

  const agendaFailure = agendaError && <p className="help mb-4" role="status">No se pudo cargar la agenda. <button type="button" className="btn-link" onClick={reloadAgenda}>Reintentar</button></p>;
  if (!report) return <Page title="Agenda">{agendaFailure || <p className="help" role="status">Cargando la agenda…</p>}</Page>;
  const dates = report.dates || [];
  const milestones = new Map((report.milestones || []).map((item) => [item.id, item]));
  const todayMilestones = new Set(report.daily.filter((item) => item.kind === "milestone").map((item) => item.id));
  const otherMilestones = [...milestones.values()].filter((item) => !todayMilestones.has(item.id));
  const cooling = report.cooling || [];
  const commitments = report.commitments || [];
  const overdueCommitments = commitments.filter((c) => c.overdue);
  const weekCommitments = commitments.filter((c) => !c.overdue && c.days_until_due <= 7);
  const laterCommitments = commitments.filter((c) => !c.overdue && c.days_until_due > 7);
  const commitmentList = (items) => (
    <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
      {items.map((c) => (
        <li key={c.id} className="flex items-start justify-between gap-2 py-2 text-[13px]" data-testid="agenda-commitment" data-hoard-thing={`hoard://people/commitment/${c.id}`} data-hoard-type="task" data-hoard-title={c.text}>
          <div>
            <div>{c.text}</div>
            <div className="help">
              {DIRECTION_LABELS[c.direction]}
              {c.person_name && <> · {c.person_id ? <a href={`#/personas/${c.person_id}`} style={{ color: "var(--accent)" }}>{c.person_name}</a> : c.person_name}</>}
              {" · "}{commitmentDue(c)}
            </div>
          </div>
          <button type="button" className="btn btn-sm shrink-0" disabled={busy} onClick={() => finishCommitment(c.id)}>Cumplido</button>
        </li>
      ))}
    </ul>
  );

  return (
    <Page
      title="Agenda"
      description={report.summary}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm btn-primary" aria-expanded={capturing} onClick={() => setCapturing((open) => !open)}>Nuevo recordatorio</button>
          <select className="field field-sm w-[160px]" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Ventana de días">
            <option value={7}>7 días</option>
            <option value={14}>14 días</option>
            <option value={30}>30 días</option>
            <option value={90}>90 días</option>
            <option value={365}>1 año</option>
          </select>
          <a className="btn btn-sm" href="/api/calendar.ics" download="peoples-hoard-calendar.ics">Descargar calendario</a>
        </div>
      }
    >
      {agendaFailure}
      {capturing && <ReminderCapture today={report.as_of} busy={busy} onSave={saveReminder} onCancel={() => setCapturing(false)} />}
      <DailyAgenda items={report.daily} milestones={milestones} today={report.as_of} busy={busy} onContact={talkedToday} onDefer={deferContact}
        onReminder={completeReminder} onStopRepeat={stopRepeat} onReschedule={rescheduleReminder}
        onCommitment={finishCommitment} onMilestone={updateMilestone} onSaveReminder={saveReminder} />
      {otherMilestones.length > 0 && <MilestoneArchive items={otherMilestones} today={report.as_of} busy={busy}
        onUpdate={updateMilestone} onSaveReminder={saveReminder} />}
      {report.deferred_followups.length > 0 && <Section className="mb-4" title="Seguimientos aplazados">
        <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
          {report.deferred_followups.map((item) => <li key={item.person_id} data-hoard-thing={`hoard://people/person/${item.person_id}`} data-hoard-type="contact" data-hoard-title={item.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]">
            <div className="min-w-0 wrap-anywhere">
              <a href={`#/personas/${encodeURIComponent(item.person_id)}`} className="btn-link font-semibold">{item.name}</a>
              <div className="help">{dateLabel(item.due)}</div>
            </div>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => deferContact(item.person_id, null)}>Reactivar ahora</button>
          </li>)}
        </ul>
      </Section>}
      {nudgesError ? (
        <p className="help mb-4" role="status">No se pudieron cargar los avisos. <button type="button" className="btn-link" onClick={reloadNudges}>Reintentar avisos</button></p>
      ) : nudges && (
        <p className="help mb-4 flex flex-wrap items-center gap-x-2" data-testid="nudges-status">
          <span>Avisos al resumen diario del hub: {nudges.enabled ? `${nudges.items.length} hoy, ${nudges.pending} sin enviar` : "desactivados en Ajustes"}{nudges.last_run ? ` · último envío ${new Date(nudges.last_run.at).toLocaleString("es-ES")} (${NUDGE_STATUS[nudges.last_run.status] || nudges.last_run.status})` : ""}.</span>
          {nudges.pending > 0 && <button type="button" className="btn-link" onClick={sendNudges} disabled={busy}>Enviar ahora</button>}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <Section title="Cumpleaños y fechas">
          {report.birthdays.length || dates.length ? (
            <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
              {report.birthdays.map((b) => (
                <li key={b.person_id} data-hoard-thing={`hoard://people/person/${b.person_id}`} data-hoard-type="contact" data-hoard-title={b.name} className="py-2 text-[13px]">
                  <a href={`#/personas/${b.person_id}`} className="font-semibold" style={{ color: "var(--accent)" }}>{b.name}</a>
                  <div className="help">{dateLabel(b.date)} · {daysUntilLabel(b.days_until)}{b.turning_age != null ? ` · cumple ${b.turning_age}` : ""}</div>
                </li>
              ))}
              {dates.map((d) => (
                <li key={`${d.id}:${d.date}`} data-hoard-title={`${d.name}: ${d.label}`} className="py-2 text-[13px]" data-testid="agenda-date">
                  <a href={`#/personas/${d.person_id}`} className="font-semibold" style={{ color: "var(--accent)" }}>{d.name}</a> · {d.label}
                  <div className="help">{dateLabel(d.date)} · {daysUntilLabel(d.days_until)}{d.years ? ` · ${d.years} ${d.years === 1 ? "año" : "años"}` : ""}</div>
                </li>
              ))}
            </ul>
          ) : <Empty text="Sin cumpleaños ni fechas señaladas en esta ventana." />}
        </Section>

        <Section title="Recordatorios">
          {report.reminders.length ? (
            <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
              {report.reminders.map((r) => (
                <li key={r.id} data-hoard-thing={`hoard://people/reminder/${r.id}`} data-hoard-type="deadline" data-hoard-title={r.text} className="flex flex-wrap items-start justify-between gap-2 py-2 text-[13px]">
                  <div className="min-w-0 wrap-anywhere">
                    <FamilyLinks as="div" className="wrap-anywhere" text={r.text} />
                    {r.origin && <OriginLink source={r.origin} />}
                    <div className="help">
                      {dateLabel(r.due)}
                      {recurrence[r.kind] && ` · ${recurrence[r.kind]}`}
                      {r.person_name && <> · <a href={`#/personas/${r.person_id}`} style={{ color: "var(--accent)" }}>{r.person_name}</a></>}
                    </div>
                  </div>
                  <ReminderActions item={r} kind={r.kind} busy={busy} onComplete={completeReminder} onStopRepeat={stopRepeat} onReschedule={rescheduleReminder} />
                </li>
              ))}
            </ul>
          ) : <Empty text="Sin recordatorios pendientes." />}
        </Section>

        <Section title="Abandonados" aside={<span className="help">no hablas desde hace tiempo</span>}>
          {report.neglected.length ? (
            <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
              {report.neglected.map((n) => (
                <li key={n.person_id} data-hoard-thing={`hoard://people/person/${n.person_id}`} data-hoard-type="contact" data-hoard-title={n.name} className="flex items-start justify-between gap-2 py-2 text-[13px]">
                  <div>
                    <a href={`#/personas/${n.person_id}`} className="font-semibold" style={{ color: "var(--accent)" }}>{n.name}</a>
                    <div className="help">{daysAgoLabel(n.days_since_contact)} · cadencia {n.contact_every_days}d</div>
                  </div>
                  <button type="button" className="btn btn-sm shrink-0" disabled={busy} onClick={() => talkedToday(n.person_id)}>He hablado hoy</button>
                </li>
              ))}
            </ul>
          ) : <Empty text="Nadie abandonado: vas al día." />}
        </Section>

        <Section title="Se enfrían" aside={<span className="help">{report.cooling_days ? `más de ${report.cooling_days} días` : "aviso apagado"}</span>}>
          {cooling.length ? (
            <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
              {cooling.slice(0, 12).map((c) => (
                <li key={c.person_id} data-hoard-thing={`hoard://people/person/${c.person_id}`} data-hoard-type="contact" data-hoard-title={c.name} className="flex items-start justify-between gap-2 py-2 text-[13px]" data-testid="agenda-cooling">
                  <div>
                    <a href={`#/personas/${c.person_id}`} className="font-semibold" style={{ color: "var(--accent)" }}>{c.name}</a>
                    <div className="help">hace {sinceWords(c.days_since_contact)} que no habláis</div>
                  </div>
                  <button type="button" className="btn btn-sm shrink-0" disabled={busy} onClick={() => talkedToday(c.person_id)}>He hablado hoy</button>
                </li>
              ))}
              {cooling.length > 12 && <li className="help py-2">y {cooling.length - 12} más</li>}
            </ul>
          ) : <Empty text={report.cooling_days ? "Nadie con quien se esté perdiendo el contacto." : "Activa el aviso en Ajustes."} />}
        </Section>
      </div>

      <div className="mt-4">
        <Section title="Compromisos" aside={<a href="#/compromisos" className="btn-link">Ver todos</a>}>
          {commitments.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <h3 className="mb-1 text-[13px] font-semibold">Vencidos <span className="help num">{overdueCommitments.length}</span></h3>
                {overdueCommitments.length ? commitmentList(overdueCommitments) : <p className="help">Ninguno vencido.</p>}
              </div>
              <div>
                <h3 className="mb-1 text-[13px] font-semibold">Esta semana <span className="help num">{weekCommitments.length}</span></h3>
                {weekCommitments.length ? commitmentList(weekCommitments) : <p className="help">Nada para los próximos 7 días.</p>}
                {laterCommitments.length > 0 && <p className="help mt-2">{laterCommitments.length} más dentro de la ventana elegida.</p>}
              </div>
            </div>
          ) : <Empty text="Sin compromisos vencidos ni próximos en esta ventana." action={<a href="#/compromisos" className="btn btn-sm">Ir a Compromisos</a>} />}
        </Section>
      </div>
    </Page>
  );
}
