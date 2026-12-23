import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Page, Section, Empty, Field, CircleChips, useAction } from "../components/ui.jsx";
import { daysAgoLabel, daysUntilBirthday, birthdayLabel } from "../format.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";
import DuplicatePeople from "../components/DuplicatePeople.jsx";
import InteractionHistory from "../components/InteractionHistory.jsx";
import { VcardImport } from "../components/CrmExtras.jsx";
import { useProposals, changesLabel, personUri } from "../components/Proposals.jsx";
import { photoUrl } from "../photo.js";

const blank = { name: "", nickname: "", circles: "", location: "" };

function NewPersonForm({ onSubmit, onCancel, busy }) {
  const [form, setForm] = useState(blank);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useCopilotContext(() => ({ editors: [{ kind: "person-new", object_id: null, dirty: Object.values(form).some((v) => v.trim()), fields: form }] }));
  const submit = async (e) => {
    e.preventDefault();
    const circles = form.circles.split(",").map((c) => c.trim()).filter(Boolean);
    const ok = await onSubmit({ name: form.name, nickname: form.nickname, circles, location: form.location });
    if (ok) setForm(blank);
  };
  return (
    <form onSubmit={submit} className="panel grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end">
      <Field label="Nombre"><input className="field" value={form.name} onChange={set("name")} required maxLength={120} placeholder="Nombre y apellidos" autoFocus /></Field>
      <Field label="Apodo"><input className="field" value={form.nickname} onChange={set("nickname")} maxLength={80} placeholder="Cómo le llamas" /></Field>
      <Field label="Círculos" help="Separados por comas"><input className="field" value={form.circles} onChange={set("circles")} placeholder="familia, amigos" /></Field>
      <Field label="Ubicación"><input className="field" value={form.location} onChange={set("location")} maxLength={120} placeholder="Ciudad" /></Field>
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>Crear</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancelar</button>}
      </div>
    </form>
  );
}

function PersonCard({ person, waiting }) {
  const soon = daysUntilBirthday(person.birthday);
  return (
    <a href={`#/personas/${person.id}`} data-hoard-thing={`hoard://people/person/${person.id}`} data-hoard-type="contact" data-hoard-title={person.name} className="card block no-underline" style={{ color: "inherit" }}>
      <div className="flex items-start justify-between gap-2">
        {person.photo && <img src={photoUrl(person)} alt="" width="40" height="40" loading="lazy" className="h-10 w-10 shrink-0 rounded-full object-cover" />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{person.name}</div>
          {person.nickname && <div className="help truncate">«{person.nickname}»</div>}
        </div>
        {soon !== null && soon <= 14 && (
          <span className="chip chip-warn shrink-0" title={birthdayLabel(person.birthday)}>
            🎂 {soon === 0 ? "hoy" : `${soon}d`}
          </span>
        )}
      </div>
      {person.circles.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {person.circles.map((c) => <span key={c} className="chip chip-circle">{c}</span>)}
        </div>
      )}
      {waiting > 0 && <div className="mt-2"><span className="chip chip-warn">{changesLabel(waiting)}</span></div>}
      <div className="help mt-3 text-[12px]">
        {person.last_contact_at ? `Último contacto ${daysAgoLabel(daysSince(person.last_contact_at))}` : "Sin contacto registrado"}
      </div>
    </a>
  );
}

// Days since an ISO timestamp, computed client-side for the card (the API's
// full record includes days_since_contact; the list endpoint keeps the raw
// timestamp to stay lightweight, so cards derive it locally).
function daysSince(iso) {
  if (!iso) return null;
  const then = new Date(iso.slice(0, 10) + "T00:00:00Z").getTime();
  const now = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").getTime();
  return Math.max(0, Math.round((now - then) / 86400000));
}

