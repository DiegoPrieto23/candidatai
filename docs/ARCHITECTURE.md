# Arquitectura

## Idea central

La app hace todo lo determinista: guardar, deduplicar, filtrar, puntuar, detectar contenido
sospechoso, renderizar documentos y llevar el seguimiento. **El agente de IA del usuario** hace lo
que necesita criterio o redacción, llamando a la interfaz para agentes de la app (MCP o CLI).
La app nunca llama a un modelo y no depende de ningún proveedor.

```
                  ┌──────────────────────────────────────────────┐
  Tú ──── UI ─────┤  FastAPI  ─┐                                 │
  (React)         │            ├──► services/ ──► SQLite (data/) │
  Tú ─ tu agente ─┤  MCP     ──┤        │                        │
  (Claude Code,   │  CLI cai  ──┘        ├──► docxtpl + LibreOffice│
   Codex, …)      │                     ├──► embeddings locales  │
                  │  worker ────────────┘   (scheduler, ingesta) │
                  └──────────────────────────────────────────────┘
```

## Capas

| Capa | Responsabilidad | Regla |
|---|---|---|
| `app/models` | Tablas SQLAlchemy | Sin lógica |
| `app/schemas` | Modelos Pydantic de entrada/salida, incluidos los que rellena el agente | Única definición de cada esquema |
| `app/services` | Toda la lógica de negocio | Se prueba aquí; no conoce HTTP, MCP ni CLI |
| `app/api` | Endpoints REST para la UI | Solo traduce HTTP ↔ servicios |
| `app/mcp` | Herramientas MCP para agentes | Solo traduce MCP ↔ servicios; valida con Pydantic |
| `app/cli.py`, `cli_commands.py` | CLI `cai`, con modo `--json` equivalente a la MCP. `cli.py` es la raíz y no carga la app: `cai --help`, `cai start` (que solo arranca y vigila la API y el worker) y `cai serve` arrancan rápido; el resto de comandos están en `cli_commands.py`, que se carga al pedir uno | Solo traduce CLI ↔ servicios |
| `app/services/tasks.py`, `worker.py` | Cola de tareas en BD y worker (`cai worker`, APScheduler): scores, recálculos, ingesta diaria, alertas por correo y caducidad de resúmenes | Ejecuta servicios; nunca un LLM |
| `app/services/ingestion/` | Conectores de ATS y portales, filtro previo y ejecución de fuentes (fase 09); `email/`: alertas por correo (09b) | Solo endpoints públicos documentados; IMAP en solo lectura; guardan con el mismo servicio que el alta manual |
| `app/services/capture.py` | Captura desde la extensión: token (solo su hash en `data/`) y alta o compleción de la oferta (09b) | Todo lo capturado es no confiable: pasa por la detección de riesgo |
| `app/services/platforms.py`, `summaries.py` | Identidad de oferta por plataforma (`platform` + `external_id`) y ofertas resumen en `pending_detail`: «Por completar» en la Bandeja y caducidad (09b) | Sin red ni agente |
| `app/services/process.py`, `tracking.py`, `calendar_ics.py` | Ficha de proceso (hitos con su evento, contactos, notas, documentos usados), seguimientos vencidos, próximos hitos, kanban y calendario iCalendar escrito a mano (fase 10) | Nada cambia de etapa sin evento; el calendario no sale de `127.0.0.1` |
| `app/services/skill_gaps.py`, `skill_aliases.py` | Huecos de skills agregados de las ofertas, marcas del usuario y alias añadidos desde la UI (fase 14) | Recalcula la cobertura sin escribir; el único que escribe `config/skill_aliases.yaml` (ruamel.yaml, conserva comentarios) |
| `app/services/liveness.py`, `reposts.py`, `signals.py`, `search_titles.py`, `ingestion/discover.py` | ¿Sigue abierta? (URL o API del ATS; si la página bloquea, «no se sabe», sin abrir un navegador), caducidad por antigüedad, republicadas (`job_sightings`), señales en `jobs.signals`, títulos para `broaden-search` y descubrimiento de tableros de ATS (fase 16) | Nunca cierran una oferta ni añaden fuentes sin el usuario; LinkedIn no se comprueba |
| `app/services/site_icons.py` | Iconos de los portales y empresas de «Dónde buscar»: la app los descarga una vez, los guarda en `data/icons/` y los sirve (`GET /sources/{id}/icon`), así que el navegador no visita cada web (fase 35). La API no espera a la descarga: responde con lo que haya y lo descarga en un hilo aparte, una vez por web | Lectura pública sin cookies, nunca a la red local ni a LinkedIn; solo imágenes de mapa de bits, nunca SVG |
| `app/services/agent_launch.py`, `agent_runs.py`, `agent_runner.py`, `agent_requests.py` | Botones «en tu agente»: terminal; en segundo plano desde el worker con solo las herramientas de la acción, de una en una o varias a la vez (25.4), y cola de encargos (fase 19). `agent_costs.py` y `assess_threshold.py`: coste por acción, agente, modelo y oferta, y umbral antes de valorar (25.4). `assistant.py`: «Asistente», en la ayuda del portal; guarda el texto, lo envía como ejecución o como encargo y recoge la respuesta (42.2) | Lanzan el agente que ya usas, nunca un modelo; las órdenes son una lista cerrada; solo la UI lanza |
| `frontend/` | UI | Solo habla con la API |
| `.agents/` | Skills, roles y manifiesto, sin nada específico de un proveedor | Fuente única; lo nativo se genera |

