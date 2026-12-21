import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { L } from "../lang.js";
import { Ic } from "./icons.jsx";

/** A screen of one column: its name and tools on top, what it holds under them. */
export function Page({ title, actions, children, familyRef, familyTitle, wide = false }) {
  return (
    <div className="pagina">
      <header className="h-herr" data-ref={familyRef} data-hoard-title={familyTitle}>
        <h1 className="corta">{title}</h1>
        <span className="crece" />
        {actions}
      </header>
      <div className="h-rueda">{wide ? children : <div className="hoja-a">{children}</div>}</div>
    </div>
  );
}

export function ItemLoadError({ missing, retry, back = "#/personas", backLabel = "Volver a Personas" }) {
  return (
    <div className="h-vacio" role="status">
      <b>{missing ? "Este elemento ya no está" : "No se pudo cargar el elemento"}</b>
      <span className="fila">
        {!missing && <button type="button" className="h-btn" onClick={retry}>Reintentar</button>}
        <a href={back} className="h-btn">{backLabel}</a>
      </span>
    </div>
  );
}

export function Section({ title, aside, children, className = "", ...rest }) {
  return (
    <section className={`sec ${className}`} {...rest}>
      {(title || aside) && <header>{title && <h2>{title}</h2>}<span className="crece" />{aside}</header>}
      {children}
    </section>
  );
}

export const Empty = ({ text, action }) => <div className="vac"><p>{text}</p>{action && <div className="mt-2">{action}</div>}</div>;

export function Field({ label, help, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className="etq">{label}</span>
      {children}
      {help && <span className="t3 f0 mt-1 block">{help}</span>}
    </label>
  );
}

/** What just happened, five seconds; with `undo`, the way back. */
export function Toast({ message, onClose }) {
  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(onClose, message.undo ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [message, onClose]);
  if (!message) return null;
  return (
    <div className="toasts">
      <div className="h-toast h-suelto" role={message.kind === "error" ? "alert" : "status"}>
        <span>{message.text}</span>
        {message.undo && <button type="button" className="h-btn h-btn-0 h-btn-s" onClick={() => { message.undo(); onClose(); }}>{L("Deshacer", "Undo")}</button>}
        <button type="button" className="h-btn h-btn-0 h-btn-s h-btn-i" onClick={onClose} aria-label={L("Cerrar aviso", "Dismiss")}><Ic n="cerrar" /></button>
      </div>
    </div>
  );
}

/** A dialog over the page: focus stays inside, Esc and the veil close it, and the focus goes back where it was. */
export function Dialogo({ title, onClose, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => { if (d.open) d.close(); }; }, []);
  return (
    <dialog ref={ref} className="h-dialogo h-suelto" aria-label={title} style={wide ? { width: "min(620px, calc(100vw - 24px))" } : undefined}
      onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) { const b = ref.current.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) onClose(); } }}>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

export function ConfirmDialog({ open, title, text, confirmLabel = "Borrar", onConfirm, onCancel }) {
  if (!open) return null;
  return (
    <Dialogo title={title} onClose={onCancel}>
      <p className="t2">{text}</p>
      <div className="h-pie">
        <button type="button" className="h-btn" onClick={onCancel} autoFocus>{L("Cancelar", "Cancel")}</button>
        <button type="button" className="h-btn h-btn-x h-lleno" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Dialogo>
  );
}

/** «…» with what does not need to be in sight. items: [{ label, icon?, onSelect, danger?, key? } | null (a line)] */
export function Menu({ items, label = L("Más acciones", "More actions"), children, className = "h-btn h-btn-0 h-btn-i" }) {
  const [at, setAt] = useState(null);
  const button = useRef(null), menu = useRef(null);
  useLayoutEffect(() => {
    if (!at || !menu.current) return;
    const box = menu.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(at.right - box.width, window.innerWidth - box.width - 8));
    const top = at.bottom + 4 + box.height > window.innerHeight - 8 ? Math.max(8, at.top - box.height - 4) : at.bottom + 4;
    Object.assign(menu.current.style, { left: `${left}px`, top: `${top}px`, visibility: "visible" });
    menu.current.querySelector("button,a")?.focus();
  }, [at]);
  const close = () => { setAt(null); button.current?.focus(); };
  const move = (e) => {
    const all = [...menu.current.querySelectorAll('[role="menuitem"]')], i = all.indexOf(document.activeElement);
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus(); }
    else if (e.key === "Tab") { e.preventDefault(); close(); }
  };
  return (
    <>
      <button ref={button} type="button" className={className} aria-haspopup="menu" aria-expanded={!!at} aria-label={children ? undefined : label} title={children ? undefined : label}
        onClick={(e) => { e.stopPropagation(); setAt(at ? null : e.currentTarget.getBoundingClientRect()); }}>{children || <Ic n="puntos" />}</button>
      {at && <>
        <div className="menu-v" onMouseDown={close} />
        <div ref={menu} className="h-menu h-suelto" role="menu" style={{ visibility: "hidden" }} onKeyDown={move}>
          {items.map((item, i) => !item ? <hr key={i} /> : (
            <button key={item.label} type="button" role="menuitem" className="h-fila" disabled={item.disabled} onClick={() => { close(); item.onSelect(); }}>
              {item.icon && <Ic n={item.icon} />}<span className={`h-crece ${item.danger ? "mal" : ""}`}>{item.label}</span>{item.key && <small>{item.key}</small>}
            </button>
          ))}
        </div>
      </>}
    </>
  );
}

/** Small hook: run an async action and surface errors to the toast. */
export function useAction(notify) {
  const [busy, setBusy] = useState(false);
  const run = async (fn, okText) => {
    setBusy(true);
    try {
      const out = await fn();
      if (okText) notify({ kind: "ok", text: okText });
      return out;
    } catch (error) {
      notify({ kind: "error", text: error.message });
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return [run, busy];
}

/** A person's face: their photo, or their initials on a plain square. */
export function Cara({ person, size = 24 }) {
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span className="cara" style={{ width: size, height: size, fontSize: size > 40 ? "var(--hoard-f4)" : "var(--hoard-f0)" }} aria-hidden="true">
      {person.photo ? <img src={`/api/people/${person.id}/photo?v=${encodeURIComponent(person.photo)}`} alt="" loading="lazy" /> : initials}
    </span>
  );
}
