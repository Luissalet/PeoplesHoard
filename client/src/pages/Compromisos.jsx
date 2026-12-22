// Who promised what to whom: the list by when it is due, and beside it how you stand with each person.
import React, { useCallback, useEffect, useState } from "react";
import { longList } from "../../../server/hoard-commons/fast.js";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Dialogo, Menu, Page, Section, useAction } from "../components/ui.jsx";
import { L } from "../lang.js";
import { CommitmentItem, CommitmentForm, ReviewCard } from "../components/Commitments.jsx";
import { Entregar } from "../components/Vuestro.jsx";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";

const Long = longList(React);
const STATUS = { open: ["Abiertos", "Open"], done: ["Cumplidos", "Fulfilled"], dropped: ["Descartados", "Dropped"], all: ["Todos", "All"] };
const SIDES = [["", "Todos", "All"], ["i_owe", "Debo", "I owe"], ["owed_to_me", "Me deben", "Owed to me"]];
const SYNC_WORDS = { idle: "al día", processed: "actas leídas", baseline: "esperando nuevas actas", hub_down: "el Hub no contesta", stalled: "reintentando un acta", off: "lectura automática apagada", never: "aún sin mirar", error: "error", busy: "ocupado" };

/** Promises out of a pasted text, or out of the minutes of an earlier meeting. */
function Traer({ onDone, onClose, notify }) {
  const [from, setFrom] = useState("text");
  const [form, setForm] = useState({ text: "", hint: "", session: "", replace: false });
  const [run, busy] = useAction(notify);
  const [outcome, setOutcome] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  useCopilotContext(() => ({ editors: [
    ...(form.session.trim() ? [{ kind: "meeting-ingest", object_id: null, dirty: true, fields: { session_id: form.session, replace: form.replace } }] : []),
    ...(form.text.trim() || form.hint.trim() ? [{ kind: "text-extract", object_id: null, dirty: true, fields: { text: form.text.length > 2000 ? `${form.text.slice(0, 2000)}...` : form.text, person_hint: form.hint } }] : []),
  ] }));
  const extract = async () => {
    const out = await run(() => api.commitments.extract(form.text, form.hint.trim()));
    if (!out) return;
    const words = { proposed: out.proposals.length ? `${out.proposals.length} por revisar${out.dropped ? `, ${out.dropped} quitados por no tener cita literal` : ""}` : out.duplicates ? "Ya se habían sacado antes de este texto" : "No hay compromisos en ese texto",
      no_model: "No hay ningún modelo cargado", hub_down: "El Hub no contesta", error: out.detail || "El modelo no ha contestado bien" };
    setOutcome({ ok: out.status === "proposed", text: words[out.status] || out.detail });
    if (out.status === "proposed") { setForm({ ...form, text: "" }); onDone(); }
  };
  const ingest = async () => {
    const out = await run(() => api.commitments.ingest(form.session.trim(), false, form.replace));
    if (!out) return;
    const words = { ingested: `${out.created} nuevos y ${out.queued} por revisar${out.duplicates ? `, ${out.duplicates} ya conocidos` : ""}${out.replaced ? `. Se han quitado ${out.replaced.commitments + out.replaced.review} sin tocar para releerlos` : ""}`,
      no_model: "No hay ningún modelo cargado para escribir el acta", hub_down: "El Hub no contesta", tool_missing: out.detail, unknown_session: "Esa reunión no existe en Talos", funes_error: `Talos ha contestado con un error: ${out.detail}` };
    setOutcome({ ok: out.status === "ingested", text: words[out.status] || out.detail || out.status });
    if (out.status === "ingested") { setForm({ ...form, session: "" }); onDone(); }
  };
  return (
    <Dialogo wide title={L("Sacar compromisos", "Find commitments")} onClose={onClose}>
      <div className="h-seg mb-3" role="group" aria-label={L("De dónde", "Where from")}><button type="button" aria-pressed={from === "text"} onClick={() => setFrom("text")}>{L("De un texto", "From a text")}</button><button type="button" aria-pressed={from === "minutes"} onClick={() => setFrom("minutes")}>{L("De una reunión", "From a meeting")}</button></div>
      <form className="form" onSubmit={(e) => { e.preventDefault(); (from === "text" ? extract : ingest)(); }}>
        {from === "text" ? <>
          <textarea className="h-campo" rows={8} value={form.text} onChange={set("text")} placeholder={L("Pega un correo o una conversación", "Paste a mail or a conversation")} aria-label={L("Texto", "Text")} required minLength={12} autoFocus />
          <label className="h-dato"><span>{L("Con quién", "With whom")}</span><input className="h-campo" value={form.hint} onChange={set("hint")} maxLength={120} placeholder={L("si el texto no lo dice", "if the text does not say")} /></label>
        </> : <>
          <label className="h-dato"><span>{L("Reunión", "Meeting")}</span><input className="h-campo" value={form.session} onChange={set("session")} required placeholder={L("su identificador, al final de su dirección en Talos", "its id, at the end of its address in Talos")} /></label>
          <div className="h-dato"><span /><label className="fila"><input type="checkbox" className="h-cas" checked={form.replace} onChange={set("replace")} />{L("Volver a leerla y cambiar lo que no hayas tocado", "Read it again and replace what you have not touched")}</label></div>
        </>}
        {outcome && <p role="status" className={outcome.ok ? "bien" : "mal"}>{outcome.text}</p>}
        <div className="h-pie"><button type="button" className="h-btn" onClick={onClose}>{L("Cerrar", "Close")}</button><button type="submit" className="h-btn h-btn-1" disabled={busy}>{busy ? <span className="h-carga">{L("Leyendo", "Reading")}</span> : L("Sacar compromisos", "Find commitments")}</button></div>
      </form>
    </Dialogo>
  );
}