## API REST para la UI

`app/api/` expone lo que necesita la UI; la lógica sigue en `app/services/`:

| Método y ruta | Para qué |
|---|---|
| `GET /status` | Recuentos por etapa (cabecera) |
| `GET /jobs?stage=&q=&sort=&dir=&limit=&offset=&ids=` | Bandeja: filtro por etapa, por ids (`ids`, hasta 500: un grupo del resumen de una valoración), búsqueda en título y empresa, orden por fecha de alta, score o salario anualizado (`sort`: `date`, `score` o `salary`; `dir`: `asc` o `desc`; sin el dato, al final), paginación con `total`; cada fila lleva `salary` |
| `GET /jobs/{id}` | Ficha: metadatos, texto original, extracción vigente, eventos y aviso de inyección |
| `GET /jobs/{id}/match` | Match vigente (lo recalcula si está desfasado), igual que `get_match` |
| `GET /jobs/{id}/requirements` | Requisitos de la oferta cruzados con el perfil, igual que `get_requirements_coverage` |
| `GET /triage` | Ofertas en `pending_triage` con extracción y match, mayor score primero; calcula los que falten |
| `POST /jobs/url`, `POST /jobs/text` | Alta (mismos servicios que `add_job_from_url` y `add_job_from_text`) |
| `POST /jobs/{id}/events` | Eventos del usuario (actor `user`): nota, aprobar, descartar con `reason` obligatorio, reabrir… |
| `GET /templates`, `GET /templates/{id}/preview.png` | Plantillas de CV (como `list_cv_templates`) y la miniatura de cada una |
| `GET /jobs/{id}/cv` | CV vigente de la oferta (`cv: null` si no tiene): contenido, verificación y renders con avisos, páginas, cobertura, `selected` y `template_changed` |
| `POST /documents/{id}/renders` | Otro render del mismo contenido con otras `CvRenderOptions` (actor `user`, sin IA) |
| `POST /renders/{id}/select` | Marca el render que se enviará (uno por CV; sin evento ni cambio de etapa) |
| `GET /renders/{id}/pdf`, `GET /renders/{id}/docx` | Ficheros del render |
| `GET /profile/photo`, `GET /profile/photo/file`, `GET /profile/photo/original`, `PUT /profile/photo`, `DELETE /profile/photo` | Foto del CV (solo la UI): el recorte encuadrado en el navegador como `data/photo.*`, la original (`data/photo-original.*`) y el recuadro (`data/photo-crop.json`) para volver a encuadrar |
| `GET /profile/suggestions`, `POST /profile/suggestions/{id}/used`, `POST /profile/suggestions/{id}/discard` | Propuestas de tu agente para el perfil (hoy, el resumen en inglés, de `save_profile_suggestion`), solo desde la UI. Usarla la pasa al formulario; el perfil cambia con «Guardar» |
| `GET /uploads`, `POST /uploads`, `DELETE /uploads/{name}` | «Mi CV»: CVs subidos a `data/uploads/` (máximo 10 MB, nombre saneado, nunca se sobrescribe), con el nombre que tendrá la plantilla (`template_name`), y la plantilla creada desde cada uno, si la hay (por sha256 del `source.*`) |
| `GET /templates/{id}/source.png`, `GET /templates/{id}/preview-real.png` | Primera página del original importado y la plantilla con el perfil real (en caché por plantilla y versión del perfil) |
| `GET /sources`, `POST /sources` | Página «Dónde buscar → Empresas con portal propio»: fuentes con conector (empresas con portal propio y portales) con su última ejecución; alta (`exists` 409 si ya está). Una empresa se da de alta con `name` y `url` (su web de empleo): `ingestion/resolve.py` deduce el ATS y, si no reconoce ninguno, la guarda como plataforma `agent_browse` |
| `POST /sources/platforms` | «Añadir plataforma» (búsqueda con navegador): `AgentBrowseSource`; `exists` 409 si ya hay una con ese nombre. LinkedIn se crea siempre desactivada |
| `GET /prompts/pending`, `POST /prompts/{id}/answer` | Avisos al usuario (captcha, login…) para el pop-up global; contestar `{outcome: done\|skipped}` |
| `POST /sources/test`, `POST /sources/{id}/test` | Prueba una fuente nueva o guardada sin guardar nada: «12 ofertas encontradas, 3 tras filtros». Con solo `name` y `url`, deduce antes el ATS y lo devuelve en `resolution`. Un fallo de la fuente es 200 con `errors` |
| `POST /sources/{id}/locations` | Lugares a los que se limita una empresa («Solo Madrid»); vacía, todos |
| `POST /sources/{id}/run`, `POST /sources/{id}/active` | Ejecuta ya la fuente (lo nuevo, a `pending_extraction`) o la activa/pausa en la ingesta diaria |
| `GET /alerts`, `POST /alerts/poll` | «Por completar»: ofertas resumen (`pending_detail`) con su prefiltro, primero las que pasan; leer ya el correo desde «Alertas por correo» (como `cai alerts poll`). Descartar va por `POST /jobs/{id}/events` |
| `GET /capture/extension`, `POST /capture/pair` | «Dónde buscar → Botón del navegador»: id, versión y carpeta de la extensión y si hay token; «Conectar» crea un token nuevo que la UI pasa a la extensión (solo la UI) |
| `POST /capture` | Botón «Enviar a CandidatAI» (la extensión, no la UI): exige el origen de la extensión (403) y su token (401; 503 si no hay); completa un resumen, reconoce una oferta ya guardada o da de alta una nueva (`services/capture.py`) |
| `DELETE /templates/{id}`, `GET /templates/hidden`, `POST /templates/{id}/restore` | Eliminar una plantilla tuya la borra con el CV del que salió; eliminar una de la app (`templates/`) la quita de tu lista en `data/templates-hidden.json` (no se borra del programa, para que los CVs ya hechos y las plantillas de respaldo sigan funcionando) y `restore` la devuelve. Lo que ve el agente (`list_cv_templates`) no incluye las eliminadas |
| `GET /templates/default`, `POST /templates/{id}/default` | Plantilla por defecto del perfil vigente; fijarla edita solo esa clave de `data/profile.yaml` (con ruamel.yaml, conserva comentarios) e importa la versión nueva |
| `GET /jobs/duplicates`, `POST /jobs/duplicates/erase` | Las duplicadas guardadas antes de la fase 47 (ya no se crean), con su original, y borrar las de la vista previa que no tienen nada propio (solo la UI, `job_ids`), tras copiar la base de datos; sus publicaciones pasan a la original |
| `POST /jobs/{id}/erase`, `POST /data/erase` | Borrar una oferta con todo lo suyo, o todas (solo la UI; `confirm`: el nombre de la empresa o «BORRAR»), tras copiar la base de datos en `data/backups/`. Ver `DATA_MODEL.md` (`events`) |
| `GET /board` | Kanban (fase 10): tarjetas de `approved` a `closed` (las cerradas, solo las que llegaron a aprobarse; las 50 más recientes, con `closed_by` y `reached`: hasta dónde llegó antes de cerrarse, `before_applying`, `applied`, `interview` u `offer`, como en el embudo; la ficha de la oferta lleva lo mismo) y los movimientos posibles (eventos del usuario por etapa de origen y destino) |
| `GET /followups`, `GET /upcoming?days=` | Seguimientos vencidos y próximos hitos (como `list_followups_due` y `list_upcoming`) |
| `GET /calendar?start=&end=` | Página «Calendario»: todos los hitos (también hechos, cancelados y de procesos cerrados) y los plazos de las ofertas sin enviar, entre dos días incluidos. Solo para la UI: sin herramienta MCP |
| `GET /stats/flow?since=` | «¿Cómo van mis candidaturas?», en la portada y en «Resultados»: los pasos y, de cada candidatura enviada, dónde se quedó y cómo está ahora |
| `GET /stats/funnel?since=` | Página «Resultados» (fase 10.2): lo mismo que `get_funnel_stats` |
| `GET /stats/calibration?since=&min_cases=` | Sección «¿Acierta el encaje?» de Resultados (fase 20): lo mismo que `get_calibration` |
| `POST /jobs/{id}/check-open`, `POST /jobs/{id}/still-open` | ¿Sigue abierta? (fase 16): comprueba ahora (`{force}`; si la última es reciente, la devuelve) y «Sigue abierta» (quita el aviso). Solo desde la UI (`require_ui`); descartar va por `POST /jobs/{id}/events` con el motivo `closed` |
| `GET /skills/gaps?days=` | «Mi perfil → Habilidades por desarrollar» (fase 14): lo mismo que `get_skill_gaps`, más las skills del perfil para «Es lo mismo que…» |
| `POST /skills/aliases`, `POST /skills/marks` | «Es lo mismo que…» (`{skill, profile_skill}`: añade el sinónimo a `config/skill_aliases.yaml` y encola `rescore_all`; 422 si ya apunta a otra skill o el perfil ya la cubre) y «La tengo» / «No la tengo» (`{skill, status: have\|gap\|null}`). Solo desde la UI, como `POST /agent/launch` |
| `GET /jobs/{id}/process` | Ficha de proceso: envío y canal, seguimiento, hitos, contactos, notas y CV enviado o seleccionado |
| `POST /jobs/{id}/milestones`, `POST /milestones/{id}`, `POST /milestones/{id}/status` | Crear un hito (entrevista y prueba registran su evento; 409 si no es válido en la etapa), editarlo y marcarlo como hecho o cancelado |
| `POST /jobs/{id}/contacts`, `POST /contacts/{id}`, `POST /contacts/{id}/delete` | Contactos del proceso (por POST: CORS sigue con GET y POST) |
| `GET /milestones/{id}/ics`, `GET /calendar.ics[?download=true]` | Un hito como `.ics` para importar y el feed con los hitos futuros (suscripción desde clientes de escritorio; en Google, importando el fichero) |
| `GET /jobs/{id}/cover-letter`, `POST /jobs/{id}/cover-letter/brief` | Sección «Carta de presentación» (fase 08c): indicaciones de la oferta y del perfil, límite resuelto, carta vigente con su TXT, renders y plantillas con diseño de carta; guardar las indicaciones de la oferta |
| `POST /jobs/{id}/cover-letter`, `POST /cover-letters/{doc}/renders`, `GET /cover-letters/{doc}/text` | Retocar la carta a mano (documento nuevo «Editada a mano», sin verificar), renderizarla con otro diseño, foto o color, y descargarla en TXT (UTF-8, `\r\n`, nombre ASCII). La selección y los PDF y DOCX van por `/renders/{id}/…` como en el CV |
| `GET /jobs/{id}/package`, `POST /jobs/{id}/answers` | Paquete de candidatura (fase 10.3): CV elegido (enviado o seleccionado, con enlace al PDF), últimas respuestas de screening y carta vigente con su render seleccionado y su texto plano (`PackageCoverLetter`); la edición del usuario crea un documento nuevo «Editadas a mano» (409 fuera de `approved`/`cv_ready`). Nada envía |
| `GET /jobs/{id}/apply`, `POST /jobs/{id}/apply/prepare` | Candidatura asistida (fase 11): el último intento (campos, avisos, botón que se pulsará, tarea pendiente del worker) y qué haría «Preparar» (rellenar u, en LinkedIn y en los portales de empleo, solo abrir; `portal` con su nombre); preparar encola el rellenado (202) y admite `{form_url}` para rellenar el formulario de la empresa. Nada envía |
| `POST /apply/{id}/rescan`, `POST /apply/{id}/focus`, `POST /jobs/{id}/apply/manual-done` | «Volver a revisar» (nunca tras un clic de envío), «Terminar a mano» y «Marcar como enviada» (`applied_manually`) |
| `POST /agent/runs`, `GET /agent/runs[/{id}]`, `POST /agent/runs/{id}/cancel`, `POST /agent/runs/{id}/open` | En segundo plano (fase 19): encolar (202), seguir, cancelar y «Abrir en terminal» (retoma la sesión). Los POST, solo desde la UI |
| `GET /agent/runs/{id}/assessment-summary` | El resumen de una valoración en segundo plano: qué pasó con cada oferta que tocó la ejecución (fase 54.2). Solo para la UI: sin herramienta MCP |
| `POST /agent/assistant/job-question/{job_id}` | Responder una «Pregunta pendiente» de la valoración desde la ficha (fase 54.4): guarda la respuesta (`job_question_answers`) y se la pasa al Asistente, que propone el cambio del perfil y vuelve a valorar. Solo la UI |
| `GET /agent/runs/{id}/events?after=<seq>` | La conversación de una ejecución sin ventana (fase 48.1a): lo nuevo desde `after`, para el panel del aviso, con sus preguntas y permisos (48.1b) y `reply`: qué pasa si se le escribe (48.1c). Solo para la UI: sin herramienta MCP |
| `POST /agent/runs/{id}/messages` | Escribirle al agente (fase 48.1c): mientras trabaja, se le pasa con su siguiente herramienta; al terminar, la misma ejecución vuelve a la cola retomando su sesión (Claude Code, OpenCode). Solo desde la UI |
| `GET /agent/permission-rules`, `DELETE /agent/permission-rules/{id}` | Lo permitido «siempre en este proyecto» desde el panel (fase 48.1b) y quitarlo (solo desde la UI). Los permisos se contestan con `POST /prompts/{id}/answer` (`answer`: `once`, `always` o `deny`) |
| `PUT /agent/window-preference` | «Abrir en una ventana» (fase 48.1a): sin él, el botón principal lanza sin ventana lo que puede (`portal` de cada acción en `GET /agent`, con `open_in_window`). Solo desde la UI |
| `GET /agent/agents`, `PUT /agent/preferences` | Agentes, preferencias y agente efectivo por acción; guardar las preferencias (fase 24.4, solo desde la UI) |
| `GET /agent/requests`, `POST /agent/requests`, `POST /agent/requests/{id}/cancel` | Cola de encargos para tu próxima sesión (fase 19). Los POST, solo desde la UI |
| `POST /apply/{id}/fill-page` | «Rellenar esta página»: rellena la pestaña que tienes delante, nunca una del portal ni de LinkedIn (202). Nada envía |
| `POST /apply/{id}/submit` | **La única puerta al envío**: `{company_confirmation, reviewed_at}`; comprueba el nombre de la empresa, la versión revisada y que no falta nada, emite la confirmación de un solo uso y encola el envío (202). El token nunca sale por la API |
| `GET /apply/{id}/screenshot/{review\|confirmation}`, `POST /browser/open` | Capturas del intento (desde `data/applications/`) y «Abrir navegador» |

