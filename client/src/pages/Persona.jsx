// One person: what is pending between you and what you have talked about, with everything you know of them beside it.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Cara, ConfirmDialog, Dialogo, ItemLoadError, Menu, Section, useAction } from "../components/ui.jsx";
import { Ic } from "../components/icons.jsx";
import { L, english } from "../lang.js";
import { ProposedPerson } from "../components/Proposals.jsx";
import { Pendiente } from "../components/Commitments.jsx";
import { Datos, Contacto, Historia, Recordatorios, Regalos } from "../components/PersonSections.jsx";
import { Fechas, PreparePanel } from "../components/CrmExtras.jsx";
import { Entregar, Vuestro } from "../components/Vuestro.jsx";
import { birthdayLabel, daysAgoLabel, daysUntilBirthday } from "../format.js";
import { FamilyRelated } from "../family-related.js";
import { FamilyLinksOf } from "../family-links.js";
import { pickPhoto } from "../photo.js";

/** Served by this app: the marks and buttons of what an agent proposes. */
const PROPOSALS = "/api/family/proposals.js";

/** One field of the person, edited where it is read: it saves when you leave it, and Esc puts back what it said. */
function Campo({ person, field, label, value, onSave, multiline = false, format, parse, className = "h-campo suave", ...props }) {
  const shown = String(value ?? "");
  const [draft, setDraft] = useState(null);
  const skip = useRef(false);
  const dirty = draft !== null && draft !== shown;
  useCopilotContext(() => (dirty ? { editors: [{ kind: field === "summary" ? "person-summary" : field === "notes" ? "person-notes" : "person-form", object_id: person.id, dirty: true, fields: { [field]: draft }, changed: { [field]: draft } }] } : null));
  const save = async () => {
    if (skip.current) { skip.current = false; return setDraft(null); }
    if (!dirty) return setDraft(null);
    const sent = draft;
    if (await onSave({ [field]: parse ? parse(sent) : sent })) setDraft((now) => (now === sent ? null : now));
  };
  const Tag = multiline ? "textarea" : "input";
  return <Tag className={className} aria-label={label} data-proposal-path={field} value={draft ?? (format ? format(value) : shown)} onFocus={() => setDraft(shown)} onChange={(e) => setDraft(e.target.value)} onBlur={save}
    onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); skip.current = true; e.currentTarget.blur(); } else if (e.key === "Enter" && !e.shiftKey && field !== "notes") { e.preventDefault(); e.currentTarget.blur(); } }} {...props} />;
}

function Fusionar({ person, onDone, onClose, notify }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [run, busy] = useAction(notify);
  useCopilotContext(() => ({ editors: [{ kind: "person-merge", object_id: person.id, dirty: q.trim() !== "", fields: { search: q } }] }));
  useEffect(() => {
    if (!q.trim()) { setFound([]); return undefined; }
    const t = setTimeout(() => api.people.list({ q, archived: "all" }).then((all) => setFound(all.filter((p) => p.id !== person.id).slice(0, 8)), () => {}), 140);
    return () => clearTimeout(t);
  }, [q, person.id]);
  return (
    <Dialogo title={L(`Fusionar con ${person.name}`, `Merge into ${person.name}`)} onClose={onClose}>
      <p className="t2 mb-2">{L("Todo lo de la persona repetida pasa a esta y la repetida se borra.", "Everything of the duplicate moves here and the duplicate is deleted.")}</p>
      <input className="h-campo" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L("Buscar a la persona repetida", "Search the duplicate")} aria-label={L("Buscar a la persona repetida", "Search the duplicate")} autoFocus />
      <ul className="mt-2">
        {found.map((other) => <li key={other.id} className="fila py-1"><Cara person={other} /><span className="crece corta">{other.name}</span>
          <button type="button" className="h-btn h-btn-s" disabled={busy} onClick={async () => { if (await run(() => api.people.merge(person.id, other.id), L(`Fusionada con ${other.name}`, `Merged with ${other.name}`))) onDone(); }}>{L("Fusionar", "Merge")}</button></li>)}
      </ul>
    </Dialogo>
  );
}

