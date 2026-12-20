# Compatibilidad con agentes

CandidatAI funciona con cualquier agente de IA que pueda **leer y escribir ficheros** y, además,
**hablar MCP o ejecutar comandos**. La configuración nativa de cada agente se genera desde
`.agents/` con `uv run scripts/sync_agents.py`.

Las rutas y formatos de cada herramienta cambian con frecuencia. Si algo de esta tabla deja de
funcionar, corrige el bloque del agente en `.agents/manifest.yaml` (o su emisor en el script),
regenera y actualiza esta página.

## Registro de agentes (fase 24.1)

Qué agentes conoce la app, qué sabe hacer cada uno y si los tienes instalados sale de
`.agents/manifest.yaml`, que el backend lee solo con `app/services/agent_registry.py`:

```
uv run --directory backend cai agents list           # todos, con capacidades y detección
uv run --directory backend cai agents list --json    # lo mismo en JSON (y GET /agent/agents)
uv run --directory backend cai agents doctor         # cuál se usaría hoy, por qué y qué falta
```

| Agente | Licencia | En el manifiesto | Nivel | MCP | Segundo plano |
|---|---|---|---|---|---|
| Claude Code | propietaria | habilitado, configuración generada | A | sí | sí |
| Codex | Apache-2.0 | habilitado, configuración generada, probado (24.6, 1 oferta) | B | sí | todo lo que va en segundo plano salvo `process-jobs` (46, 48.1a) |
| Antigravity CLI | propietaria | habilitado, configuración generada (24.3) | C | sí | no |
| OpenCode | MIT | habilitado, configuración generada (24.3) | B | sí | sí (24.5; el CV y la carta desde la 48.1a) |
| Qwen Code | Apache-2.0 | habilitado, configuración generada (24.3) | B | sí | no |
| Cursor CLI | propietaria | solo compatible vía `AGENTS.md` | C | sí | no |
| GitHub Copilot CLI | propietaria | solo compatible vía `AGENTS.md` | C | sí | no |
| Pi | MIT | solo compatible vía `AGENTS.md` | C | sí | no |
| Gemini CLI | Apache-2.0 | **deshabilitado**: solo con clave de pago o licencia de empresa | C | sí | no |
| goose | Apache-2.0 | solo compatible vía `AGENTS.md` | C | sí | no |

Los datos de Cursor CLI, Copilot CLI, Pi y goose (binario, instalación, licencia, MCP) se
comprobaron en sus webs el 2026-10-16. Copilot CLI 1.0.75 respondió a `copilot --version` en
Windows. Ninguno de los cuatro se ha probado con la app: «compatible vía `AGENTS.md`» quiere decir
que lee las instrucciones del repo y puede usar el servidor MCP o la CLI, con el nivel C de
aislamiento.

La detección busca en el `PATH` el programa de `info.detect` y lo ejecuta (máximo 5 s, sin las
variables de `launch.unset_env`). El resultado se guarda en caché 5 minutos. `--refresh` vuelve a
detectar. `cai doctor` resume lo mismo en su sección «Agentes».

## Matriz

| | Claude Code | Codex (ChatGPT) | Antigravity CLI | OpenCode | Qwen Code | Otros (Cursor, Copilot, Pi, goose…) |
|---|---|---|---|---|---|---|
| Estado | Referencia (se desarrolla con él). Matriz de `cai eval compat` del 2026-10-22 completa, en segundo plano: 53/55 campos, 5/5 valoraciones y 5/5 CVs que pasan `eval cv` | Configuración generada; probado con la matriz el 2026-10-22 con una oferta (11/11 campos, 1/1 valoración, 1/1 CV) | Configuración generada; probado con la matriz el 2026-10-22 (54/55 campos, 5/5 valoraciones; el CV, cortado por el cupo semanal) | Configuración generada y validada con su binario (`debug agent`, `debug skill`); con un modelo local de 20B (`gpt-oss:20b`) en un equipo de 16 GB sin gráfica no terminó la matriz (0/55); sin probar con un modelo en la nube | Configuración generada; `qwen mcp list` la lee; sin probar con un modelo | Sin probar |
| Cuenta | Plan de Claude con Claude Code | Cuenta de ChatGPT con acceso a Codex (CLI, extensión IDE o app), o un modelo local con `--oss` | Cuenta de Google: Google AI Pro o Ultra, o el plan gratuito (cupo semanal) | La de tu proveedor: Ollama, LM Studio, OpenRouter, una API compatible con OpenAI… | Ollama, LM Studio, OpenRouter o una clave de DashScope (el plan gratuito con OAuth cerró el 15/04/2026) | La de cada herramienta |
| Instrucciones | `CLAUDE.md` → importa `AGENTS.md` | `AGENTS.md` | `AGENTS.md` (`GEMINI.md` vacío a propósito) | `AGENTS.md` | `AGENTS.md` (`context.fileName`) | `AGENTS.md` |
| Skills | `.claude/skills/` (generado) | `.agents/skills/` (lo lee directamente) | `.agents/skills/` | `.agents/skills/` (y la copia de `.claude/skills/`, sin duplicar) | `.qwen/skills/` (generado) | `.agents/skills/` si la herramienta sigue el estándar Agent Skills |
| Invocar un skill | `/generate-cv 42` | `$generate-cv 42` | `/generate-cv 42` | Lenguaje natural: "usa el skill generate-cv con la oferta 42" | `/generate-cv 42` | Lenguaje natural |
| Subagentes (roles) | `.claude/agents/*.md` (generado) | `.codex/agents/*.toml` (generado) | Lanza subagentes con las herramientas de la sesión, sin roles generados; para aislar, sesión aparte siguiendo `.agents/roles/<rol>.md` | `.opencode/agents/*.md` (generado, `mode: subagent`) | `.qwen/agents/*.md` (generado) | Sesión aparte siguiendo `.agents/roles/<rol>.md` |
| Servidor MCP | `.mcp.json` (generado) | `.codex/config.toml` (generado) | `.agents/mcp_config.json` (generado) | `opencode.json` (generado) | `.qwen/settings.json` (generado) | Registra `candidatai` con el `command`/`args` del manifiesto, o usa la CLI |
| Modelo por rol | `fast` → Haiku, `capable` → Sonnet | Hereda el de la sesión salvo que lo fijes en el manifiesto | El de la sesión | Hereda el de la sesión (`proveedor/modelo` en el manifiesto si quieres otro) | Hereda el de la sesión | El de la sesión |
| Elegir modelo al lanzar | `--model <modelo>` | `-m <modelo>`; preset `local` = `--oss -m gpt-oss:20b` | `--model <modelo>` (`agy models` los lista) | `-m proveedor/modelo` | `-m <modelo>` | — |
| Permisos | `.claude/settings.json` (a mano, igual que `policy`) | Sandbox y aprobaciones de Codex | Los suyos | `permission` de `opencode.json`, desde `policy` | `permissions` de `.qwen/settings.json`, desde `policy` | Los de cada herramienta |

## Por sistema (fase 26)

La app no cambia según el sistema para los agentes: MCP, la CLI, los botones «en tu agente» y «En
segundo plano» funcionan igual en Windows, macOS y Linux. Lo único propio de cada sistema es la
terminal que abren los botones (PowerShell minimizada o, con `CAI_TERMINAL=wt`, Windows Terminal; Terminal.app o iTerm2; la del
escritorio en Linux, o `CAI_TERMINAL`). Que el agente exista en tu sistema lo dice su
documentación; lo comprobado aquí:

