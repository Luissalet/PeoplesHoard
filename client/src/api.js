// Thin fetch wrapper. Every error surfaces as an Error with the server message.
async function request(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) {
    throw Object.assign(new Error(data?.error || `Error ${response.status}`), { status: response.status });
  }
  return data;
}

const qs = (params) => {
  const clean = Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return clean.length ? `?${new URLSearchParams(clean)}` : "";
};

export const api = {
  state: () => request("GET", "/api/state"),
  proposals: (filter) => request("GET", `/api/family/proposals${qs(filter)}`),
  locate: (kind, id) => request("GET", `/api/locate/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`),
  people: {
    duplicates: (filter) => request("GET", `/api/people/duplicates${qs(filter)}`),
    list: (filter) => request("GET", `/api/people${qs(filter)}`),
    get: (id) => request("GET", `/api/people/${encodeURIComponent(id)}`),
    brief: (id) => request("GET", `/api/people/${encodeURIComponent(id)}/brief`),
    create: (data) => request("POST", "/api/people", data),
    update: (id, data) => request("PATCH", `/api/people/${id}`, data),
    remove: (id) => request("DELETE", `/api/people/${id}`),
    merge: (keep_id, drop_id) => request("POST", "/api/people/merge", { keep_id, drop_id }),
    prepare: (id) => request("POST", `/api/people/${id}/prepare`, {}),
    importVcard: (text, apply) => request("POST", "/api/people/import-vcard", { text, apply }),
    things: (id) => request("GET", `/api/people/${id}/things`),
    keepThing: (id, data) => request("POST", `/api/people/${id}/things`, data),
    setPhoto: (id, data) => request("PUT", `/api/people/${id}/photo`, { data }),
    clearPhoto: (id) => request("DELETE", `/api/people/${id}/photo`),
    downloadVcard: async (person_ids) => {
      const response = await fetch("/api/people/vcard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ person_ids }) });
      if (!response.ok) { const error = await response.json(); throw new Error(error.error || "No se pudieron exportar los contactos."); }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = person_ids.length === 1 ? "contacto.vcf" : "contactos.vcf";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
  },
  aliases: {
    add: (personId, data) => request("POST", `/api/people/${personId}/aliases`, data),
    update: (id, data) => request("PATCH", `/api/aliases/${id}`, data),
    remove: (id) => request("DELETE", `/api/aliases/${id}`),
  },
  facts: {
    add: (personId, data) => request("POST", `/api/people/${personId}/facts`, data),
    update: (id, data) => request("PATCH", `/api/facts/${id}`, data),
    remove: (id) => request("DELETE", `/api/facts/${id}`),
  },
  interactions: {
    search: (filter) => request("GET", `/api/interactions${qs(filter)}`),
    export: async (filter) => {
      const response = await fetch("/api/interactions/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(filter) });
      if (!response.ok) {
        let message = "No se pudo preparar el historial.";
        try { message = (await response.json()).error || message; } catch { /* keep the recovery message */ }
        throw new Error(message);
      }
      return { blob: await response.blob(), filename: `historial-contactos.${filter.format}` };
    },
    add: (personId, data) => request("POST", `/api/people/${personId}/interactions`, data),
    update: (id, data) => request("PATCH", `/api/interactions/${id}`, data),
    remove: (id) => request("DELETE", `/api/interactions/${id}`),
  },
  dates: {
    add: (personId, data) => request("POST", `/api/people/${personId}/dates`, data),
    update: (id, data) => request("PATCH", `/api/dates/${id}`, data),
    remove: (id) => request("DELETE", `/api/dates/${id}`),
  },
  nudges: {
    get: () => request("GET", "/api/nudges"),
    send: () => request("POST", "/api/nudges/send", {}),
  },
  reminders: {
    get: (id) => request("GET", `/api/reminders/${encodeURIComponent(id)}`),
    add: (personId, data) => request("POST", `/api/people/${personId}/reminders`, data),
    addGeneral: (data) => request("POST", "/api/reminders", data),
    update: (id, data) => request("PATCH", `/api/reminders/${id}`, data),
    remove: (id) => request("DELETE", `/api/reminders/${id}`),
  },
  commitments: {
    list: (filter) => request("GET", `/api/commitments${qs(filter)}`),
    get: (id) => request("GET", `/api/commitments/${encodeURIComponent(id)}`),
    add: (data) => request("POST", "/api/commitments", data),
    update: (id, data) => request("PATCH", `/api/commitments/${id}`, data),
    remove: (id) => request("DELETE", `/api/commitments/${id}`),
    deliver: (id, body) => request("POST", `/api/commitments/${id}/deliver`, body),
    settle: (id, body) => request("POST", `/api/commitments/${id}/settle`, body),
    digest: (days) => request("GET", `/api/commitments/digest${qs({ days })}`),
    review: () => request("GET", "/api/commitments/review"),
    resolve: (id, body) => request("POST", `/api/commitments/review/${id}`, body),
    ingest: (session_id, regenerate, replace) => request("POST", "/api/commitments/ingest", { session_id, regenerate, replace }),
    extract: (text, person_hint) => request("POST", "/api/commitments/extract", { text, person_hint }),
    sync: () => request("GET", "/api/commitments/sync"),
    syncNow: () => request("POST", "/api/commitments/sync"),
  },
  gifts: {
    list: (filter) => request("GET", `/api/gifts${qs(filter)}`),
    add: (personId, data) => request("POST", `/api/people/${personId}/gifts`, data),
    update: (id, data) => request("PATCH", `/api/gifts/${id}`, data),
    remove: (id) => request("DELETE", `/api/gifts/${id}`),
    watch: (id) => request("POST", `/api/gifts/${id}/watch`, {}),
  },
  contexts: {
    list: (filter) => request("GET", `/api/contexts${qs(filter)}`),
    get: (id, include) => request("GET", `/api/contexts/${encodeURIComponent(id)}${qs({ include })}`),
    ofPerson: (personId) => request("GET", `/api/people/${personId}/context`),
    create: (data) => request("POST", "/api/contexts", data),
    update: (id, data) => request("PATCH", `/api/contexts/${id}`, data),
    remove: (id) => request("DELETE", `/api/contexts/${id}`),
    capture: (data) => request("POST", "/api/contexts/capture", data),
    reply: (id, since) => request("POST", `/api/contexts/${id}/reply`, { since }),
    addItem: (id, data) => request("POST", `/api/contexts/${id}/items`, data),
    updateItem: (id, data) => request("PATCH", `/api/context-items/${id}`, data),
    removeItem: (id) => request("DELETE", `/api/context-items/${id}`),
    upcoming: (days) => request("GET", `/api/contexts/upcoming${qs({ days })}`),
  },
  things: {
    search: (q) => request("GET", `/api/things/search${qs({ q })}`),
    note: (id, note) => request("PATCH", `/api/person-things/${id}`, { note }),
    forget: (id) => request("DELETE", `/api/person-things/${id}`),
  },
  settings: {
    get: () => request("GET", "/api/settings"),
    save: (data) => request("POST", "/api/settings", data),
  },
  mailSync: {
    status: () => request("GET", "/api/mail-sync"),
    run: () => request("POST", "/api/mail-sync", {}),
  },
  resolve: (name) => request("GET", `/api/resolve${qs({ name })}`),
  upcoming: (days) => request("GET", `/api/upcoming${qs({ days })}`),
  circles: () => request("GET", "/api/circles"),
  importBackup: (data) => request("POST", "/api/import", data),
};
