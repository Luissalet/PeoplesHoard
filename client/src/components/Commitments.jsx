// Promises, both ways: one line each, the form that notes one, and the ones that wait for a decision.
import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { Dialogo, Menu, Section, useAction } from "./ui.jsx";
import { Ic } from "./icons.jsx";
import { L } from "../lang.js";
import { Abrir } from "./PersonSections.jsx";
import { ElegirCosa, Entregar } from "./Vuestro.jsx";
import { commitmentDue, dateTimeLabel, SOURCE_LABELS } from "../format.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";

let peopleCache = null;
const loadPeople = () => (peopleCache ||= api.people.list({}).catch(() => { peopleCache = null; return []; }));

function EditCommitment({ c, onClose, onSaved, notify }) {
  const [form, setForm] = useState({ text: c.text, direction: c.direction, person_id: c.person_id || "", due: c.due || "" });
  const [everyone, setEveryone] = useState([]);
  const [run, busy] = useAction(notify);
  useEffect(() => { loadPeople().then(setEveryone); }, []);
  const patch = {};
  if (form.text.trim() && form.text !== c.text) patch.text = form.text.trim();
  if (form.direction !== c.direction) patch.direction = form.direction;
  if (form.person_id !== (c.person_id || "")) patch.person_id = form.person_id || null;
  if (form.due !== (c.due || "")) patch.due = form.due || null;
  useCopilotContext(() => ({ editors: [{ kind: "commitment-form", object_id: c.id, dirty: Object.keys(patch).length > 0, fields: form }] }));
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    if (!Object.keys(patch).length || await run(() => api.commitments.update(c.id, patch), L("Guardado", "Saved"))) onSaved();
  };
  return (
    <Dialogo title={L("Editar el compromiso", "Edit the commitment")} onClose={onClose}>
      <form className="form" onSubmit={save} aria-label={L("Editar compromiso", "Edit commitment")}>
        <label className="h-dato"><span>{L("Qué", "What")}</span><textarea className="h-campo" rows={2} value={form.text} onChange={set("text")} maxLength={2000} required /></label>
        <label className="h-dato"><span>{L("Quién debe", "Who owes")}</span><select className="h-sel" value={form.direction} onChange={set("direction")}><option value="i_owe">{L("Yo", "Me")}</option><option value="owed_to_me">{L("La otra persona", "The other person")}</option></select></label>
        <label className="h-dato"><span>{L("Persona", "Person")}</span><select className="h-sel" value={form.person_id} onChange={set("person_id")}><option value="">{!c.person_id && c.person_name ? `Sin enlazar («${c.person_name}»)` : L("Sin persona", "Nobody")}</option>{everyone.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="h-dato"><span>{L("Para el", "Due")}</span><input type="date" className="h-campo" value={form.due} onChange={set("due")} /></label>
        <div className="h-pie"><button type="button" className="h-btn" onClick={onClose}>{L("Cancelar", "Cancel")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{L("Guardar", "Save")}</button></div>
      </form>
    </Dialogo>
  );
}

/** One promise. The box fulfils it; the button hands it over (or asks for it); the rest is in the menu. */
export function CommitmentItem({ c, showPerson = true, showSide = showPerson, onChange, notify, email }) {
  const [run, busy] = useAction(notify);
  const [editing, setEditing] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const [withThing, setWithThing] = useState(false);
  const open = c.status === "open", mine = c.direction === "i_owe";
  const settle = async (status, text) => { if (await run(() => api.commitments.update(c.id, { status }))) { notify({ kind: "ok", text, undo: () => api.commitments.update(c.id, { status: c.status }).then(onChange) }); onChange(); } };
  const remove = async () => { if (await run(() => api.commitments.remove(c.id))) { notify({ kind: "ok", text: L("Borrado", "Deleted"), undo: () => api.commitments.add({ direction: c.direction, text: c.text, person_id: c.person_id, due: c.due || undefined, due_text: c.due_text || "" }).then(onChange) }); onChange(); } };
  const quote = c.source.quote;
  // Something dropped on a promise is what fulfils it: the mail opens with it in place.
  const [over, setOver] = useState(false);
  const takes = open && c.person_name ? { "data-hoard-own-drop": "", onDragOver: (e) => { if (e.dataTransfer.types.includes("application/x-hoard-thing")) { e.preventDefault(); setOver(true); } }, onDragLeave: () => setOver(false),
    onDrop: (e) => { setOver(false); const [thing] = window.hoardGestures?.dragData?.(e) || []; if (thing && !String(thing.uri).startsWith("hoard://people/")) { e.preventDefault(); setDelivering(thing); } } } : {};
  return (
    <li {...takes} className={`h-linea comp ${over ? "recibe" : ""}`} data-ref={`commitment-${c.id}`} data-hoard-title={c.text} data-hoard-thing={`hoard://people/commitment/${c.id}`} data-hoard-type="task" tabIndex={0} data-status={c.status} data-testid="commitment">
      <input type="checkbox" className="h-cas" checked={c.status === "done"} disabled={busy} onChange={() => settle(open ? "done" : "open", open ? L("Cumplido", "Fulfilled") : L("Reabierto", "Reopened"))} aria-label={open ? L(`Marcar «${c.text}» como cumplido`, `Mark “${c.text}” as fulfilled`) : L(`Marcar «${c.text}» como pendiente`, `Mark “${c.text}” as pending`)} />
      <span className="crece">
        <span className={open ? "" : "t3 line-through"}>{c.text}</span>
        <span className="block t3 f1">
          {showSide && <span data-testid="direction">{mine ? L("Se lo debes", "You owe it") : L("Te lo debe", "They owe it")}{showPerson && (c.person_id ? <> {mine ? L("a", "to") : ""} <a className="enl" href={`#/personas/${c.person_id}`}>{c.person_name}</a></> : c.person_name ? ` ${mine ? L("a", "to") : ""} ${c.person_name}` : "")}</span>}
          {showSide && ", "}<span className={c.overdue ? "mal" : ""}>{open ? commitmentDue(c) : c.status === "done" ? L("cumplido", "fulfilled") : L("descartado", "dropped")}</span>
          {c.source.kind !== "manual" && <span data-testid="source" title={quote ? `«${quote}»` : undefined}>, {L("de", "from")} {(SOURCE_LABELS[c.source.kind] || c.source.kind).replace(/^[A-Z](?=[a-z]+$)/, (m) => (c.source.kind === "whatsapp" ? m : m.toLowerCase()))}</span>}
        </span>
        {quote && c.source.kind !== "manual" && <span className="block cita f1 mt-1" data-testid="quote">«{quote}»{c.source.at ? `, ${dateTimeLabel(c.source.at)}` : ""}</span>}
      </span>
      {open && c.person_name && <button type="button" className="h-btn h-btn-s asoma" onClick={() => setDelivering(true)}>{mine ? L("Entregar", "Deliver") : L("Preguntar", "Ask")}</button>}
      <Menu className="h-btn h-btn-0 h-btn-s h-btn-i quita" label={L("Opciones", "Options")} items={[
        ...(open ? [{ label: L("Editar", "Edit"), onSelect: () => setEditing(true) }, { label: mine ? L("Cumplido con una cosa", "Fulfilled with a thing") : L("Me lo ha dado", "They gave it to me"), onSelect: () => setWithThing(true) }, { label: L("Descartar", "Drop"), onSelect: () => settle("dropped", L("Descartado", "Dropped")) }]
          : [{ label: L("Reabrir", "Reopen"), onSelect: () => settle("open", L("Reabierto", "Reopened")) }]),
        { label: L("Borrar", "Delete"), danger: true, onSelect: remove }]} />
      {editing && <EditCommitment c={c} notify={notify} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onChange(); }} />}
      {delivering && <Deliver thing={delivering === true ? undefined : delivering} c={c} email={email} notify={notify} onClose={() => setDelivering(false)} onDone={() => { setDelivering(false); onChange(); }} />}
      {withThing && <ElegirCosa title={mine ? L("Con qué lo has cumplido", "What fulfilled it") : L("Qué te ha dado", "What they gave you")} onClose={() => setWithThing(false)}
        onPick={async (t) => { setWithThing(false); if (await run(() => api.commitments.settle(c.id, { uri: t.uri, title: t.title || "", type: t.type || "" }), L("Cumplido", "Fulfilled"))) onChange(); }} />}
    </li>
  );
}