| | Windows | macOS | Linux | Docker |
|---|---|---|---|---|
| Claude Code | Probado (fases 04, 12.3 y 24.6) | Sin probar con la app | Sin probar con la app | Fuera del contenedor, por `docker exec -i candidatai cai-mcp` (fase 26.3; el MCP probado con un cliente, el agente pendiente de la prueba manual) |
| Codex, Antigravity CLI, OpenCode, Qwen Code | Lo de la matriz de abajo | Sin probar con la app | Sin probar con la app | Igual que Claude Code: el bloque de cada uno, en «Con Docker» de la guía |
| Sin MCP (`cai … --json`) | Probado (12.3) | La CI pasa la suite de la CLI en macOS (en `main`, etiquetas y a mano; primera vez el 2026-10-18) | La CI pasa la suite de la CLI en Linux en cada push | `docker exec -i candidatai cai … --json` |

Con Docker no hay terminal que abrir ni segundo plano: tu agente vive fuera del contenedor.

## Matriz probada (fases 12.3 y 24.6)

Mismas 5 ofertas ficticias para todos (`evals/compat/jobs.txt`, casos de `evals/cv/cases.jsonl`).
Cada agente recorre `process-jobs` → `assess-fit` → (aprobar) → `generate-cv`. Se mide la extracción
frente a la esperada (11 campos por oferta), las valoraciones, `cai eval cv`, el tiempo y los tokens.

Desde la 24.6 lo hace `cai eval compat` (`docs/MODELOS_GRATIS.md`, «Comprobar que tu modelo da la
talla»):

```
uv run --directory backend cai eval compat --agent claude
uv run --directory backend cai eval compat --agent opencode --model ollama/gpt-oss:20b
uv run --directory backend cai eval compat --agent codex --preset local      # pasos a mano + --import
```

Cada pasada deja un JSON en `evals/compat/results/` y regenera
[`evals/compat/REPORT.md`](../evals/compat/REPORT.md), que tiene una columna por agente y modelo.

Insignias: 🔓 open-source · 🆓 gratis · 💻 modelo local.

| | Claude Code sin MCP (solo `cai … --json`) | Claude Code con MCP | Codex (ChatGPT) 🔓 | OpenCode 🔓🆓💻 + Ollama | OpenCode 🔓🆓 + modelo gratuito en la nube | Qwen Code 🔓🆓💻 o Antigravity 🆓 |
|---|---|---|---|---|---|---|
| Fecha | 2026-10-05 | 2026-10-22, 5 ofertas | 2026-10-22, **con 1 oferta** (`--cases 1`) | 2026-10-22: **no viable con 16 GB de RAM sin gráfica** (ver abajo) | 2026-10-22: sin terminar, cortado por el cupo de OpenRouter (ver abajo) | Si están instalados |
| Cómo | Opus 5.5; cada rol en una ejecución distinta siguiendo `.agents/roles/*.md` (nivel C: sin subagentes con herramientas propias) | En segundo plano, los tres pasos | A mano (sin segundo plano) + `--import` | `process-jobs` y `assess-fit` en segundo plano; `generate-cv` a mano + `--import` | Igual que con Ollama (no con los gratuitos de OpenCode Zen, que rechazan agentes propios) | A mano + `--import` |
| `process-jobs` | 5/5 al primer intento; **54 de 55 campos** iguales a la extracción esperada (difiere un `title_normalized`, en español) | 5/5; **53 de 55 campos** (difieren `languages_required` en `cv07` y `title_normalized` en `cv09`) | 11/11 campos iguales a la extracción esperada | | | |
| `assess-fit` | 5/5 valoraciones guardadas (4 `strong`, 1 `possible`) | 5/5 valoraciones guardadas (4 `strong`, 1 `possible`) | 1/1 valoración guardada (`strong`) | | | |
| `generate-cv` | 5/5 CVs al primer intento, 1 página, sin avisos; verificador: 5 `passed`, 0 bloqueantes, 4 avisos | 5/5 CVs; una de las 5 ejecuciones acabó en `needs_user`, con su CV guardado y verificado | 1/1 CV, verificado por el rol `verifier` | | | |
| `cai eval cv` | **5/5 pasan las 7 comprobaciones** | **5/5 pasan las 7 comprobaciones** | **1/1 pasa las 7 comprobaciones** | | | |
| Tiempo | ~2 min extraer, ~4,5 min redactar y ~2 min verificar (más lectura); ~3,5 s por comando `cai` | 8,5 min en total (38 s extraer, 1,5 min valorar, ~6,5 min los 5 CVs); 102 turnos | Sin medir (a mano) | | | |
| Ajustes | Ver abajo | | `CAI_DATA_DIR` y aprobaciones (ver «Codex» abajo) | | | |

Prueba previa (fase 12.2): dos casos con trampa (`cv04`, `cv07`), también 2/2. Sin subagentes, el aislamiento del rol
`extractor` es el del nivel C (ejecución dedicada), no el del A.

**Lo que hubo que ajustar para trabajar sin MCP** (ya corregido en `.agents/roles/` y los docs):
- los roles solo nombraban herramientas MCP: ahora tienen una sección «Sin MCP» con su comando
  `cai`, el formato de `--file` y la excepción a «no ejecutes comandos» y a `sandbox: read-only`;
- el redactor traducía nombres de skills en CVs en inglés (la app los rechaza) e incluía secciones
  extra en otro idioma: el rol ya lo indica;
- `docs/AGENT_INTERFACE.md` no explicaba los prefijos de las skills básicas
  («conocimientos de X»), qué evidencias se pueden citar ni `include_regional_language`;
- la demo no traía `tmp/` y la ayuda de `--file` decía `data/tmp/` aunque `CAI_DATA_DIR` apunte a
  otra carpeta;
- en Git Bash, `PYTHONIOENCODING=utf-8` para que la salida de texto no salga mal codificada.

**Resuelto en la 24.2:** sin MCP, el esquema de cada entrada llega con `cai schema <nombre> --json`
(con un ejemplo); los errores dicen qué campo arreglar y cómo (`expected`, `hint`) y `--file`
acepta el JSON envuelto en un bloque de código.

**Pendiente** (no impide usarlo):
- `process-jobs` no admite elegir ofertas concretas (procesa todas las pendientes);
- sin subagentes, quien extrae lee el texto de las ofertas en la misma sesión: hazlo en una
  sesión dedicada (nivel C);
- `generate-cv` solo pregunta por skills obligatorias ausentes; las básicas cubiertas como
  «conocimientos de» no generan pregunta aunque la valoración la planteara;
- con una oferta remota sin país («Europa»), la foto sale según la política por defecto.

**OpenCode con un modelo local o gratuito (2026-10-22), en un portátil de 16 GB de RAM sin gráfica
dedicada (Ryzen 7 5700U de 15 W):**
- **Ollama, no viable.** `gpt-oss:20b` cargado ocupa 14 GB, Windows tira del disco y las dos
  ejecuciones en segundo plano acabaron en `needs_user` sin hacer nada (el resultado queda en
  `evals/compat/`). `qwen3:8b` cabe (8,1 GB con los ajustes de memoria), pero lee el prompt a
  10-20 tokens/s: el primer turno de OpenCode, unos 15 000 tokens, tarda 13-25 minutos. Hace
  falta una gráfica dedicada o más RAM; medidas y ajustes en `docs/MODELOS_GRATIS.md`.