- `cai serve` escucha solo en `127.0.0.1`; CORS solo para `http://127.0.0.1:5173`. La extensión de
  captura no lo necesita: sus `host_permissions` la eximen, y `POST /capture` exige su origen y token.
- Errores con el mismo formato que la interfaz para agentes (`{ok: false, error: {type, message,
  details}}`): 404 `not_found`, 409 `invalid_transition`, `later_events` o `exists`, 413 `too_large`, 422
  validación, `page_unavailable` (no se pudo abrir la página de una oferta) o `linkedin_url` (una
  oferta de LinkedIn, que no se descarga), 503 BD sin migrar o sin conversor a PDF (`pdf_unavailable`). Las rutas de la
  candidatura asistida añaden el código del servicio en `details` (`field: "code"`: `busy`,
  `stale`, `company_mismatch`, `invalid_url`…).
- Los ficheros solo se sirven desde `data/cvs/` (renders), `data/applications/` (capturas de la
  candidatura asistida; no todo `data/`, que también guarda
  secretos como el token de captura de la 09b) y desde las carpetas de plantillas (previews): la ruta guardada se resuelve y se comprueba que queda dentro antes de abrirla; si no,
  404.
- La ficha devuelve el texto original **sin** el envoltorio `<untrusted_job_posting>`: lo lee una
  persona y React lo pinta como texto. El envoltorio es para los agentes (`get_job`).
