// Things of any app that belong to the two of you, and handing over what you promised.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { Dialogo, Menu, Section, useAction } from "./ui.jsx";
import { Ic } from "./icons.jsx";
import { L, locale } from "../lang.js";
import { openThing } from "../gestures.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "2-digit" }) : "");

/** A thing of another app in a line: what it is, its name, where it lives. */
export function Cosa({ thing, children, onOpen }) {
  return (
    <li className="h-linea cosa" data-hoard-thing={thing.uri} data-hoard-title={thing.title} data-hoard-type={(thing.type || "").split("/")[0]} tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen?.(thing); }}>
      <Ic n={(thing.type || "").split("/")[0]} />
      <span className="crece"><button type="button" className="enl titulo" onClick={() => onOpen?.(thing)}>{thing.title}</button>
        <span className="block t3 f1 corta">{[thing.app_name || thing.app, thing.note || thing.summary].filter(Boolean).join(", ")}</span></span>
      <span className="t3 f1 num">{day(thing.updated || thing.added_at)}</span>
      {children}
    </li>
  );
}

/** Look for a thing in every app and choose one. */
export function ElegirCosa({ title, onPick, onClose, start = "" }) {
  const [q, setQ] = useState(start);
  const [out, setOut] = useState(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api.things.search(q).then((r) => { if (live) setOut(r); }, () => { if (live) setOut({ hub: "down", things: [] }); }), q ? 160 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const pasted = /^hoard:\/\/\S+$/.test(q.trim());
  return (
    <Dialogo wide title={title} onClose={onClose}>
      <input className="h-campo" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("Buscar en todas las apps", "Search every app")} aria-label={L("Buscar en todas las apps", "Search every app")} autoFocus />
      <ul className="elegir">
        {pasted && <li><button type="button" className="h-fila" onClick={() => onPick({ uri: q.trim(), title: "" })}><Ic n="link" /><span className="h-crece">{L("Usar esta dirección", "Use this address")}</span></button></li>}
        {out?.things.map((t) => <li key={t.uri}><button type="button" className="h-fila" onClick={() => onPick(t)}><Ic n={(t.type || "").split("/")[0]} /><span className="h-crece">{t.title}</span><small>{t.app_name}</small></button></li>)}
      </ul>
      {out && !out.things.length && !pasted && <p className="vac">{out.hub === "down" ? L("El Hub está apagado y es quien conoce las cosas de las demás apps", "The Hub is off and it knows the things of the other apps") : L("Nada con esas palabras", "Nothing with those words")}</p>}
    </Dialogo>
  );
}