- **OpenRouter `:free`, sin terminar.** `nemotron-3-super-120b-a12b:free` daba error en su
  proveedor y `gemma-4-31b-it:free` estaba saturado; con `nemotron-3-ultra-550b-a55b:free`,
  `process-jobs` agotó el cupo de 50 peticiones al día sin acabar. Sin comprar créditos, la matriz
  solo se puede pasar repartida en varios días.

## Modelos locales y niveles de gasto (fase 24.6)

- **Diagnóstico de Ollama:** `cai agents doctor` (sección «Modelos locales (Ollama)») y la tarjeta
  de cada agente que admite modelos locales dicen si Ollama responde en `127.0.0.1:11434`
  (`CAI_OLLAMA_URL`), qué modelos tiene y con qué contexto. Avisa con menos de 32 768 tokens o con
  un modelo de unos 8B o menos elegido para `generate-cv`. Solo usa `/api/version`, `/api/tags` y
  `/api/show`: la app no hace inferencia.
- **Niveles de gasto:** «Económico», «Equilibrado» y «Máximo», en la página «Agente», con la
  propuesta sacada del manifiesto y de lo instalado. Aplicar cambia las preferencias por acción y
  se puede deshacer.
- Cómo montarlo, qué modelo según tu memoria y qué sale de tu equipo: `docs/MODELOS_GRATIS.md`.

## Garantías de seguridad por nivel

Todas las opciones tienen las defensas del código: detección de texto oculto e
inyección al guardar, `risk_flags` visibles, validación estricta y una interfaz que no puede
enviar nada. Encima, cada agente añade lo que permite:

| Nivel | Agente | Aislamiento del rol `extractor` |
|---|---|---|
| **A** | Claude Code | El subagente solo tiene `get_job` y `save_extraction`: sin shell, ficheros ni web |
| **B** | Codex | El subagente se declara con `sandbox_mode = "read-only"`, pero **hereda la política de la sesión padre** y los cambios en vivo del padre prevalecen. Ejecuta `process-jobs` en una sesión de solo lectura o con aprobación de comandos |
| **B** | OpenCode, Qwen Code | El subagente se genera con solo `get_job` y `save_extraction` (OpenCode: `"*": "deny"` y esas dos; Qwen: `tools` exclusiva), pero aún **no se ha comprobado con un modelo** que no pueda usar otra. Suben a Acuando lo confirme una prueba manual |
| **C** | Sin subagentes con herramientas propias (Antigravity, Cursor…) | Sesión nueva dedicada solo a extraer, con los permisos más restrictivos que ofrezca la herramienta. No mezcles extracción con desarrollo en la misma sesión |

Recomendación para todos: ejecuta `process-jobs` en su propia sesión y revisa en la UI las
ofertas marcadas con riesgo antes de aprobarlas.

«Valorar las ofertas nuevas» (`process-jobs`) hace además la valoración (`assess-fit`) en la misma
ejecución. La sesión principal sigue sin leer el texto de ninguna oferta, pero ahora lleva también
las herramientas de la valoración (`get_profile`, `get_context`, `get_match`, `get_extraction`,
`save_fit_assessment`). Con un agente de nivel C, sin subagente que aísle la lectura, conviven con
el texto no confiable en la misma sesión: usa una sesión dedicada.

El rol `classifier` (fase 15, skill `review-replies`) lee correos de empresas, igual de no
confiables, y tiene el mismo aislamiento por nivel: en Claude Code solo `get_reply` y
`save_reply_proposal`. Además, lo que guarda es una propuesta: no cambia nada hasta que la
aceptas en la UI, y aceptar no tiene herramienta ni comando.

## Notas por agente

### Claude Code
- La primera vez pregunta si confías en la carpeta. El servidor `candidatai` va aprobado en
  `.claude/settings.json` (`enabledMcpjsonServers`), así que después no pregunta si usarlo
  (comprobado con Claude Code 2.1.332 el 2026-11-27: Claude Code solo lee ese ajuste en una
  carpeta de confianza). `sync_agents.py --check` falla si falta. Tras cambiar el código del
  servidor, reinicia Claude Code (o reconecta en `/mcp`) para que arranque la versión nueva.
- `get_job` y `save_extraction` están permitidas en `.claude/settings.json` para que el subagente
  `extractor` procese ofertas sin pedir permiso en cada una. Las herramientas que escriben
  (`add_job_*`, `add_event`) siguen pidiéndolo.
- Informa `clientInfo.name = "claude-code"`, que queda en `mcp_calls` y en `events.agent_name`.
- `disable-model-invocation`, `argument-hint` y `allowed-tools` de los skills se añaden al generar
  (`.agents/manifest.yaml` → `targets.claude.skill_extras`); los skills canónicos no los llevan.

### Codex (ChatGPT)
- Inicia sesión en Codex con tu cuenta de ChatGPT y abre la raíz del repo.
- Si Codex no carga la configuración del proyecto (`.codex/config.toml`), revisa en su
  documentación cómo marcar el proyecto como de confianza, o copia el bloque
  `[mcp_servers.candidatai]` a tu `~/.codex/config.toml`.
- Probado el 2026-10-22 con la matriz de una oferta (`--cases 1`): extrae, valora y genera el CV
  bien. Se invoca con `$process-jobs`, `$generate-cv 42`…
- **Datos de la demo:** Codex solo pasa al servidor MCP una lista blanca del entorno. El manifiesto
  declara `pass_env: [CAI_DATA_DIR]` y `.codex/config.toml` lo lleva en `env_vars`; sin eso, una
  demo abriría `data/`.
- **Aprobaciones:** las herramientas de `policy.auto_allow` llevan `approval_mode = "approve"` en
  `.codex/config.toml` y no preguntan (también `save_company_research`, `check_cv_fit`, `ask_user`, `ask_skills`,
  `mark_skill_gap` y `finish_task`); las demás (`save_fit_assessment`, `save_cv_content`, `render_cv`…) piden permiso, como en Claude Code. «Allow for this session» evita que vuelva a
  preguntar hasta que cierres Codex.
- Para delegar en un rol, pídelo explícitamente: "lanza el subagente `extractor` con el job_id 42".
- **En segundo plano, todo salvo `process-jobs`** (comprobado con codex-cli 0.163.0 el
  2026-11-19 y el 2026-11-27): ver
  «En segundo plano y cola de encargos». Si el asistente falla con «No existe la carpeta de
  configuración del agente», abre Codex una vez para que cree `~/.codex` (o la de `CODEX_HOME`).
- Los modelos por rol están vacíos en el manifiesto a propósito (heredan el de la sesión). Si
  quieres un modelo rápido para `extractor`, pon su nombre en `targets.codex.models.fast` y regenera.

### OpenCode (comprobado el 2026-10-16 con OpenCode 1.19.3)
- Instálalo (`npm install -g opencode-ai`) y ábrelo en la raíz del repo. Lee `AGENTS.md`,
  `opencode.json` y `.opencode/agents/`. La primera vez, configura tu proveedor (`/connect`):
  Ollama, LM Studio, OpenRouter o cualquier API compatible con OpenAI.