- Las llamadas de la UI no se auditan en `mcp_calls`: esa tabla registra a los agentes.
- El cliente del frontend se genera desde el OpenAPI (`pnpm gen:api`, que lo lee de `cai openapi`) y se versiona
  (`frontend/src/api/`); un test del backend falla si se queda desfasado.

## Etapas de una oferta

```
found ─► pending_extraction ─► pending_triage ─► approved ─► cv_ready ─► applied ─► in_process ─► closed
  └─► pending_detail ─┘   (fase 09b: ofertas «resumen» de alertas, hasta completarlas)
                  │                   │              │           │
              [agente]            [Tú en UI,     [agente:     [Tú confirmas
             rol extractor        con ayuda de   redactor +   en la UI]
                                  assess-fit] verificador]
```

- Las etapas marcadas [agente] se quedan en cola hasta que ejecutas el skill correspondiente en tu
  agente, o hasta que una tarea programada de tu agente lo hace por ti, si tu herramienta lo permite.
- La etapa actual de cada oferta se calcula a partir de sus eventos (`docs/DATA_MODEL.md`). Los
  eventos solo se añaden, salvo al borrar un hito anotado por error (se van los suyos y la etapa
  se recalcula), al «Deshacer» un cambio manual de etapa (se van los eventos de ese cambio, si la
  oferta cuadra sin ellos y no hay otro cambio manual después) y al borrar una oferta entera desde
  la UI, con copia previa de la base de datos.

