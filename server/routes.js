// REST routes for the UI. Every body is zod-validated in the domain modules;
// errors bubble to the shared error handler in app.js as { error }.
import { z } from "zod";
import * as people from "./people.js";
import * as aliases from "./aliases.js";
import * as facts from "./facts.js";
import * as interactions from "./interactions.js";
import * as reminders from "./reminders.js";
import { upcomingReport } from "./upcoming.js";
import { calendarFeed } from "./calendar.js";
import { personBrief } from "./brief.js";
import { db, dataDir } from "./db.js";
import { manifest, serviceWorker } from "./manifest.js";
import * as commitments from "./commitments.js";
import { syncStatus, sweep } from "./commitments-poller.js";
import * as family from "./hoard-link.js";
import * as gifts from "./gifts.js";
import { peopleFromMinutes } from "./meetings.js";
import { commitmentsFromMessages } from "./whatsapp.js";
import { runMailSync, mailSyncStatus, setMailSyncEnabled, mailSyncEnabled } from "./mailsync.js";
import { getPublicUrl } from "./agenda.js";
import { findDuplicatePeople } from "./duplicates.js";
import { exportPeopleVcard, importPeopleVcard } from "./vcard.js";
import * as personDates from "./person-dates.js";
import { nudgesReport, nudgeSweep, nudgesEnabled, setNudgesEnabled, coolingDays, setCoolingDays } from "./nudges.js";
import { prepareToMeet } from "./prepare.js";
import { whatsappLastContact, setWhatsappLastContact } from "./whatsapp.js";
import * as contexts from "./contexts.js";
import * as knowledge from "./mopple-shadow.js";
import * as photos from "./photos.js";
import { daysSince, today } from "./dates.js";
import * as shared from "./shared-things.js";

// Express 4 does not catch a rejected promise: hand it to the error handler.
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const notFound = (res) => res.status(404).json({ error: "No existe." });
// What an item of the family memory (hoard://people/<kind>/<id>) belongs to: the person or the context whose page shows it.
const LOCATE = {
  commitment: ["commitments", "person_id"], gift: ["gift_ideas", "person_id"], alias: ["aliases", "person_id"],
  fact: ["facts", "person_id"], "context-item": ["context_items", "context_id"],
  interaction: ["interactions", "person_id"], reminder: ["reminders", "person_id"],
  "person-date": ["person_dates", "person_id"],
};
const exportSchema = z.object({
  people: z.array(z.record(z.string(), z.any())),
  aliases: z.array(z.record(z.string(), z.any())),
  facts: z.array(z.record(z.string(), z.any())),
  interactions: z.array(z.record(z.string(), z.any())),
  reminders: z.array(z.record(z.string(), z.any())),
  commitments: z.array(z.record(z.string(), z.any())).optional(),
  gift_ideas: z.array(z.record(z.string(), z.any())).optional(),
  person_dates: z.array(z.record(z.string(), z.any())).optional(),
  photos: z.record(z.string(), z.string()).optional(),
  person_things: z.array(z.record(z.string(), z.any())).optional(),
  commitment_deliveries: z.array(z.record(z.string(), z.any())).optional(),
  contexts: z.object({
    contexts: z.array(z.record(z.string(), z.any())).optional(),
    items: z.array(z.record(z.string(), z.any())).optional(),
    members: z.array(z.record(z.string(), z.any())).optional(),
  }).optional(),
});

