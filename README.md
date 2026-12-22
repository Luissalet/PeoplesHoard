# People's Hoard

A local personal CRM: who people are, what you know about them, when you last talked, what you promised each other and what to remember, stored in one SQLite file on your own computer.

Spanish version: [`README.es.md`](README.es.md).

## What it is

People's Hoard is a small web app (Express + React) that works as an address book with memory. For each person it keeps circles, nicknames and aliases, a birthday and special dates, free-form facts, a contact timeline, reminders, gift ideas and the commitments between you. It tells you whom you have neglected, what is due and what to say when you meet.

The app works on its own and exposes the same data to an assistant through MCP. The family hub adds mail sync, automatic imports from meeting minutes, model-assisted preparation and extraction, and the daily digest. Faustus can hand over batches of messages for processing. The interface is in Spanish and English, following the browser, with a light and a dark theme.

The list of people stays beside the open card. The card puts what is pending between you first, then what you have talked about and the things you share, with what you know about the person alongside. Agenda, Commitments, Contexts and History have their own screens.

- Open by URI: the manifest declares `x-family.open`, so the hub opens a person (`#/personas/<id>`) or a context (`#/contextos/<id>`), and a commitment, gift idea, alias, fact or context item through `#/abrir/<kind>/<id>`, which asks `GET /api/locate/<kind>/<id>` whose page shows it and opens that page with the item marked (`?marcar=<kind>-<id>`).

## What it does

**People**
- Instant search that ignores accents and matches partial names, nicknames and aliases, with the circles in the sidebar as a filter; each row shows what is pending, the days since the last contact and a birthday that is close.
- Person page with a conversation brief (facts, up to five recent contacts, open reminders and commitments), an editable header (name, nickname, circles, birthday, location and contact cadence), summary and notes saved on blur, editable facts and aliases (WhatsApp name, e-mail and phone).
- A photo per person, added from the page, by an assistant or inside an imported vCard. Exported vCards carry it.
- Special dates per person (such as anniversaries and saints’ days) next to the birthday. Yearly dates can omit the year. One-off dates need it.
- Gift ideas per person with optional page and budget; a price or stock watcher can be requested from the product-watching app.
- Archive a person or recover them from their page. **Buscar duplicados** suggests pairs by name similarity or shared e-mail or phone. A matching birthday can raise the score. You can delete a person from their page or merge a pair. A merge combines linked records and fills empty profile fields. It removes duplicate aliases, special dates with the same label and date, and interactions that share a source reference.
- **Prepárame** offers a written catch-up before seeing someone, with recent conversations, commitments, open reminders, upcoming dates and an opening question. It uses the family model through the hub and falls back to a plain outline.
- What an agent proposes to change on a card is shown in its place, before and after, and is kept or discarded one by one (**A** keeps, **X** discards, **J** and **K** go through them, **Z** undoes). Nothing is written until then. If you edit something that had a proposal, the proposal goes stale and your edit stays. **Personas** lists the cards with changes waiting, proposed new people included.
- What an agent wrote at once can be taken back from **Changes** in the Hub: a contact or a reminder it made goes away whole, and a card that was already there only loses what was added to it.

**Things of yours and deliveries**
- **Things of yours** gathers on the card what you have in common in any app of the family: what you keep yourself (dragged in, or picked from a search across every app) and what the hub finds with the person's full name or e-mail. Each thing stays in its app, shows with the space bar and opens there.
- **Hand over** fulfils a commitment with the promised thing: pick it from any app, convert it to the format asked for when needed, write the mail with it attached and leave it in drafts or send it. **Ask** writes to whoever owes you something. What was handed over stays in the history and, if you tick it, closes the commitment.
- To fulfil one without mail, tie the delivered thing to the commitment.