## Qué hace el agente y qué hace el código

| Tarea | Quién | Por qué |
|---|---|---|
| Descargar ofertas (APIs de ATS, URL, texto pegado) | Código | Determinista y repetible |
| Leer alertas de correo y capturas del botón del navegador | Código | Determinista; nunca entra en los portales |
| Recorrer portales con el navegador (opcional) | Agente, skill `search-jobs` | Solo donde no hay otra vía; con reglas estrictas (POLICIES §8) |
| Deduplicar (huella + similitud difusa) | Código | Determinista |
| Detectar texto oculto y frases de inyección | Código | No depende del agente que se use |
| Extraer la oferta a JSON | Agente, rol `extractor` (modelo rápido) | Necesita comprensión de texto |
| Filtros duros (seniority, ubicación, idioma) | Código | Reglas explícitas en `config/policies.yaml` |
| Score de encaje (embeddings + cobertura de skills) | Código | Medible y evaluable |
| Explicar el encaje y sus riesgos | Agente | Criterio |
| Aprobar o descartar | Tú | Decisión tuya |
| Redactar el contenido del CV | Agente, rol `writer` | Redacción |
| Verificar que no hay nada inventado | Agente, rol `verifier` (distinto del redactor) | Segunda opinión independiente |
| Comprobar evidencias, skills y páginas | Código | Determinista; no se fía del agente |
| Elegir plantilla y foto para una oferta | Código, por reglas; tú puedes cambiarlo en la UI | Configurable y sin coste |
| Renderizar DOCX/PDF, también en otra plantilla o sin foto | Código | Determinista; no hace falta volver al agente |
| Convertir tu CV en plantilla | Agente (mapeo o recreación) + código (construye, sanea, valida y previsualiza) | El agente interpreta el diseño; el código garantiza que funciona |
| Rellenar formularios de candidatura | Código (Playwright) | Determinista, con pausa antes de enviar |
| Enviar | Tú (confirmación en la UI) | Irreversible |