export function Vuestro({ person, notify }) {
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState(false);
  const [run] = useAction(notify);
  const load = useCallback(() => api.people.things(person.id).then(setData, () => setData({ kept: [], found: [], hub: "down" })), [person.id]);
  useEffect(() => { load(); }, [load]);
  useCopilotRefresh(() => { load(); });
  const keep = async (thing) => { setAdding(false); if (await run(() => api.people.keepThing(person.id, { uri: thing.uri, title: thing.title || "", type: thing.type || "" }), L("Guardado con esta persona", "Kept with this person"))) load(); };
  const forget = async (thing) => { if (await run(() => api.things.forget(thing.id))) { notify({ kind: "ok", text: L("Quitado de aquí; sigue en su app", "Taken off; it is still in its app"), undo: () => api.people.keepThing(person.id, thing).then(load) }); load(); } };
  const open = async (thing) => { try { await openThing(thing); } catch (e) { notify({ kind: "error", text: e?.message || "No se ha podido abrir en su app." }); } };
  const drop = (e) => { e.preventDefault(); setOver(false); for (const thing of window.hoardGestures?.dragData?.(e) || []) keep(thing); };
  return (
    <Section title={L("Cosas vuestras", "Things of yours")} className={over ? "recibe" : ""} data-hoard-own-drop=""
      onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-hoard-thing")) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={drop}
      aside={<button type="button" className="h-btn h-btn-0 h-btn-s" onClick={() => setAdding(true)}>{L("Añadir", "Add")}</button>}>
      {data && <ul>
        {data.kept.map((t) => <Cosa key={t.id} thing={t} onOpen={open}><button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i quita" onClick={() => forget(t)} aria-label={L("Quitar de aquí", "Take off")} title={L("Quitar de aquí", "Take off")}><Ic n="cerrar" /></button></Cosa>)}
      </ul>}
      {data?.found.length > 0 && <>
        <h3 className="t3 f1 medio halladas">{L("Con su nombre en otras apps", "With their name in other apps")}</h3>
        <ul>{data.found.slice(0, 12).map((t) => <Cosa key={t.uri} thing={t} onOpen={open}><button type="button" className="h-btn h-btn-s quita" onClick={() => keep(t)}>{L("Guardar", "Keep")}</button></Cosa>)}</ul>
      </>}
      {data && !data.kept.length && !data.found.length && <p className="vac">{data.hub === "down" ? L("El Hub está apagado: aquí salen los papeles, fotos y proyectos que tengáis en otras apps", "The Hub is off: papers, photos and projects from other apps show here") : L("Arrastra aquí un papel, una foto o un proyecto de cualquier app", "Drop here a paper, a photo or a project of any app")}</p>}
      {adding && <ElegirCosa title={L(`Guardar algo con ${person.name}`, `Keep something with ${person.name}`)} onPick={keep} onClose={() => setAdding(false)} />}
    </Section>
  );
}

const FORMATS = [["", "Como está", "As it is"], ["document/pdf", "PDF", "PDF"], ["document/docx", "Word", "Word"], ["image/png", "Imagen", "Image"], ["table/xlsx", "Hoja de cálculo", "Spreadsheet"], ["audio/mp3", "Audio", "Audio"], ["mesh/stl", "STL", "STL"]];

/** Fulfil a promise (or ask for one) by mail: choose the thing, how they want it, read the words, leave it as a draft or send it. */
export function Entregar({ commitment, email, thing: given, notify, onClose, onDone }) {
  const mine = commitment.direction === "i_owe";
  const first = (commitment.person_name || "").trim().split(/\s+/)[0];
  const hello = first ? `Hola, ${first}:` : "Hola:";
  const [thing, setThing] = useState(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => { if (given) pick(given); }, []);
  const [form, setForm] = useState({ to: email || "", subject: commitment.text, format: "", done: mine, message: mine ? `${hello}\n\nAquí tienes lo que te dije.\n\nUn abrazo` : `${hello}\n\n¿Cómo vas con esto? «${commitment.text}»\n\nGracias.` });
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const edited = useRef(false);
  useCopilotContext(() => ({ editors: [{ kind: "commitment-deliver", object_id: commitment.id, dirty: true, fields: { ...form, uri: thing?.uri || "" } }] }));
  const set = (k) => (e) => { if (k === "message") edited.current = true; setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }); };
  const pick = (t) => { setThing(t); setChoosing(false); setForm((f) => ({ ...f, subject: f.subject === commitment.text && t.title ? t.title : f.subject, message: edited.current || !t.title ? f.message : `${hello}\n\nAquí tienes «${t.title}».\n\nUn abrazo` })); };
  const go = async (mode) => {
    setBusy(mode); setProblem("");
    try {
      const out = await api.commitments.deliver(commitment.id, { uri: thing?.uri, format: thing && form.format ? form.format : undefined, to: form.to.trim(), subject: form.subject, message: form.message, mode, done: mine && form.done });
      if (!out.ok) { setProblem(out.status === "hub_down" ? L("El Hub no contesta, y es quien envía el correo.", "The Hub does not answer, and it sends the mail.") : out.detail || L("El correo no ha salido. Revisa la cuenta en el Hub.", "The mail did not go. Check the account in the Hub.")); return; }
      notify({ kind: "ok", text: mode === "send" ? L("Enviado", "Sent") : L("Borrador guardado en tu correo", "Draft saved in your mail") });
      onDone();
    } catch (e) { setProblem(e.message); } finally { setBusy(""); }
  };
  if (choosing) return <ElegirCosa title={L("Qué le entregas", "What you hand over")} onPick={pick} onClose={() => setChoosing(false)} />;
  return (
    <Dialogo wide title={mine ? L(`Entregar a ${commitment.person_name}`, `Deliver to ${commitment.person_name}`) : L(`Preguntar a ${commitment.person_name}`, `Ask ${commitment.person_name}`)} onClose={onClose}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); go("draft"); }}>
        {mine && <div className="h-dato"><span>{L("Qué", "What")}</span>{thing
          ? <span className="fila"><Ic n={(thing.type || "").split("/")[0]} /><span className="crece corta">{thing.title || thing.uri}</span><select className="h-sel" style={{ width: 150 }} value={form.format} onChange={set("format")} aria-label={L("Formato", "Format")}>{FORMATS.map(([v, es, en]) => <option key={v} value={v}>{L(es, en)}</option>)}</select><button type="button" className="h-btn h-btn-0" onClick={() => setChoosing(true)}>{L("Cambiar", "Change")}</button></span>
          : <button type="button" className="h-btn justify-self-start" onClick={() => setChoosing(true)}>{L("Elegir en cualquier app", "Choose from any app")}</button>}</div>}
        <label className="h-dato"><span>{L("Para", "To")}</span><input className="h-campo" type="email" value={form.to} onChange={set("to")} required placeholder="nombre@correo.es" /></label>
        <label className="h-dato"><span>{L("Asunto", "Subject")}</span><input className="h-campo" value={form.subject} onChange={set("subject")} required maxLength={300} /></label>
        <label className="h-dato"><span>{L("Mensaje", "Message")}</span><textarea className="h-campo" rows={7} value={form.message} onChange={set("message")} /></label>
        {mine && <div className="h-dato"><span /><label className="fila"><input type="checkbox" className="h-cas" checked={form.done} onChange={set("done")} />{L("Dar el compromiso por cumplido", "Mark the commitment as fulfilled")}</label></div>}
        {problem && <p className="h-error" role="alert">{problem}</p>}
        <div className="h-pie">
          <button type="button" className="h-btn h-btn-0" onClick={onClose}>{L("Cancelar", "Cancel")}</button>
          <button type="button" className="h-btn" disabled={!!busy || !form.to.trim()} onClick={() => go("send")}>{busy === "send" ? L("Enviando", "Sending") : L("Enviar ahora", "Send now")}</button>
          <button type="submit" className="h-btn h-btn-1" disabled={!!busy}>{busy === "draft" ? L("Preparando", "Preparing") : L("Dejar en borradores", "Save as draft")}</button>
        </div>
      </form>
    </Dialogo>
  );
}
