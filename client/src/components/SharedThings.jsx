// Things of other apps that belong to the two of you, and handing over what was promised.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { Field, Section, useAction } from "./ui.jsx";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";
import { loadUriLinks } from "../family-links.js";

/** The name of a thing; a click opens it in the app that owns it. */
function ThingName({ thing }) {
  const open = async (event) => {
    event.preventDefault();
    const anchor = event.currentTarget;
    const links = await loadUriLinks();
    if (links) links.enhance(document.createElement("span"), { describe: false, fallback: "tab" }).open(anchor, {});
  };
  return <a href={thing.uri} data-hoard-uri={thing.uri} data-uri={thing.uri} onClick={open} className="wrap-anywhere" style={{ color: "var(--accent)" }}>{thing.title || thing.uri}</a>;
}

/** Look for a thing in every app, or paste its address, and choose it. */
export function ThingPicker({ title, onPick, onClose }) {
  const [q, setQ] = useState("");
  const [out, setOut] = useState(null);
  const ref = useRef(null);
  useEffect(() => { if (!ref.current.open) ref.current.showModal(); }, []);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api.things.search(q).then((r) => { if (live) setOut(r); }, () => { if (live) setOut({ hub: "down", things: [] }); }), q ? 160 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const pasted = /^hoard:\/\/\S+$/.test(q.trim());
  return (
    <dialog ref={ref} className="m-auto" onClose={onClose} aria-label={title} data-testid="thing-picker">
      <h2 className="mb-3 text-[19px] font-semibold">{title}</h2>
      <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en todas las apps o pegar una dirección hoard://" aria-label="Buscar una cosa" autoFocus />
      <ul className="mt-2 max-h-[40vh] divide-y overflow-y-auto text-[13px]">
        {pasted && <li><button type="button" className="btn-link py-2" onClick={() => onPick({ uri: q.trim(), title: "" })}>Usar esta dirección</button></li>}
        {out?.things.map((t) => (
          <li key={t.uri}><button type="button" className="flex w-full items-center justify-between gap-2 py-2 text-left" onClick={() => onPick(t)}>
            <span className="wrap-anywhere">{t.title}</span><span className="help shrink-0">{t.app_name}</span>
          </button></li>
        ))}
      </ul>
      {out && !out.things.length && !pasted && <p className="help mt-2">{out.hub === "down" ? "El Hub está apagado y es quien conoce las cosas de las demás apps." : "Nada con esas palabras."}</p>}
      <div className="mt-4 flex justify-end"><button type="button" className="btn" onClick={onClose}>Cancelar</button></div>
    </dialog>
  );
}

/** What is kept beside this person, and what the hub finds under their name. */
export function SharedThings({ person, notify }) {
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [run, busy] = useAction(notify);
  const load = useCallback(() => api.people.things(person.id).then(setData, () => setData({ kept: [], found: [], hub: "down" })), [person.id]);
  useEffect(() => { load(); }, [load]);
  useCopilotRefresh(() => { load(); });
  const keep = async (thing) => {
    setAdding(false);
    if (await run(() => api.people.keepThing(person.id, { uri: thing.uri, title: thing.title || "", type: thing.type || "" }), "Guardado con esta persona.")) load();
  };
  const forget = async (thing) => { if (await run(() => api.things.forget(thing.id), "Quitado de aquí; sigue en su app.")) load(); };
  const row = (thing, button) => (
    <li key={thing.id || thing.uri} className="flex items-start justify-between gap-2 py-2 text-[13px]" data-testid="shared-thing">
      <div className="min-w-0">
        <ThingName thing={thing} />
        <div className="help wrap-anywhere">{[thing.app_name || thing.app, thing.note || thing.summary].filter(Boolean).join(" · ")}</div>
      </div>
      {button}
    </li>
  );
  return (
    <Section title="Cosas vuestras" aside={<button type="button" className="btn btn-sm" onClick={() => setAdding(true)}>Añadir</button>}>
      {!data ? <p className="help">Cargando…</p> : (
        <>
          {data.kept.length > 0 && <ul className="divide-y">{data.kept.map((t) => row(t, <button type="button" className="btn-link shrink-0" style={{ color: "var(--danger-ink)" }} disabled={busy} onClick={() => forget(t)}>Quitar</button>))}</ul>}
          {data.found.length > 0 && (
            <>
              <h3 className="mb-1 mt-2 text-[13px] font-semibold">Con su nombre en otras apps</h3>
              <ul className="divide-y">{data.found.slice(0, 12).map((t) => row(t, <button type="button" className="btn-link shrink-0" disabled={busy} onClick={() => keep(t)}>Guardar</button>))}</ul>
            </>
          )}
          {!data.kept.length && !data.found.length && <p className="help">{data.hub === "down" ? "Nada guardado. El Hub está apagado." : "Nada guardado todavía."}</p>}
        </>
      )}
      {adding && <ThingPicker title={`Guardar algo con ${person.name}`} onPick={keep} onClose={() => setAdding(false)} />}
    </Section>
  );
}

