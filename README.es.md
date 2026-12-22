# People's Hoard

CRM personal local: quién es quién, qué sabes de cada persona, cuándo hablasteis por última vez, qué os habéis prometido y qué recordar, guardado en un único archivo SQLite en tu propio ordenador.

English version: [`README.md`](README.md).

## Qué es

People's Hoard es una pequeña aplicación web (Express + React) que funciona como una agenda con memoria. De cada persona guarda círculos, apodos y alias, cumpleaños y fechas especiales, datos libres, una línea de contactos, recordatorios, ideas de regalo y los compromisos entre vosotros. Te dice a quién has descuidado, qué vence y qué decir cuando os veáis.

La app funciona por sí sola y ofrece los mismos datos a un asistente por MCP. El hub de la familia añade la sincronización de correo, la importación automática de actas, la preparación y extracción con el modelo y el resumen diario. Faustus puede entregar lotes de mensajes para procesarlos. La interfaz está en español y en inglés, según el idioma del navegador, y tiene tema claro y oscuro.

La lista de personas queda siempre junto a la ficha abierta. La ficha pone primero lo pendiente entre vosotros, después lo que habéis hablado y las cosas que compartís, y al lado lo que sabes de la persona. Agenda, Compromisos, Contextos e Historial tienen su propia pantalla.

- Abrir por URI: el manifiesto declara `x-family.open`, así que el hub abre una persona (`#/personas/<id>`) o un contexto (`#/contextos/<id>`), y un compromiso, idea de regalo, alias, dato o elemento de contexto con `#/abrir/<tipo>/<id>`, que pregunta a `GET /api/locate/<tipo>/<id>` qué página lo muestra y la abre con el elemento marcado (`?marcar=<tipo>-<id>`).

## Qué hace

**Personas**
- Búsqueda instantánea sin acentos que encuentra nombres parciales, apodos y alias, con los círculos en el lateral como filtro; cada fila muestra lo que hay pendiente, los días desde el último contacto y el cumpleaños cercano.
- Ficha de la persona con un resumen para conversar (datos, hasta cinco contactos recientes, recordatorios y compromisos abiertos), cabecera editable (nombre, apodo, círculos, cumpleaños, lugar y cadencia de contacto), resumen y notas que se guardan al salir del campo, y datos y alias editables (nombre de WhatsApp, correo y teléfono).
- Fechas especiales por persona (como aniversarios y santos) junto al cumpleaños. Las fechas anuales pueden omitir el año. Las fechas únicas lo requieren.
- Ideas de regalo por persona con página y presupuesto opcionales; se puede pedir a la app de vigilancia de productos que vigile precio o stock.
- Una foto por persona: se pone desde su ficha, la pone un asistente o llega dentro de una vCard importada. Las vCard exportadas la llevan.
- Puedes archivar a una persona o recuperarla desde su ficha. **Buscar duplicados** sugiere pares por parecido de nombre o por correo o teléfono en común. La coincidencia de cumpleaños puede subir la puntuación. Puedes borrar a una persona desde su ficha o fusionar un par. La fusión combina los registros asociados y completa los campos vacíos de la ficha. Elimina alias duplicados, fechas señaladas con la misma etiqueta y fecha, y contactos que comparten referencia de origen.
- **Prepárame** ofrece un repaso escrito antes de ver a alguien, con conversaciones recientes, compromisos, recordatorios abiertos, fechas próximas y una pregunta para empezar. Usa el modelo de la familia a través del hub y ofrece un esquema si el modelo no está disponible.
- Lo que un agente propone cambiar en una ficha se ve en su sitio, con el antes y el después, y se conserva o se descarta uno a uno (**A** conserva, **X** descarta, **J** y **K** recorren, **Z** deshace). Nada se escribe hasta entonces. Si cambias a mano algo que tenía una propuesta, la propuesta caduca y lo tuyo se queda. **Personas** enseña qué fichas tienen cambios por decidir, también las de personas nuevas propuestas.
- Lo que un agente escribió sin preguntar se deshace desde **Cambios**, en el Hub: un contacto o un recordatorio que haya creado se va entero, y una ficha que ya estaba solo pierde lo que se le añadió.