function when(c) {
  if (c.status !== "open") return "closed";
  if (!c.due) return "none";
  return c.days_until_due < 0 ? "late" : c.days_until_due <= 7 ? "week" : "later";
}
const GROUPS = [["late", "Vencidos", "Overdue"], ["week", "Esta semana", "This week"], ["later", "Más adelante", "Later"], ["none", "Sin fecha", "No date"], ["closed", "Cerrados", "Closed"]];

export default function Compromisos({ targetId }) {
  const { notify, refresh } = useApp();
  const [filter, setFilter] = useState({ direction: "", status: "open", person: "", overdue: false, q: "" });
  const [list, setList] = useState(null);
  const [open, setOpen] = useState([]);
  const [review, setReview] = useState([]);
  const [people, setPeople] = useState([]);
  const [sync, setSync] = useState(null);
  const [bringing, setBringing] = useState(false);
  const [delivering, setDelivering] = useState(null);
  const [run, busy] = useAction(notify);

  const load = useCallback(async () => {
    try {
      const [mine, queue, everything] = await Promise.all([
        api.commitments.list({ ...filter, overdue: filter.overdue ? "1" : "", include: targetId }), api.commitments.review(), api.commitments.list({ status: "open" })]);
      setList(mine.commitments); setOpen(everything.commitments); setReview(queue.review); refresh();
    } catch (e) { notify({ kind: "error", text: e.message }); }
  }, [filter, notify, refresh, targetId]);
  useEffect(() => { const t = setTimeout(load, filter.q ? 160 : 0); return () => clearTimeout(t); }, [load, filter.q]);
  useCopilotRefresh(() => { load(); });
  useCopilotContext(() => ({ view: { filters: Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), review_count: review.length } }));
  useEffect(() => { api.people.list({}).then(setPeople).catch(() => {}); api.commitments.sync().then(setSync).catch(() => {}); }, []);
  useEffect(() => {
    const deliver = (e) => api.commitments.get(e.detail).then(async (c) => setDelivering({ c, email: c.person_id ? (await api.people.get(c.person_id)).aliases.find((a) => a.kind === "email")?.value || "" : "" })).catch((x) => notify({ kind: "error", text: x.message }));
    window.addEventListener("people:deliver", deliver); window.addEventListener("people:changed", load);
    return () => { window.removeEventListener("people:deliver", deliver); window.removeEventListener("people:changed", load); };
  }, [load, notify]);

  const syncNow = async () => { const out = await run(() => api.commitments.syncNow()); if (out) { setSync(out.sync); load(); notify({ kind: out.result.status === "hub_down" ? "error" : "ok", text: `Actas: ${SYNC_WORDS[out.result.status] || out.result.status}` }); } };
  const set = (patch) => setFilter((f) => ({ ...f, ...patch }));
  const balance = new Map();
  for (const c of open) {
    const key = c.person_id || `raw:${c.person_name}`;
    if (!balance.has(key)) balance.set(key, { id: c.person_id, name: c.person_name || L("Sin persona", "Nobody"), i_owe: 0, owed_to_me: 0, late: 0 });
    const row = balance.get(key); row[c.direction] += 1; if (c.overdue) row.late += 1;
  }
  const rows = [...balance.values()].sort((a, b) => b.late - a.late || (b.i_owe + b.owed_to_me) - (a.i_owe + a.owed_to_me));
  const filtered = filter.q || filter.person || filter.direction || filter.overdue || filter.status !== "open";

  return (
    <Page title={L("Compromisos", "Commitments")} actions={<>
      <div className="h-seg" role="group" aria-label={L("Quién debe", "Who owes")}>{SIDES.map(([value, es, en]) => <button key={value} type="button" aria-pressed={filter.direction === value} onClick={() => set({ direction: value })}>{L(es, en)}</button>)}</div>
      <select className="h-sel no-m" style={{ width: 118 }} value={filter.status} onChange={(e) => set({ status: e.target.value })} aria-label={L("Estado", "Status")}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{L(...v)}</option>)}</select>
      <input className="h-campo no-m" style={{ width: 170 }} type="search" value={filter.q} onChange={(e) => set({ q: e.target.value })} placeholder={L("Buscar compromiso", "Search")} aria-label={L("Buscar compromiso", "Search")} />
      <button type="button" className="h-btn" onClick={() => setBringing(true)}>{L("Sacar de un texto", "From a text")}</button>
      <Menu items={[
        ...Object.entries(STATUS).map(([k, v]) => ({ label: L(...v), key: filter.status === k ? "✓" : "", onSelect: () => set({ status: k }) })), null,
        { label: filter.overdue ? L("Ver también los no vencidos", "Show the rest too") : L("Ver solo los vencidos", "Only overdue"), onSelect: () => set({ overdue: !filter.overdue }) },
        { label: L("Leer actas nuevas ahora", "Read new minutes now"), disabled: busy, onSelect: syncNow },
        { label: L("Descargar .ics", "Download .ics"), onSelect: () => { const a = Object.assign(document.createElement("a"), { href: "/api/calendar.ics", download: "people.ics" }); a.click(); } }]} />
    </>}>
      <div className="ag">
        <div>
          {review.length > 0 && <Section title={L("Por revisar", "To review")} aside={<span className="h-ins h-ins-on" data-testid="review-count">{review.length}</span>}><ul>{review.map((item) => <ReviewCard key={item.id} item={item} people={people} onChange={load} notify={notify} />)}</ul></Section>}
          <div className="pt-3"><CommitmentForm people={people} notify={notify} onAdded={load} /></div>
          {filter.person && <p className="fila t2 mb-1"><span>{L("Solo con", "Only with")} {people.find((p) => p.id === filter.person)?.name}</span><button type="button" className="enl" onClick={() => set({ person: "" })}>{L("Ver todos", "Show all")}</button></p>}
          {list && GROUPS.map(([key, es, en]) => { const items = list.filter((c) => when(c) === key); return items.length > 0 && <section key={key} className="dia"><h2 className={key === "late" ? "mal" : ""}>{L(es, en)}</h2><Long as="ul" items={items}>{(c) => <CommitmentItem key={c.id} c={c} onChange={load} notify={notify} />}</Long></section>; })}
          {list && !list.length && <div className="h-vacio"><b>{filtered ? L("Ninguno con ese filtro", "None with that filter") : L("Nadie debe nada a nadie", "Nobody owes anything")}</b>{filtered && <button type="button" className="h-btn" onClick={() => setFilter({ direction: "", status: "open", person: "", overdue: false, q: "" })}>{L("Quitar el filtro", "Clear the filter")}</button>}</div>}
        </div>
        <aside>
          <Section title={L("Con cada persona", "With each person")}>
            {rows.length ? <table className="h-tabla saldo"><thead><tr><th>{L("Persona", "Person")}</th><th className="h-num">{L("Le debes", "You owe")}</th><th className="h-num">{L("Te debe", "They owe")}</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.id || r.name} aria-selected={!!r.id && filter.person === r.id} onClick={() => r.id && set({ person: filter.person === r.id ? "" : r.id })}>
                <td>{r.id ? <a className="enl" href={`#/personas/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.name}</a> : r.name}</td><td className="h-num" data-testid="balance-i_owe">{r.i_owe || ""}</td><td className="h-num" data-testid="balance-owed_to_me">{r.owed_to_me || ""}</td></tr>)}</tbody></table> : <p className="vac">{L("Todo saldado", "All settled")}</p>}
          </Section>
          <p className="t3 f1 pt-3" data-testid="sync-status">{L("Actas de reuniones", "Meeting minutes")}: {sync ? SYNC_WORDS[sync.last_status] || sync.last_status : ""}{sync?.enabled === false && " (PEOPLE_COMMITMENTS_AUTO=0)"}{sync?.last_error ? `, ${sync.last_error}` : ""}</p>
        </aside>
      </div>
      {bringing && <Traer notify={notify} onDone={load} onClose={() => setBringing(false)} />}
      {delivering && <Entregar commitment={delivering.c} email={delivering.email} notify={notify} onClose={() => setDelivering(null)} onDone={() => { setDelivering(null); load(); }} />}
    </Page>
  );
}
