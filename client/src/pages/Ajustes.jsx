import React, { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { Page, Section, useAction } from "../components/ui.jsx";
import { L, locale } from "../lang.js";
import { useCopilotContext, useCopilotRefresh } from "../copilot-hooks.js";

const MAIL_STATUS = {
  never: "Aún no ha leído el correo", ok: "Correo leído", off: "Apagado", mail_unavailable: "El Hub no tiene ninguna cuenta de correo", no_addresses: "Nadie tiene un correo en su ficha",
  register_failed: "El Hub no ha aceptado la lista de direcciones", read_failed: "No se ha podido leer el correo del Hub", busy: "Ya está leyendo", error: "Error al leer el correo",
};

function Interruptor({ on, onChange, disabled, label, detail }) {
  return <label className="ajuste"><input type="checkbox" className="h-int" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span>{label}{detail && <span className="block t3 f1">{detail}</span>}</span></label>;
}

function Hub({ notify }) {
  const [settings, setSettings] = useState(null);
  const [sync, setSync] = useState(null);
  const [days, setDays] = useState("21");
  const [cooling, setCooling] = useState("90");
  const [run, busy] = useAction(notify);
  const load = async () => {
    try { const [s, m] = await Promise.all([api.settings.get(), api.mailSync.status()]); setSettings(s); setSync(m); setDays(String(s.gift_days_before)); setCooling(String(s.cooling_days)); } catch (e) { notify({ kind: "error", text: e.message }); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useCopilotRefresh(() => { load(); });
  useCopilotContext(() => ({ editors: settings ? [{ kind: "settings-form", object_id: null, dirty: days !== String(settings.gift_days_before) || cooling !== String(settings.cooling_days), fields: { gift_days_before: days, cooling_days: cooling } }] : [] }));
  const save = async (patch) => { if (await run(() => api.settings.save(patch), L("Guardado", "Saved"))) load(); };
  const read = async () => { const out = await run(() => api.mailSync.run()); if (out) { const r = out.result; notify({ kind: r.status === "ok" ? "ok" : "error", text: r.status === "ok" ? `${r.read} mensajes leídos, ${r.logged} apuntados` : MAIL_STATUS[r.status] || r.status }); load(); } };
  if (!settings) return null;
  const number = (value, set, key) => <input className="h-campo" style={{ width: 72 }} inputMode="numeric" value={value} onChange={(e) => set(e.target.value)} onBlur={() => { const n = parseInt(value, 10); if (n >= 0 && n !== settings[key]) save({ [key]: n }); else set(String(settings[key])); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
  return (
    <>
      <Section title={L("Último contacto", "Last contact")}>
        <Interruptor on={settings.mail_sync} disabled={busy} onChange={(v) => save({ mail_sync: v })} label={L("Apuntar cuándo te escriben por correo", "Note when they e-mail you")} detail={L("Guarda la fecha y el asunto, nunca el texto", "Keeps the date and the subject, never the text")} />
        {sync && settings.mail_sync && <p className="t3 f1 ajuste-sub">{MAIL_STATUS[sync.last_status] || sync.last_status}{sync.last_run_at ? `, ${new Date(sync.last_run_at).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })}` : ""}. {sync.addresses} {sync.addresses === 1 ? "dirección" : "direcciones"} <button type="button" className="enl" onClick={read} disabled={busy}>{L("Leer ahora", "Read now")}</button></p>}
        <Interruptor on={settings.whatsapp_last_contact} disabled={busy} onChange={(v) => save({ whatsapp_last_contact: v })} label={L("Apuntar cuándo habláis por WhatsApp", "Note when you talk on WhatsApp")} detail={L("De los chats que tengas encendidos en Faustus; una línea por día, sin el texto", "From the chats turned on in Faustus; one line a day, without the text")} />
      </Section>
      <Section title={L("Avisos", "Notices")}>
        <Interruptor on={settings.nudges} disabled={busy} onChange={(v) => save({ nudges: v })} label={L("Mandar al resumen del día lo que vence, los cumpleaños y con quién toca hablar", "Send what is due, birthdays and whom to talk to, to the daily digest")} />
        <label className="ajuste"><span className="crece">{L("Ideas de regalo, días antes del cumpleaños", "Gift ideas, days before the birthday")}</span>{number(days, setDays, "gift_days_before")}</label>
        <label className="ajuste"><span className="crece">{L("Avisar tras tantos días sin hablar", "Remind after this many days without talking")}<span className="block t3 f1">{L("Para quien no tiene su propio plazo. 0 lo apaga", "For those without their own. 0 turns it off")}</span></span>{number(cooling, setCooling, "cooling_days")}</label>
      </Section>
    </>
  );
}

export default function Ajustes() {
  const { dataDir, version, refresh, notify } = useApp();
  const [run, busy] = useAction(notify);
  const file = useRef(null);
  const exportBackup = () => run(async () => {
    const response = await fetch("/api/export");
    if (!response.ok) throw new Error((await response.json()).error || "No se ha podido exportar.");
    const url = URL.createObjectURL(await response.blob());
    Object.assign(document.createElement("a"), { href: url, download: `people-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, L("Copia descargada", "Copy downloaded"));
  const importBackup = async (chosen) => {
    const out = await run(async () => { let data; try { data = JSON.parse(await chosen.text()); } catch { throw new Error("Ese archivo no es una copia de People."); } return api.importBackup(data); });
    if (file.current) file.current.value = "";
    if (out) { notify({ kind: "ok", text: `${out.people} personas, ${out.interactions} conversaciones, ${out.commitments ?? 0} compromisos y ${out.reminders} recordatorios importados` }); refresh(); }
  };
  return (
    <Page title={L("Ajustes", "Settings")}>
      <div className="ajustes">
        <Hub notify={notify} />
        <Section title={L("Copia", "Backup")}>
          <div className="fila"><button type="button" className="h-btn" onClick={exportBackup} disabled={busy}>{L("Exportar todo", "Export everything")}</button><button type="button" className="h-btn" onClick={() => file.current?.click()} disabled={busy}>{L("Importar una copia", "Import a copy")}</button></div>
          <p className="t3 f1 mt-2">{L("Importar crea personas nuevas; no cambia las que ya están", "Importing creates new people; it does not change those already here")}</p>
          <input ref={file} type="file" accept="application/json" hidden onChange={(e) => e.target.files[0] && importBackup(e.target.files[0])} />
        </Section>
        <Section title={L("Instalación", "Installation")}>
          <div className="h-dato"><span>{L("Versión", "Version")}</span><span>{version}</span></div>
          <div className="h-dato"><span>{L("Datos", "Data")}</span><span className="wrap-anywhere">{dataDir}</span></div>
          <div className="h-dato"><span>MCP</span><span>npm run mcp</span></div>
        </Section>
      </div>
    </Page>
  );
}