- **MCP:** `opencode.json` declara `candidatai` como servidor local (`"type": "local"`, `command`
  como lista). Sus herramientas se llaman `candidatai_<herramienta>`.
- **Permisos:** con `permission`, no con `tools`, que está obsoleto desde la 1.1.1 y en la 1.19.3 se
  traduce a `permission`. En la sesión principal, `candidatai_*` pide permiso y encima van
  permitidas las de `policy.auto_allow`; gana la última regla que encaja. Se deniega leer `.env` y
  `data/browser-profile/`.
- **Subagentes:** `.opencode/agents/<rol>.md`, con `mode: subagent`, `"*": "deny"` y solo las
  herramientas del rol. `opencode debug agent extractor` lo confirma: todas las herramientas
  nativas (`bash`, `read`, `edit`, `webfetch`, `task`, `skill`…) en `false` y solo
  `candidatai_get_job` y `candidatai_save_extraction` permitidas.
- **Skills:** los carga de `.agents/skills/` y también de `.claude/skills/`. Con el mismo nombre se
  queda con uno (la copia de `.claude/`, con el mismo cuerpo) y avisa en el log de los duplicados
  (`opencode debug skill --print-logs`). Los permisos de skills filtran por nombre, no por
  carpeta, así que no se puede desactivar una copia sola; no hace falta.
- **Lanzar:** `opencode --prompt "<orden>"` abre la interfaz con la orden escrita; `-m
  proveedor/modelo` elige el modelo. «Abrir en terminal» retoma una ejecución en segundo plano con
  `opencode --session <id>` (fase 24.5; la opción existe en la 1.19.3, el recorrido está pendiente
  de la prueba manual).
- **En segundo plano (fase 24.5):** ver «En segundo plano y cola de encargos».
- **Modelos gratuitos de OpenCode Zen:** rechazan una sesión con un agente propio («OpenCode's free
  tier can only be used from within OpenCode»), así que los subagentes de la app no funcionan con
  ellos (probado el 2026-10-16 con `deepseek-v4.1-flash-free` y `glm-5.3-flash-free`). Usa un
  modelo local o tu propia clave. Por eso el nivel A de OpenCode queda pendiente de la prueba
  manual con uno de ellos.

### Qwen Code (comprobado el 2026-10-16 con Qwen Code 0.25.2)
- Instálalo (`npm install -g @qwen-code/qwen-code`). **Su plan gratuito con OAuth cerró el
  15/04/2026**: configúralo con Ollama, LM Studio, OpenRouter o una clave de DashScope.
- `.qwen/settings.json` trae el servidor `candidatai` (`mcpServers`), `context.fileName:
  "AGENTS.md"` (no hace falta `QWEN.md`), los permisos de `policy` (`permissions.allow` y `deny`) y
  `"$version": 4`: sin la versión, Qwen migra el fichero al abrirlo y lo reescribe.
- Al abrirlo te pedirá aprobar el servidor del proyecto (`qwen mcp list` lo muestra como «Pending
  approval» hasta entonces). Qwen guarda esa aprobación en tu perfil (`~/.qwen/mcpApprovals.json`),
  no en el proyecto, así que la app no puede darla por ti: «Approve this server» o, antes de
  abrirlo, `qwen mcp approve candidatai` en la carpeta (comprobado con Qwen Code 0.26.0 el
  2026-11-27; `"trust": true` en el servidor no la evita).
- **Skills:** solo lee `.qwen/skills/`, que es una copia generada de `.agents/skills/`. Se invocan
  con `/generate-cv 42`.
- **Subagentes:** `.qwen/agents/<rol>.md`, con una lista `tools` que, según su documentación, deja
  al subagente solo esas. Las MCP se llaman `mcp__candidatai__<herramienta>`. El rol `reviewer`
  va **sin terminal** en Qwen: no está comprobado que `run_shell_command(git diff)` acote la orden
  en un subagente, y si no lo hiciera tendría la terminal entera. Pásale el diff tú.
- La denegación de `.env` y `data/browser-profile/` está en `permissions.deny` de la sesión; si
  también vale para los subagentes, está en la prueba manual.
- **Lanzar:** `qwen -i "<orden>"` ejecuta la orden y sigue en interactivo; `-m` elige el modelo.

### Antigravity CLI (documentación consultada el 2026-10-16; probado con la app el 2026-10-22; `agy` 1.4.5 el 2026-10-29)
- La tercera opción de pago, tras Claude Code y Codex: entra con la cuenta de Google de tu
  suscripción (Google AI Pro o Ultra) o con el plan gratuito. Sustituye a Gemini CLI, que ya no
  admite esas cuentas. Es de código cerrado y no está en npm:
  instálalo desde https://antigravity.google/docs/install?tab=cli.
- Lee `AGENTS.md` y `GEMINI.md` (manda `GEMINI.md`, vacío a propósito), los skills de
  `.agents/skills/` y el MCP del espacio de trabajo, `.agents/mcp_config.json` (generado; el resto de
  `.agents/` es la fuente).
- **Skills como comandos de barra**, igual que Claude Code: `/generate-cv 42`.
- **Subagentes, pero sin roles generados (nivel C):** lanza subagentes, también varios en paralelo
  (en la prueba, un `writer` por oferta), pero con las herramientas de la sesión. Admite
  subagentes en `.agents/agents/` con una lista `tools`, pero la documentación no dice cómo se
  llaman las herramientas MCP, y avisa de que un nombre mal escrito puede colgar el subagente: por
  eso no se generan. Ejecuta `process-jobs` en una sesión dedicada.
- **Probado con la matriz (2026-10-22):** extracción 54/55 campos y 5/5 valoraciones. En
  `generate-cv`, el plan gratuito agotó su cupo **semanal** con el primer CV («Individual quota
  reached… Resets in 167h»): con la cuenta gratuita, cuenta con pocas ofertas por semana.
- **Lanzar:** `agy -i "<orden>"` ejecuta la orden y sigue en interactivo (desde la 1.4.5; en la
  1.1.0 no estaba documentado y los botones copiaban la orden). `--model` elige el modelo; `agy
  models` lista los de tu cuenta.
- **Web:** tiene `search_web`.
- **Sin segundo plano:** `agy -p` ya imprime sin terminal en la 1.4.5, pero no tiene cómo limitar
  las herramientas a las de la acción, y sin ese techo la app no lanza nada sin ventana. Revisado
  otra vez con la 1.4.10 el 2026-11-19: `--settings` y las reglas `deny` (`command(*)`,
  `read_file(*)`, `write_file(*)`, `read_url(*)`, `execute_url(*)` y una `mcp(candidatai/<x>)` por
  cada herramienta fuera de la acción) bloquean la terminal, los ficheros, las URL y las demás MCP,
  también en sus subagentes; pero `search_web` funciona con cualquier regla (también con
  `toolPermission: strict`, que además bloquea las MCP permitidas) y siguen disponibles `schedule`,
  `send_message`, `run_workflow` y `define_subagent`, que ninguna regla documentada cubre.
- **El asistente, en una terminal:** como no tiene segundo plano, lo que escribes en «Asistente»
  abre `agy -i "<orden>"` en una ventana a la vista (fase 46) y la respuesta llega al panel.