const FORMATS = [["", "Como está"], ["document/pdf", "PDF"], ["document/docx", "Word"], ["image/png", "Imagen"], ["table/xlsx", "Hoja de cálculo"], ["audio/mp3", "Audio"], ["mesh/stl", "STL"]];

/** Fulfil a promise (or ask for what is owed) by mail: the thing, how they want it, the words; draft or send. */
export function DeliverForm({ c, notify, onClose, onDone }) {
  const mine = c.direction === "i_owe";
  const first = (c.person_name || "").trim().split(/\s+/)[0];
  const hello = first ? `Hola, ${first}:` : "Hola:";
  const [thing, setThing] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [form, setForm] = useState({ to: "", subject: c.text, format: "", done: mine, message: mine ? `${hello}\n\nAquí tienes lo que te dije.\n\nUn abrazo` : `${hello}\n\n¿Cómo vas con esto? «${c.text}»\n\nGracias.` });
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const edited = useRef(false);
  useEffect(() => {
    if (!c.person_id) return;
    api.people.get(c.person_id).then((p) => {
      const mail = p.aliases.find((a) => a.kind === "email")?.value;
      if (mail) setForm((f) => (f.to ? f : { ...f, to: mail }));
    }, () => {});
  }, [c.person_id]);
  useCopilotContext(() => ({ editors: [{ kind: "commitment-deliver", object_id: c.id, dirty: true, fields: { ...form, uri: thing?.uri || "" } }] }));
  const set = (k) => (e) => { if (k === "message") edited.current = true; const value = e.target.type === "checkbox" ? e.target.checked : e.target.value; setForm((f) => ({ ...f, [k]: value })); };
  const pick = (t) => {
    setThing(t); setChoosing(false);
    setForm((f) => ({ ...f, subject: f.subject === c.text && t.title ? t.title : f.subject, message: edited.current || !t.title ? f.message : `${hello}\n\nAquí tienes «${t.title}».\n\nUn abrazo` }));
  };
  const go = async (mode) => {
    if (!form.to.trim()) return setProblem("Falta el correo.");
    setBusy(mode); setProblem("");
    try {
      const out = await api.commitments.deliver(c.id, { uri: thing?.uri, format: thing && form.format ? form.format : undefined, to: form.to.trim(), subject: form.subject, message: form.message, mode, done: mine && form.done });
      if (!out.ok) return setProblem(out.status === "hub_down" ? "El Hub no contesta, y es quien envía el correo." : out.detail || "El correo no ha salido. Revisa la cuenta en el Hub.");
      notify({ kind: "ok", text: mode === "send" ? "Enviado." : "Borrador guardado en tu correo." });
      onDone();
    } catch (e) { setProblem(e.message); } finally { setBusy(""); }
  };
  return (
    <form className="mt-2 grid gap-2" aria-label={mine ? "Entregar" : "Preguntar"} data-testid="deliver-form" onSubmit={(e) => { e.preventDefault(); go("draft"); }}>
      {mine && (
        <div className="flex flex-wrap items-center gap-2">
          {thing && <span className="wrap-anywhere">{thing.title || thing.uri}</span>}
          <button type="button" className="btn btn-sm" onClick={() => setChoosing(true)}>{thing ? "Cambiar" : "Elegir qué entregas"}</button>
          {thing && <select className="field field-sm w-[150px]" value={form.format} onChange={set("format")} aria-label="Formato">{FORMATS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>}
        </div>
      )}
      <Field label="Para"><input className="field field-sm" type="email" value={form.to} onChange={set("to")} required /></Field>
      <Field label="Asunto"><input className="field field-sm" value={form.subject} onChange={set("subject")} required maxLength={300} /></Field>
      <Field label="Mensaje"><textarea className="field" rows={6} value={form.message} onChange={set("message")} /></Field>
      {mine && <label className="flex items-center gap-2"><input type="checkbox" checked={form.done} onChange={set("done")} /> Dar el compromiso por cumplido</label>}
      {problem && <p role="alert" style={{ color: "var(--danger-ink)" }}>{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={!!busy}>{busy === "draft" ? "Preparando…" : "Dejar en borradores"}</button>
        <button type="button" className="btn btn-sm" disabled={!!busy} onClick={() => go("send")}>{busy === "send" ? "Enviando…" : "Enviar ahora"}</button>
        <button type="button" className="btn-link" onClick={onClose}>Cancelar</button>
      </div>
      {choosing && <ThingPicker title="Qué le entregas" onPick={pick} onClose={() => setChoosing(false)} />}
    </form>
  );
}
