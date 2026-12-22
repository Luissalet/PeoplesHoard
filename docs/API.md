# Native API and shared assistant

The stdio bridge exposes the same 57 native tools as `GET /api/agent/tools`. To call a native tool over HTTP, send `{ "name": "...", "arguments": {} }` to `POST /api/agent/call` with the app's bearer token. The MCP catalogue can also include optional local skill tools and prompts.

## REST routes

| Area | Routes |
| --- | --- |
| App status | `GET /api/health`, `GET /api/state` |
| People and circles | `GET /api/people`, `POST /api/people`, `GET`, `PATCH` or `DELETE /api/people/:id`, `GET /api/circles`, `GET /api/resolve?name=` |
| Photo | `GET`, `PUT` (`{ "data": "data:image/jpeg;base64,…" }`) or `DELETE /api/people/:id/photo` |
| Duplicates and preparation | `GET /api/people/duplicates`, `POST /api/people/merge`, `GET /api/people/:id/brief`, `POST /api/people/:id/prepare` |
| Aliases, facts and special dates | `POST /api/people/:id/aliases`, `/facts` or `/dates` under the same person path. Use `PATCH` or `DELETE` with `/api/aliases/:id`, `/api/facts/:id` or `/api/dates/:id`. |
| Contact history | `POST /api/people/:id/interactions`, `PATCH` or `DELETE /api/interactions/:id`. See [history search](interaction-history.md) and [export](history-export.md). |
| Reminders and agenda | `POST /api/reminders` or `POST /api/people/:id/reminders`, `PATCH` or `DELETE /api/reminders/:id`, `GET /api/upcoming`, `GET /api/dates/upcoming`, `GET /api/calendar.ics` |
| Family agenda | `GET /api/family/agenda?from=&to=&sphere=` and `POST /api/family/agenda/change` with the app's bearer token |
| Related across the family | `GET /api/family/related?uri=hoard://people/person/<id>&limit=` (or `?person=<id>`): the question is the stored name and nickname, in the personal sphere; `title`, `text` and `scope` from the page are ignored; an archived person answers `{ok: true, items: [], reason: "private"}` without asking; an unknown person answers 404 `unknown_person`. `GET /api/family/related/open?uri=&locator=` relays the hub's `/api/open`. `GET /api/family/related.js` serves the `<hoard-related>` element. |
| Open by URI | `GET /api/locate/<kind>/<id>` accepts `commitment`, `gift`, `alias`, `fact`, `context-item`, `interaction`, `reminder`, `person-date` and `birthday` (a person id). Returns `kind`, `id` and the owning `person_id` or `context_id`. Returns 404 for an unknown kind or item. |
| Commitments | `GET` or `POST /api/commitments`, `GET`, `PATCH` or `DELETE /api/commitments/:id`, `GET /api/commitments/digest`, `GET /api/commitments/review`, `POST /api/commitments/review/:id` |
| Things in common | `GET` or `POST /api/people/:id/things` (`{ "uri": "hoard://…", "title": "", "type": "", "note": "" }`), `PATCH` or `DELETE /api/person-things/:id`, `GET /api/things/search?q=` (things of the other apps, through the hub) |
| Hand over a commitment | `GET /api/commitments/:id/deliveries`, `POST /api/commitments/:id/deliver` (`uri`, `format`, `to`, `subject`, `message`, `mode: draft|send`, `done`), `POST /api/commitments/:id/settle` (`{ "uri": "hoard://…" }`) |
| Import commitments and meetings | `GET` or `POST /api/commitments/sync`, `POST /api/commitments/ingest`, `POST /api/commitments/extract`, `POST /api/commitments/from-messages`, `POST /api/commitments/import-talos`, `POST /api/meetings/from-minutes` |
| Proposals | `GET` or `POST /api/family/proposals`, `GET /api/family/proposals/:id`, `POST …/:id/changes`, `/ready`, `/withdraw`, `/decide` or `/undo`. A person's places are `name`, `nickname`, `circles`, `birthday`, `location`, `how_met`, `summary`, `notes`, `contact_every_days`, `archived`, and `facts/<id>`, `aliases/<id>`, `dates/<id>`, `gifts/<id>` and `reminders/<id>`; an empty place is a new person. |
| Gifts | `GET /api/gifts`, `POST /api/people/:id/gifts`, `PATCH` or `DELETE /api/gifts/:id`, `POST /api/gifts/:id/watch` |
| Settings, mail and notices | `GET` or `POST /api/settings`, `GET` or `POST /api/mail-sync`, `GET /api/nudges`, `POST /api/nudges/send` |
| vCard and backups | `POST /api/people/import-vcard`, `POST /api/people/vcard`, `GET /api/people/:id/vcard`, `GET /api/export`, `POST /api/import` |