### Gemini CLI (fuera desde la 24.3)
Desde el 18/06/2026 solo funciona con una clave de pago de la API de Gemini o con una licencia de
empresa (con cuentas gratuitas y de Google AI Pro responde 410). En el registro queda
deshabilitado con ese motivo. Con una cuenta gratuita, usa Antigravity CLI.

### Sin MCP (cualquier agente que ejecute comandos)
- Usa los comandos `cai … --json` de `docs/AGENT_INTERFACE.md`: misma salida y mismos errores.
- Las entradas largas van en `data/tmp/` con `--file`. Exporta `CAI_CLIENT_NAME=<tu-agente>` para
  que la auditoría sepa quién llama.
- Un test de extremo a extremo (`tests/test_e2e_cli.py`) recorre el flujo de `process-jobs`
  solo con comandos.

### Observado en la prueba manual con Claude Code (fase 04, 2026-09-24)
- Tras reiniciar, `/mcp` muestra `candidatai` conectado con sus 9 herramientas.
- `/process-jobs` con `demo/jobs/01-data-engineer.txt`: la sesión principal solo usó
  `get_status` y `list_jobs` y delegó en el subagente `extractor` (Haiku), que llamó a `get_job` y
  `save_extraction` sin pedir permiso. La oferta acabó en `pending_triage`, con el evento
  `extracted` como `agent/claude-code`.
- Calidad de la extracción: correcta en salario, años, modalidad, idioma, plazo y skills. Dos
  detalles menores: redactó `responsibilities` en inglés aunque la oferta está en español, y puso
  `domain: "data"` en vez del sector de la empresa (distribución/retail). Candidatos a precisar en
  `.agents/roles/extractor.md` cuando se evalúe el matching (fase 07).

### Comprobado en código (fase 04)
- `cai-mcp` arranca por stdio, lista las 9 herramientas y responde (test con el proceso real).
  stdout queda reservado al protocolo; los logs van a stderr y a `data/logs/mcp.log`.

### Extracción automática cada mañana (fase 09)

`cai worker` trae las ofertas nuevas a la hora de `connectors.daily_at` y las deja en
`pending_extraction`. La extracción necesita al agente, así que la app no la hace sola.
Opciones, de más a menos cómoda:

| Agente | Cómo | Notas |
|---|---|---|
| Claude Code Desktop | Una **tarea programada local**, diaria y después de la ingesta (p. ej. 08:00), en la carpeta del proyecto, con el prompt `/process-jobs` | Corre en tu equipo, con el MCP `candidatai` y tus datos. Las herramientas que usa (`get_status`, `list_jobs`, `get_job`, `save_extraction`) ya están permitidas en `.claude/settings.json`, así que no se queda esperando un permiso. El equipo y la app de escritorio tienen que estar encendidos |
| Claude Code (CLI) | El Programador de tareas de Windows lanzando `claude -p "/process-jobs"` en la raíz del repo | Mismo requisito de permisos que arriba. Las rutinas en la nube (`/schedule`) **no sirven**: corren fuera de tu equipo y no ven `data/` ni el MCP local |
| Codex | Si tu versión ofrece tareas programadas locales, el prompt `$process-jobs`; si no, el Programador de tareas con `codex exec "$process-jobs"` en una sesión de solo lectura | Sin probar. Revisa el nivel B de la tabla de garantías: ejecútalo con sandbox de solo lectura |
| Cualquier otro | `daily-summary` (manual o programado) te recuerda cuántas hay por leer | Sin programación, basta con lanzar `process-jobs` al empezar el día |

Seguridad: una ejecución desatendida procesa texto no confiable sin que mires. El aislamiento del
rol `extractor` (solo `get_job` y `save_extraction`) es lo que la hace razonable; no amplíes sus
herramientas ni lo programes con un agente de nivel C. Las ofertas con `risk_flags` siguen
apareciendo con aviso en la UI.

### Skills que necesitan ver imágenes
`import-cv-template` con un PDF o una imagen recrea el diseño mirando la página renderizada:
hace falta un agente que pueda ver imágenes. Con un `.docx` no hace falta. Desde la fase 08b,
`inspect`, `scaffold-html` y `compare` dan al agente la página en PNG, una base de HTML y CSS
que ya se parece y una comparación lado a lado. Recreación desde PDF probada con Claude Code:
pendiente de la prueba manual de la 08b; desde imagen y con Codex, sin probar. `update-profile`
también funciona mejor si el agente puede leer PDFs; si no, basta con pegar el texto del CV.

### Skills que necesitan el navegador del usuario
`search-jobs` recorre portales con tu navegador y tus sesiones: hace falta un agente con acceso
a él (en Claude Code, Claude in Chrome: Google Chrome es el recomendado; en Opera se ha visto
conectar la extensión y fallar al abrir pestañas). La extensión de cada agente va en
`info.browser_extension` del manifiesto: con ella, «Primeros pasos», «Buscar ofertas» y el
aviso de una búsqueda que no pudo empezar explican cómo instalarla y conectarla; sin ella, que la app
abre su propia ventana. Estado a la 09b.3: la interfaz (`list_sources`,
`save_source`, `record_source_run` y `add_job_from_text` con `source_id`) está probada por MCP y
CLI en los tests. Falta la prueba manual de un recorrido real con Claude Code y Claude in Chrome
sobre una plataforma de acceso libre. Con Codex (y con quien no
maneje el navegador) lee los portales la ventana de la app (`open_portal_page`), sin ventana de
terminal y solo con las herramientas de buscar: comprobado con codex-cli 0.163.0 el 2026-12-14 en
Infoempleo y Manfred. Otros agentes, sin probar. Si tu agente no puede, las alertas por correo y el botón «Enviar a CandidatAI»
cubren lo mismo sin agente.

Las reglas que más importan no dependen del agente: ningún agente puede activar la
navegación en LinkedIn, y la app rechaza las ofertas y los recorridos de una plataforma
desactivada.

### Skills que necesitan buscar en la web
`training-plan` (fase 14) busca cursos, certificaciones y documentación oficial, y abre cada
página para comprobarla: hace falta un agente con búsqueda y lectura web (en Claude Code,
`WebSearch` y `WebFetch`). Sin web, el skill no puede verificar recursos y no debe proponerlos de
memoria: puede priorizar los huecos, pero cada recurso necesita una URL abierta. Probado con
Claude Code: pendiente de la prueba manual de la fase 14; Codex y otros, sin probar.
`research-company` (fase 18) también: busca y abre las páginas de la empresa y guarda el dosier
con sus URLs (`save_company_research` rechaza un apartado sin fuente). Sin web, dice que no puede y
para; `prepare-interview` trabaja entonces con el dosier que haya. Probado solo con los tests de
sus herramientas; pendiente de la prueba manual con Claude Code.

**La web en segundo plano.** `research-company` y `prepare-interview` (`web` en su acción) van sin
ventana solo con un agente que tenga `launch.headless.web` en el manifiesto: hoy, Claude Code. Su
orden añade `WebSearch` y `WebFetch` a `--tools`; `WebSearch` va siempre en `--allowedTools`, y
`WebFetch` solo en `research-company`, que no lee el perfil. En `prepare-interview`, `ask_args`
(`--settings` con una regla `ask` para `WebFetch`, que gana a cualquier `allow` de tu
configuración) hace que cada página se pregunte en el portal con `--permission-prompt-tool`.
Comprobado con `claude` 2.1.332: con esa regla y sin herramienta de permisos, `WebFetch` se deniega
aunque esté en `--allowedTools`. Codex y OpenCode ponen el techo en una configuración que aún no
sabe abrir la web: con ellos, esas dos acciones se abren en terminal.