**Cosas vuestras y entregas**
- **Cosas vuestras** reúne en la ficha lo que tenéis en común en cualquier app de la familia: lo que guardas tú (se arrastra o se elige en un buscador de todas las apps) y lo que el hub encuentra con el nombre completo o el correo de la persona. Cada cosa se queda en su app, se ve con la barra espaciadora y se abre allí.
- **Entregar** cumple un compromiso con la cosa prometida: la elige de cualquier app, la convierte al formato pedido si hace falta, escribe el correo con ella adjunta y lo deja en borradores o lo envía. **Preguntar** escribe a quien te debe algo. Lo entregado queda en el historial y, si lo marcas, cierra el compromiso.
- Para cumplirlo sin correo, basta con unir la cosa entregada al compromiso.

**Contextos**
- Una ficha viva por persona o por grupo (la casa, el equipo, los del curso): ideas de regalo y lista de deseos, planes con fecha, pendientes y promesas, gustos y lugares, cada cosa con página, presupuesto y día opcionales.
- **Apuntar algo** guarda el texto, el tipo y, si quieres, el contexto y el día. Una captura sin persona ni contexto va a **Sin asignar**. Si repites un elemento abierto en el mismo contexto, se conserva una sola copia.
- Un elemento abierto con fecha puede aparecer en el resumen diario desde que se abre su plazo de aviso (21 días por defecto, ajustable por elemento). **Lo que se acerca** muestra los elementos próximos y los días que quedan. Los planes y pendientes con fecha también salen en la agenda familiar y en el `.ics`.
- **Espero respuesta** apunta el día en que empiezas a esperar una respuesta. La ficha y el resumen diario muestran cuánto llevas esperando. **Ya he contestado** lo quita.
- El contexto de una persona muestra además su próximo cumpleaños y sus fechas señaladas, los compromisos abiertos en ambos sentidos y el tiempo desde el último contacto. Al fusionar personas, lo apuntado en ambos contextos queda en el de la persona que se conserva.

**Historial de contactos**
- Línea temporal por persona con canal, resumen y fecha y hora opcionales. Puedes borrar entradas desde la línea temporal o editarlas mediante la API REST. Añadir una conversación antigua nunca retrasa la fecha del último contacto.
- **Historial** busca todos los contactos registrados por texto sin acentos, persona, canal e intervalo de fechas, con la opción de incluir personas archivadas y un total exacto. **Descargar historial** exporta todas las coincidencias en JSON o CSV. Véanse [`docs/interaction-history.md`](docs/interaction-history.md) y [`docs/history-export.md`](docs/history-export.md).

**Compromisos**
- Quién prometió qué a quién y para cuándo, en ambos sentidos (`i_owe`, `owed_to_me`), con estado (abierto, hecho, descartado) y origen. Filtros, cola de revisión, vista de balance de lo que debes y te deben por persona, y una sección en cada ficha.
- Puedes añadir compromisos a mano o pegar un correo o una conversación para que el modelo de la familia extraiga propuestas. Las propuestas de texto pegado pasan por revisión con una cita que las respalda. La app también puede importar desde actas, incorporar compromisos firmes entregados por la app de requisitos y procesar lotes de chat que entrega Faustus. Para WhatsApp, la app solo procesa los mensajes que el cliente ya ha leído y le entrega. Las asignaciones dudosas pasan por revisión.
- Los días dichos de palabra («el viernes», «en dos semanas», «15 de octubre») se convierten en fecha solo si no hay ambigüedad; si no, se conservan las palabras y no se adivina nada.

**Agenda y recordatorios**
- Próximos cumpleaños (con edad si se conoce el año de nacimiento), fechas señaladas, recordatorios vencidos, compromisos vencidos o próximos y contactos que han superado su cadencia. **Ya hemos hablado** registra un contacto desde la agenda.
- Los contactos que se enfrían son personas sin archivar ni cadencia propia, con al menos dos contactos registrados y ninguno en los últimos 90 días por defecto. El umbral se cambia en **Ajustes**.
- Recordatorios con fecha, opcionalmente ligados a una persona.
- **Descargar .ics** exporta en `.ics` los cumpleaños, fechas señaladas, recordatorios abiertos, compromisos abiertos con fecha y planes y pendientes con fecha de los contextos.
- La agenda muestra los avisos del resumen y permite enviar al hub los pendientes en el momento.