**Contexts**
- One living card per person or per group (the house, the team, the people from the course): gift ideas and wishes, plans with a day, pending and promised things, tastes and places, each with an optional page, budget and day.
- **Apuntar algo** captures the text, type and optional context and date. A capture without a person or context goes to **Sin asignar**. Repeating the same open item in the same context does not create a duplicate.
- An open item with a date can reach the daily digest from its reminder window (21 days by default, adjustable for each item). **Lo que se acerca** shows upcoming items and the days left. Dated plans and pending items also appear in the family agenda and `.ics` export.
- **Espero respuesta** records the day you start waiting for a reply. The card and daily digest show how long you have been waiting. **Ya he contestado** clears it.
- A person's context also shows their next birthday and special dates, open commitments in both directions and the time since the last contact. Merging people brings both contexts' items into the retained person's context.

**Contact history**
- A timeline per person with channel, summary and optional date and time. You can delete entries from the timeline or edit them through the REST API. Adding an older conversation does not move the last-contact date backwards.
- **History** searches all recorded interactions by accent-insensitive text, person, channel and date range, with an option to include archived people and an exact count. **Descargar historial** exports every match as JSON or CSV. See [`docs/interaction-history.md`](docs/interaction-history.md) and [`docs/history-export.md`](docs/history-export.md).

**Commitments**
- Who promised what to whom and by when, in both directions (`i_owe`, `owed_to_me`), with status (open, done, dropped) and source. Filters, a review queue, a balance view of what you owe and are owed per person, and a section on every person page.
- Add commitments manually or paste a mail or conversation for the family model to extract proposals. Proposals from pasted text go to review with a supporting quote. The app can also import from meeting minutes, ingest firm commitments supplied by the requirements app and process chat batches supplied by Faustus. For WhatsApp, the app only processes messages already read and supplied by the caller. Ambiguous assignments go to review.
- Spoken days ("el viernes", "en dos semanas", "15 de octubre") become dates only when unambiguous; otherwise the words are kept and nothing is guessed.

**Agenda and reminders**
- Upcoming birthdays (with age when the birth year is known), special dates, due reminders, overdue and upcoming commitments, and contacts past their chosen cadence. **Ya hemos hablado** records a contact directly from the agenda.
- Cooling contacts are active people without a set cadence, with at least two recorded interactions and no contact for 90 days by default. Change the threshold in **Ajustes**.
- Reminders with a due date, optionally tied to a person.
- **Descargar .ics** exports birthdays, special dates, open reminders, dated open commitments and dated plans and pending items from contexts as an `.ics` file.
- Agenda shows the digest notices and can send pending ones to the hub on demand.

**Family agenda**
- From the Hub's calendar you can move or finish a reminder, a commitment, a plan or a pending contact, and write a reminder; it changes here.
- **Today** gathers overdue items, today's tasks, special dates and follow-ups. From there you create and complete reminders and postpone or reactivate contacts.
- The agenda receives milestones sent by other apps (deadlines, appointments, reviews) and returns changes made here to their source. Appointments are searchable by text and state, their start and end can be edited, they export with times and links and they create reminders that link back to their origin.
- **Meeting commitments**: each firm commitment of Talos's minutes arrives as one appointment, keyed by its origin address and key, and is tied to the contact it names when exactly one contact has that name or nickname (never a guess). A repeated request returns the saved receipt; a corrected date or owner changes the same appointment and the contact it is tied to. It shows who takes care of it and the words it comes from. Moving or closing it here goes back to Talos, which updates the minutes and the deadline in Kafka. The appointment opens the exact item of the minutes.
- Repeating reminders can be rescheduled from their row; contact follow-ups are rescheduled across agendas. Pending deliveries resume on their own.
- Each entry opens its exact record in the source app. A person or a context shows related family records.

