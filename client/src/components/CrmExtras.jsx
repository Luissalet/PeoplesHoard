// Special dates of a person, the catch-up before seeing them and the .vcf import with its preview.
import React, { useEffect, useState } from "react";
import { FamilyLinks } from "../family-links.js";
import { api } from "../api.js";
import { Dialogo, Section, useAction } from "./ui.jsx";
import { Ic } from "./icons.jsx";
import { L } from "../lang.js";
import { Abrir } from "./PersonSections.jsx";
import { birthdayLabel, daysUntilBirthday } from "../format.js";
import { useCopilotContext } from "../copilot-hooks.js";

export function Fechas({ person, reload, notify }) {
  const blank = { label: "", day: "", noYear: false, yearly: true };
  const [form, setForm] = useState(null);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: form && (form.label.trim() || form.day) ? [{ kind: "person-date-new", object_id: null, person_id: person.id, dirty: true, fields: form }] : [] }));
  const add = async (e) => {
    e.preventDefault();
    const date = form.noYear ? `--${form.day.slice(5)}` : form.day;
    if (await run(() => api.dates.add(person.id, { label: form.label.trim(), date, yearly: form.noYear || form.yearly }))) { setForm(null); reload(); }
  };
  const remove = async (d) => { if (await run(() => api.dates.remove(d.id))) { notify({ kind: "ok", text: L("Borrada", "Deleted"), undo: () => api.dates.add(person.id, { label: d.label, date: d.date, yearly: d.yearly }).then(reload) }); reload(); } };
  const dates = person.dates || [];
  return (
    <Section data-proposal-path="dates" title={L("Fechas", "Dates")} aside={<Abrir on={!!form} label={L("Añadir una fecha", "Add a date")} onClick={() => setForm(form ? null : blank)} />}>
      {dates.map((d) => {
        const soon = d.yearly ? daysUntilBirthday(d.date) : null;
        return (
          <div key={d.id} className="h-dato par" data-testid="person-date" data-ref={`person-date-${d.id}`} data-hoard-title={d.label} data-proposal-path={`dates/${d.id}`}><span className="corta" title={d.label}>{d.label}</span>
            <span className="fila"><span className="crece">{birthdayLabel(d.date)}{soon !== null && soon <= 30 && <small className="aqui"> {soon === 0 ? L("hoy", "today") : L(`en ${soon} días`, `in ${soon} days`)}</small>}</span>
              <button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i quita" onClick={() => remove(d)} disabled={busy} aria-label={L(`Borrar ${d.label}`, `Delete ${d.label}`)} title={L("Borrar", "Delete")}><Ic n="cerrar" /></button></span></div>
        );
      })}
      {!dates.length && !form && <p className="vac">{L("Aniversarios, santos, un estreno", "Anniversaries, name days, a premiere")}</p>}
      {form && <form className="mini-f ancha" onSubmit={add} aria-label={L("Nueva fecha señalada", "New special date")}>
        <input className="h-campo" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={L("Aniversario de boda", "Wedding anniversary")} maxLength={120} required autoFocus aria-label={L("Qué fecha es", "What date it is")} />
        <input type="date" className="h-campo" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} required aria-label={L("Día", "Day")} />
        <span className="fila-w"><label className="fila"><input type="checkbox" className="h-cas" checked={form.yearly || form.noYear} disabled={form.noYear} onChange={(e) => setForm({ ...form, yearly: e.target.checked })} />{L("Cada año", "Every year")}</label>
          <label className="fila"><input type="checkbox" className="h-cas" checked={form.noYear} onChange={(e) => setForm({ ...form, noYear: e.target.checked })} />{L("No sé el año", "Year unknown")}</label></span>
        <button type="submit" className="h-btn" disabled={busy}>{L("Añadir", "Add")}</button>
      </form>}
    </Section>
  );
}

const PREPARE_PROBLEMS = { no_model: "No hay ningún modelo cargado. Esto es lo que dice la agenda.", hub_down: "El Hub no contesta. Esto es lo que dice la agenda.", error: "El modelo no ha contestado bien. Esto es lo que dice la agenda." };