export default function Personas() {
  const { circles, refresh, notify } = useApp();
  const [q, setQ] = useState("");
  const [circle, setCircle] = useState("");
  const [archived, setArchived] = useState("false");
  const [people, setPeople] = useState([]);
  const [listStatus, setListStatus] = useState("loading");
  const request = useRef(0);
  const [creating, setCreating] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [run, busy] = useAction(notify);
  const proposals = useProposals();
  const [proposed, setProposed] = useState([]);
  const waiting = {};
  for (const item of proposals || []) {
    if (!item.uri.startsWith(personUri(""))) continue;
    const id = item.uri.slice(personUri("").length);
    waiting[id] = (waiting[id] || 0) + item.counts.pending;
  }
  // a person with changes waiting and no card yet is one somebody proposes to add
  const waitingIds = Object.keys(waiting).sort().join(" ");
  useEffect(() => {
    let live = true;
    Promise.all(waitingIds.split(" ").filter(Boolean).map((id) => api.people.get(id).then(() => null, (e) => (e.status === 404 ? id : null))))
      .then((ids) => { if (live) setProposed(ids.filter(Boolean)); });
    return () => { live = false; };
  }, [waitingIds]);
  const proposedName = (id) => proposals.find((item) => item.uri === personUri(id))?.title || "Persona nueva";

  const load = useCallback(async () => {
    const active = ++request.current;
    setListStatus("loading");
    try {
      const results = await api.people.list({ q, circle, archived });
      if (active !== request.current) return;
      setPeople(results);
      setListStatus("ready");
    } catch (e) {
      if (active !== request.current) return;
      setListStatus("error");
      notify({ kind: "error", text: e.message });
    }
  }, [q, circle, archived, notify]);
  useEffect(() => {
    load();
    return () => { request.current += 1; };
  }, [load]);
  useEffect(() => { setSelected([]); }, [q, circle, archived]);
  useCopilotRefresh(() => { load(); });
  useCopilotContext(() => ({ view: { filters: Object.fromEntries(Object.entries({ q, circle, archived }).filter(([, v]) => v)) } }));

  const create = async (data) => {
    const out = await run(() => api.people.create(data), "Persona creada.");
    if (out) { setCreating(false); await Promise.all([load(), refresh()]); }
    return !!out;
  };
  const restore = async (id) => {
    const active = request.current;
    const out = await run(() => api.people.update(id, { archived: false }), "Persona recuperada.");
    if (out) await Promise.all([active === request.current && load(), refresh()]);
  };
  const selectedIds = people.filter((person) => selected.includes(person.id)).map((person) => person.id);

  return (
    <Page
      title="Personas"
      description="Quién es quién, qué sabes de cada persona y cuándo hablasteis por última vez."
      actions={!creating && <><button type="button" className="btn" aria-expanded={duplicatesOpen} aria-controls="people-duplicates" onClick={() => setDuplicatesOpen(!duplicatesOpen)}>{duplicatesOpen ? "Cerrar coincidencias" : "Buscar duplicados"}</button><button type="button" className="btn" aria-expanded={importOpen} onClick={() => setImportOpen(!importOpen)}>Importar contactos</button><button type="button" className="btn" disabled={!people.length} aria-expanded={selecting} onClick={() => { setSelecting(!selecting); setSelected([]); }}>Exportar contactos</button><button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>Nueva persona</button></>}
    >
      {creating && <div className="mb-4"><NewPersonForm onSubmit={create} onCancel={() => setCreating(false)} busy={busy} /></div>}
      {importOpen && <VcardImport notify={notify} onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); load(); refresh(); }} />}
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <input className="field sm:max-w-[420px]" placeholder="Buscar por nombre, apodo o alias…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar personas" />
          <select className="field w-auto" value={archived} onChange={(e) => setArchived(e.target.value)} aria-label="Estado de las personas">
            <option value="false">Activas</option>
            <option value="true">Archivadas</option>
            <option value="all">Todas</option>
          </select>
        </div>
        <CircleChips circles={circles || []} active={circle} onToggle={setCircle} />
        <div><button type="button" className="btn" aria-expanded={historyOpen} aria-controls="people-history" onClick={() => setHistoryOpen(!historyOpen)}>{historyOpen ? "Cerrar historial" : "Consultar historial"}</button></div>
      </div>
      <div id="people-duplicates" hidden={!duplicatesOpen}><DuplicatePeople visible={duplicatesOpen} /></div>
      <div id="people-history" hidden={!historyOpen}><InteractionHistory visible={historyOpen} /></div>
      {selecting && <div className="panel mb-4">
        <h2 className="font-semibold mb-2">Descargar contactos en vCard</h2>
        <p className="help mb-3">Nombre, apodo, teléfonos, correos, cumpleaños, ubicación y círculos guardados. El archivo .vcf contiene los datos de contacto; las notas y el historial permanecen en People.</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2"><input type="checkbox" checked={people.length > 0 && selectedIds.length === people.length} onChange={(event) => setSelected(event.target.checked ? people.map((person) => person.id) : [])} />Seleccionar visibles</label>
          <span className="help" role="status">{selectedIds.length} seleccionadas</span>
          <button type="button" className="btn btn-primary" disabled={busy || !selectedIds.length} onClick={() => run(() => api.people.downloadVcard(selectedIds), "Archivo vCard descargado.")}>Descargar .vcf</button>
          <button type="button" className="btn" onClick={() => { setSelecting(false); setSelected([]); }}>Cancelar</button>
        </div>
      </div>}
      {proposed.some((id) => waiting[id]) && (
        <div className="mb-4"><Section title="Personas propuestas">
          <ul className="divide-y">
            {proposed.filter((id) => waiting[id]).map((id) => (
              <li key={id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                <a href={`#/personas/${id}`} style={{ color: "var(--accent)" }}>{proposedName(id)}</a>
                <span className="chip chip-warn">{changesLabel(waiting[id])}</span>
              </li>
            ))}
          </ul>
        </Section></div>
      )}
      <Section aside={listStatus === "ready" && <span className="help">{people.length} {people.length === 1 ? "persona" : "personas"}</span>}>
        {listStatus === "loading" ? <p className="help" role="status">Buscando personas…</p> : listStatus === "error" ? (
          <Empty text="No se pudo cargar la lista de personas." action={<button type="button" className="btn btn-sm" onClick={load}>Reintentar</button>} />
        ) : people.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {people.map((p) => (
              <div key={p.id}>
                {selecting && <label className="flex items-center gap-2 help mb-2"><input type="checkbox" aria-label={`Seleccionar ${p.name}`} checked={selectedIds.includes(p.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, p.id] : current.filter((id) => id !== p.id))} />Seleccionar</label>}
                <PersonCard person={p} waiting={waiting[p.id]} />
                {p.archived && <button type="button" className="btn btn-sm mt-2" disabled={busy} onClick={() => restore(p.id)}>Recuperar a {p.name}</button>}
              </div>
            ))}
          </div>
        ) : (
          <Empty
            text={q || circle ? "Ninguna persona coincide con la búsqueda." : archived === "true" ? "No hay personas archivadas." : "Añade tu primera persona para empezar tu agenda."}
            action={!creating && !q && !circle && archived !== "true" && <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>Nueva persona</button>}
          />
        )}
      </Section>
    </Page>
  );
}