### Skills que editan el perfil
`broaden-search` (fase 16) añade los títulos que aceptas a `preferences.roles` editando
`data/profile.yaml` y ejecutando `cai profile validate` e `import`, como `update-profile`: hace
falta un agente que pueda editar ficheros y ejecutar esos comandos. Si no puede, el skill te da el
texto y los comandos para que lo hagas tú. Las búsquedas de plataformas van por `save_source`
(MCP o CLI). Probado solo con los tests de su herramienta (`get_search_titles`); pendiente de la
prueba manual con Claude Code.

`expand` (fase 25.2) revisa el perfil y añade o mejora lo que aceptas, de la misma forma, y con tus
enlaces públicos propone además proyectos, skills y certificaciones. Su botón es «Mejorar el contenido del perfil»
(«Mi perfil»). Leer los enlaces necesita web (lectura de páginas), pero la revisión no: con un agente
sin `web` el botón sigue activo y el skill se salta los enlaces. Lee READMEs de terceros, así que con
un agente de nivel C avisa de usar una sesión dedicada solo a eso.

### Botones «en tu agente» de la UI
«Buscar ofertas», «Valorar las ofertas nuevas» (y «Valorar esta oferta» de una oferta),
«Generar CV», en la página «Habilidades por desarrollar» «Añadir al perfil las marcadas «La tengo»» (`update-profile`)
y «Plan de formación», y desde la fase 15 «Revisar respuestas» (Inicio y «Respuestas»), «Redactar borradores» (Procesos) y
«Redactar seguimiento» (ficha de una candidatura enviada), desde la fase 16 «Ampliar búsqueda»
(«Dónde buscar»), desde la 17 los de las entrevistas y desde la 18 «Redactar mensaje» e «Investigar
empresa» (ficha), desde la 25.2 «Mejorar el contenido del perfil» y «Crear el perfil desde un CV» (y, con perfil, «Importar información desde un CV», que usa `update-profile`)
(«Mi perfil», sin perfil todavía), abren tu
agente en una terminal, detrás del navegador, con la orden del skill ya escrita; tú
ves, contestas y apruebas lo que haga. Qué programa se abre lo dice `launch` de cada agente en el
manifiesto: `command` (con `{prompt}` donde va la orden) y `unset_env` (variables que se quitan
antes, como la clave de la API, para que use tu suscripción). Con varios agentes, se elige en la
página «Agente» (fase 24.4): agente por defecto, agente y modelo por acción y, en cada botón,
«con Claude Code ▾» para usar otro solo esa vez. Sin preferencias guardadas manda `CAI_AGENT`
(`claude`, `codex`…) y, si no, el primero habilitado e instalado. Una acción que necesita una
capacidad que el agente no tiene (navegador, web) no se lanza con él; las que leen contenido no
confiable (`process-jobs`, `review-replies`, `search-jobs`) con un agente de nivel C se abren en
terminal con un aviso y nunca en segundo plano. El agente lanzado lleva `CAI_CLIENT_NAME` con su
nombre, para que lo que haga por la CLI quede a su nombre. En Windows se abre PowerShell
minimizada en la barra de tareas, sin quitarle el foco al navegador (Windows Terminal siempre se
pone delante: solo con `CAI_TERMINAL=wt`); en macOS, sin traerla al frente, Terminal.app (o iTerm2), y en Linux, la terminal del escritorio (fase 26.1;
`CAI_TERMINAL` elige otra). Sin terminal, o sin el agente en el `PATH`, el botón copia
la orden para que la pegues tú. Probado con Claude Code; Codex, sin probar.

**La ventana, siempre a mano (fase 48.1d).** Vale para cualquier agente abierto en una ventana (Qwen
Code y Antigravity CLI siempre; los demás con «Abrir en una ventana»). La ventana deja el PID de su
shell al abrirse y el aviso sabe si sigue abierta. En Windows 11, con la terminal predeterminada en
«Dejar que Windows decida», una consola nueva minimizada se queda en la consola clásica, pero
cualquier otro modo se le pasa a Windows Terminal, que se pone delante; por eso «a la vista, detrás
del navegador» se abre con `conhost.exe`. La consola clásica se encuentra por el PID de PowerShell
(no por el título, que el agente puede cambiar) y «Mostrar la ventana» la restaura y la pone delante
(comprobado en Windows 11 con Windows Terminal 1.25 el 2026-11-28); una pestaña de Windows
Terminal es del proceso de Windows Terminal y no se trae así. Lo que se ve de estos agentes en el
portal sigue siendo lo que hacen con la app (las herramientas que llaman).

### En segundo plano y cola de encargos (fase 19; varios agentes en la 24.5)
El desplegable de cada botón ofrece **«En segundo plano»** en `process-jobs`, `assess-fit`,
`generate-cv`, `correct-cv`, `verify-cv`, `generate-cover-letter`, `correct-cover-letter`,
`translate-summary`, `research-company` y `prepare-interview` (en Codex, las de su lista `actions`; las dos últimas,
solo con Claude Code): el worker lanza tu agente sin ventana y un aviso
dice cuándo termina; la sección «Coste» de la página «Agente» suma lo que gasta. Sale de `launch.headless`
del manifiesto, con el mismo `unset_env`. La garantía es el **techo de herramientas**: la
ejecución solo tiene las herramientas MCP de su acción, sin terminal ni edición, y sus
subagentes no tienen más. Hay dos formas de ponerlo (`ceiling`):

- `args` (Claude Code): en la orden, con `{allowed_tools}` (las de `allow`, el skill de la acción y
  sus herramientas MCP) y `{denied_tools}` (todas las demás MCP de la app);
- `config` (OpenCode): en una configuración propia de la ejecución que escribe el runner en
  `data/tmp/agent-runs/<id>/` (`backend/app/services/agent_run_config.py`) y borra al terminar,
  también si se cancela, falla, agota el tiempo o se para el worker. Define un agente con
  `"*": "deny"` y, detrás, solo las herramientas MCP de la acción, su skill (`skill`) y los roles
  en que delega (`task`). Un rol solo se permite si sus herramientas caben en las de la acción.