/** «Prepárame»: the family model writes a short catch-up; the plain outline is the fallback. */
export function PreparePanel({ person, notify, onClose }) {
  const [result, setResult] = useState(null);
  const [run, busy] = useAction(notify);
  const prepare = async () => { setResult(null); const out = await run(() => api.people.prepare(person.id)); if (out) setResult(out); };
  useEffect(() => { prepare(); }, [person.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = result?.status === "ok" ? result.text.split("\n").map((l) => l.trim()).filter(Boolean) : [];
  return (
    <Dialogo wide title={L(`Para ver a ${person.name}`, `Before you see ${person.name}`)} onClose={onClose}>
      <div data-testid="prepare" aria-live="polite" className="prepara">
        {!result && (busy ? <><p className="t2">{L("Leyendo su ficha y escribiendo", "Reading their page and writing")}</p><div className="h-esq" style={{ width: "92%" }} /><div className="h-esq" style={{ width: "78%" }} /><div className="h-esq" style={{ width: "85%" }} /></> : null)}
        {result?.status === "ok" && <ul>{lines.map((line, i) => <FamilyLinks as="li" key={i} text={line.replace(/^[-*•]\s*/, "")} off={!!person.archived} className={/^para abrir/i.test(line) ? "fuerte wrap-anywhere" : "wrap-anywhere"} />)}</ul>}
        {result && result.status !== "ok" && <><p className="t3" role="status">{PREPARE_PROBLEMS[result.status] || result.detail}</p><ul>{result.outline.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
      </div>
      <div className="h-pie"><button type="button" className="h-btn" onClick={prepare} disabled={busy}>{L("Volver a preparar", "Prepare again")}</button><button type="button" className="h-btn h-btn-1" onClick={onClose}>{L("Cerrar", "Close")}</button></div>
    </Dialogo>
  );
}

const ACTION_WORDS = { create: ["Nueva", "New"], update: ["Completa a", "Fills"], unchanged: ["Sin cambios", "No changes"] };

/** Import a .vcf: read the file, show what would happen, then import on a click. */
export function VcardImport({ notify, onDone }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: file ? [{ kind: "vcard-import", object_id: null, dirty: true, fields: { file: file.name, cards: preview?.cards ?? null } }] : [] }));
  const choose = async (f) => {
    setPreview(null);
    if (!f) return setFile(null);
    const text = await f.text();
    setFile({ name: f.name, text });
    const out = await run(() => api.people.importVcard(text, false));
    if (out) setPreview(out);
  };
  const apply = async () => {
    const out = await run(() => api.people.importVcard(file.text, true));
    if (!out) return;
    notify({ kind: "ok", text: `${out.create} ${out.create === 1 ? "persona nueva" : "personas nuevas"}, ${out.update} ${out.update === 1 ? "completada" : "completadas"}${out.conflicts ? `; ${out.conflicts} datos ya eran de otra persona y no se han movido` : ""}` });
    onDone();
  };
  const changes = (item) => [...Object.keys(item.fill).map((k) => ({ birthday: "cumpleaños", nickname: "apodo", location: "ubicación", circles: "círculos" }[k] || k)), ...item.aliases.map((a) => a.value), ...item.facts.map((f) => f.key), ...(item.anniversary ? ["aniversario"] : [])];
  return (
    <div data-testid="vcard-import">
      <input type="file" className="archivo" accept=".vcf,text/vcard,text/x-vcard" aria-label={L("Archivo vCard", "vCard file")} onChange={(e) => choose(e.target.files[0])} disabled={busy} />
      {preview && <>
        <p className="mt-3" role="status">{preview.create} {preview.create === 1 ? "persona nueva" : "personas nuevas"}, {preview.update} por completar, {preview.unchanged} sin cambios{preview.conflicts ? `, ${preview.conflicts} datos que ya son de otra persona` : ""}</p>
        <div className="previa"><table className="h-tabla"><tbody>
          {preview.items.map((item, i) => (
            <tr key={i}><td className="t3">{L(...ACTION_WORDS[item.action])}</td><td className="medio">{item.action === "create" ? item.name : item.person_name}{item.name_differs && <span className="aqui f1"> en el archivo, {item.name}</span>}</td>
              <td className="t2">{changes(item).join(", ")}{item.conflicts.map((c, j) => <span key={j} className="mal block">{c.value} ya es de {c.person_name || "otra persona"}</span>)}</td></tr>
          ))}
        </tbody></table></div>
        <div className="h-pie"><button type="button" className="h-btn h-btn-1" onClick={apply} disabled={busy || !(preview.create + preview.update)}>{L("Importar", "Import")} {preview.create + preview.update}</button></div>
      </>}
    </div>
  );
}