**Import, export and backup**
- **Importar contactos** previews and imports `.vcf` files (vCard 2.1, 3.0 and 4.0). It matches by the app's UID, e-mail, phone or a unique exact name, fills empty profile fields and adds missing contact details.
- **Exportar contactos** downloads selected contacts as vCard 4.0. You can also download a single card from the person's page.
- **Ajustes** exports and imports a JSON copy of the address book, commitments, gifts, special dates and contexts. Import creates new person records and skips aliases that are already in use. See the [backup scope](docs/API.md#json-backups).

**In the background**
- An hourly pass sends pending notices to the family digest for due or overdue commitments, today's reminders, birthdays and special dates within a week and on the day, cooling contacts and contexts. Each notice key is recorded when the hub accepts it. A separate hourly pass sends saved gift ideas before each birthday (21 days by default). **Ajustes** controls the regular notices and the gift and cooling thresholds.
- Every 30 minutes the app checks the hub's mail gateway for messages from active contacts' e-mail aliases. It records the date, channel and subject as contact history and skips bulk mail. It requests message metadata and leaves message bodies out of the timeline. **Ajustes** can turn sync off or run it on demand.
- When Faustus supplies WhatsApp batches, the app records one contact entry per matched person and day by default without message text in the timeline. Change this in **Ajustes** or with `whatsapp_last_contact` in `/api/settings`. The app checks the hub for new meeting minutes every minute. `people_from_minutes` can log meetings for attendees already in the address book.

## Run it

Requires Node.js 22.13 or later with built-in `node:sqlite` and FTS5. The standard setup runs without Docker.

```sh
git clone https://github.com/Luissalet/PeoplesHoard.git
cd PeoplesHoard
npm install
npm run build
npm start   # http://127.0.0.1:5182
```

`npm run open` starts the server and opens the browser on Windows. `npm run dev` runs the API and Vite together. The server binds to `127.0.0.1`. With `npm start`, it looks for a free port within 100 ports of the preferred one unless `PORT_STRICT=1`. For a custom API port with `npm run open` or `npm run dev`, use `PORT` with `PEOPLE_PORT` unset so the launcher can pass the selected port to the API.

| Variable | Purpose |
| --- | --- |
| `PEOPLE_PORT` / `PORT` | Preferred API port (default `5182`). `PEOPLE_PORT` takes precedence. |
| `PORT_STRICT=1` | Require the preferred port with `npm start`. |
| `VITE_PORT` | Preferred dev UI port (default `5173`). |
| `PEOPLE_API_PORT` | API proxy target port for standalone Vite (`npm run client`). `npm run dev` sets it automatically. |
| `PEOPLE_DATA_DIR` | Data folder (default `./data`, gitignored). |
| `PEOPLE_ALLOWED_HOSTS` | Extra host names accepted behind a tunnel, comma-separated, exact or `*.suffix`. |
| `PEOPLE_MAIL_AUTO=0` | Turn off the periodic mail pass for last contact. |
| `PEOPLE_COMMITMENTS_AUTO=0` | Turn off the background sweep that reads meeting minutes. |
| `HOARD_HUB_URL` / `HOARD_EVENTS=0` | Override the discovered hub URL or turn off event emission. The fallback URL is `http://127.0.0.1:8810`. |
| `HOARD_HUB_DATA_DIR` / `HOARD_LINK_DIR` | Override where the app looks for the hub URL file when `HOARD_HUB_URL` is unset. |
| `PEOPLE_URL`, `PEOPLE_TOKEN_FILE` / `PEOPLE_TOKEN` | MCP bridge. Set the actual loopback HTTP URL if the app chose another port. Use the app's token file path or set the token directly. |
| `HOARD_SKILLS=0` | Hide the MCP skill tools and prompts. |
| `HOARD_COPILOT=0` | Disable the Faustus copilot button and routes. |
| `PEOPLE_FAUSTUS_URL` / `HOARD_FAUSTUS_URL`, `HOARD_FAUSTUS_TOKEN` | Override the copilot backend URL and its optional token. The app-specific URL takes precedence. |

For PWA installation in a supported browser, use HTTPS through a private tunnel and add its hostname to `PEOPLE_ALLOWED_HOSTS`. Localhost and `127.0.0.1` also support the service worker. API requests still need the server.

## Connect an assistant (MCP)

`server/mcp.js` (`npm run mcp`) is a stdio MCP bridge to the running app. The app opens the database and serves the native tools. By default the bridge uses the preferred port and looks for `mcp-token` in `PEOPLE_DATA_DIR` or the repository's `data/` folder.

```json
{
  "command": "node",
  "args": ["C:/path/to/peoples-hoard/server/mcp.js"],
  "env": { "PEOPLE_URL": "http://127.0.0.1:5182", "PEOPLE_TOKEN_FILE": "C:/path/to/peoples-hoard/data/mcp-token" }
}
```

`faustus-plugin.json` describes the app for Faustus. `GET /api/agent/tools` lists the 57 native tools and their schemas. `POST /api/agent/call` runs them with the app's bearer token. See [`docs/API.md`](docs/API.md) for REST routes.

| Area | Tools |
| --- | --- |
| People | `find_people`, `get_person`, `list_people`, `upsert_person`, `add_alias`, `add_fact`, `find_duplicate_people`, `merge_people`, `delete_person`, `person_date_add`, `person_date_remove` |
| History | `log_interaction`, `search_interactions`, `export_interactions` |
| Reminders and agenda | `add_reminder`, `complete_reminder`, `upcoming`, `people_nudges` |
| Commitments | `commitments_list`, `commitment_add`, `commitment_update`, `commitment_done`, `commitment_drop`, `commitments_review`, `commitments_digest`, `commitments_ingest_minutes`, `commitments_extract_text`, `commitments_from_messages`, `commitments_import_talos`, `commitment_deliver` |
| Preparation | `prepare_person_chat`, `prepare_to_meet`, `people_from_minutes` |
| Mail and gifts | `contacts_sync_mail`, `gift_idea_add`, `gift_ideas`, `gift_watch` |
| Contexts | `context_list`, `context_get`, `context_create`, `context_capture`, `context_item_add`, `context_item_update`, `context_item_remove`, `context_upcoming` |
| vCard | `import_people_vcard`, `export_people_vcard` |
| Proposals | `proposal_open`, `proposal_add`, `proposal_ready`, `proposal_list`, `proposal_get`, `proposal_decide`, `proposal_undo`, `proposal_document` |
| From other apps | `contact_receive`, `agenda_receive`, `person_photo_set`, `person_things` |

Name lookups can return ranked candidates or report ambiguity. The tool instructions tell the assistant to confirm merge and delete with the user before calling the tools.

## Connection with Faustus and the Hoard family

- **Copilot**. The Faustus button opens the assistant in a side panel. Faustus keeps the conversation. The app relays it with the current page, filters, person and active editor. After a turn the app refreshes data and preserves typed drafts. Partial person edits send only changed fields.
- **Hub**. The hub handles events, the daily digest, model requests for preparation and extraction, the mail gateway, meeting minutes and product watchers. The family agenda (`GET /api/family/agenda`) includes birthdays, special dates, open reminders, cadence follow-ups, dated open commitments and dated context plans and pending items. Core address-book features work without the hub.
- **Materials**. `x-family.materials` declares what the app holds (people, contexts, commitments, gift ideas, reminders and noted items), what it takes and what it gives. `GET /api/family/things` lists them, `/api/family/things/preview` shows their content and `/api/family/material` exports them as vCard, JSON, Markdown or iCalendar. The app takes contacts, tasks, deadlines, calendars, photos, links and products from any other app: `contact_receive` fills the person it matches, `agenda_receive` turns a deadline into a reminder that follows its origin, a link or a product dropped on a person can become a gift idea, anything dropped on a person is kept in **Things of yours**, and a document, an image or a model dropped on a commitment prepares its delivery.
- **Gestures**. The space bar shows any person, commitment, context or thing without opening it. Ctrl K searches every app and offers what can be done with what is in front. Things drag between apps and into the shared tray.
- **Skills**. `faustus-plugin.json` names `personal-crm-follow-ups` and `hoard-meeting-prep`. If the bridge finds local copies alongside the app's token file, it also exposes `skills_list`, `skill_read` and `skill-<slug>` prompts.
- **Knowledge backend (shadow comparison)**. The setting `knowledge.backend` is `local` (default), `shadow` or `mopple`; set it with `POST /api/settings` and `{ "knowledge": { "backend": "shadow" } }`. `local` changes nothing: `find_people` is answered by this app alone and nothing else runs. In `shadow`, `find_people` still answers from the local address book, and the same query is also sent in the background (one worker, queue of 16, 5 s timeout, never blocking or failing the search) to Mopple's Hoard, restricted to what this app imported (`hoard://people/person/` items, personal sphere). Each comparison is appended as only ids, overlap, counts, timings and a short hash of the query (no query text, names, notes or facts) to `mopple-shadow.jsonl` in the data directory, capped at 2000 lines. `GET /api/health` and `GET /api/settings` report a `knowledge` block (`backend`, `effective`, `comparisons`, `mean_overlap`, `errors`, `last_error`, `mopple_reachable`, `dropped`). `mopple` adds semantic matches to search and `find_people`, using current records and filters and favoring exact names. Local search remains available if central recall fails.
- **Family addresses**. Person and context cards, commitments, gifts, context items, aliases, facts, interactions, reminders, birthdays and special dates have a `hoard://people/<type>/<id>` address. People focuses the item and highlights it for four seconds, opening any collapsed section that contains it. If the item was deleted, the page offers a link back to its list.
- **Related across the family**. The last section of a person card asks central memory in the personal sphere using the stored full name. The page sends the address and result limit. Archived records and names without enough distinctive terms skip the query. The count next to the name jumps to the section, which groups results by app. A slow query shows that it is still looking. Memory errors show a message and a retry button.
- **What the memory already knows**. On top of Related, the same panel shows what central memory has about the person: names, dated facts, figures that clash and notes, and takes a new note. It is asked with the full name only, and never about an archived person.
- **Proposals**. With `proposal_open`, the header `X-Hoard-Mode: propose` or `_mode: "propose"`, what an agent writes is kept apart in `proposals.db`, as differences. `upsert_person`, `add_fact`, `add_alias`, `add_reminder`, `complete_reminder`, `reminder_reschedule`, `gift_idea_add`, `person_date_add` and `person_date_remove` become changes of the card; any other tool is stored whole and runs when it is kept. The Hub joins the proposals of every app.
- **Family links**. The Hub opens `hoard://…` addresses from Related, contact history, timelines, reminders, gift ideas, contexts and meeting preparation. Summaries and notes show links below the saved text. Archived person cards show the addresses as plain text.

## Data and security

- By default `data/peoples-hoard.db` is a SQLite database in WAL mode with versioned migrations and full-text indexing of names, nicknames, aliases, summaries, notes and facts. The app creates `mcp-token` in the same folder and reuses a valid token across restarts. The default `data/` folder is gitignored.
- An alias (kind + value) resolves to exactly one person. E-mails and phone numbers are compared in normalised form.
- The server binds to loopback. The request guard checks hosts, origins and browser fetch metadata. It accepts loopback names and `PEOPLE_ALLOWED_HOSTS`, and permits normal top-level cross-site navigation and the recognised Faustus dock.
- Birthdays are stored as `YYYY-MM-DD` or `--MM-DD` when the year is unknown. The agenda marks 29 February birthdays on 28 February in non-leap years. The `.ics` export uses 29 February for those birthdays.

## Project layout

| Path | Contents |
| --- | --- |
| `server/` | Express API, SQLite access, people, aliases, duplicates, interactions, commitments, mail sync, gifts, contexts, agenda, calendar export, MCP bridge |
| `server/hoard-commons/`, `server/hoard-link.js` | Vendored shared code of the Hoard family; do not edit here |
| `client/` | React 19 + Vite + Tailwind v4 (Personas, Persona, Agenda, Compromisos, Contextos, Historial, Ajustes) |
| `docs/` | API reference and history documentation |
| `scripts/` | `launch.mjs`, `dev.mjs` |
| `tests/` | `node:test` suites |

```sh
npm test         # node --test tests/*.test.js
npm run build    # vite build -> dist/
```

Tests use temporary data directories and never touch `data/`.

License: MIT (see `LICENSE`).

The read-only `people_link_health` tool returns the app ID and its HTTP status with an authenticated, argument-free call without consulting contacts or mail.