/** The mail address of the person, when the list did not bring it. */
function Deliver({ c, email, ...props }) {
  const [found, setFound] = useState(email ?? (c.person_id ? null : ""));
  useEffect(() => { if (found === null) api.people.get(c.person_id).then((p) => setFound(p.aliases.find((a) => a.kind === "email")?.value || ""), () => setFound("")); }, [found, c.person_id]);
  return found === null ? null : <Entregar commitment={c} email={found} {...props} />;
}

/** Note a promise. The day goes as said: «el viernes», «en dos semanas» or a date. */
export function CommitmentForm({ person = null, people = [], onAdded, notify, direction = "i_owe" }) {
  const blank = { direction, person_id: person?.id || "", text: "", when: "" };
  const [form, setForm] = useState(blank);
  const [run, busy] = useAction(notify);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useCopilotContext(() => ({ editors: form.text.trim() || form.when ? [{ kind: "commitment-new", object_id: null, ...(person ? { person_id: person.id } : {}), dirty: true, fields: form }] : [] }));
  const submit = async (e) => {
    e.preventDefault();
    if (!form.text.trim()) return;
    const when = form.when.trim(), iso = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(when);
    const body = { direction: form.direction, text: form.text, person_id: person?.id || form.person_id || null };
    if (iso) body.due = `${iso[3]}-${iso[2].padStart(2, "0")}-${iso[1].padStart(2, "0")}`; else if (/^\d{4}-\d{2}-\d{2}$/.test(when)) body.due = when; else if (when) body.due_text = when;
    if (await run(() => api.commitments.add(body), L("Apuntado", "Noted"))) { setForm({ ...blank, direction: form.direction }); onAdded(); }
  };
  return (
    <form onSubmit={submit} className="apunta comp-f" aria-label={L("Nuevo compromiso", "New commitment")}>
      <select className="h-sel" value={form.direction} onChange={set("direction")} aria-label={L("Quién debe", "Who owes")}><option value="i_owe">{person ? L("Le debo", "I owe") : L("Debo", "I owe")}</option><option value="owed_to_me">{person ? L("Me debe", "They owe") : L("Me deben", "Owed to me")}</option></select>
      <input className="h-campo" value={form.text} onChange={set("text")} placeholder={L("Qué se ha prometido", "What was promised")} aria-label={L("Qué se ha prometido", "What was promised")} maxLength={2000} required />
      {!person && <select className="h-sel" value={form.person_id} onChange={set("person_id")} aria-label={L("Persona", "Person")}><option value="">{L("Con quién", "With whom")}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      <input className="h-campo cuando" value={form.when} onChange={set("when")} placeholder={L("el viernes", "Friday")} aria-label={L("Para cuándo", "Due")} title={L("Un día como lo dirías, o una fecha", "A day as you would say it, or a date")} maxLength={120} />
      <button type="submit" className="h-btn" disabled={busy}>{L("Apuntar", "Note")}</button>
    </form>
  );
}

/** What is pending between you and one person: yours, theirs and what is closed. */
export function Pendiente({ person, reload, notify, targetId }) {
  const [list, setList] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    try { setList((await api.commitments.list({ person: person.id, status: "all", include: targetId })).commitments); } catch (e) { notify({ kind: "error", text: e.message }); }
  }, [person.id, targetId, notify]);
  useEffect(() => { load(); }, [load]);
  useCopilotRefresh(() => { load(); });
  useEffect(() => {
    const add = (e) => { if (e.detail === person.id) setAdding(true); };
    window.addEventListener("people:commit", add); window.addEventListener("people:changed", load);
    return () => { window.removeEventListener("people:commit", add); window.removeEventListener("people:changed", load); };
  }, [person.id, load]);
  const changed = () => { load(); reload?.(); };
  const email = person.aliases?.find((a) => a.kind === "email")?.value || "";
  const open = (list || []).filter((c) => c.status === "open"), closed = (list || []).filter((c) => c.status !== "open");
  const group = (title, items) => items.length > 0 && <div><h3 className="t3 f1 medio">{title}</h3><ul>{items.map((c) => <CommitmentItem key={c.id} c={c} showPerson={false} email={email} onChange={changed} notify={notify} />)}</ul></div>;
  const first = person.nickname || person.name.split(" ")[0];
  return (
    <Section title={L("Pendiente entre vosotros", "Pending between you")} aside={<Abrir on={adding} label={L("Apuntar un compromiso", "Note a commitment")} onClick={() => setAdding(!adding)} />}>
      {adding && <CommitmentForm person={person} notify={notify} onAdded={() => { setAdding(false); changed(); }} />}
      {list && <div className="pares">{group(L(`Le debes a ${first}`, `You owe ${first}`), open.filter((c) => c.direction === "i_owe"))}{group(L(`${first} te debe`, `${first} owes you`), open.filter((c) => c.direction === "owed_to_me"))}</div>}
      {list && !open.length && !adding && <p className="vac">{L("Nada. ", "Nothing. ")}<button type="button" className="enl" onClick={() => setAdding(true)}>{L("Apuntar un compromiso", "Note a commitment")}</button></p>}
      {closed.length > 0 && <details open={closed.some((c) => c.id === targetId)}><summary className="t3 f1">{closed.length} {L(closed.length === 1 ? "cerrado" : "cerrados", "closed")}</summary><ul>{closed.map((c) => <CommitmentItem key={c.id} c={c} showPerson={false} showSide onChange={changed} notify={notify} />)}</ul></details>}
    </Section>
  );
}