## Fronteras de seguridad (defensa en profundidad)

Las garantías se reparten en capas para que **no dependan de qué agente use cada persona**
(detalle por agente en `docs/AGENTS_COMPAT.md`):

1. **En el código, siempre activas:**
   - Al guardar una oferta se detecta texto oculto en el HTML y frases típicas de inyección
     (`config/injection_patterns.yaml`); se guardan como `risk_flags` y se registra el evento antes
     de que ningún agente la vea.
   - `get_job` entrega el texto envuelto como no confiable y con sus `risk_flags`.
   - Todo lo que devuelve un agente se valida con Pydantic. El CV se rechaza si cita evidencias
     inexistentes, skills fuera del perfil o skills básicas no pedidas.
   - La interfaz para agentes no tiene nada que envíe datos al exterior. Enviar solo ocurre desde
     la UI, con tu clic.
   - Candidatura asistida (fase 11): solo `services/applier/submit.py` pulsa el envío, y solo
     con una confirmación de un solo uso que emite la UI tras escribir tú el nombre de la empresa.
     Mientras se rellena, la página tiene bloqueado el envío. Un test estático lo vigila.
2. **En el agente, cuando lo permite:** el texto crudo solo lo ve el rol `extractor`, configurado
   con las herramientas mínimas (en Claude Code, solo las dos herramientas MCP que necesita; en
   Codex, sandbox de solo lectura). El resto de roles trabaja con datos ya estructurados.