## JSON backups

`GET /api/export` includes people (including archived records), aliases, facts, interactions, reminders, up to 2,000 commitments, up to 1,000 gift ideas, special dates and contexts. Installation settings are stored separately. `POST /api/import` adds new people, skips aliases already in use and restores reminders as open.

## Shared assistant

The shared assistant uses `GET /api/copilot/info`, `GET /api/copilot/panel.js`, `GET /api/copilot/launcher.js` and `POST /api/copilot/proxy`. Identity and credentials remain on the server. Faustus stores conversations and drafts and handles model requests using the global LLM configured on Sparks.

Context contains real people, commitments and gifts from the native API together with complete unsaved form fields. Creation and missing objects do not invent references. Turn completion refreshes the current page without resetting typed drafts. Partial person edits preserve other fields changed by an agent. Summary and notes autosaves only acknowledge the text actually sent after a successful save. Later edits and drafts after a failed response remain available.

## Talos import

The items use the `talos.commitment/1` format from Talos's `scribe_requirements`. Use the `commitments` array when called with `format: commitments`, or the `items` array from the plain format.

`POST /api/commitments/import-talos` takes an array under `commitments` or `items`, plus an optional `meeting` object with `title`, `at` and `session_id`. The MCP tool `commitments_import_talos` takes the array under `commitments` and requires at least one entry. Both accept up to 500 items.

Each item needs `kind: "commitment"`, `firm: true`, `text` and `source.ref`. The deduplication key is `talos:<source.ref>`. The importer trims the reference and limits it to 200 characters before building the key. Rejection codes are `invalid`, `proposal`, `not_commitment`, `not_firm`, `no_text` and `no_source_ref`.

The response includes `status: "imported"`, counts for `received`, `imported`, `queued`, `duplicates` and `interactions`, the ID arrays `commitments` and `review`, and `rejected` entries with `item_id`, `kind`, `text`, `code` and `reason`. HTTP also returns `pending_review`.

## Contexts

One living card per person or per group, with the things that must not be forgotten (gift ideas and wishes, plans with a day, pending things, tastes and places).

| Route | What it does |
| --- | --- |
| `GET /api/contexts?q=&kind=&limit=` | Contexts with how many items are open in each and their members. `kind` is `person` or `group`. |
| `POST /api/contexts` | `{ name, kind, person?, people?, notes? }`. A person's context is unique and returned as it is (`created: false`); a group name is not created twice. |
| `POST /api/contexts/capture` | `{ text, kind?, person?, context?, url?, budget?, due?, remind_days_before?, source? }`. Only `text` is required; with no person and no context it lands in «Sin asignar». |
| `GET /api/contexts/upcoming?days=` | Items with a day inside their reminder window or the next `days` days, soonest first, each with `days_until` and `remind_now`. |
| `GET /api/contexts/:id` | The card: items grouped by kind, done ones, the person's next birthday and special dates, open commitments both ways, last contact and `awaiting_reply_days`. |
| `PATCH /api/contexts/:id` | `{ name?, notes?, people? }`; `people` replaces the members (names or ids). |
| `DELETE /api/contexts/:id` | Deletes the card and its items; the person is untouched. |
| `POST /api/contexts/:id/reply` | `{ since: "YYYY-MM-DD" \| null }`: the day a reply is owed, or `null` to clear it. |
| `POST /api/contexts/:id/items` | `{ kind, text, url?, budget?, due?, remind_days_before? }`; the same open item is not saved twice. |
| `PATCH /api/context-items/:id` | Any of `kind`, `text`, `url`, `budget`, `due`, `remind_days_before`, `status` (`open`, `done`, `dropped`). |
| `DELETE /api/context-items/:id` | Deletes one item. |
| `GET /api/people/:id/context` | The person's card, created the first time it is asked for. |

`remind_days_before` defaults to 21 when the item has a day: from that day on, the item reaches the daily digest (`digest.item`, kind `context`) once, and a plan or a pending thing with a day also goes on the family agenda and the `.ics` export. A context with `awaiting_reply_since` adds «sin contestar a…» with how many days. `/api/export` carries `contexts: { contexts, items, members }` and `/api/import` restores it onto the new people.