**Agenda de la familia**
- Desde el calendario del Hub se mueve o se da por hecho un recordatorio, un compromiso, un plan o un contacto pendiente, y se apunta un recordatorio; el cambio queda aquí.
- **Hoy** reúne vencidos, tareas del día, fechas señaladas y seguimientos. Desde ahí se crean y completan recordatorios y se aplazan o reactivan contactos.
- La agenda recibe los hitos que envían otras apps (plazos, citas, revisiones) y devuelve a su origen los cambios hechos aquí. Las citas se buscan por texto y estado, se les cambia inicio y fin, se exportan con horas y enlaces y generan recordatorios con el enlace a su origen.
- **Compromisos de reuniones**: cada compromiso firme del acta de Talos llega como una sola cita, identificada por la dirección y la clave de origen, y se une al contacto que nombra cuando exactamente un contacto tiene ese nombre o apodo (nunca por parecido). Una petición repetida devuelve el recibo guardado; una fecha o un responsable corregidos cambian la misma cita y el contacto al que va unida. Muestra quién se encarga y la frase de la que sale. Si la mueves o la cierras aquí, vuelve a Talos, que actualiza el acta y el plazo de Kafka. La cita abre el punto exacto del acta.
- Recordatorios repetidos y reprogramables desde su fila; los seguimientos de contactos se reprograman en todas las agendas. Los envíos que quedaron pendientes se reanudan solos.
- Cada entrada abre su registro exacto en la app de origen. Una persona o un contexto muestra los registros relacionados de la familia.

