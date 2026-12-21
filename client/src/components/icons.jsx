import React from "react";

const PATHS = {
  personas: "M5.8 7.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8M1.6 13.4c0-2.3 1.9-4 4.2-4s4.2 1.7 4.2 4M10.6 7.2a2 2 0 1 0-.7-3.9M11.8 9.6c1.6.4 2.7 1.8 2.7 3.8",
  agenda: "M2.5 3.8h11v9.7h-11zM2.5 6.8h11M5.3 2.2v2.6M10.7 2.2v2.6",
  compromisos: "M2.6 8.4 5.8 11.6 13.4 4",
  contextos: "M2.5 4.2h11M2.5 8h7M2.5 11.8h9",
  historial: "M8 2.4a5.6 5.6 0 1 1-5.3 3.8M2.4 2.8v3.4h3.4M8 5.2V8l2 1.4",
  ajustes: "M2.5 4.8h5.2M11.3 4.8h2.2M9.5 3.1v3.4M2.5 11.2h2.2M8.3 11.2h5.2M6.5 9.5v3.4",
  archivo: "M2.4 3.4h11.2v2.8H2.4zM3.4 6.2v6.6h9.2V6.2M6.4 8.8h3.2",
  buscar: "M7 11.4A4.4 4.4 0 1 0 7 2.6a4.4 4.4 0 0 0 0 8.8M10.2 10.2l3.2 3.2",
  mas: "M8 3v10M3 8h10",
  cerrar: "M4 4l8 8M12 4l-8 8",
  puntos: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  tema: "M8 2.4a5.6 5.6 0 1 0 0 11.2zM8 2.4a5.6 5.6 0 0 1 0 11.2",
  atras: "M9.8 3.4 5.2 8l4.6 4.6",
  adelante: "M6.2 3.4 10.8 8l-4.6 4.6",
  foto: "M2.4 4.6h2.7l1-1.6h3.8l1 1.6h2.7v8.2H2.4zM8 10.9a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6",
  whatsapp: "M3 13l.8-2.6A5.4 5.4 0 1 1 6 12.4zM6 6.2c0 2 1.8 3.8 3.8 3.8",
  email: "M2.4 4h11.2v8H2.4zM2.6 4.4 8 8.8l5.4-4.4",
  call: "M4.4 2.6 6.6 5 5.4 6.6c.6 1.5 2.5 3.4 4 4L11 9.4l2.4 2.2-1.6 1.8C7.6 13.4 2.6 8.4 2.6 4.2z",
  meet: "M8 7.2A2.3 2.3 0 1 0 8 2.6a2.3 2.3 0 0 0 0 4.6M3.6 13.4c0-2.6 1.9-4.4 4.4-4.4s4.4 1.8 4.4 4.4",
  message: "M2.5 3.4h11v7.4H7.2L4.4 13v-2.2H2.5z",
  other: "M8 12.4a4.4 4.4 0 1 0 0-8.8 4.4 4.4 0 0 0 0 8.8",
  regalo: "M2.6 6.2h10.8v2H2.6zM3.6 8.2v5h8.8v-5M8 6.2v7M8 6.2C6.4 6.2 4.8 5.4 5 4c.2-1.6 2.6-1.2 3 2.2.4-3.4 2.8-3.8 3-2.2.2 1.4-1.4 2.2-3 2.2",
  enviar: "M2.4 8 13.6 2.8 10.4 13.2 7.6 9zM7.6 9l6-6.2",
  document: "M4 2.4h5l3 3v8.2H4zM9 2.4v3h3", image: "M2.4 3.4h11.2v9.2H2.4zM2.6 11 6 7.6l2.4 2.4 1.8-1.6 3.2 2.8", audio: "M3 6.6v2.8M5.5 4.4v7.2M8 2.8v10.4M10.5 5v6M13 6.8v2.4",
  mesh: "M8 2.2 13.2 5v6L8 13.8 2.8 11V5zM2.8 5 8 7.8 13.2 5M8 7.8v6", table: "M2.4 3.2h11.2v9.6H2.4zM2.4 6.4h11.2M6.2 3.2v9.6", page: "M2.4 3.2h11.2v9.6H2.4zM2.4 5.8h11.2",
  video: "M2.4 3.6h11.2v8.8H2.4zM6.8 6v4l3.2-2z", deck: "M2.4 3h11.2v7.4H2.4zM8 10.4v3M5.4 13.4h5.2", place: "M8 13.6C5 10.4 3.8 8.6 3.8 6.6a4.2 4.2 0 1 1 8.4 0c0 2-1.2 3.8-4.2 7M8 8a1.4 1.4 0 1 0 0-2.8A1.4 1.4 0 0 0 8 8",
  link: "M6.6 9.4l2.8-2.8M7.4 4.8l1.4-1.4a2.7 2.7 0 0 1 3.8 3.8l-1.4 1.4M8.6 11.2l-1.4 1.4a2.7 2.7 0 0 1-3.8-3.8l1.4-1.4",
  cosa: "M3 3h10v10H3z",
};
const KIN = { deadline: "agenda", task: "compromisos", contact: "personas", expense: "table", item: "cosa", product: "regalo", quote: "message", text: "document", code: "document", design: "deck", print: "mesh", voice: "audio" };

export function Ic({ n, ...props }) {
  return <svg className="ic" viewBox="0 0 16 16" aria-hidden="true" {...props}><path d={PATHS[n] || PATHS[KIN[n]] || PATHS.cosa} strokeWidth={n === "puntos" ? 2.2 : undefined} /></svg>;
}