const REASONS = {
  ambiguous: (p) => `«${p.person_name_raw}» coincide con varias personas.`,
  unknown: (p) => `«${p.person_name_raw}» no está en la agenda.`,
  third_party: (p) => `Lo promete «${p.person_name_raw}» a «${p.counterpart}»: ninguno eres tú.`,
  unassigned: (p) => (p.person_name_raw ? `El acta no dice quién se compromete; la otra persona parece ser «${p.person_name_raw}».` : "El acta no dice quién se compromete."),
  no_person: () => "Es una promesa tuya, pero el acta no dice a quién.",
  proposed: () => "Sacado por el modelo de un texto que pegaste.",
  model_whatsapp: () => "Sacado por el modelo de un mensaje de WhatsApp.",
  phone_unknown: (p) => (p.phone ? `«${p.person_name_raw}» encaja con una persona, pero el número ${p.phone} no está en su ficha. Si es ella, se guardará.` : `«${p.person_name_raw}» encaja con una persona, pero el chat solo trae un apodo.`),
  doubtful: () => "Parece dicho en broma.",
  late_night: () => "Escrito de madrugada: «mañana» puede ser hoy o el día siguiente.",
};

/** One proposal waiting for a decision. Every button settles it at once. */
export function ReviewCard({ item, people, onChange, notify }) {
  const { proposal } = item;
  const [run, busy] = useAction(notify);
  const [direction, setDirection] = useState(proposal.direction || "");
  const settle = async (body, ok) => {
    if (!direction && body.action === "accept") return notify({ kind: "error", text: "Elige antes si debes tú o te deben." });
    if (await run(() => api.commitments.resolve(item.id, { ...body, ...(body.action === "accept" ? { direction } : {}) }), ok)) onChange();
  };
  const due = proposal.due ? `para el ${proposal.due.split("-").reverse().join("/")}` : proposal.due_text ? `«${proposal.due_text}»` : "sin fecha";
  return (
    <li className="revisar" data-testid="review-item" data-reason={item.reason}>
      <div className="crece">
        <div className="medio">{proposal.text}</div>
        <div className="t3 f1">{(REASONS[item.reason] || (() => ""))(proposal)} {due}, {SOURCE_LABELS[proposal.source.kind] || proposal.source.kind}{proposal.meeting?.title ? `, ${proposal.meeting.title}` : ""}</div>
        {proposal.source.quote && <blockquote className="cita f1 mt-1">«{proposal.source.quote}»</blockquote>}
      </div>
      <div className="fila-w">
        <select className="h-sel" style={{ width: 128 }} value={direction} onChange={(e) => setDirection(e.target.value)} aria-label={L("Quién debe", "Who owes")}><option value="">¿Quién debe?</option><option value="i_owe">Le debo</option><option value="owed_to_me">Me debe</option></select>
        {item.candidates.map((p) => <button key={p.id} type="button" className="h-btn" disabled={busy} onClick={() => settle({ action: "accept", person_id: p.id }, "Apuntado")}>Es {p.name}</button>)}
        {proposal.person_name_raw && !item.candidates.length && <button type="button" className="h-btn" disabled={busy} onClick={() => settle({ action: "accept", create_person: true }, "Persona creada y compromiso apuntado")}>Crear a {proposal.person_name_raw}</button>}
        <select className="h-sel" style={{ width: 150 }} value="" onChange={(e) => { if (e.target.value) settle({ action: "accept", person_id: e.target.value }, "Apuntado"); }} aria-label={L("Elegir otra persona", "Choose another person")}><option value="">Otra persona</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button type="button" className="h-btn h-btn-0" disabled={busy} onClick={() => settle({ action: "accept", no_person: true }, "Apuntado sin persona")}>Sin persona</button>
        <button type="button" className="h-btn h-btn-0" disabled={busy} onClick={() => settle({ action: "discard" }, "Descartado")}>Descartar</button>
      </div>
    </li>
  );
}