/** Delivering a commitment chosen from the palette. */
function Entregado({ id, ...props }) {
  const [commitment, setCommitment] = useState(null);
  useEffect(() => { api.commitments.get(id).then(setCommitment, props.onClose); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return commitment && <Entregar commitment={commitment} {...props} />;
}

export default function Persona({ id, mark, onBack, onChange }) {
  const { notify } = useApp();
  const [person, setPerson] = useState(null);
  const [error, setError] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [delivering, setDelivering] = useState(null);
  const [related, setRelated] = useState(0);
  const [run, busy] = useAction(notify);
  const root = useRef(null);

  const load = useCallback(async () => {
    setError(null);
    await api.people.get(id).then(setPerson, setError);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useCopilotRefresh(() => { load(); });
  const reload = useCallback(() => { load(); onChange?.(); }, [load, onChange]);
  // changes an agent proposes show on each field, with their keep and discard beside it
  const loaded = !!person;
  useEffect(() => {
    if (!loaded) return undefined;
    let live = true, handle = null;
    import(/* @vite-ignore */ PROPOSALS).then(() => { if (live && root.current) handle = window.hoardProposals?.watch(root.current, { uri: `hoard://people/person/${id}`, lang: english() ? "en" : "es" }); }, () => {});
    const applied = () => { load(); onChange?.(); };
    document.addEventListener("hoard-proposal-applied", applied);
    return () => { live = false; (handle?.disconnect || handle?.stop || (typeof handle === "function" ? handle : null))?.call(handle); document.removeEventListener("hoard-proposal-applied", applied); };
  }, [id, loaded, load, onChange]);

  useEffect(() => {
    const on = { "people:prepare": (e) => { if (e.detail === id) setPreparing(true); }, "people:changed": () => { load(); }, "people:deliver": (e) => setDelivering(e.detail) };
    for (const [name, fn] of Object.entries(on)) window.addEventListener(name, fn);
    return () => { for (const [name, fn] of Object.entries(on)) window.removeEventListener(name, fn); };
  }, [id, load]);

  if (error?.status === 404) return <ProposedPerson id={id} onMade={reload}><ItemLoadError missing retry={load} /></ProposedPerson>;
  if (error) return <ItemLoadError retry={load} />;
  if (!person) return <div className="h-vacio" role="status">{L("Cargando", "Loading")}</div>;

  const save = async (patch) => {
    const out = await run(() => api.people.update(id, patch));
    if (out) reload();
    return !!out;
  };
  const archive = async () => { if (await run(() => api.people.update(id, { archived: !person.archived }))) { notify({ kind: "ok", text: person.archived ? L("Recuperada", "Restored") : L("Archivada", "Archived"), undo: () => api.people.update(id, { archived: person.archived }).then(reload) }); reload(); } };
  const remove = async () => { setDeleting(false); if (await run(() => api.people.remove(id), L("Persona borrada", "Person deleted"))) { onChange?.(); onBack(); } };
  const openContext = async () => { const card = await run(() => api.contexts.ofPerson(id)); if (card) window.location.hash = `#/contextos/${card.context.id}`; };
  const photo = async () => { const data = await pickPhoto().catch((e) => notify({ kind: "error", text: e.message })); if (data && await run(() => api.people.setPhoto(id, data), L("Foto guardada", "Photo saved"))) reload(); };
  const mail = person.aliases.find((a) => a.kind === "email"), phone = person.aliases.find((a) => a.kind === "phone");
  const soon = daysUntilBirthday(person.birthday);
  const target = (kind) => (mark?.startsWith(`${kind}-`) ? mark.slice(kind.length + 1) : null);

  return (
    <div className="pagina" ref={root}>
      <header className="h-herr">
        <button type="button" className="h-btn h-btn-0 h-btn-i solo-m" onClick={onBack} aria-label={L("Volver a la lista", "Back to the list")}><Ic n="atras" /></button>
        <span className="crece corta t3 no-m">{person.archived ? L("Archivada", "Archived") : person.days_since_contact === null ? L("Sin contacto registrado", "No contact yet") : L(`Último contacto ${daysAgoLabel(person.days_since_contact)}`, `Last contact ${person.days_since_contact} days ago`)}</span>
        <span className="crece solo-m" />
        {related > 0 && !person.archived && <button type="button" className="h-btn h-btn-0 no-m" onClick={() => { const box = document.getElementById("family-related"); box?.scrollIntoView({ block: "start" }); box?.querySelector("hoard-related")?.shadowRoot?.querySelector("button")?.focus({ preventScroll: true }); }}>{L("Relacionado", "Related")} {related}</button>}
        {mail && <a className="h-btn h-btn-0 h-btn-i" href={`mailto:${mail.value}`} title={mail.value} aria-label={L("Escribir un correo", "Write an e-mail")}><Ic n="email" /></a>}
        {phone && <a className="h-btn h-btn-0 h-btn-i" href={`tel:${phone.value.replace(/\s/g, "")}`} title={phone.value} aria-label={L("Llamar", "Call")}><Ic n="call" /></a>}
        <button type="button" className="h-btn" onClick={() => setPreparing(true)}>{L("Prepárame", "Prepare me")}</button>
        <Menu items={[
          { label: person.photo ? L("Cambiar la foto", "Change the photo") : L("Poner una foto", "Add a photo"), icon: "foto", onSelect: photo },
          ...(person.photo ? [{ label: L("Quitar la foto", "Remove the photo"), onSelect: async () => { if (await run(() => api.people.clearPhoto(id))) reload(); } }] : []),
          { label: L("Abrir su contexto", "Open their context"), icon: "contextos", onSelect: openContext },
          { label: L("Descargar .vcf", "Download .vcf"), onSelect: () => run(() => api.people.downloadVcard([id]), L("Contacto descargado", "Contact downloaded")) },
          { label: L("Fusionar con otra ficha", "Merge with another"), onSelect: () => setMerging(true) },
          null,
          { label: person.archived ? L("Recuperar", "Restore") : L("Archivar", "Archive"), icon: "archivo", disabled: busy, onSelect: archive },
          { label: L("Borrar", "Delete"), danger: true, onSelect: () => setDeleting(true) },
        ]} />
      </header>
      <div className="h-rueda">
        <div className="persona-cab" data-ref={`person-${id}`} data-hoard-title={person.name}>
          <button type="button" className="retrato" onClick={photo} title={person.photo ? L("Cambiar la foto", "Change the photo") : L("Poner una foto", "Add a photo")} aria-label={person.photo ? L("Cambiar la foto", "Change the photo") : L("Poner una foto", "Add a photo")}><Cara person={person} size={76} /></button>
          <div className="crece">
            <Campo person={person} field="name" label={L("Nombre", "Name")} value={person.name} onSave={(p) => (p.name.trim() ? save(p) : Promise.resolve(true))} className="nombre" maxLength={120} />
            <Campo person={person} field="summary" label={L("Quién es", "Who they are")} value={person.summary} onSave={save} multiline className="resumen" maxLength={4000} placeholder={L("Quién es, en dos líneas", "Who they are, in two lines")} rows={1} />
          </div>
        </div>
        <hoard-proposal uri={`hoard://people/person/${id}`} lang={english() ? "en" : "es"} brief="" />
        <div className="persona-dos">
          <div className="hilo">
            <Pendiente person={person} reload={reload} notify={notify} targetId={target("commitment")} />
            <Historia person={person} reload={reload} notify={notify} />
            <Vuestro person={person} notify={notify} />
          </div>
          <aside className="sabes" aria-label={L("Lo que sabes", "What you know")}>
            <Section>
              <div className="h-dato"><span>{L("Apodo", "Nickname")}</span><Campo person={person} field="nickname" label={L("Apodo", "Nickname")} value={person.nickname} onSave={save} maxLength={80} /></div>
              <div className="h-dato"><span>{L("Círculos", "Circles")}</span><Campo person={person} field="circles" label={L("Círculos", "Circles")} value={person.circles.join(", ")} onSave={save} parse={(v) => v.split(",").map((c) => c.trim()).filter(Boolean)} placeholder={L("familia, amigos", "family, friends")} /></div>
              <div className="h-dato"><span>{L("Vive en", "Lives in")}</span><Campo person={person} field="location" label={L("Vive en", "Lives in")} value={person.location} onSave={save} maxLength={120} /></div>
              <div className="h-dato" data-ref={`birthday-${person.id}`} data-hoard-title={L(`Cumpleaños de ${person.name}`, `Birthday of ${person.name}`)}><span>{L("Cumpleaños", "Birthday")}</span>
                <span className="fila"><Campo person={person} field="birthday" label={L("Cumpleaños", "Birthday")} value={person.birthday} onSave={save} parse={(v) => v.trim() || null} format={birthdayLabel} className="h-campo suave justo solo-foco" placeholder={L("1990-03-14 o --03-14", "1990-03-14 or --03-14")} title={L("AAAA-MM-DD, o --MM-DD sin el año", "YYYY-MM-DD, or --MM-DD without the year")} />
                  {soon !== null && soon <= 30 && <small className="aqui corta">{soon === 0 ? L("hoy", "today") : L(`en ${soon} días`, `in ${soon} days`)}</small>}</span></div>
              <div className="h-dato"><span>{L("Hablar cada", "Talk every")}</span><Campo person={person} field="contact_every_days" label={L("Hablar cada, en días", "Talk every, in days")} value={person.contact_every_days ?? ""} onSave={save} parse={(v) => (parseInt(v, 10) > 0 ? parseInt(v, 10) : null)} format={(v) => (v ? L(`${v} días`, `${v} days`) : "")} inputMode="numeric" placeholder={L("sin aviso", "no reminder")} /></div>
              <div className="h-dato"><span>{L("Os conocisteis", "You met")}</span><Campo person={person} field="how_met" label={L("Cómo os conocisteis", "How you met")} value={person.how_met} onSave={save} multiline rows={1} className="h-campo suave linea" maxLength={2000} /></div>
            </Section>
            <Contacto person={person} reload={reload} notify={notify} />
            <Datos person={person} reload={reload} notify={notify} />
            <Fechas person={person} reload={reload} notify={notify} />
            <Recordatorios person={person} reload={reload} notify={notify} />
            <Regalos person={person} notify={notify} />
            <Section title={L("Notas", "Notes")}>
              <Campo person={person} field="notes" label={L("Notas", "Notes")} value={person.notes} onSave={save} multiline rows={4} maxLength={20000} className="h-campo suave notas" placeholder={L("Escribe lo que quieras recordar", "Write anything worth remembering")} />
              <FamilyLinksOf text={`${person.summary}\n${person.notes}`} label={L("Enlaces", "Links")} off={!!person.archived} />
            </Section>
          </aside>
        </div>
        <div className="persona-rel"><FamilyRelated person={person} onCount={setRelated} /></div>
      </div>
      {preparing && <PreparePanel person={person} notify={notify} onClose={() => setPreparing(false)} />}
      {delivering && <Entregado id={delivering} email={mail?.value} notify={notify} onClose={() => setDelivering(null)} onDone={() => { setDelivering(null); reload(); }} />}
      {merging && <Fusionar person={person} notify={notify} onClose={() => setMerging(false)} onDone={() => { setMerging(false); reload(); }} />}
      <ConfirmDialog open={deleting} title={L(`¿Borrar a ${person.name}?`, `Delete ${person.name}?`)} confirmLabel={L("Borrar", "Delete")} onConfirm={remove} onCancel={() => setDeleting(false)}
        text={L("Se borran sus datos, conversaciones y recordatorios. Sus compromisos se conservan con su nombre. No se puede deshacer.", "Their facts, conversations and reminders go. Commitments stay with the name. It cannot be undone.")} />
    </div>
  );
}
