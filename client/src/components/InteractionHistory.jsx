// Everything you have ever noted with anyone: a table that narrows as you type, and the whole of it as a file.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { Menu, Page } from "./ui.jsx";
import { L, locale } from "../lang.js";
import { FamilyLinks } from "../family-links.js";
import { CHANNELS } from "../format.js";
import { historyQuery } from "../history-filters.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";

const blank = { q: "", person_id: "", channel: "", from: "", to: "", include_archived: false, limit: "50" };
const moment = (value) => (Number.isNaN(Date.parse(value)) ? value : new Date(value).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" }).replace(/ de /g, " "));

export default function InteractionHistory({ notify }) {
  const [form, setForm] = useState(blank);
  const [people, setPeople] = useState([]);
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const turn = useRef(0);
  const applied = useMemo(() => { try { return { query: { ...historyQuery(form), offset } }; } catch (e) { return { error: e.message }; } }, [form, offset]);
  useEffect(() => { api.people.list({ archived: "all" }).then(setPeople).catch(() => {}); }, []);
  useEffect(() => {
    if (applied.error) { setError(applied.error); return undefined; }
    const mine = ++turn.current;
    const t = setTimeout(() => api.interactions.search(applied.query).then((out) => { if (mine === turn.current) { setResult(out); setError(""); } }, (e) => { if (mine === turn.current) setError(e.message); }), form.q ? 180 : 0);
    return () => clearTimeout(t);
  }, [applied, form.q, round]);
  useCopilotRefresh(() => setRound((n) => n + 1));
  useCopilotContext(() => ({ editors: [{ kind: "interaction-history", object_id: null, dirty: JSON.stringify(form) !== JSON.stringify(blank), fields: form }],
    view: { interaction_history: { applied: applied.query || null, total: result?.total ?? null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } } }));
  const set = (k) => (e) => { setOffset(0); setForm({ ...form, [k]: e.target.value }); };
  const download = async (format) => {
    const { limit, offset: _from, ...filters } = applied.query;
    try {
      const file = await api.interactions.export({ ...filters, format });
      const url = URL.createObjectURL(file.blob);
      Object.assign(document.createElement("a"), { href: url, download: file.filename }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify({ kind: "ok", text: L("Historial descargado", "History downloaded") });
    } catch (e) { notify({ kind: "error", text: e.message }); }
  };
  const rows = result?.interactions || [];
  const dirty = JSON.stringify(form) !== JSON.stringify(blank);
  return (
    <Page title={L("Historial", "History")} wide actions={<>
      <input className="h-campo" style={{ width: 200 }} type="search" value={form.q} maxLength={200} onChange={set("q")} placeholder={L("De qué se habló", "What it was about")} aria-label={L("De qué se habló", "What it was about")} autoFocus />
      <select className="h-sel" style={{ width: 160 }} value={form.person_id} onChange={set("person_id")} aria-label={L("Con quién", "With whom")}><option value="">{L("Con cualquiera", "Anyone")}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.archived ? " (archivada)" : ""}</option>)}</select>
      <select className="h-sel" style={{ width: 118 }} value={form.channel} onChange={set("channel")} aria-label={L("Por dónde", "Channel")}><option value="">{L("Por todo", "Any channel")}</option>{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <span className="fila t3 f1"><label className="fila">{L("Del", "From")}<input type="date" className="h-campo" style={{ width: 128 }} value={form.from} onChange={set("from")} /></label><label className="fila">{L("al", "to")}<input type="date" className="h-campo" style={{ width: 128 }} value={form.to} onChange={set("to")} /></label></span>
      <Menu items={[{ label: form.include_archived ? L("Quitar a las archivadas", "Leave the archived out") : L("Incluir a las archivadas", "Include the archived"), onSelect: () => { setOffset(0); setForm({ ...form, include_archived: !form.include_archived }); } }, null,
        { label: L("Descargar en CSV", "Download as CSV"), disabled: !rows.length, onSelect: () => download("csv") }, { label: L("Descargar en JSON", "Download as JSON"), disabled: !rows.length, onSelect: () => download("json") }]} />
    </>}>
      {error && <p className="h-aviso mal" role="alert">{error}</p>}
      {rows.length > 0 && <table className="h-tabla historial"><thead><tr><th>{L("Cuándo", "When")}</th><th>{L("Con quién", "With whom")}</th><th className="no-m">{L("Por dónde", "Channel")}</th><th>{L("De qué", "About")}</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.id} tabIndex={0} data-hoard-thing={`hoard://people/person/${row.person_id}`} data-hoard-title={row.person_name}>
            <td className="t2 num"><time dateTime={row.at} title={new Date(row.at).toLocaleString(locale())}>{moment(row.at)}</time></td>
            <td><a className="enl" href={`#/personas/${row.person_id}`}>{row.person_name}</a>{row.person_archived ? <span className="t3"> {L("archivada", "archived")}</span> : ""}</td>
            <td className="t2 no-m">{CHANNELS[row.channel] || row.channel}</td>
            <td className="texto"><FamilyLinks as="span" text={row.summary || ""} off={!!row.person_archived} /></td>
          </tr>))}</tbody></table>}
      {result && !rows.length && !error && <div className="h-vacio"><b>{dirty ? L("Nada con ese filtro", "Nothing with that filter") : L("Todavía no has apuntado ninguna conversación", "No conversation noted yet")}</b>{dirty && <button type="button" className="h-btn" onClick={() => { setOffset(0); setForm(blank); }}>{L("Quitar el filtro", "Clear the filter")}</button>}</div>}
      {result && result.total > 0 && <nav className="fila paginas" role="status"><span className="t3 num">{result.offset + 1} a {result.offset + rows.length} {L("de", "of")} {result.total}</span>
        {(result.offset > 0 || result.has_more) && <><button type="button" className="h-btn" disabled={!result.offset} onClick={() => setOffset(Math.max(0, result.offset - result.limit))}>{L("Más recientes", "Newer")}</button><button type="button" className="h-btn" disabled={!result.has_more} onClick={() => setOffset(result.offset + result.limit)}>{L("Anteriores", "Older")}</button></>}</nav>}
    </Page>
  );
}