**Importar, exportar y copias**
- **Importar contactos** previsualiza e importa archivos `.vcf` (vCard 2.1, 3.0 y 4.0). Busca coincidencias por identificador de la app, correo, teléfono o nombre exacto único. Rellena los campos vacíos de la ficha y añade los datos de contacto que faltan.
- **Exportar contactos** descarga los contactos seleccionados en vCard 4.0. También puedes descargar uno desde la ficha de la persona.
- **Ajustes** exporta e importa una copia JSON de la agenda, los compromisos, regalos, fechas señaladas y contextos. La importación crea fichas de persona nuevas y omite los alias que ya están en uso. Véase el [alcance de la copia](docs/API.md#json-backups).

**En segundo plano**
- Una pasada cada hora envía al resumen familiar los avisos pendientes sobre compromisos vencidos o que vencen hoy, recordatorios de hoy, cumpleaños y fechas señaladas durante la semana previa y el mismo día, relaciones que se enfrían y contextos. La clave de cada aviso queda registrada cuando lo acepta el hub. Otra pasada cada hora envía las ideas de regalo guardadas antes de cada cumpleaños (21 días por defecto). En **Ajustes** puedes gestionar los avisos habituales y los plazos de regalo y enfriamiento.
- Cada 30 minutos, la app consulta la pasarela de correo del hub para buscar mensajes enviados desde los alias de correo de personas sin archivar. Anota en el historial la fecha, el canal y el asunto y omite el correo masivo. La consulta pide solo metadatos de los mensajes. En **Ajustes** se puede desactivar la sincronización o ejecutarla en el momento.
- Cuando Faustus entrega lotes de WhatsApp, la app registra por defecto un contacto por persona identificada y día sin guardar el texto de los mensajes en el historial. Se configura en **Ajustes** o con `whatsapp_last_contact` en `/api/settings`. La app consulta cada minuto si hay actas nuevas en el hub. `people_from_minutes` puede anotar reuniones para asistentes que ya estén en la agenda.

## Cómo se ejecuta

Requiere Node.js 22.13 o posterior con `node:sqlite` y FTS5 integrados. La instalación habitual funciona sin Docker.

```sh
git clone https://github.com/Luissalet/PeoplesHoard.git
cd PeoplesHoard
npm install
npm run build
npm start   # http://127.0.0.1:5182
```

`npm run open` arranca el servidor y abre el navegador en Windows. `npm run dev` ejecuta la API y Vite a la vez. El servidor escucha en `127.0.0.1`. Con `npm start` busca un puerto libre hasta 100 puertos por encima del preferido, salvo con `PORT_STRICT=1`. Para elegir el puerto de API con `npm run open` o `npm run dev`, usa `PORT` sin definir `PEOPLE_PORT` para que el lanzador pueda pasar a la API el puerto seleccionado.

| Variable | Para qué sirve |
| --- | --- |
| `PEOPLE_PORT` / `PORT` | Puerto preferido de la API (por defecto `5182`). `PEOPLE_PORT` tiene prioridad. |
| `PORT_STRICT=1` | Exigir el puerto preferido con `npm start`. |
| `VITE_PORT` | Puerto preferido de la interfaz de desarrollo (por defecto `5173`). |
| `PEOPLE_API_PORT` | Puerto de la API para el proxy de Vite al arrancarlo por separado (`npm run client`). `npm run dev` lo configura automáticamente. |
| `PEOPLE_DATA_DIR` | Carpeta de datos (por defecto `./data`, ignorada por git). |
| `PEOPLE_ALLOWED_HOSTS` | Nombres de host extra aceptados tras un túnel, separados por comas, exactos o `*.sufijo`. |
| `PEOPLE_MAIL_AUTO=0` | Desactivar la pasada periódica de correo para el último contacto. |
| `PEOPLE_COMMITMENTS_AUTO=0` | Desactivar el barrido en segundo plano que lee actas de reuniones. |
| `HOARD_HUB_URL` / `HOARD_EVENTS=0` | Indicar la URL del hub o desactivar el envío de eventos. La URL de reserva es `http://127.0.0.1:8810`. |
| `HOARD_HUB_DATA_DIR` / `HOARD_LINK_DIR` | Indicar dónde buscar el archivo con la URL del hub si no se ha definido `HOARD_HUB_URL`. |
| `PEOPLE_URL`, `PEOPLE_TOKEN_FILE` / `PEOPLE_TOKEN` | Puente MCP. Indica la URL HTTP de bucle local si la app ha elegido otro puerto. Usa la ruta al archivo del token de la app o define el token directamente. |
| `HOARD_SKILLS=0` | Ocultar las herramientas y los prompts de skills en MCP. |
| `HOARD_COPILOT=0` | Desactivar el botón y las rutas del copiloto de Faustus. |
| `PEOPLE_FAUSTUS_URL` / `HOARD_FAUSTUS_URL`, `HOARD_FAUSTUS_TOKEN` | Cambiar la URL del servidor del copiloto y su token opcional. La URL específica de la app tiene prioridad. |

Para instalar la app como PWA en un navegador compatible, usa HTTPS en el túnel privado y añade su nombre de host a `PEOPLE_ALLOWED_HOSTS`. El service worker también funciona en localhost y `127.0.0.1`. Las peticiones de API siguen necesitando el servidor.

## Conectar un asistente (MCP)

`server/mcp.js` (`npm run mcp`) es un puente MCP por stdio hacia la app en marcha. La app abre la base de datos y sirve las herramientas nativas. Por defecto, el puente usa el puerto preferido y busca `mcp-token` en `PEOPLE_DATA_DIR` o en la carpeta `data/` del repositorio.

```json
{
  "command": "node",
  "args": ["C:/ruta/a/peoples-hoard/server/mcp.js"],
  "env": { "PEOPLE_URL": "http://127.0.0.1:5182", "PEOPLE_TOKEN_FILE": "C:/ruta/a/peoples-hoard/data/mcp-token" }
}
```

`faustus-plugin.json` describe la app para Faustus. `GET /api/agent/tools` lista las 57 herramientas nativas y sus esquemas. `POST /api/agent/call` las ejecuta con el token de la app. Véase [`docs/API.md`](docs/API.md) para las rutas REST.

| Área | Herramientas |
| --- | --- |
| Personas | `find_people`, `get_person`, `list_people`, `upsert_person`, `add_alias`, `add_fact`, `find_duplicate_people`, `merge_people`, `delete_person`, `person_date_add`, `person_date_remove` |
| Historial | `log_interaction`, `search_interactions`, `export_interactions` |
| Recordatorios y agenda | `add_reminder`, `complete_reminder`, `upcoming`, `people_nudges` |
| Compromisos | `commitments_list`, `commitment_add`, `commitment_update`, `commitment_done`, `commitment_drop`, `commitments_review`, `commitments_digest`, `commitments_ingest_minutes`, `commitments_extract_text`, `commitments_from_messages`, `commitments_import_talos`, `commitment_deliver` |
| Preparación | `prepare_person_chat`, `prepare_to_meet`, `people_from_minutes` |
| Correo y regalos | `contacts_sync_mail`, `gift_idea_add`, `gift_ideas`, `gift_watch` |
| Contextos | `context_list`, `context_get`, `context_create`, `context_capture`, `context_item_add`, `context_item_update`, `context_item_remove`, `context_upcoming` |
| vCard | `import_people_vcard`, `export_people_vcard` |
| Propuestas | `proposal_open`, `proposal_add`, `proposal_ready`, `proposal_list`, `proposal_get`, `proposal_decide`, `proposal_undo`, `proposal_document` |
| Desde otras apps | `contact_receive`, `agenda_receive`, `person_photo_set`, `person_things` |

Las búsquedas por nombre pueden devolver candidatos ordenados o señalar ambigüedad. Las instrucciones de las herramientas indican al asistente que confirme la fusión o el borrado con la persona antes de ejecutarlos.

## Conexión con Faustus y la familia Hoard

- **Copiloto**. El botón de Faustus abre el asistente en un panel lateral. Faustus guarda la conversación y la app la retransmite junto con la página, los filtros, la persona y el editor activos. Tras cada turno, la app actualiza los datos y conserva los borradores. Las ediciones parciales de la persona solo envían los campos modificados.
- **Hub**. Gestiona los eventos, el resumen diario, las peticiones al modelo para preparación y extracción, la pasarela de correo, las actas de reuniones y los vigilantes de productos. La agenda familiar (`GET /api/family/agenda`) incluye cumpleaños, fechas señaladas, recordatorios abiertos, seguimientos según cadencia, compromisos abiertos con fecha y planes y pendientes con fecha de los contextos. Las funciones principales de la agenda de contactos funcionan sin el hub.
- **Materiales**. `x-family.materials` declara lo que tiene la app (personas, contextos, compromisos, ideas de regalo, recordatorios y cosas apuntadas), lo que acepta y lo que entrega. `GET /api/family/things` las lista, `/api/family/things/preview` enseña su contenido y `/api/family/material` las exporta en vCard, JSON, Markdown o iCalendar. Acepta contactos, tareas, plazos, calendarios, fotos, enlaces y productos de cualquier otra app: `contact_receive` completa a la persona que coincide, `agenda_receive` convierte un plazo en un recordatorio que sigue a su origen, un enlace o un producto llevado a una persona puede quedar como idea de regalo, cualquier cosa llevada a una persona se guarda en **Cosas vuestras** y un documento, una imagen o una pieza llevados a un compromiso preparan su entrega.
- **Gestos**. La barra espaciadora enseña cualquier persona, compromiso, contexto o cosa sin abrirla. Ctrl K busca en todas las apps y ofrece qué hacer con lo que hay delante. Las cosas se arrastran entre apps y a la bandeja común.
- **Skills**. `faustus-plugin.json` indica `personal-crm-follow-ups` y `hoard-meeting-prep`. Si el puente encuentra copias locales junto al archivo del token de la app, expone también `skills_list`, `skill_read` y los prompts `skill-<slug>`.
- **Backend de conocimiento (comparación en sombra)**. El ajuste `knowledge.backend` vale `local` (por defecto), `shadow` o `mopple`; se cambia con `POST /api/settings` y `{ "knowledge": { "backend": "shadow" } }`. Con `local` no cambia nada: `find_people` lo responde solo esta app y no se ejecuta nada más. Con `shadow`, `find_people` sigue respondiendo desde la agenda local y la misma consulta se hace también en segundo plano a Mopple's Hoard (un único trabajador, cola de 16, plazo de 5 s, sin bloquear ni hacer fallar la búsqueda), limitada a lo que importó esta app (elementos `hoard://people/person/`, esfera personal). Cada comparación es una línea de `mopple-shadow.jsonl` en la carpeta de datos (solo ids, solape, recuentos, tiempos y un hash corto de la consulta, nunca la consulta, nombres, notas ni datos; con tope de 2000 líneas). `GET /api/health` y `GET /api/settings` devuelven un bloque `knowledge` (`backend`, `effective`, `comparisons`, `mean_overlap`, `errors`, `last_error`, `mopple_reachable`, `dropped`). `mopple` añade coincidencias por significado al buscador y a `find_people`, conserva las fichas y filtros locales y prioriza los nombres exactos. Si falla, la búsqueda local sigue disponible.
- **Direcciones de la familia**. Las fichas de personas y contextos, los compromisos, regalos, elementos de contexto, alias, datos, contactos, recordatorios, cumpleaños y fechas señaladas tienen dirección `hoard://people/<tipo>/<id>`. Al abrirla, People da el foco al elemento y lo resalta durante cuatro segundos. También abre las secciones plegadas que lo contienen. Si el elemento se ha borrado, ofrece volver a su lista.
- **Relacionado en la familia**. La última sección de la ficha consulta la memoria central en la esfera personal con el nombre completo guardado. La página envía la dirección y el límite de resultados. La ficha archivada y los nombres que carecen de términos distintivos omiten la consulta. El indicador junto al nombre baja hasta la sección, que muestra resultados agrupados por aplicación. Una consulta lenta muestra su progreso. Los fallos de la memoria tienen un aviso y un botón para reintentar.
- **Lo que ya sabe la memoria**. Encima de «Relacionado», el mismo panel enseña lo que la memoria central tiene de la persona: nombres, datos con fecha, cifras que no cuadran y notas, y admite una nota nueva. Se pregunta solo con el nombre completo, y nunca por una persona archivada.
- **Propuestas**. Con `proposal_open`, la cabecera `X-Hoard-Mode: propose` o `_mode: "propose"`, lo que escribe un agente queda aparte en `proposals.db`, como diferencias. `upsert_person`, `add_fact`, `add_alias`, `add_reminder`, `complete_reminder`, `reminder_reschedule`, `gift_idea_add`, `person_date_add` y `person_date_remove` se convierten en cambios de la ficha; las demás herramientas se guardan enteras y se ejecutan al conservarlas. El Hub reúne las propuestas de todas las apps.
- **Enlaces de la familia**. Las direcciones `hoard://…` se abren a través del Hub desde «Relacionado» y desde el historial, la línea de tiempo, los recordatorios, las ideas de regalo, los contextos y la preparación de una reunión. El resumen y las notas muestran las direcciones enlazadas debajo del texto guardado. En las fichas archivadas se muestran como texto.

## Datos y seguridad

- Por defecto, `data/peoples-hoard.db` es una base SQLite en modo WAL con migraciones versionadas e índice de texto completo sobre nombres, apodos, alias, resúmenes, notas y datos. La app crea `mcp-token` en la misma carpeta y reutiliza un token válido entre arranques. Git ignora la carpeta `data/` por defecto.
- Un alias (tipo + valor) pertenece a una sola persona. Los correos y teléfonos se comparan en forma normalizada.
- El servidor escucha en bucle local. El filtro de peticiones comprueba los hosts, los orígenes y los metadatos de navegación. Admite los nombres de bucle local y `PEOPLE_ALLOWED_HOSTS` y permite la navegación normal entre sitios en la ventana principal y el panel integrado de Faustus reconocido.
- Los cumpleaños se guardan como `YYYY-MM-DD` o `--MM-DD` cuando se desconoce el año. La agenda muestra los cumpleaños del 29 de febrero el día 28 en años no bisiestos. El `.ics` usa el 29 de febrero para esos cumpleaños.

## Estructura del proyecto

| Ruta | Contenido |
| --- | --- |
| `server/` | API Express, acceso a SQLite, personas, alias, duplicados, interacciones, compromisos, sincronización de correo, regalos, contextos, agenda, exportación de calendario, puente MCP |
| `server/hoard-commons/`, `server/hoard-link.js` | Código común de la familia Hoard incluido tal cual; no se edita aquí |
| `client/` | React 19 + Vite + Tailwind v4 (Personas, Persona, Agenda, Compromisos, Contextos, Historial, Ajustes) |
| `docs/` | Referencia de la API y documentación del historial |
| `scripts/` | `launch.mjs`, `dev.mjs` |
| `tests/` | Suites de `node:test` |

```sh
npm test         # node --test tests/*.test.js
npm run build    # vite build -> dist/
```

Las pruebas usan carpetas de datos temporales y nunca tocan `data/`.

Licencia: MIT (véase `LICENSE`).

La sonda de solo lectura `people_link_health` admite una llamada HTTP autenticada sin argumentos y devuelve el ID y el estado de la app sin consultar contactos ni correo.