- `config` con un perfil (Codex, fase 46): Codex solo lee su configuración de su carpeta
  (`CODEX_HOME`, o `~/.codex`), así que el runner escribe ahí `cai-run-<id>.config.toml` y la
  orden lo carga con `codex exec --json -p cai-run-<id>`; se borra igual (su ruta queda apuntada en
  `data/tmp/agent-runs/<id>/external.txt`). El perfil define el servidor de la app entero con
  `enabled_tools` (solo las de la acción), aprobadas, a la vista (`omit_tools_from = ["deferred",
  "code_mode"]`: si no, el modelo a veces no las encontraba) y `required`; `approval_policy =
  "never"`, `sandbox_mode = "read-only"`, `web_search = "disabled"` y apagados la terminal
  (`shell_tool`), subagentes, navegador, imágenes, apps, plugins y `code_mode_host`. Apaga también
  los demás servidores MCP de tu `config.toml`, porque Codex la carga siempre (con
  `--ignore-user-config` no carga el perfil). Pasado con `-c` en la orden, `enabled_tools`
  escondía todas las herramientas de la app. Comprobado con codex-cli 0.163.0: la terminal, leer y
  escribir ficheros, la web y las MCP fuera de la lista fallan, también desde un subagente. Las MCP
  van en lista blanca, pero las funciones de Codex se apagan una a una (lista negra): **al subir de
  versión de Codex, repite la prueba** (una función nueva quedaría encendida; la sostienen el modo
  de solo lectura y `approval_policy = "never"`). También se apagan los servidores MCP de
  `.codex/config.toml` que no sean el de la app. Solo las acciones de `launch.headless.actions`:
  todas las de segundo plano salvo `process-jobs`, la única que lee el texto crudo de una oferta
  (Codex es de nivel B).
- **Preguntas y permisos en el portal** (fase 48.1b): el runner pone `CAI_RUN_ID` en el entorno
  del agente (en Codex, por `pass_env`), así `ask_user` sale en el panel de esa ejecución. Toda
  acción sin ventana tiene `request_permission` y, salvo `process-jobs` (cuya sesión podría haber
  leído texto de una oferta), `ask_user` y `wait_user_action`; «Generar CV» tiene además
  `ask_skills`, la tanda de antes de redactar. Los permisos los pide al portal solo
  el agente con `asks_permissions` en `launch.headless`: Claude Code, con `--permission-mode
  default` y `--permission-prompt-tool mcp__candidatai__request_permission` (comprobado con 2.1.332:
  con `dontAsk` deniega sin preguntar; recibe `{tool_name, input, tool_use_id}`, espera más de 5
  minutos y solo acepta un bloque de texto con `{behavior, updatedInput | message}`). Leer dentro
  de la carpeta no pide permiso en ningún modo; `data/` y `.env` siguen denegados en la orden.
  Codex no puede preguntar a la app (`exec` no pide aprobaciones) y OpenCode tampoco: lo que no
  tienen permitido se deniega, y el panel lo dice.
- **El perfil sin ventana** (fase 51.2): «Crear el perfil desde un CV», «Importar información desde
  un CV», «Mejorar con el agente», «Proponer historias» y «Añadir al perfil las marcadas «La
  tengo»» tienen techo de segundo plano. El agente lee lo subido con `read_source_document` y
  propone con `propose_profile_*` y `propose_context_change`; no escribe nada (sin terminal ni
  `data/`). Además de `Read(./docs/**)`, Claude Code puede leer `demo/profile.example.yaml`, el
  formato de cada sección. Codex y OpenCode, en la 51.4.
- **Las conversacionales y los borradores sin ventana** (fase 51.3): simulacro, repaso, dudas antes
  de aceptar, negociación, cambiar la guía, revisar y ampliar la búsqueda, plan de formación (web
  con `ask`), revisar respuestas (con el rol `classifier`; sin preguntas en el portal, porque la
  sesión puede leer un correo con `get_reply`), seguimientos, mensajes y `expand` (web con `ask`).
  `add_event` y `save_source` no van sin ventana: el resumen del simulacro y de la negociación se
  queda en la conversación, y las búsquedas nuevas de una plataforma se dan para añadirlas en
  «Dónde buscar». Siguen en ventana `search-jobs`, `import-cv-template` y `handle-requests`, que
  se abren delante y con el foco (salvo con «Abrir en una ventana», que manda la forma elegida).
- **«Configurar con el agente» sin ventana** (fase 54.7): `configure-platforms` conversa en el
  panel con `ask_user` y comprueba los portales con la web (`ask`: lee el perfil). Como lee páginas
  web, no tiene `save_source`: cada portal lo **propone** con `propose_source` y la app lo guarda con
  «Guardar» en su tarjeta, con las mismas reglas que `save_source`.
- **Fase 51.4**: Codex lanza sin ventana también las acciones del perfil, las conversacionales y los
  borradores (`launch.headless.actions`), salvo las que usan la web (no puede preguntar cada
  página) y `review-replies` (su subagente lee correos y Codex no acota los subagentes). Sin probar
  con un modelo real. Los encargos se atienden sin ventana uno a uno («Atender sin ventana»,
  `POST /agent/requests/launch`): cada uno es su propia ejecución con `request_id` y el runner lo
  cierra al terminar bien; `handle-requests` queda para la ventana. Siguen solo en ventana
  `search-jobs` (el navegador del usuario) e `import-cv-template` (ve las imágenes del CV y trabaja
  con ficheros de `data/`), y su botón lo dice antes de pulsarlo; `configure-platforms` va sin
  ventana desde la fase 54.7.
- **Escribirle al agente** (fase 48.1c): mientras trabaja, el mensaje llega con la respuesta MCP de
  su siguiente herramienta (`user_messages`), igual con todos los agentes. Al terminar, se retoma
  la misma sesión sin ventana con `launch.headless.resume_after` + `resume_args`: Claude Code
  (`claude --resume <id> …`, con la misma orden y techo) y OpenCode (`opencode run --session <id>
  …`, sin probar con un modelo). **Codex no**: `codex exec resume` no admite `-p` y `codex exec -p
  <perfil> resume …` ignora el perfil (comprobado con 0.163.0: corrió con uno que no existe), así
  que retomaría sin techo; el panel ofrece seguir en una ventana. Comprobado con Claude Code
  2.1.332: un bloque de texto aparte en la respuesta no le llega al modelo, por eso va dentro del
  mismo JSON.
- **Los roles no leen ficheros** (fase 48.1a): `writer` y `verifier` piden las políticas con
  `get_policies` en vez de leer `docs/POLICIES.md`, y las acciones del CV y la carta llevan las
  herramientas de sus roles (`ROLE_EXTRAS`: las dos verificaciones y los dos documentos, porque
  `verifier` sirve para los dos). Así su techo cabe en una configuración propia, que no sabría
  limitar la lectura a `docs/`.
- **La conversación en el portal** (fase 48.1a): con cualquier agente con segundo plano, lo que
  lee `agent_output.py` se guarda en orden (`agent_run_events`) y el aviso abre un panel con ella.
  Comprobado el 2026-11-27 con Claude Code 2.1.332 y codex-cli 0.163.0: con `claude -p
  --input-format stream-json`, un mensaje escrito a mitad llega antes de su siguiente paso, y
  `--resume` retoma la sesión; `codex exec resume <id>` retoma la suya, pero Codex no lee mensajes
  a mitad ni puede pedir un permiso a la app (sus aprobaciones, sin terminal, son «nunca»).

Si un agente no tiene segundo plano pero se puede abrir en una terminal, lo que escribes en
«Asistente» la abre a la vista con la orden y la respuesta llega igual al panel (fase 46): así
funciona con Antigravity CLI y Qwen Code. Sin terminal, queda como encargo para tu próxima sesión.

`{model}` en la orden marca dónde van los argumentos del modelo (sin modelo, desaparece). Si el
agente efectivo de una acción no tiene segundo plano, el desplegable propone uno que sí lo tenga.
La cola sigue ejecutando una cada vez, pero cada ejecución lleva su agente: se puede extraer con
OpenCode y generar un CV con Claude Code.