export function installRoutes(app, { version, dataDirConfigured }) {
  app.post("/api/interactions/export", (req, res) => {
    const file = interactions.exportInteractions(req.body);
    res.setHeader("Content-Type", file.media_type);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.send(file.text);
  });
  app.get("/api/health", (req, res) => {
    res.json({ service: "peoples-hoard", version, dataDirConfigured, hoard_link: family.healthBlock(), knowledge: knowledge.summary() });
  });

  app.get("/api/state", (req, res) => {
    res.json({
      version,
      dataDir: dataDir(),
      people: db().prepare("SELECT COUNT(*) AS n FROM people WHERE archived = 0").get().n,
      circles: people.circleCounts(),
      commitments: commitments.counts(),
    });
  });

  // ---------- People ----------
  const sendVcard = (res, input) => {
    const result = exportPeopleVcard(input);
    res.set("Content-Type", result.media_type).set("Content-Disposition", `attachment; filename="${result.filename}"`).send(result.text);
  };
  app.post("/api/people/vcard", (req, res) => sendVcard(res, req.body));
  // a .vcf from a phone or another address book: { text, apply } (apply false = only say what would happen)
  app.post("/api/people/import-vcard", (req, res) => res.json(importPeopleVcard(req.body || {})));
  app.get("/api/people/:id/vcard", (req, res) => sendVcard(res, { person_ids: [req.params.id] }));
  app.get("/api/people", asyncRoute(async (req, res) => {
    const q = req.query.q || "";
    const centralIds = await knowledge.centralPeople(q);
    // what is open with each one, so the list can say it without asking person by person
    const open = new Map(db().prepare(`SELECT person_id, SUM(direction = 'i_owe') AS i_owe, SUM(direction = 'owed_to_me') AS owed_to_me,
      SUM(due IS NOT NULL AND due < ?) AS overdue FROM commitments WHERE status = 'open' AND person_id IS NOT NULL GROUP BY person_id`).all(today())
      .map(({ person_id, ...counts }) => [person_id, counts]));
    res.json(people.listPeople({ q, circle: req.query.circle || "", archived: req.query.archived || "false", centralIds })
      .map((p) => ({ ...p, days_since_contact: daysSince(p.last_contact_at), open: open.get(p.id) || { i_owe: 0, owed_to_me: 0, overdue: 0 } })));
  }));
  // before /api/people/:id, which would take "duplicates" for an id
  app.get("/api/people/duplicates", (req, res) => {
    const minScore = Number(req.query.min_score);
    res.json(findDuplicatePeople({ minScore: Number.isFinite(minScore) && minScore > 0 ? minScore : 0.7, limit: Number(req.query.limit) || 20, includeArchived: req.query.archived === "true" }));
  });
  app.get("/api/people/:id", (req, res) => {
    const out = people.getPersonFull(req.params.id);
    return out ? res.json(out) : notFound(res);
  });
  app.get("/api/people/:id/brief", (req, res) => {
    const out = personBrief(req.params.id);
    return out ? res.json(out) : notFound(res);
  });
  // «Prepárame para ver a X»: the family model writes a short catch-up; the outline comes back even without a model
  app.post("/api/people/:id/prepare", asyncRoute(async (req, res) => {
    const out = await prepareToMeet(req.params.id);
    return out ? res.json(out) : notFound(res);
  }));
  app.post("/api/people", (req, res) => res.status(201).json(people.createPerson(req.body || {})));
  // ---------- What you have between you: things of other apps beside a person, and commitments fulfilled with them ----------
  app.get("/api/people/:id/things", asyncRoute(async (req, res) => {
    const out = await shared.thingsWith(req.params.id);
    if (!out) return notFound(res);
    return res.json(out);
  }));
  app.post("/api/people/:id/things", asyncRoute(async (req, res) => res.status(201).json(await shared.keepThing(req.params.id, req.body || {}))));
  app.patch("/api/person-things/:id", (req, res) => {
    const out = shared.noteThing(req.params.id, String((req.body || {}).note ?? ""));
    if (!out) return notFound(res);
    return res.json(out);
  });
  app.delete("/api/person-things/:id", (req, res) => res.json({ ok: shared.forgetThing(req.params.id) }));
  app.get("/api/things/search", asyncRoute(async (req, res) => res.json(await shared.searchThings(String(req.query.q || "").slice(0, 200)))));
  app.get("/api/commitments/:id/deliveries", (req, res) => res.json({ deliveries: shared.deliveriesOf(req.params.id) }));
  app.post("/api/commitments/:id/deliver", asyncRoute(async (req, res) => res.json(await shared.deliverCommitment({ ...(req.body || {}), id: req.params.id }))));
  app.post("/api/commitments/:id/settle", asyncRoute(async (req, res) => {
    const out = await shared.settleWith(req.params.id, req.body || {});
    if (!out) return notFound(res);
    return res.json(out);
  }));
  app.get("/api/people/:id/photo", (req, res) => {
    const photo = photos.photoFile(req.params.id);
    if (!photo) return res.status(404).json({ error: "Sin foto.", code: "not_found" });
    if (photo.type === "image/svg") res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");   // a drawing is only looked at
    res.set("Cache-Control", "private, max-age=31536000").type(photos.mimeOf(photo.type)).sendFile(photo.path, { dotfiles: "allow", cacheControl: false });
  });
  app.put("/api/people/:id/photo", (req, res) => {
    photos.setPhotoFromData(req.params.id, (req.body || {}).data);
    res.json(people.getPerson(req.params.id));
  });
  app.delete("/api/people/:id/photo", (req, res) => res.json({ ok: photos.clearPhoto(req.params.id) }));
  app.patch("/api/people/:id", (req, res) => {
    const out = people.updatePerson(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/people/:id", (req, res) => res.json({ ok: people.deletePerson(req.params.id) }));
  app.post("/api/people/merge", (req, res) => {
    const { keep_id, drop_id } = req.body || {};
    if (!keep_id || !drop_id) return res.status(400).json({ error: "Indica keep_id y drop_id." });
    res.json(people.mergePeople(keep_id, drop_id));
  });

  // ---------- Aliases ----------
  app.post("/api/people/:id/aliases", (req, res) => res.status(201).json(aliases.addAlias(req.params.id, req.body || {})));
  app.patch("/api/aliases/:id", (req, res) => {
    const out = aliases.updateAlias(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/aliases/:id", (req, res) => res.json({ ok: aliases.deleteAlias(req.params.id) }));

  // ---------- Facts ----------
  app.post("/api/people/:id/facts", (req, res) => res.status(201).json(facts.addFact(req.params.id, req.body || {})));
  app.patch("/api/facts/:id", (req, res) => {
    const out = facts.updateFact(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/facts/:id", (req, res) => res.json({ ok: facts.deleteFact(req.params.id) }));

  // ---------- Interactions ----------
  app.get("/api/interactions", (req, res) => {
    const query = { ...req.query };
    for (const field of ["limit", "offset"]) if (query[field] !== undefined) query[field] = Number(query[field]);
    if (query.include_archived === "true") query.include_archived = true;
    else if (query.include_archived === "false") query.include_archived = false;
    res.json(interactions.searchInteractions(query));
  });
  app.post("/api/people/:id/interactions", (req, res) =>
    res.status(201).json(interactions.createInteraction(req.params.id, { ...req.body, source: "manual" })));
  app.patch("/api/interactions/:id", (req, res) => {
    const out = interactions.updateInteraction(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/interactions/:id", (req, res) => res.json({ ok: interactions.deleteInteraction(req.params.id) }));

  // ---------- Special dates ----------
  app.get("/api/dates/upcoming", (req, res) => res.json({ dates: personDates.upcomingPersonDates({ days: req.query.days ? Number(req.query.days) : 30 }) }));
  app.post("/api/people/:id/dates", (req, res) => {
    const out = personDates.addPersonDate(req.params.id, req.body || {});
    res.status(out.created ? 201 : 200).json(out);
  });
  app.patch("/api/dates/:id", (req, res) => {
    const out = personDates.updatePersonDate(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/dates/:id", (req, res) => res.json({ ok: personDates.deletePersonDate(req.params.id) }));

  // ---------- Nudges (what goes to the daily digest) ----------
  app.get("/api/nudges", (req, res) => res.json(nudgesReport()));
  app.post("/api/nudges/send", asyncRoute(async (req, res) => res.json({ result: await nudgeSweep({ force: true }), report: nudgesReport() })));

  // ---------- Reminders ----------
  app.post("/api/people/:id/reminders", (req, res) =>
    res.status(201).json(reminders.createReminder({ ...req.body, person_id: req.params.id })));
  app.post("/api/reminders", (req, res) => res.status(201).json(reminders.createReminder(req.body || {})));
  app.get("/api/reminders/:id", (req, res) => {
    const out = reminders.getReminder(req.params.id);
    return out ? res.json(out) : notFound(res);
  });
  app.patch("/api/reminders/:id", (req, res) => {
    const out = reminders.updateReminder(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/reminders/:id", (req, res) => res.json({ ok: reminders.deleteReminder(req.params.id) }));

  // ---------- Commitments ----------
  // Fixed paths first: they must not be read as an id.
  app.get("/api/commitments", (req, res) => {
    const q = req.query;
    const list = commitments.listCommitments({
      person: q.person || undefined, direction: q.direction || undefined, status: q.status || "open",
      overdue: q.overdue === "1" || q.overdue === "true", due_before: q.due_before || undefined, q: q.q || undefined,
    });
    if (typeof q.include === "string" && !list.some((item) => item.id === q.include)) {
      const item = commitments.getCommitment(q.include);
      if (item && (!q.person || item.person_id === q.person)) list.push(item);
    }
    res.json({ commitments: list, pending_review: commitments.pendingReviewCount() });
  });
  app.get("/api/commitments/digest", (req, res) => res.json(commitments.commitmentsDigest({ days: req.query.days ? Number(req.query.days) : 7 })));
  app.get("/api/commitments/review", (req, res) => {
    res.json({ review: commitments.listReview({ status: req.query.status || "pending" }), pending: commitments.pendingReviewCount() });
  });
  app.post("/api/commitments/review/:id", (req, res) => {
    const out = commitments.resolveReview(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.get("/api/commitments/sync", (req, res) => res.json(syncStatus()));
  app.post("/api/commitments/sync", asyncRoute(async (req, res) => res.json({ result: await sweep(), sync: syncStatus() })));
  app.post("/api/commitments/ingest", asyncRoute(async (req, res) => {
    const body = req.body || {};
    const out = await commitments.ingestFromFunes(body.session_id, { regenerate: !!body.regenerate, replace: !!body.replace });
    res.json({ ...out, pending_review: commitments.pendingReviewCount() });
  }));
  // The firm commitments Talos found in a meeting (proposals, questions, decisions and requirements are rejected with the reason).
  app.post("/api/commitments/import-talos", (req, res) => {
    res.json({ ...commitments.importFromTalos(req.body || {}), pending_review: commitments.pendingReviewCount() });
  });
  app.post("/api/commitments/extract", asyncRoute(async (req, res) => {
    const body = req.body || {};
    res.json(await commitments.extractFromText({ text: body.text, person_hint: body.person_hint || "" }));
  }));
  // A batch of chat messages (WhatsApp) the caller already read: the promises in them are recorded (see whatsapp.js).
  app.post("/api/commitments/from-messages", asyncRoute(async (req, res) => {
    res.json({ ...(await commitmentsFromMessages(req.body || {})), pending_review: commitments.pendingReviewCount() });
  }));
  app.post("/api/commitments", (req, res) => {
    const out = commitments.addCommitmentByRef({ source_kind: "manual", ...(req.body || {}) });
    res.status(out.created ? 201 : 200).json(out);
  });
  app.get("/api/locate/:kind/:id", (req, res) => {
    if (req.params.kind === "birthday") {
      const person = people.getPerson(req.params.id);
      if (!person?.birthday) return notFound(res);
      return res.json({ kind: "birthday", id: person.id, person_id: person.id });
    }
    if (!Object.hasOwn(LOCATE, req.params.kind)) return notFound(res);
    const spec = LOCATE[req.params.kind];
    const row = db().prepare(`SELECT id, ${spec[1]} AS owner FROM ${spec[0]} WHERE id = ?`).get(req.params.id);
    if (!row) return notFound(res);
    return res.json({ kind: req.params.kind, id: row.id, [spec[1]]: row.owner ?? null });
  });
  app.get("/api/commitments/:id", (req, res) => {
    const out = commitments.getCommitment(req.params.id);
    return out ? res.json(out) : notFound(res);
  });
  app.patch("/api/commitments/:id", (req, res) => {
    const out = commitments.updateCommitmentByRef(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/commitments/:id", (req, res) => res.json({ ok: commitments.deleteCommitment(req.params.id) }));

  // ---------- Gift ideas ----------
  app.get("/api/gifts", (req, res) => {
    res.json({ gifts: gifts.listGifts({ person_id: req.query.person || undefined, status: req.query.status || "idea" }), days_before: gifts.giftDaysBefore() });
  });
  app.post("/api/people/:id/gifts", (req, res) => {
    const out = gifts.addGift(req.params.id, req.body || {});
    res.status(out.created ? 201 : 200).json(out);
  });
  app.patch("/api/gifts/:id", (req, res) => {
    const out = gifts.updateGift(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/gifts/:id", (req, res) => res.json({ ok: gifts.deleteGift(req.params.id) }));
  app.post("/api/gifts/:id/watch", asyncRoute(async (req, res) => {
    const out = await gifts.watchGift(req.params.id);
    return out ? res.json(out) : notFound(res);
  }));

  // ---------- Contexts (one living card per person or group) ----------
  app.get("/api/contexts", (req, res) => {
    res.json({ contexts: contexts.listContexts({ q: req.query.q || "", kind: req.query.kind || "", limit: Number(req.query.limit) || 200 }) });
  });
  app.post("/api/contexts", (req, res) => {
    const out = contexts.createContext(req.body || {});
    res.status(out.created ? 201 : 200).json(out);
  });
  // quick capture: only the text is required; person or context says where it goes
  app.post("/api/contexts/capture", (req, res) => {
    const out = contexts.capture(req.body || {});
    res.status(out.created ? 201 : 200).json(out);
  });
  app.get("/api/contexts/upcoming", (req, res) => {
    res.json({ items: contexts.upcomingContextItems({ days: req.query.days ? Number(req.query.days) : 60 }) });
  });
  app.get("/api/contexts/:id", (req, res) => {
    const include = typeof req.query.include === "string" ? req.query.include : null;
    const out = contexts.contextCard(req.params.id, { baseUrl: getPublicUrl(), include });
    return out ? res.json(out) : notFound(res);
  });
  app.patch("/api/contexts/:id", (req, res) => {
    const out = contexts.updateContext(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/contexts/:id", (req, res) => res.json({ ok: contexts.deleteContext(req.params.id) }));
  app.post("/api/contexts/:id/reply", (req, res) => {
    const out = contexts.setAwaitingReply(req.params.id, (req.body || {}).since || null);
    return out ? res.json(out) : notFound(res);
  });
  app.post("/api/contexts/:id/items", (req, res) => {
    const out = contexts.addItem(req.params.id, req.body || {});
    res.status(out.created ? 201 : 200).json(out);
  });
  app.patch("/api/context-items/:id", (req, res) => {
    const out = contexts.updateItem(req.params.id, req.body || {});
    return out ? res.json(out) : notFound(res);
  });
  app.delete("/api/context-items/:id", (req, res) => res.json({ ok: contexts.deleteItem(req.params.id) }));
  // the context of a person, created the first time it is asked for
  app.get("/api/people/:id/context", (req, res) => {
    const person = people.getPerson(req.params.id);
    if (!person) return notFound(res);
    const context = contexts.ensurePersonContext(person.id);
    res.json(contexts.contextCard(context.id, { baseUrl: getPublicUrl() }));
  });

  // ---------- Meetings and mail (from the hub) ----------
  app.post("/api/meetings/from-minutes", asyncRoute(async (req, res) => {
    const body = req.body || {};
    res.json(await peopleFromMinutes(body.minutes_id, { generate: !!body.generate }));
  }));
  app.get("/api/mail-sync", (req, res) => res.json(mailSyncStatus()));
  app.post("/api/mail-sync", asyncRoute(async (req, res) => res.json({ result: await runMailSync({ force: !!(req.body || {}).force }), sync: mailSyncStatus() })));
  const settings = () => ({
    gift_days_before: gifts.giftDaysBefore(), mail_sync: mailSyncEnabled(), nudges: nudgesEnabled(), cooling_days: coolingDays(),
    whatsapp_last_contact: whatsappLastContact(), knowledge: knowledge.summary(),
  });
  app.get("/api/settings", (req, res) => res.json({ ...settings(), public_url: getPublicUrl() }));
  app.post("/api/settings", (req, res) => {
    const body = req.body || {};
    // knowledge: { backend: "local" | "shadow" | "mopple" }, validated before anything is stored
    if (body.knowledge !== undefined) knowledge.setBackend(body.knowledge);
    if (body.gift_days_before !== undefined) gifts.setGiftDaysBefore(body.gift_days_before);
    if (body.mail_sync !== undefined) setMailSyncEnabled(body.mail_sync);
    if (body.nudges !== undefined) setNudgesEnabled(body.nudges);
    if (body.cooling_days !== undefined) setCoolingDays(body.cooling_days);
    if (body.whatsapp_last_contact !== undefined) setWhatsappLastContact(body.whatsapp_last_contact);
    res.json(settings());
  });

  // ---------- Discovery / agenda ----------
  app.get("/api/resolve", (req, res) => {
    const name = req.query.name || "";
    if (!name.trim()) return res.status(400).json({ error: "Falta el parámetro name." });
    const { person, candidates } = people.resolvePersonRef(name);
    if (person) return res.json({ person, candidates: [] });
    res.json({ person: null, candidates: candidates.length ? candidates : people.findPeople(name, { limit: 8 }) });
  });
  app.get("/api/upcoming", (req, res) => {
    res.json(upcomingReport({ days: req.query.days ? Number(req.query.days) : 30 }));
  });
  app.get("/api/calendar.ics", (req, res) => {
    const feed = calendarFeed();
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="peoples-hoard-calendar.ics"');
    res.send(feed.text);
  });
  app.get("/api/circles", (req, res) => res.json(people.circleCounts()));

  // ---------- Backup / restore ----------
  app.get("/api/export", (req, res) => {
    const all = people.listPeople({ archived: "all" });
    const ids = all.map((p) => p.id);
    res.setHeader("Content-Disposition", `attachment; filename="peoples-hoard-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({
      version,
      exported_at: new Date().toISOString(),
      people: all,
      aliases: ids.flatMap((id) => aliases.listAliases(id)),
      facts: ids.flatMap((id) => facts.listFacts(id)),
      interactions: ids.flatMap((id) => interactions.listInteractions(id)),
      reminders: reminders.listReminders({}),
      commitments: commitments.listCommitments({ status: "all", limit: 2000 }),
      gift_ideas: gifts.listGifts({ status: "all", limit: 1000 }),
      person_dates: ids.flatMap((id) => personDates.listPersonDates(id)),
      contexts: contexts.exportContexts(),
      ...shared.exportShared(),
      photos: Object.fromEntries(all.filter((p) => p.photo).map((p) => [p.id, photos.photoData(p.id)]).filter(([, v]) => v)),
    });
  });

  app.post("/api/import", (req, res) => {
    const data = exportSchema.parse(req.body || {});
    let importedPeople = 0;
    let importedAliases = 0;
    let importedFacts = 0;
    let importedInteractions = 0;
    let importedReminders = 0;
    const idMap = new Map();
    for (const p of data.people) {
      const created = people.createPerson({
        name: p.name,
        nickname: p.nickname,
        circles: p.circles,
        birthday: p.birthday,
        location: p.location,
        how_met: p.how_met,
        summary: p.summary,
        notes: p.notes,
        contact_every_days: p.contact_every_days,
        archived: !!p.archived,
      });
      idMap.set(p.id, created.id);
      if (data.photos?.[p.id]) { try { photos.setPhotoFromData(created.id, data.photos[p.id]); } catch { /* the person comes back without it */ } }
      importedPeople++;
    }
    for (const a of data.aliases) {
      const personId = idMap.get(a.person_id);
      if (!personId) continue;
      try {
        aliases.addAlias(personId, { kind: a.kind, value: a.value });
        importedAliases++;
      } catch {
        // duplicate handle — skip rather than fail the whole import
      }
    }
    for (const f of data.facts) {
      const personId = idMap.get(f.person_id);
      if (!personId) continue;
      facts.addFact(personId, { key: f.key, value: f.value });
      importedFacts++;
    }
    for (const i of data.interactions) {
      const personId = idMap.get(i.person_id);
      if (!personId) continue;
      interactions.createInteraction(personId, { at: i.at, channel: i.channel, summary: i.summary, source: "manual" }, { ref: i.ref || null });
      importedInteractions++;
    }
    for (const r of data.reminders) {
      reminders.createReminder({ person_id: r.person_id ? idMap.get(r.person_id) || null : null, due: r.due, text: r.text, kind: r.kind });
      importedReminders++;
    }
    let importedCommitments = 0;
    const commitmentMap = new Map();
    for (const c of data.commitments || []) {
      try {
        const personId = c.person_id ? idMap.get(c.person_id) || null : null;
        const source = c.source || {};
        const added = commitments.addCommitment({
          direction: c.direction, person_id: personId, person_name_raw: personId ? "" : c.person_name_raw || c.person_name || "",
          text: c.text, due: c.due || null, due_text: c.due_text || "", source_kind: source.kind || "manual",
          source_ref: source.ref || "", source_quote: source.quote || "", source_at: source.at || null,
        }, { emit: false });
        if (c.status === "done" || c.status === "dropped") commitments.updateCommitment(added.commitment.id, { status: c.status }, { emit: false });
        commitmentMap.set(c.id, added.commitment.id);
        importedCommitments++;
      } catch {
        // an entry that does not validate is skipped rather than failing the whole import
      }
    }
    let importedGifts = 0;
    for (const g of data.gift_ideas || []) {
      const personId = idMap.get(g.person_id);
      if (!personId) continue;
      try {
        const added = gifts.addGift(personId, { idea: g.idea, url: g.url || "", budget: g.budget ?? null });
        if (added.created && (g.status === "bought" || g.status === "dropped")) gifts.updateGift(added.gift.id, { status: g.status });
        importedGifts++;
      } catch {
        // an entry that does not validate is skipped rather than failing the whole import
      }
    }
    let importedDates = 0;
    for (const d of data.person_dates || []) {
      const personId = idMap.get(d.person_id);
      if (!personId) continue;
      try {
        personDates.addPersonDate(personId, { label: d.label, date: d.date, yearly: d.yearly !== false });
        importedDates++;
      } catch {
        // an entry that does not validate is skipped rather than failing the whole import
      }
    }
    const beside = shared.importShared(data, idMap, commitmentMap);
    const importedContexts = data.contexts ? contexts.importContexts(data.contexts, idMap) : { contexts: 0, items: 0 };
    res.json({ people: importedPeople, aliases: importedAliases, facts: importedFacts, interactions: importedInteractions, reminders: importedReminders, commitments: importedCommitments, gift_ideas: importedGifts, person_dates: importedDates, contexts: importedContexts.contexts, context_items: importedContexts.items, person_things: beside.things, commitment_deliveries: beside.deliveries });
  });

  // PWA manifest and service worker.
  app.get("/manifest.webmanifest", (req, res) => {
    res.set("Content-Type", "application/manifest+json");
    res.send(JSON.stringify(manifest()));
  });
  app.get("/sw.js", (req, res) => {
    res.set("Content-Type", "application/javascript");
    res.set("Service-Worker-Allowed", "/");
    res.send(serviceWorker());
  });
}
