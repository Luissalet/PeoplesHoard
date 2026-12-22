# People's Hoard: ficha para Faustus

CRM personal local (puerto 5182, id `people`): quién es cada persona, qué sabes de ella, cuándo hablasteis, compromisos en los dos sentidos, contextos por persona o grupo y qué recordar. 46 herramientas MCP.

## Qué puede hacer
- Compromisos: `i_owe` / `owed_to_me`, con fecha, estado, origen (Funes, Talos, WhatsApp, texto, chat, manual), cola de revisión, balance «Qué debo / Qué me deben» y vencidos.
- Avisos al resumen diario del hub (`digest.item`, una vez cada uno): compromisos que vencen hoy o vencidos, recordatorios de hoy, cumpleaños y fechas señaladas (una semana antes y el día), relaciones que se enfrían. `people_nudges` dice qué hay y si ya salió.
- `prepare_to_meet`: preparación escrita antes de ver a alguien con el modelo de la familia (por el hub); sin modelo devuelve la lista de datos.
- Fechas señaladas por persona (`person_date_add` / `person_date_remove`), en agenda, `.ics`, agenda de la familia y resumen.
- `import_people_vcard`: importa un `.vcf` con vista previa (`apply: false`); une por UID, correo, teléfono o nombre exacto y solo completa lo vacío.
- Último contacto automático: por la pasarela de correo del Hub y por las tandas de WhatsApp que Faustus pasa a `commitments_from_messages`. Sin pasarela, el paso de correo devuelve `mail_unavailable`.
- Duplicados (`find_duplicate_people`), fusión que conserva lo que solo sabía el duplicado, exportación vCard, historial completo de contactos.
- Contextos (`context_list`, `context_get`, `context_create`, `context_capture`, `context_item_add`, `context_item_update`, `context_item_remove`, `context_upcoming`): una ficha viva por persona o por grupo con ideas de regalo y lista de deseos, planes con fecha, pendientes y promesas, gustos y lugares. `context_capture` apunta con solo el texto y la persona o el contexto (crea la ficha de la persona la primera vez; sin ninguno de los dos cae en «Sin asignar»). Un plan o un pendiente con día vuelve en el resumen diario desde `remind_days_before` días antes (21 por defecto), sale en la agenda de la familia y en el `.ics`, y `context_upcoming` dice qué se acerca y quién espera respuesta. La ficha de una persona añade su cumpleaños, sus fechas señaladas, los compromisos abiertos y el último contacto; al fusionar personas, lo apuntado en ambas fichas queda en la que se conserva.
- Direcciones `hoard://people/<tipo>/<id>` para personas, contextos, compromisos, regalos, elementos de contexto, alias, datos, contactos, recordatorios, cumpleaños y fechas señaladas. La interfaz abre, enfoca y marca el destino. `GET /api/locate/:kind/:id` localiza la ficha que contiene un elemento. Los recordatorios generales también tienen vista directa.
- «Relacionado en la familia» consulta la memoria central con el nombre completo guardado y la esfera personal. La página envía la dirección y el límite. Las personas archivadas y los nombres sin términos distintivos suficientes quedan fuera de la consulta. `GET /api/family/related` distingue el resultado vacío, la consulta declinada y un fallo de la memoria.
- Las direcciones en el texto guardado usan `/api/family/open` para resolver y abrir en el Hub. La búsqueda `find_people` sigue respondiendo con datos locales. Con `knowledge.backend=shadow`, compara en segundo plano con la memoria central y distingue las respuestas inválidas de las búsquedas sin coincidencias.

- Propuestas: con `proposal_open` (o `X-Hoard-Mode: propose`) los cambios en una ficha esperan aparte hasta que la persona conserva o descarta cada uno. `proposal_ready` las entrega y `proposal_get` dice cómo van. `proposal_decide` y `proposal_undo` son para cuando la persona lo pide.
- Cambios: cada escritura queda en `agent_journal.jsonl` con su antes y su después (`GET /api/agent/changes`), y la persona la deshace desde el Hub. Un contacto recibido que ya estaba en la agenda solo pierde lo añadido.

## Qué no puede hacer
- No lee WhatsApp ni los chats de Faustus por su cuenta: solo lo que Faustus envía. Hoard Link no ofrece leer mensajes de Faustus.
- No crea personas desde actas ni mensajes; no relaciona personas entre sí (pareja de, hermano de…).

## Pruebas
- `node --test tests/*.test.js` (`tests/related.test.js` cubre «Relacionado en la familia»: consulta mínima, esfera impuesta, persona archivada, guarda y montaje en la ficha; incluye cliente MCP real para JSON y CSV de 137 contactos registrados, por encima del límite normal; `tests/crm-autopilot.test.js` cubre fechas, enfriamiento, avisos con hub de pega, prepárame, WhatsApp, vCard y fusión; `tests/contexts.test.js` cubre contextos, captura rápida, ventana de aviso, «sin contestar», agenda, fusión y copia de seguridad).

## Skills

El puente MCP entrega las skills copiadas junto a los datos mediante `skills_list`, `skill_read`, instrucciones de conexión y prompts `skill-<slug>`. La copia completa de Node commons se sincroniza desde el Hub. `export_interactions` conserva todos los registros en JSON y CSV por HTTP y MCP; las búsquedas normales mantienen su límite y paginación.

## Abrir por URI

`faustus-plugin.json` declara once patrones en `x-family.open`. `person/<id>` abre `#/personas/<id>` y `context/<id>` abre `#/contextos/<id>`, ambos con `?marcar=`. Para `commitment`, `gift`, `alias`, `fact`, `context-item`, `interaction`, `reminder`, `person-date` y `birthday`, `OpenItem` de `App.jsx` abre `#/abrir/<tipo>/<id>`, consulta `GET /api/locate/<tipo>/<id>` y usa `person_id` o `context_id` para abrir la página correspondiente con `?marcar=<tipo>-<id>`. Un compromiso sin persona abre `#/compromisos`. `useMarkFromRoute` espera al elemento con ese `data-ref` y lo marca con `.item-marked`. El enrutador separa la consulta del fragmento y descodifica el identificador. `tests/open-uri.test.js` usa el resolvedor del Hub si ambos repositorios están en la misma carpeta padre.