| | Claude Code | OpenCode | Codex | Qwen Code | Otros |
|---|---|---|---|---|---|
| En segundo plano | Sí: `claude -p` con `stream-json`, `--tools Skill,Agent,Read` (más `WebSearch` y `WebFetch` en las acciones con web), `dontAsk`, `--allowedTools` con las herramientas MCP de la acción, `Skill(<su skill>)` y `Read(./docs/**)`, y `--disallowedTools` con todas las demás MCP de la app. Comprobado con `claude` 2.1.296 (ver abajo); el recorrido completo, pendiente de una prueba manual | Sí: `opencode run --format json --pure --agent cai-run [-m <modelo>] "<orden>"` con la configuración de la ejecución en `OPENCODE_CONFIG_CONTENT`. Desde la 48.1a, también el CV y la carta: `writer` y `verifier` ya no leen ficheros (piden las políticas con `get_policies`). Comprobado con OpenCode 1.19.3 (ver abajo); con un modelo, y el CV y la carta, pendiente de una prueba manual | Todas salvo `process-jobs`: `codex exec --json -p cai-run-<id>` con el techo en un perfil propio de la ejecución (lista blanca `enabled_tools`, sin terminal ni web). Lee el skill sin terminal. Comprobado con codex-cli 0.163.0 el 2026-11-19 (el asistente) y el 2026-11-27 (salida y `resume`); las demás, pendientes de una prueba manual | No, de momento: tiene `--core-tools` (lista blanca), `--allowed-mcp-server-names`, `--exclude-tools` y `-o stream-json`, pero no tiene forma de comprobar el techo sin un modelo (no tiene `debug`). Revisado con Qwen Code 0.25.2 el 2026-10-16; pendiente de comprobarlo con un modelo local | No (Antigravity no imprime nada sin terminal) |
| Cola de encargos | Sí (`list_agent_requests`, `complete_agent_request`, skill `handle-requests`) | Sí | Sí (mismas herramientas o `cai requests … --json`) | Sí | Sí, con MCP o CLI |

Comprobado con `claude` 2.1.296 (2026-10-12, modelo haiku, sin datos):
- una herramienta MCP permitida en `.claude/settings.json` pero no en `--allowedTools` **se usa**,
  también desde un subagente: por eso las demás se deniegan con `--disallowedTools`, que las quita
  de la sesión entera («No such tool available»);
- `Skill(process-jobs)` permite ese skill y deniega los demás («denied … don't ask mode»);
- `Agent(extractor)` no acota: `general-purpose` se lanzó igual. Da igual para el techo: un
  subagente no tiene más herramientas que la sesión;
- con `--strict-mcp-config` solo carga `candidatai` (ni Claude in Chrome ni los conectores de
  claude.ai).

Comprobado con OpenCode 1.19.3 (2026-10-16, vía `npx opencode-ai@1.19.3`, sobre una demo aparte),
con la configuración que genera el código para `process-jobs`:
- **El techo no se mezcla con `opencode.json`:** `opencode debug agent cai-run` lista las reglas
  de `opencode.json` (que enciende, p. ej., `candidatai_get_profile`) y, **detrás**, las de
  `cai-run`: `"*": "deny"` y solo las cuatro MCP de la acción. Gana la última regla que coincide,
  así que lo del proyecto no la amplía. Con `OPENCODE_CONFIG_CONTENT`, que se carga la última, y
  también con `OPENCODE_CONFIG`.
- **Sin terminal, edición ni web:** en `cai-run`, `bash`, `read`, `glob`, `grep`, `edit`,
  `write`, `webfetch`, `websearch`, `todowrite` y `question` están en `false`; `debug agent
  --tool bash` y `--tool webfetch` responden «Tool … is disabled for agent cai-run».
- **Solo su skill y sus roles:** `--tool skill` con `process-jobs` carga el skill; con
  `generate-cv` se deniega («a rule which prevents you…»). `--tool task` con `writer` se deniega.
- **Un subagente no tiene más que la ejecución:** con la configuración cargada, `debug agent
  extractor` sigue con `"*": "deny"` y solo `candidatai_get_job` y `candidatai_save_extraction`,
  que son de la acción.
- **`ask` no se aprueba solo:** sin `--auto`, `opencode run` rechaza lo que quede en `ask`
  («permission requested: candidatai_add_event; auto-rejecting») y **la ejecución se para**. Con
  `--auto` lo aprobaría: por eso la orden no lo lleva y `cai-run` no deja nada en `ask`.
- **Salida:** `--format json` da un JSON por línea (`step_start`, `text`, `tool_use` con su
  entrada y su salida, `step_finish` con `reason`, `tokens` y `cost`, y `error`). No hay evento de
  resultado: el final es el `step_finish` con `reason` distinto de `tool-calls`. El lector
  (`opencode-json`) no guarda las entradas ni las salidas de las herramientas. Grabado en
  `backend/tests/fixtures/agent_output/`.
- **Sin comprobar todavía, porque necesita un modelo:** que el modelo use una herramienta MCP de
  la acción desde `cai-run` y que otra de `candidatai` no esté disponible (`debug agent --tool`
  no carga las herramientas MCP). Los modelos gratuitos de OpenCode Zen rechazan los agentes
  propios («free tier can only be used from within OpenCode»), así que hace falta un modelo local
  o tu clave. Lo cubre la prueba manual.
- `--pure`: sin plugins externos, que podrían añadir herramientas. En segundo plano se quitan del
  entorno `OPENCODE_CONFIG`, `OPENCODE_CONFIG_DIR` y `OPENCODE_PERMISSION` (`config.clear_env`), y
  `HeadlessSpec` rechaza una orden con banderas que lo aprueban todo (`--auto`, `--yolo`…). `share: disabled` y
  `autoupdate: false` en la configuración de la ejecución (aceptados por `debug config`).

Para dar segundo plano a otro agente: un bloque `headless` que limite las herramientas a las de la
acción (en la orden o con una configuración propia y su escritor en `agent_run_config.py`), sin
terminal ni web y sin que sus subagentes tengan más, y un lector de su salida en
`backend/app/services/agent_output.py` (`PARSERS`). Si el agente no puede limitarlas, no lo
añadas: la garantía de este modo es justo esa.

**«Dejar para la próxima sesión»** funciona con cualquier agente: guarda la orden y tu próxima
sesión la ve en `get_status` (`agent_requests`) o con el skill `handle-requests`.

### Añadir otro agente
1. Añade su bloque a `targets` en `.agents/manifest.yaml`: `config`, `info` y `capabilities`
   (ver el comentario del principio del manifiesto) y, si tiene configuración generada, rutas,
   modelos, formato MCP y, si quieres los botones de la UI, `launch`; para el segundo plano,
   `launch.headless`. `cai agents list` falla con el agente y la clave si algo está mal escrito.
2. Si su formato no es JSON ni TOML de los ya soportados, añade un emisor en `scripts/sync_agents.py`.
3. Regenera y pasa la matriz con `cai eval compat --agent <nombre> [--model …]`. Si no tiene
   segundo plano, el comando da los pasos manuales y `--import` mide el resultado. Añade su columna
   a «Matriz probada» con lo que diga `evals/compat/REPORT.md`.
