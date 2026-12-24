import React, { useCallback, useEffect, useRef, useState } from "react";
import { changedFields, rebaseForm } from "../copilot-context.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Page, Section, Field, useAction, ConfirmDialog, ItemLoadError } from "../components/ui.jsx";
import { PersonCommitments } from "../components/Commitments.jsx";
import { FactsSection, AliasesSection, InteractionsSection, RemindersSection, GiftsSection } from "../components/PersonSections.jsx";
import { DatesSection, PreparePanel } from "../components/CrmExtras.jsx";
import { daysAgoLabel, birthdayLabel } from "../format.js";
import { FamilyRelated, familyLanguage } from "../family-related.js";
import { FamilyLinksOf } from "../family-links.js";
import { SharedThings } from "../components/SharedThings.jsx";
import { ProposalsPanel, useProposals, personUri } from "../components/Proposals.jsx";
import { squarePhoto, photoUrl } from "../photo.js";

function HeaderForm({ person, onSave, onCancel, busy }) {
  const fromPerson = (p) => ({
    name: p.name,
    nickname: p.nickname,
    circles: p.circles.join(", "),
    birthday: p.birthday || "",
    location: p.location,
    how_met: p.how_met,
    contact_every_days: p.contact_every_days ?? "",
  });
  const [form, setForm] = useState(() => fromPerson(person));
  const [base, setBase] = useState(() => fromPerson(person));   // only the fields the user changes are saved
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // The record reloaded under the form (the assistant changed it): untouched fields follow it, typed ones stay.
  const personKey = JSON.stringify(fromPerson(person));
  useEffect(() => {
    const next = fromPerson(person);
    if (JSON.stringify(next) === JSON.stringify(base)) return;
    setForm((f) => rebaseForm(base, next, f));
    setBase(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personKey]);
  const changed = changedFields(base, form);
  useCopilotContext(() => ({ editors: [{ kind: "person-form", object_id: person.id, dirty: Object.keys(changed).length > 0, fields: form, changed }] }));
  const submit = (e) => {
    e.preventDefault();
    const payload = {
      name: form.name,
      nickname: form.nickname,
      circles: form.circles.split(",").map((c) => c.trim()).filter(Boolean),
      birthday: form.birthday.trim() || null,
      location: form.location,
      how_met: form.how_met,
      contact_every_days: form.contact_every_days === "" ? null : Number(form.contact_every_days),
    };
    onSave(Object.fromEntries(Object.entries(payload).filter(([k]) => k in changed)));
  };
  return (
    <form onSubmit={submit} className="panel grid gap-3 sm:grid-cols-2">
      <Field label="Nombre"><input className="field" value={form.name} onChange={set("name")} required maxLength={120} /></Field>
      <Field label="Apodo"><input className="field" value={form.nickname} onChange={set("nickname")} maxLength={80} /></Field>
      <Field label="Círculos" help="Separados por comas"><input className="field" value={form.circles} onChange={set("circles")} placeholder="familia, amigos, trabajo" /></Field>
      <Field label="Cumpleaños" help="AAAA-MM-DD, o --MM-DD si no sabes el año"><input className="field" value={form.birthday} onChange={set("birthday")} placeholder="1990-03-14 o --03-14" /></Field>
      <Field label="Ubicación"><input className="field" value={form.location} onChange={set("location")} maxLength={120} /></Field>
      <Field label="Cómo os conocisteis"><input className="field" value={form.how_met} onChange={set("how_met")} maxLength={2000} /></Field>
      <Field label="Hablar cada (días)" help="Vacío = sin recordatorio de contacto"><input className="field" inputMode="numeric" value={form.contact_every_days} onChange={set("contact_every_days")} placeholder="30" /></Field>
      <div className="flex items-end gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>Guardar datos</button>
        <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

function MergePanel({ person, onDone, notify }) {
  const [q, setQ] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: [{ kind: "person-merge", object_id: person.id, dirty: q.trim() !== "", fields: { search: q } }] }));
  const search = async (value) => {
    setQ(value);
    if (!value.trim()) return setCandidates([]);
    try {
      const results = await api.people.list({ q: value });
      setCandidates(results.filter((p) => p.id !== person.id));
    } catch { /* ignore transient search errors */ }
  };
  const merge = async (other) => {
    const out = await run(() => api.people.merge(person.id, other.id), `Fusionada con ${other.name}.`);
    if (out) onDone();
  };
  return (
    <div className="panel mt-3">
      <p className="help mb-2">Busca a la persona duplicada. Sus datos, alias, contactos y recordatorios pasarán aquí; ella se borrará.</p>
      <input className="field" value={q} onChange={(e) => search(e.target.value)} placeholder="Buscar persona duplicada…" autoFocus />
      {candidates.length > 0 && (
        <ul className="mt-2 divide-y" style={{ borderColor: "var(--line)" }}>
          {candidates.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
              <span>{c.name} {c.nickname && <span className="help">«{c.nickname}»</span>}</span>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => merge(c)}>Fusionar en esta persona</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConversationBrief({ brief }) {
  if (!brief) return null;
  const hasContent = brief.person.summary || brief.facts.length || brief.recent_interactions.length || brief.open_reminders.length;
  return (
    <Section title="Antes de hablar">
      {!hasContent ? <p className="help">Añade algún dato o contacto para preparar la próxima conversación.</p> : (
        <div className="grid gap-4 md:grid-cols-3 text-[13px]">
          <div>
            <h3 className="font-semibold mb-2">Lo que sabes</h3>
            {brief.person.summary && <p className="mb-2">{brief.person.summary}</p>}
            {brief.facts.length ? <ul className="space-y-1">{brief.facts.map((f) => (
              <li key={f.id}><span className="help">{f.key}:</span> {f.value}</li>
            ))}</ul> : <p className="help">Sin datos añadidos.</p>}
            {brief.conflicting_facts.map((group) => <p key={group.key} className="help mt-2">Hay varios datos para «{group.key}»; comprueba cuál sigue vigente.</p>)}
          </div>
          <div>
            <h3 className="font-semibold mb-2">Últimos contactos</h3>
            {brief.recent_interactions.length ? <ul className="space-y-2">{brief.recent_interactions.map((item) => (
              <li key={item.id}><time className="help" dateTime={item.at}>{new Date(item.at).toLocaleDateString("es-ES")}</time>{item.summary && <> · {item.summary}</>}</li>
            ))}</ul> : <p className="help">Aún no hay contactos registrados.</p>}
            {brief.interaction_count > brief.recent_interactions.length && <p className="help mt-2">{brief.interaction_count - brief.recent_interactions.length} contactos anteriores en la línea de tiempo.</p>}
          </div>
          <div>
            <h3 className="font-semibold mb-2">Pendiente</h3>
            {brief.open_reminders.length ? <ul className="space-y-2">{brief.open_reminders.map((item) => (
              <li key={item.id}><time className="help" dateTime={item.due}>{new Date(`${item.due}T12:00:00`).toLocaleDateString("es-ES")}</time> <span className="help">({item.days_until_due < 0 ? `hace ${-item.days_until_due} días` : item.days_until_due === 0 ? "hoy" : `en ${item.days_until_due} días`})</span> · {item.text}</li>
            ))}</ul> : <p className="help">Sin recordatorios pendientes.</p>}
          </div>
        </div>
      )}
    </Section>
  );
}

export default function Persona({ id, mark, proposal }) {
  const { notify } = useApp();
  const proposals = useProposals(personUri(id));
  const photoInput = useRef(null);
  const [person, setPerson] = useState(null);
  const [brief, setBrief] = useState(null);
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState(null);
  const [summaryDraft, setSummaryDraft] = useState(null);
  const [notesDraft, setNotesDraft] = useState(null);
  const [relatedCount, setRelatedCount] = useState(0);
  const [run, busy] = useAction(notify);

  const load = useCallback(async () => {
    setError(null);
    const record = api.people.get(id).then(setPerson, setError);
    const conversation = api.people.brief(id).then(setBrief, () => setBrief(null));
    await Promise.all([record, conversation]);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useCopilotRefresh(() => { load(); });
  useCopilotContext(() => ({ editors: [
    ...(person && summaryDraft !== null ? [{ kind: "person-summary", object_id: person.id, dirty: summaryDraft !== person.summary, fields: { summary: summaryDraft } }] : []),
    ...(person && notesDraft !== null ? [{ kind: "person-notes", object_id: person.id, dirty: notesDraft !== person.notes, fields: { notes: notesDraft } }] : []),
  ] }));

  // a person somebody proposes to add has no card yet: what would be written is what there is to see
  if (error?.status === 404 && proposals === null) return <p className="help p-8">Cargando…</p>;
  if (error?.status === 404 && proposals.length) {
    return (
      <Page title={proposals[0].title || "Persona nueva"} description="Persona nueva, por decidir" actions={<a href="#/personas" className="btn">Volver a Personas</a>}>
        <ProposalsPanel uri={personUri(id)} found={proposals} onApplied={load} />
      </Page>
    );
  }
  if (error) return <ItemLoadError missing={error.status === 404} retry={load} />;
  if (!person) return <p className="help p-8">Cargando…</p>;

  const saveHeader = async (patch) => {
    const out = await run(() => api.people.update(id, patch), "Datos guardados.");
    if (out) { setEditing(false); load(); }
  };
  const saveSummary = async () => {
    if (summaryDraft === null || summaryDraft === person.summary) return setSummaryDraft(null);
    const sent = summaryDraft;
    const out = await run(() => api.people.update(id, { summary: sent }), "Resumen guardado.");
    if (!out) return;
    setSummaryDraft((current) => current === sent ? null : current);
    load();
  };
  const saveNotes = async () => {
    if (notesDraft === null || notesDraft === person.notes) return setNotesDraft(null);
    const sent = notesDraft;
    const out = await run(() => api.people.update(id, { notes: sent }), "Notas guardadas.");
    if (!out) return;
    setNotesDraft((current) => current === sent ? null : current);
    load();
  };
  const toggleArchive = async () => {
    const out = await run(() => api.people.update(id, { archived: !person.archived }), person.archived ? "Recuperada." : "Archivada.");
    if (out) load();
  };
  const confirmDelete = async () => {
    setConfirmingDelete(false);
    if (await run(() => api.people.remove(id), "Persona borrada.")) window.location.hash = "#/personas";
  };
  const choosePhoto = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file && await run(async () => api.people.setPhoto(id, await squarePhoto(file)), "Foto guardada.")) load();
  };
  const removePhoto = async () => { if (await run(() => api.people.clearPhoto(id), "Foto quitada.")) load(); };
  // the person's living card (ideas, plans, pending things): created the first time it is opened
  const openContext = async () => {
    const card = await run(() => api.contexts.ofPerson(id));
    if (card) window.location.hash = `#/contextos/${card.context.id}`;
  };

  return (
    <Page
      familyRef={`person-${id}`} familyTitle={person.name}
      title={
        <span>
          <a href="#/personas" className="btn-link mr-2 text-[13px]" style={{ color: "var(--supporting-ink)" }}>← Personas</a>
          <br className="sm:hidden" />
          {person.photo && <img src={photoUrl(person)} alt={`Foto de ${person.name}`} width="56" height="56" className="mr-3 inline-block h-14 w-14 rounded-full object-cover align-middle" data-testid="person-photo" />}
          {person.name}
        </span>
      }
      titleAside={!editing && !person.archived && relatedCount > 0 && (
        <button type="button" className="btn btn-sm" aria-controls="family-related" onClick={() => {
          const related = document.getElementById("family-related");
          related.scrollIntoView({ block: "start" });
          related.querySelector("hoard-related")?.shadowRoot?.querySelector("button")?.focus({ preventScroll: true });
        }}>{familyLanguage() === "en" ? "Related" : "Relacionado"} ({relatedCount})</button>
      )}
      description={person.nickname ? `«${person.nickname}»` : undefined}
      actions={
        !editing && (
          <>
            <button type="button" className="btn btn-primary" aria-expanded={preparing} onClick={() => setPreparing(true)} title="Resumen de lo último, compromisos abiertos y temas pendientes, escrito con el modelo de la familia">Prepárame</button>
            <button type="button" className="btn" onClick={() => { setRelatedCount(0); setEditing(true); }}>Editar datos</button>
            <button type="button" className="btn" disabled={busy} title="Ideas de regalo, planes con fecha, pendientes, gustos y lugares de esta persona" onClick={openContext}>Contexto</button>
            <button type="button" className="btn" disabled={busy} title="Nombre, apodo, teléfonos, correos, cumpleaños, ubicación y círculos guardados" onClick={() => run(() => api.people.downloadVcard([id]), "Contacto descargado en vCard.")}>Descargar .vcf</button>
            <button type="button" className="btn" disabled={busy} onClick={() => photoInput.current.click()}>{person.photo ? "Cambiar foto" : "Poner foto"}</button>
            {person.photo && <button type="button" className="btn" disabled={busy} onClick={removePhoto}>Quitar foto</button>}
            <input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={choosePhoto} aria-label="Foto" />
            <button type="button" className="btn" onClick={() => setMerging((v) => !v)} aria-expanded={merging}>Fusionar</button>
            <button type="button" className="btn" onClick={toggleArchive}>{person.archived ? "Recuperar" : "Archivar"}</button>
            <button type="button" className="btn btn-danger" onClick={() => setConfirmingDelete(true)}>Borrar</button>
          </>
        )
      }
    >
      {editing ? (
        <div className="mb-4"><HeaderForm person={person} onSave={saveHeader} onCancel={() => setEditing(false)} busy={busy} /></div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px]">
          {person.circles.map((c) => <span key={c} className="chip chip-circle">{c}</span>)}
          {person.birthday && <span className="chip" data-ref={`birthday-${person.id}`} data-hoard-title={`Cumpleaños de ${person.name}`}>🎂 {birthdayLabel(person.birthday)}</span>}
          {person.location && <span className="help">{person.location}</span>}
          {person.archived && <span className="chip chip-warn">Archivada</span>}
          <span className="help">{person.days_since_contact === null || person.days_since_contact === undefined ? "Sin contacto registrado" : `Último contacto ${daysAgoLabel(person.days_since_contact)}`}</span>
        </div>
      )}
      {merging && <MergePanel person={person} onDone={() => { setMerging(false); load(); }} notify={notify} />}

      {preparing && <div className="mb-4"><PreparePanel person={person} notify={notify} onClose={() => setPreparing(false)} /></div>}

      <ProposalsPanel uri={personUri(id)} found={proposals} focus={!!proposal} onApplied={load} />

      <div className="mb-4"><ConversationBrief brief={brief} /></div>

      <div className="mb-4"><Section title="Compromisos"><PersonCommitments targetId={mark?.startsWith("commitment-") ? mark.slice("commitment-".length) : null} person={person} reload={load} notify={notify} /></Section></div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Resumen">
          <textarea
            className="field"
            style={{ minHeight: 100 }}
            value={summaryDraft ?? person.summary}
            onChange={(e) => setSummaryDraft(e.target.value)}
            onBlur={saveSummary}
            placeholder="Un párrafo: quién es esta persona."
          />
          <FamilyLinksOf text={person.summary} label="Enlaces del resumen" off={!!person.archived} />
        </Section>
        <Section title="Notas">
          <textarea
            className="field"
            style={{ minHeight: 100 }}
            value={notesDraft ?? person.notes}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={saveNotes}
            placeholder="Notas libres en markdown."
          />
          <FamilyLinksOf text={person.notes} label="Enlaces de las notas" off={!!person.archived} />
        </Section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Datos"><FactsSection person={person} reload={load} notify={notify} /></Section>
        <Section title="Alias"><AliasesSection person={person} reload={load} notify={notify} /></Section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Fechas señaladas"><DatesSection person={person} reload={load} notify={notify} /></Section>
        <Section title="Ideas de regalo"><GiftsSection person={person} notify={notify} /></Section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Línea de tiempo"><InteractionsSection person={person} reload={load} notify={notify} /></Section>
        <Section title="Recordatorios"><RemindersSection person={person} reload={load} notify={notify} /></Section>
      </div>

      <div className="mt-4"><SharedThings person={person} notify={notify} /></div>

      {!editing && <FamilyRelated person={person} onCount={setRelatedCount} />}

      <ConfirmDialog
        open={confirmingDelete}
        title="Borrar persona"
        text={`Se borrará a "${person.name}" junto con sus alias, datos, contactos y recordatorios; sus compromisos se conservan con su nombre. Esta acción no se puede deshacer.`}
        onConfirm={confirmDelete}
        onCancel={() => setConfirmingDelete(false)}
      />
    </Page>
  );
}