3. **Auditoría:** cada llamada a la interfaz queda en la tabla `mcp_calls`.
4. **Datos personales** en `data/`, fuera del repositorio.

## Candidatura asistida (fase 11)

`services/applier/` rellena formularios de Greenhouse, Lever, Ashby y webs con un formulario
genérico, y se para antes de enviar (POLICIES §5):

```
UI «Preparar candidatura» ─► API prepare ─► tarea apply_fill ─► worker
                                                         │ navegador persistente (data/browser-profile/)
                                                         │ detectar plataforma · guardia (captcha/anti-bot/login)
                                                         │ campos por etiqueta accesible · rellenar · capturar
                                                         ▼
UI revisión (captura, campos, avisos) ◄── application_attempts (ready | needs_user)
   │ «Enviar» + nombre de la empresa
   ▼
API confirm_submission ─► token de un solo uso ─► tarea apply_submit ─► worker
                                                         │ tokens.consume ─► submit.click_submit
                                                         ▼
                                     captura de confirmación + evento applied (evidencia)
```

- El **worker es el único dueño del navegador**: el perfil persistente solo admite un proceso y la
  pestaña rellenada tiene que seguir viva hasta el envío. Todas las llamadas a Playwright pasan por
  un hilo propio (`applier/browser.py`).
- Sin reintentos: las tareas del navegador fallan una vez y quedan registradas; si el worker se
  cierra a medias, no se repiten.
- LinkedIn y webs sin formulario reconocible: solo se abren y el paquete se copia desde
  la ficha.
- No hay herramienta MCP ni comando `--json` para esto, a propósito.

## Ejecución en local (Windows 11)

- Todo nativo con `uv` y `pnpm`, sin Docker: Playwright necesita un navegador visible para que
  inicies sesión y revises formularios, y LibreOffice se usa instalado en el sistema.
- `cai serve` levanta la API, `cai worker` el scheduler y `pnpm dev` la UI. El worker debe estar en
  marcha para la ingesta diaria; si el equipo estaba apagado a esa hora, al arrancarlo ejecuta
  las fuentes pendientes. También para la candidatura asistida: abre el navegador
  visible de las candidaturas (`CAI_BROWSER_CHANNEL=chrome|msedge` usa el navegador instalado).
- Cada agente arranca el servidor MCP solo, según su configuración generada (`.mcp.json` para
  Claude Code, `.codex/config.toml` para Codex…).
- **Modo demo (fase 12.1):** `cai demo seed` (`services/demo.py`) crea `data-demo/` con datos
  ficticios usando los mismos servicios (alta, extracción, filtros, score, eventos, hitos, CVs);
  solo reparte después las fechas de lo automático en las 8 semanas anteriores. La carpeta lleva
  la marca `.demo`: `Settings.demo_mode` la detecta, `get_status` devuelve `demo_mode` y la UI
  muestra un banner. El seed se niega a escribir en `data/` o en una carpeta sin la marca.
  Desde la fase 26.5, `services/demo_extras.py` añade, también por los servicios, lo que dejarían
  el agente y la candidata (cartas, dosieres, correos, entrevistas, oferta recibida, contexto…),
  con el contenido de `demo/<idioma>/seed/extras.yaml`. En una demo, los botones «en tu agente»
  ponen `CAI_DATA_DIR` en la ventana que abren.

## Despliegue futuro (fuera del alcance actual)

SQLite → Postgres cambiando la URL de conexión (las migraciones ya existen), API + worker en
contenedores, y el aplicador Playwright y la interfaz para agentes como componentes locales.
