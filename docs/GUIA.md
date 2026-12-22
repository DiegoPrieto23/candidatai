# Guía de uso

[English](GUIDE.md) · **Español**

Cómo instalar CandidatAI, probarlo con la demo y usarlo cada día con los datos reales y el agente de
IA. Para saber qué es y por qué funciona así, conviene empezar por el [README](../README.es.md). La
primera vez, antes conviene leer [Primeros pasos](EMPEZAR.md): lo que hace falta, dicho claro, y los
primeros pasos.

## Índice

1. [Requisitos](#1-requisitos)
2. [Instalación](#2-instalación)
3. [Probar la demo](#3-probar-la-demo)
4. [Los datos y el perfil](#4-los-datos-y-el-perfil)
5. [Conectar el agente](#5-conectar-el-agente)
6. [Arrancar la app cada día](#6-arrancar-la-app-cada-día)
7. [Configurar las fuentes de ofertas](#7-configurar-las-fuentes-de-ofertas)
8. [De la oferta al envío](#8-de-la-oferta-al-envío)
9. [Seguimiento, respuestas y resultados](#9-seguimiento-respuestas-y-resultados)
10. [Entrevistas y ofertas recibidas](#10-entrevistas-y-ofertas-recibidas)
11. [El agente desde la UI](#11-el-agente-desde-la-ui)
12. [Configuración](#12-configuración)
13. [Actualizar](#13-actualizar)
14. [Problemas frecuentes](#14-problemas-frecuentes)
15. [Desarrollo](#15-desarrollo)

## 1. Requisitos

CandidatAI se desarrolla y se prueba en **Windows 11**. En macOS y Linux tiene instalador y los
botones que abren el agente funcionan, pero se están probando todavía: Linux en WSL2 y macOS en la
CI.

**Para usarla** solo hace falta Windows, macOS o Linux y, para las plantillas de Word («ATS
sencilla», «Clásica con foto» o un diseño propio importado de Word), LibreOffice. Sin él, los CVs y
las cartas salen igual en PDF con la plantilla «Moderna a dos columnas», y la app avisa. El
instalador se encarga del resto (uv, Python y el Chromium que genera los PDF). Para que el agente
haga su parte hace falta también **un agente de IA** (Claude Code, Codex, Antigravity CLI…; ver la
sección 5).

**Para desarrollar** (clonar el repositorio y cambiar el código):

| Qué | Para qué | Cómo |
|---|---|---|
| [uv](https://docs.astral.sh/uv/) | Python 3.12 y las dependencias del backend (no hace falta instalar Python aparte) | `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 \| iex"` |
| Node LTS + pnpm | Compilar la UI y desarrollarla | Node desde nodejs.org; `npm install -g pnpm` (desde Node 25 ya no viene `corepack`) |
| LibreOffice **o** el Chromium de Playwright | Los PDF de los CVs y las cartas | LibreOffice desde libreoffice.org (si no está en `C:\Program Files\LibreOffice` ni en el `PATH`, se define `SOFFICE_PATH` en `.env`); Chromium con `uv run playwright install chromium` |
| Git | Clonar y actualizar | git-scm.com |

Después de instalar, hay que abrir una terminal nueva para que el `PATH` se actualice.

## 2. Instalación

### Para usarla: el instalador

Se pulsa Windows+R, se pega esta línea y se pulsa Intro; también sirve pegarla en PowerShell o en
`cmd` (no hace falta ser administrador):

```powershell
powershell -ExecutionPolicy Bypass -NoExit -Command "cd ([IO.Path]::GetTempPath()); iwr -useb https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.ps1 -OutFile cai-install.ps1; .\cai-install.ps1 -Lang es"
```

El instalador:

1. instala [uv](https://docs.astral.sh/uv/) si no está (con él viene Python 3.12);
2. descarga la última versión de CandidatAI, con la UI ya compilada (no hace falta Node), y
   comprueba su suma SHA-256 antes de abrirla: si no coincide con la publicada, no instala nada;
3. la deja en `%LOCALAPPDATA%\CandidatAI\app`, y los datos en `%LOCALAPPDATA%\CandidatAI\data`;
4. prepara el entorno, el Chromium de los PDF y la base de datos;
5. crea un acceso directo **«CandidatAI»** en el escritorio y en el menú Inicio;
6. abre la app con ese acceso directo.

Habla en el idioma de ` -Lang` (` -Lang en`, en inglés); sin él, en el de Windows.

Al abrir el acceso directo (también al terminar de instalar) se abre enseguida el navegador con el logo de CandidatAI cargando, y en cuanto
la app responde pasa sola a `http://127.0.0.1:8000`. Si tarda más de 30 segundos, avisa debajo del
logo de qué pasa (que sigue arrancando, que se ha cerrado al arrancar…). La ventana que aparece debe quedarse abierta
mientras se usa la app; al cerrarla, se cierra CandidatAI. Si otro programa ya usa el puerto 8000,
CandidatAI arranca en el siguiente libre (8001, 8002… hasta el 8009), lo dice en esa ventana y la
próxima vez vuelve a usar ese mismo.

- **Antes de instalar**, `-WhatIf` (justo después de `.\cai-install.ps1`) explica lo que haría sin
  cambiar nada. En los ejemplos de abajo, si PowerShell no deja ejecutar scripts, se usa
  `powershell -ExecutionPolicy Bypass -File .\install.ps1 …` en vez de `.\install.ps1 …`.
- **Actualizar:** con el botón **«Actualizar ahora»** del aviso de Inicio, cuando sale una versión
  nueva, o volviendo a ejecutar el instalador (con CandidatAI cerrada). Los datos no se tocan, y el
  `.env` de la app (`…\CandidatAI\app\.env`) se conserva. Ver [Actualizar](#13-actualizar).
- **Desinstalar:** `.\install.ps1 -Uninstall` quita la app y los accesos directos, no los datos
  (con `-RemoveData`, también los datos, previa confirmación).
- **Desde una copia del repositorio:** `.\install.ps1 -Source <carpeta del repositorio>`, después
  de compilar la UI (`pnpm build`). Con un zip local, `-Source .\candidatai.zip` comprueba la suma
  si tiene al lado su `candidatai.zip.sha256`. `-SkipChecksum` no la comprueba: solo para una URL
  propia que no la publique.

### En macOS y Linux: `install.sh`

En una terminal (no hace falta `sudo`):

```bash
curl -fsSL https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.sh | bash
```

Hace lo mismo que el de Windows:

1. instala uv si no está;
2. descarga la última versión, con la UI ya compilada, y comprueba su suma SHA-256;
3. la deja en `~/Library/Application Support/CandidatAI/app` (macOS) o en
   `~/.local/share/candidatai/app` (Linux, o `$XDG_DATA_HOME/candidatai/app`), y los datos al lado,
   en `…/data` (`uv run cai paths` indica dónde);
4. prepara el entorno, el Chromium de los PDF y la base de datos. En Linux, si a Chromium le faltan
   librerías del sistema, indica el comando de la distribución (lleva `sudo` y se ejecuta a mano);
5. crea el acceso directo **«CandidatAI»**: en macOS, `~/Applications/CandidatAI.app`, que abre
   Terminal (se crea en el propio Mac y es nativa en los chips de Apple, sin Rosetta); en Linux, en el menú de aplicaciones, que abre la terminal. Esa ventana debe quedarse
   abierta mientras se usa la app; al cerrarla, se cierra CandidatAI.

- **Antes de instalar:** `curl -fsSL …/install.sh | bash -s -- --dry-run` explica lo que haría.
- **Actualizar:** se vuelve a ejecutar con CandidatAI cerrada; los datos y el `.env` se conservan.
- **Desinstalar:** `bash install.sh --uninstall` quita la app y el acceso directo, no los datos (con
  `--remove-data`, también los datos, tras confirmarlo escribiendo «borrar»). Solo toca carpetas que
  creó él (llevan un fichero `.candidatai`).
- **Desde una copia del repositorio**, con la UI compilada: `bash install.sh --source <carpeta>`.
  `--skip-checksum` no comprueba la suma del zip: solo para una URL propia que no la publique.
- En macOS, la primera vez puede pedir permiso para que la app controle Terminal: hay que aceptarlo.

### Con Docker (opcional)

Para no instalar Python ni Chromium en el equipo, CandidatAI arranca en un contenedor. Es una
alternativa con límites: **lo recomendado sigue siendo el instalador**. El agente de IA no va dentro
del contenedor, así que lo que necesita abrirle una ventana no funciona igual.

Hace falta Docker (en Windows, Docker Desktop) y una copia del repositorio. Desde su carpeta:

```bash
docker compose up -d --build        # la primera vez tarda unos minutos (construye la imagen)
```

La app queda en `http://127.0.0.1:8000`, solo en el equipo. Los datos van en el volumen
`candidatai-data`, que sobrevive a parar, actualizar o borrar el contenedor. Si hay un `.env` en la
carpeta, el contenedor lo lee (claves de portales, IMAP…): con IMAP configurado, su worker lee las
alertas por correo igual que el de la instalación nativa, pero las guarda en el volumen. El
contenedor no tiene llavero: la contraseña de un buzón añadido desde la UI va como secreto de Docker
o variable de entorno ([`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md#docker)) y luego se recrea el
contenedor (`docker compose up -d`).

- **Parar y arrancar:** `docker compose stop` y `docker compose start`.
- **Actualizar:** `git pull` y `docker compose up -d --build`.
- **Diagnóstico:** `docker compose exec candidatai cai doctor`. La sección «Docker» indica dónde
  están los datos y qué no funciona dentro.
- **La demo:** `docker compose exec candidatai cai demo seed` la crea en otro volumen. Para abrirla,
  `docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d`. Para volver a los datos
  reales, `docker compose up -d`.

**Qué funciona y qué no dentro de Docker:**

| | Con Docker |
|---|---|
| UI, ofertas, revisión, seguimiento y resultados | Sí |
| Fuentes de ofertas y alertas por correo (el worker) | Sí |
| CVs y cartas en PDF | Sí, con las plantillas html (`moderna-2col`…). Las docx no, porque no hay LibreOffice: si toca una, se usa `moderna-2col` y la app avisa |
| El agente por MCP o `cai … --json` | Sí, desde fuera del contenedor (abajo) |
| Botones del agente | Copian la orden para pegarla en el agente |
| «En segundo plano» | No: el agente no está en el contenedor |
| Candidatura asistida | La oferta se abre en el navegador habitual, se envía a mano y se pulsa «Marcar como enviada» |
| Similitud semántica del score | No (la imagen no trae torch); el score funciona igual |
| Contraseñas de los buzones | No hay llavero en el contenedor: van como secreto de Docker o variable de entorno ([`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md#docker)) |

**El agente, desde fuera.** El agente se ejecuta en el equipo, en la carpeta del repositorio (lee de
ahí los skills y `AGENTS.md`), y habla con la app del contenedor:

- **Por MCP**, con la orden `docker exec -i candidatai cai-mcp`. Funciona desde cualquier carpeta.
  - **Claude Code:** `claude mcp add --scope local candidatai -- docker exec -i candidatai cai-mcp`.
    La configuración local manda sobre la del proyecto (`.mcp.json`, que es la de la instalación
    nativa); `claude mcp remove --scope local candidatai` la quita.
  - **Codex**, en `.codex/config.toml`:
    ```toml
    [mcp_servers.candidatai]
    command = "docker"
    args = ["exec", "-i", "candidatai", "cai-mcp"]
    ```
  - **OpenCode**, en `opencode.json`:
    `"candidatai": {"type": "local", "command": ["docker", "exec", "-i", "candidatai", "cai-mcp"], "enabled": true}`.
  - En Codex y OpenCode se cambia un fichero generado: `uv run scripts/sync_agents.py` lo devolvería
    a la orden nativa.
- **Sin MCP**, los comandos `cai … --json` van con `docker exec -i candidatai cai …`. Por ejemplo:
  `docker exec -i candidatai cai status --json`. Las entradas largas se pasan con `--file`, en un
  fichero dentro del contenedor: `docker cp entrada.json candidatai:/data/tmp/`.

**Copia de seguridad.** Los datos están en el volumen, no en una carpeta del equipo. Para copiarlo
(con la app parada, para que la base de datos esté quieta):

```bash
docker compose stop
docker run --rm -v candidatai-data:/data -v "$PWD":/backup alpine tar czf /backup/candidatai-data.tgz -C /data .
docker compose start
```

Sirve igual en PowerShell. Para restaurarla en un volumen vacío:
`docker run --rm -v candidatai-data:/data -v "$PWD":/backup alpine tar xzf /backup/candidatai-data.tgz -C /data`.
Para tener los datos en una carpeta del equipo, se cambia en `docker-compose.yml` el volumen por esa
carpeta (la línea comentada); en Linux, la carpeta tiene que poder escribirla el uid 1000.

### Para desarrollar: clonar el repositorio

```powershell
git clone https://github.com/DiegoPrieto23/candidatai.git candidatai
cd candidatai\backend
uv sync                                # dependencias del backend (crea .venv)
uv run playwright install chromium     # plantillas html y PDF sin LibreOffice
uv run cai doctor                      # comprueba el entorno e indica qué falta
uv run cai agents doctor               # qué agentes de IA hay, cuál se usa y qué falta
cd ..\frontend
pnpm install
pnpm build                             # la UI compilada que sirve `cai start`
```

Opcional: la similitud semántica local («comparación por significado»: trae torch, 1-2 GB). Se
instala desde la UI: en la página **Agente**, sección «Comparación por significado» (o junto al
encaje de cualquier oferta, donde avisa si falta), «Qué aporta y cómo activarla» → «Instalar».
Mientras se instala, ahí mismo lo indica y, al terminar, cambia sola y avisa abajo a la derecha
(«Comparación por significado instalada: encaje recalculado»), sin recargar la página. La elección se guarda en los datos: se usa en todas las
ofertas desde entonces y, al actualizar la app (o con `uv sync` sin el extra), el worker la vuelve a
instalar al arrancar. A mano: `uv sync --extra matching`. Sin ella el encaje se calcula igual, sin
ese componente.

## 3. Probar la demo

La demo es una candidata inventada con 65 ofertas (5 de ellas, de dos buzones de alertas), 8
semanas de historial y 2 CVs. Vive en su propia carpeta y nunca toca los datos reales. Hay dos: en
español (una candidata en Galicia) y en inglés (una candidata en Dublín, con `--lang en`).

Trae también lo que habrían dejado ella y su agente, para que ninguna pantalla salga vacía:
valoración del encaje, carta y respuestas de screening de una oferta, un mensaje de LinkedIn y un
seguimiento, dos dosieres de empresa (uno con bandera roja), el plan de una entrevista y el repaso
de dos, los datos de la oferta recibida, tres correos de empresas en «Respuestas» (dos con
propuesta y uno sin clasificar, con texto oculto para una IA), dos huecos en «Habilidades por
desarrollar» con dos ideas de proyecto, un encargo pendiente, el contexto, una muestra de estilo y una tabla de salarios.

```powershell
cd backend                                   # instalada: cd $env:LOCALAPPDATA\CandidatAI\app\backend
uv run cai demo seed                         # --force para recrearla
$env:CAI_DATA_DIR = "data-demo"; uv run cai start
# en inglés: uv run cai demo seed --lang en --dir data-demo-en
```

Con la app instalada, antes se cierra CandidatAI. La demo se guarda junto a los datos (por ejemplo,
`%LOCALAPPDATA%\CandidatAI\data-demo`), así que actualizar no la borra. Para volver a los datos
reales, se cierra la ventana y se abre CandidatAI como siempre.

Se abre el navegador en `http://127.0.0.1:8000` con un banner «Modo demo». Los botones del agente lo
abren ya apuntando a la demo. Para abrirlo a mano, se arranca con `CAI_DATA_DIR=data-demo` para que
su servidor MCP use esa carpeta y no los datos reales.

Con el repositorio clonado, antes hay que compilar la UI (`cd frontend; pnpm install; pnpm build`) y
repetirlo cada vez que se cambie de rama o se actualice: `cai start` sirve la UI compilada, y con una
vieja no aparece lo que se haya añadido después.

## 4. Los datos y el perfil

Todos los datos viven en `data/`, que está fuera de git: base de datos, perfil, CVs, plantillas,
foto, documentos y correos. Las claves van en `.env`, también fuera de git.

| Qué | Dónde | Cómo |
|---|---|---|
| **Perfil** (la fuente de verdad de todo lo que se escribe sobre la persona) | `data/profile.yaml` | Para empezar, se sube el CV en «Mi perfil» y se pulsa «Crear el perfil desde un CV» (o se le pide al agente): el skill `update-profile` lo lee, pregunta lo que falte y lo valida. Sin ventana (Claude Code), todo pasa en el panel del agente: las preguntas, en tarjetas, y cada parte del perfil con su antes y después, que se guarda con «Guardar», se corrige con «Pedir cambios» o se descarta. Sin agente, «Empezar a mano» crea un perfil mínimo (nombre, titular, puesto y niveles) y abre el editor. Después, **se rellena y se retoca en «Mi perfil»**, donde un medidor dice lo completo que está y qué mejorar primero (con pesos según el sector, «Pedir ayuda» al agente y «No aplica» para lo que no tiene sentido): experiencia y logros, proyectos, formación, skills e idiomas, historias STAR, qué se busca y las preferencias de CV y carta, por bloques. El título de cada formación y certificación se escribe en español y en inglés: cada CV usa el de su idioma y, si falta, sale el otro con un aviso, porque la app no traduce. Cada bloque se guarda solo, sin pasos previos, conserva el formato y los comentarios del fichero, avisa si se cambió por fuera y se puede deshacer. En «Experiencia y formación» cada apartado ocupa todo el ancho, y «Añadir skill» abre una ventana con el nombre, el nivel y la categoría que guarda la skill al aceptar. Cada cambio queda en la pestaña «Historial», con una fila por acción (una importación desde un CV, una ejecución del agente o unos guardados seguidos en «Mi perfil» con menos de 5 minutos entre uno y otro): cuándo se hizo, qué fue y qué secciones cambió, y al abrirla, cada sección como «Antes → Ahora», sin YAML. «Restaurar todo» devuelve el perfil a como quedó tras esa acción y «Restaurar solo esta sección», solo una; las dos se pueden deshacer, y «Deshacer el último cambio» deshace la última acción entera. Cuando el agente propone cambios a un perfil que ya existe, cada uno sale con el nombre de su elemento («Experiencia › Empresa · Puesto») y su antes y después, con las palabras cambiadas resaltadas y cada valor en palabras, nunca en JSON (un texto en dos idiomas, en el del portal con el otro debajo; una sección de «Otras secciones», como un título y una lista con fechas); se acepta, se corrige o se descarta por separado, y, al contestar el último, se guarda solo lo aceptado («Aceptar los que quedan» los contesta de una vez; el fichero completo queda en «Ver en detalle»). Con el perfil ya hecho, «Importar información desde un CV» añade lo que le falte desde otro CV y muestra las diferencias antes de escribir. Editar el YAML a mano sigue siendo posible: si el fichero cambia por fuera, «Mi perfil» lo avisa y lo importa con «Importarlo» (y el agente lo importa solo al leerlo). Si el perfil es el de ejemplo (la candidata ficticia), «Mi perfil» lo dice y lo sustituye por uno nuevo con un clic; si aún quedan datos de ella en un perfil propio, dice en qué apartados. **«Borrar perfil»** quita el perfil, la foto y sus copias para empezar de cero, con dos avisos y escribiendo el nombre del perfil; antes guarda una copia en `data/backups/`, y los documentos, el contexto y los CVs ya generados se quedan |
| **Un CV propio como diseño** | `data/templates/<id>/` | Se sube un CV con el diseño deseado en «Mi perfil → Plantillas de CV → Subir nueva plantilla» y se pulsa «Convertir en plantilla» (usa el skill `import-cv-template`). Vale Word, PDF, imagen o HTML (Canva, Google Docs…) Para retocar una plantilla de la app sin perderla, «Duplicar» en su menú «···» crea una copia propia. «Exportar a un fichero» la guarda en un `.cai-template` (sin datos personales: la app lo comprueba y no exporta si encuentra alguno) y «Importar una plantilla» añade la que pase otra persona, tras comprobarla y enseñar su vista previa. Para cambiar el color, la letra, el tamaño, los márgenes, la foto o las secciones sin tocar el diseño, «Ajustar diseño» en el mismo menú, con vista previa al momento |
| **Sector** | `data/profile.yaml` (`preferences.sector`) | Se elige con unas tarjetas en «Primeros pasos» (antes incluso de tener perfil) o en «Mi perfil → Datos personales → Sector», y el agente lo propone al crear el perfil desde el CV. Hay diez: tecnología y datos; salud y psicología; arquitectura, ingeniería y construcción; educación y servicios sociales; administración, finanzas y legal; comercial, marketing y comunicación; diseño y creatividad; industria, logística y oficios; hostelería, turismo y atención al público; y «otro», con texto. Con él, la app enseña solo lo que sirve: los ajustes de la búsqueda, los ejemplos, las categorías de skills, los portales sugeridos y los sinónimos de puestos y skills de ese sector. Es opcional: sin sector, todo funciona como antes |
| **Dónde se busca** | `data/profile.yaml` (`preferences.search_country`, `search_region`, `remote_international`) | El país donde se busca trabajo, en el mismo paso del sector de «Primeros pasos» o en «Mi perfil → Datos personales → Dónde se busca»: los más habituales con un botón y el resto en «Otro país…», donde también se puede escribir uno que no esté. Después, si se quiere, la ciudad o región y «También ofertas en remoto de cualquier país». Decide qué portales se sugieren, la moneda de un sueldo mínimo nuevo, los términos con los que el agente busca en sus portales (en Reino Unido, en inglés; en México, «Contador») y el formato de las fechas y los números (es-MX, en-US). Sin elegir, se busca en España. Al cambiarlo, «Plataformas» enseña los portales del país nuevo y las plataformas de antes se quedan |
| **Enlaces, colegiación y carnés** | `data/profile.yaml` (`personal.links`, `certifications`) | En «Mi perfil → Datos personales → Datos y resumen», «Otros enlaces» guarda hasta 8 (portfolio, web, Behance, Dribbble, Google Scholar, ORCID, Kaggle, la ficha del colegio profesional u otro), que salen en el contacto del CV con su enlace salvo que se desmarque «En el CV»; el campo de GitHub sale en tecnología, en «otro» o sin sector. En «Certificaciones, colegiación y carnés», cada una tiene su tipo: certificación, colegiación o habilitación profesional (con número y país) o carné o licencia (con número). El número sale en el CV junto a quien lo expide («COAG · nº 4567») y, con alguno de ellos, la sección se llama «Habilitaciones y certificaciones». Las titulaciones van en la formación |
| **Foto** | `data/photo.jpg` (o png), y la original en `data/photo-original.*` | Se sube, se encuadra (zoom y arrastre, en el navegador), se vuelve a encuadrar o se quita en «Mi perfil → Datos personales». Cada plantilla la recorta a su forma; se incluye o no según el país de la oferta |
| **Contexto** (estilo, narrativa, criterios) | `data/contexto/*.md` | Se edita en «Mi perfil → Documentos», en «Notas para el agente» (con vista previa), o en un editor. Orienta al agente, pero nunca respalda un hecho del CV |
| **Muestras de estilo** (cartas, correos o posts propios) | `data/documentos/estilo/` | Se suben en «Mi perfil → Documentos», en «Notas para el agente» (.txt, .md, .docx, .pdf). El agente toma de ellas el tono, nunca los hechos, y las lee como dato: si traen texto de otros con órdenes, no las sigue |
| **Documentos fuente** (CVs antiguos, títulos, referencias) | `data/documentos/` | El CV y la exportación de LinkedIn se suben en «Mi perfil → Documentos», en «Archivos»; el resto, en su carpeta. `update-profile` los puede leer, confirmando antes de escribir |
| **Lo hecho en público** (portfolio, web, publicaciones, la ficha del colegio profesional, certificaciones verificables y, en tecnología, GitHub o Kaggle) | `data/profile.yaml` | Skill `expand`, o «Mejorar el contenido del perfil» en «Mi perfil». Conviene usarlo **justo después de crear el perfil** y cada vez que haga falta pulirlo: revisa el perfil entero (logros sin cifra, textos de relleno, huecos) y propone proyectos, skills (sin nivel: se pone a mano), logros con los números que da la fuente y certificaciones, cada uno con su enlace en `source`, y solo escribe lo aceptado. Solo web pública: ni LinkedIn ni nada con login. Leer los enlaces necesita un agente con búsqueda web; revisar el perfil, no |

El mínimo salarial va en «Buscar ofertas → Más ajustes» (o en `private.salary_floor_eur` del
perfil): la app descarta las ofertas que publican un sueldo por debajo y lo usa para comparar las
ofertas recibidas, pero el agente nunca ve la cifra; solo sabe que una oferta cayó «por debajo del
mínimo salarial». Va con su moneda (`private.salary_floor_currency`; sin ella, euros), la del país
donde se busca para uno nuevo, y solo se compara con sueldos en esa moneda: no se convierte nunca. Si
el país cambia y el mínimo está en otra moneda, «Más ajustes» lo avisa con «Escribirlo en MXN». En «Más ajustes» también se eligen años mínimo y máximo, idiomas, palabras que
descartan (con sugerencias según el sector), tipo de contrato y jornada, y si se excluyen agencias de
selección o consultoras que asignan a su personal (esta última, solo en tecnología, ingeniería,
administración, «otro» o sin sector; si ya estaba puesta en otro sector, un aviso lo dice y se puede
quitar). Fuera de tecnología, también se pueden descartar las ofertas que piden como imprescindible
una colegiación o un carné que no está en el perfil.

**Dónde están los datos y cómo copiarlos.** `uv run cai paths` (o `cai paths` en la carpeta de la
app) indica qué carpeta se usa. Con el instalador:

| Sistema | Carpeta de datos |
|---|---|
| Windows | `%LOCALAPPDATA%\CandidatAI\data` |
| macOS | `~/Library/Application Support/CandidatAI/data` |
| Linux | `~/.local/share/candidatai/data` (o `$XDG_DATA_HOME/candidatai/data`) |
| Docker | el volumen `candidatai-data` (ver «Con Docker») |
| Repositorio clonado | `data/` en la raíz |

Para hacer una copia de seguridad, **se cierra CandidatAI** (la base de datos tiene que estar
quieta) y se copia esa carpeta entera a otro sitio: un zip, otro disco o la nube. Para restaurarla,
con la app cerrada, se pone la copia en su sitio. Conviene guardar también el `.env` de la app si
tiene claves propias. Las contraseñas del llavero del sistema no van en la copia: en otro equipo, se
vuelven a escribir en «Configurar» de cada buzón.

En «Mi perfil», cada logro y cada historia tienen **«Mejorar con el agente»**: el agente propone una
versión más clara, pregunta los números que falten (nunca los inventa) y solo escribe con
confirmación. En «Historias STAR», **«Proponer historias desde la experiencia»** sugiere historias a
partir de los logros que aún no tienen. El correo y el teléfono se editan ahí, pero el agente sigue
sin verlos. Lo mismo el mínimo salarial (`private`), en «Buscar ofertas → Más ajustes».

## 5. Conectar el agente

El agente se abre **en la raíz del repositorio**: ahí encuentra las instrucciones (`AGENTS.md`), los
skills y el servidor MCP ya configurados.

- **Claude Code:** `claude` en la raíz. Con `/mcp` se comprueba que el servidor `candidatai` está
  conectado. Los skills se invocan como `/generate-cv 42`.
- **Codex:** usa `.codex/` (generado). Los skills se invocan como `$generate-cv 42`.
- **Antigravity CLI:** `agy` en la raíz. Lee `AGENTS.md`, los skills de `.agents/skills/` y el
  servidor MCP de `.agents/mcp_config.json` (generado). Los skills se invocan como `/generate-cv 42`.
  Sirve con Google AI Pro o Ultra y con el plan gratuito, que tiene un cupo semanal.
- **Otros agentes:** si leen `AGENTS.md` y hablan MCP, se registra el servidor `candidatai` con el
  comando de `.mcp.json`. Si no hablan MCP, cada herramienta tiene su comando
  `uv run --directory backend cai … --json` (tabla en
  [`AGENT_INTERFACE.md`](AGENT_INTERFACE.md)).

Más detalle, y cómo añadir un agente: [`AGENTS_COMPAT.md`](AGENTS_COMPAT.md).

### Sin pagar por tokens: modelos gratuitos y locales

Además de una suscripción (Claude, ChatGPT), se pueden usar agentes open-source con un **modelo
local** (Ollama o LM Studio: gratis y nada sale del equipo) o con un **modelo gratuito en la nube**
(OpenRouter `:free`, el plan gratuito de Antigravity: gratis, con límites diarios, y las ofertas y el
perfil van al proveedor). Con Ollama, hay que poner `OLLAMA_CONTEXT_LENGTH=32768` o más: con los
4 096 que trae por defecto, los agentes no funcionan. `cai agents doctor` y la tarjeta de cada agente
indican qué modelos hay y si el contexto llega. Los modelos de unos 8B o menos suelen fallar con el
CV. Guía completa, con los modelos recomendados según la memoria y qué sale del equipo en cada vía:
[`MODELOS_GRATIS.md`](MODELOS_GRATIS.md).

## 6. Arrancar la app cada día

- **Con el instalador:** el acceso directo «CandidatAI». Para cerrarla, se cierra su ventana.
- **Desde el repositorio:** `cd backend; uv run cai start`. Arranca la API (que sirve también la
  UI) y el worker en un solo comando, aplica las migraciones pendientes y abre el navegador.
  Ctrl+C para cerrar. Sus registros van a `data/logs/start-*.log`.
- **Para desarrollar la UI** con recarga en caliente: `uv run cai start --dev` arranca además Vite
  y abre `http://127.0.0.1:5173`. También se pueden arrancar por separado `cai serve`,
  `cai worker` y `pnpm dev`, cada uno en su ventana.

CandidatAI se arranca **fuera del agente** (una ventana propia o el acceso directo): si el agente se
queda sin memoria, puede cerrar lo que haya lanzado él.

La primera vez, **Cómo funciona**, al pie del menú, explica el recorrido completo y quién hace qué.

Para una duda concreta, el botón **Ayuda** (el `?` de abajo a la derecha, en todas las páginas;
también se abre con la tecla `?` y se cierra con `Esc`) busca en las
[preguntas frecuentes](PREGUNTAS.md) y en esta guía, y cada respuesta lleva a la pantalla donde se
hace. Funciona sin conexión y sin agente.

Al lado, el botón **Asistente** (el del destello, también en todas las páginas) abre el mismo panel
en su otra pestaña, que funciona como un chat: abajo se escribe la petición al agente en lenguaje
natural («¿qué tengo pendiente esta semana?», «valora la oferta de Acme») y se pulsa Intro o la
flecha (Mayús+Intro salta de línea). La pregunta queda a la derecha y la respuesta a la izquierda,
separadas por días. La primera vez propone unos ejemplos; al pulsar uno se escribe en la caja, y el
envío es manual. La app no llama a ningún modelo: le pasa la petición al agente que ya se usa.

- **Si el agente trabaja en segundo plano desde la app,** la petición se lanza al momento. El panel
  muestra el progreso y la respuesta, con enlaces a la oferta o a la pantalla de la que habla. Si el
  agente necesita un dato, lo pregunta en un aviso de la app.
- **Si no,** se guarda como encargo para la próxima sesión (`handle-requests`) y el hilo lo indica.
- **Conversaciones:** cada vez que se abre el panel empieza una conversación nueva (salvo que el
  agente esté trabajando en una, que se abre). En una misma conversación, el agente recibe lo que ya
  se le preguntó y lo que contestó, para poder seguir («¿y la de Acme?»). El botón de la barra
  lateral, en la cabecera, abre las conversaciones anteriores por fechas (Hoy, Ayer, Últimos 7 días,
  Antes); el del lápiz empieza otra. Cada una se borra con la papelera, tras confirmarlo.
- **Qué puede hacer:** consultar las ofertas, los procesos, las entrevistas, el perfil y los
  resultados, valorar una oferta ya leída y guardar las indicaciones de una carta. Para lo que tiene
  su propio botón (un CV, una carta, una guía de entrevista) indica dónde está. No lee el texto
  original de las ofertas ni de los correos, solo lo que la app ya extrajo de ellos.
- **Qué requiere siempre confirmación manual:** enviar una candidatura, aprobar o descartar una
  oferta, aceptar la respuesta de una empresa y borrar. El agente lo deja preparado; nunca lo
  confirma.

Sin agente instalado, la pestaña lo indica y la ayuda sigue funcionando. El panel guarda las últimas
20 peticiones en el equipo.

El menú tiene nueve entradas: **Inicio** y **Mi perfil**; en Búsqueda, **Buscar ofertas** y
**Bandeja de ofertas**; en Procesos, **Tablero**, **Calendario**, **Respuestas** y **Resultados**; y
**Agente**. Lo demás son pestañas dentro de ellas: la Bandeja tiene **Revisión rápida** y **Por
completar**, y Mi perfil, **Habilidades por desarrollar** y **Plantillas de CV**. Buscar ofertas
tiene dos pestañas, cada una con su dirección: **Buscar** (lo que se busca, con «Más ajustes», y los
portales) y **Dónde buscar** (portales, empresas, correo y botón del navegador).

Un día normal:

1. **Inicio** muestra lo pendiente (ofertas por revisar, CVs listos, seguimientos vencidos) y,
   junto a la fecha, una nota de ánimo distinta cada día. «Otra» la cambia hasta tres veces al día y
   «···» la oculta hoy o la apaga; se vuelve a encender en el pie de la barra lateral.
2. El agente ejecuta `process-jobs` (lee y valora las nuevas), o se pulsa «Valorar las ofertas
   nuevas» en la UI.
3. Se aprueba o se descarta en **Revisión rápida**, en la Bandeja de ofertas.
4. `generate-cv` para las aprobadas y, en su momento, el envío desde la ficha.
5. `daily-summary` resume todo eso en una respuesta.

## 7. Configurar las fuentes de ofertas

| Fuente | Cómo se configura |
|---|---|
| **Alta manual** | «Nueva oferta» en la UI (URL o texto pegado; con texto, el puesto y la empresa son obligatorios porque con ellos se detectan duplicados, y el botón indica qué falta). Con una URL de LinkedIn, la app guía: «Abrir la oferta» para pulsar allí el botón del navegador, o «Pegar texto» con el enlace ya rellenado |
| **Empresas con portal propio** (Greenhouse, Lever, Ashby, Personio, Teamtailor, Workable, SmartRecruiters, Recruitee) | En «Buscar ofertas», pestaña «Dónde buscar → Empresas con portal propio»: «Añadir empresa», su nombre y la dirección de su web de empleo tal como aparece en el navegador (`https://careers.acme.com/madrid/`). La app deduce qué sistema usa y los lugares de la dirección («Solo Madrid»), y solo muestra las ofertas que encajan con el perfil. En cada empresa, el interruptor la pausa o la reactiva, y su menú ⋯ trae «Buscar ahora», su web y sus lugares. Si no reconoce la web, la añade a los portales para que el agente la recorra. Por terminal, `cai sources add --name "Acme" --url https://careers.acme.com/`; `cai sources discover --file empresas.txt` busca el tablero de cada empresa de una lista. Si la detección falla, «Más opciones» permite poner el sistema y su nombre en la dirección: [`FUENTES_OFERTAS.md`](FUENTES_OFERTAS.md#cómo-encontrar-el-slug) |
| **InfoJobs y Adzuna** | Sus claves en `.env` (`CAI_INFOJOBS_CLIENT_ID`/`_SECRET`, `CAI_ADZUNA_APP_ID`/`_KEY`) y una búsqueda con `cai sources add` |
| **Manfred y freehire.me** | Sin claves: una búsqueda en la misma página o con `cai sources add --kind manfred --name Manfred --query "data engineer"` (en freehire, también `--country` y `--remote-only`) |
| **Alertas por correo** | Se crean alertas en LinkedIn, InfoJobs, Indeed… y se hace que lleguen a una etiqueta del correo. En «Dónde buscar → Alertas por correo → Añadir buzón» se conectan uno o varios buzones (Gmail, Outlook, Yahoo, iCloud u otro IMAP, siempre en solo lectura) o una carpeta de `.eml`; el asistente explica cada proveedor y prueba la conexión antes de guardar. La contraseña se guarda cifrada en el llavero del sistema (Administrador de credenciales en Windows, Llavero en macOS) y no vuelve a salir. Paso a paso en [`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md). Lo que llega aparece en la **Bandeja de ofertas**; las que solo traen título y enlace esperan en su pestaña «Por completar» |
| **Botón «Enviar a CandidatAI»** | En **Dónde buscar → Botón del navegador**: la app guía para cargar `extension/` en Chrome, Edge o Brave y la conecta con un clic. Instrucciones: [`extension/README.md`](../extension/README.md) |
| **Portales sugeridos por sector** | Mientras no hay ningún portal, «Dónde buscar → Portales de empleo» sugiere (y el agente recomienda con «Configurar con el agente», también en «Primeros pasos») los que sirven para el sector del perfil, en el país donde se busca (sin elegir, España) y en los países de sus ubicaciones, más los de remoto si se piden (hay catálogo de España, México, Argentina, Colombia, Chile, Perú, Ecuador, Uruguay, Costa Rica, República Dominicana, Venezuela, Estados Unidos, Reino Unido, Irlanda, Portugal, Alemania y Francia): los generalistas (Infoempleo, Trabajos.com, Talent.com) y los del sector (PortalesMedicos, Colejobs, Edutalent, Turijobs, Hosteleo, Manfred…). «Añadir» abre «Añadir portal» ya relleno con las búsquedas de los puestos y las ubicaciones del perfil. Los que no permiten que un agente los recorra (InfoJobs, Indeed, LinkedIn, Tecnoempleo, Domestika…) salen aparte, con «Cómo», que lleva a la vía que sí vale: alertas por correo, el botón del navegador o su API |
| **El agente con el navegador** | En «Dónde buscar → Portales de empleo», «Configurar con el agente» (`search-jobs configurar`, que parte de las mismas sugerencias) elige portales y búsquedas (sin ventana, conversa en el panel y cada portal se guarda con «Guardar» en su tarjeta); o se añaden a mano con «Añadir portal», escribiendo solo el nombre y las direcciones de sus búsquedas (una por línea; la app reconoce el portal y pone su id): en InfoJobs, Tecnoempleo, Indeed y LinkedIn las búsquedas salen solas de los puestos y las ubicaciones del perfil, y cada portal se edita con su lápiz; `search-jobs` los recorre. LinkedIn queda desactivado hasta que se active a mano. En la franja de arriba de «Buscar», los puestos y lugares se quitan con su ✕ y se añaden con «+ Añadir puesto» o «+ Añadir lugar»; al pulsar un lugar se elige qué se acepta en él (cualquier modalidad, solo híbrido o remoto, o descartarlo), y la modalidad y el nivel se marcan como chips. Cada cambio se guarda en el perfil al momento, con «Deshacer», y al añadir un puesto se sugieren los títulos de las ofertas aprobadas que los puestos aún no cubren. En la misma franja, «Hasta N ofertas por portal» cambia a la vez el límite de los portales elegidos y el de los que se añadan (el de uno solo, en «Dónde buscar»). «Más ajustes» (con el número de grupos que tienen algo puesto) despliega debajo los años de experiencia, el sueldo mínimo, los idiomas, el contrato y la jornada, y lo que se descarta; esos se guardan juntos con «Guardar cambios», con «Deshacer» después. `/buscar/ajustes` abre la página con «Más ajustes» desplegado. Al pulsar «Buscar ahora», la app revisa a la vez las webs de empleo de las empresas con portal propio (sin el agente y sin gastar tokens; las revisadas hace poco se saltan) y un aviso dice «Buscando…» en todas las páginas hasta que terminan el agente y las empresas. Sin portales elegidos, el botón revisa solo las empresas, que se ven en tarjetas bajo los portales (Activa o Pausada y su último recorrido). En cada portal, los **problemas** son lo que impidió leerlo (captcha, inicio de sesión, página cambiada) y las **notas**, lo que el agente apuntó sin que fallara nada, como las búsquedas que dejó sin recorrer. Cada tarjeta indica qué trajo la última búsqueda, con las mismas cifras que su leyenda (**Vistas · Pasan los filtros · Ya estaban · Nuevas**, y de las nuevas, las **Reabiertas**), y por qué paró: «Llegó a lo de la búsqueda anterior» (no vuelve a abrir lo ya visto), «Alcanzó el límite: quedan 5 sin abrir» (si son muchas, conviene subir las ofertas por recorrido de ese portal), etc. El aviso «Buscando…» las suma al terminar |
| **Búsqueda pública de LinkedIn** | Interruptor «Búsqueda pública sin sesión» en la tarjeta de LinkedIn de «Dónde buscar → Portales de empleo». Apagado por defecto: va contra las condiciones de LinkedIn y puede bloquear la IP un tiempo |

El worker ejecuta las fuentes automáticas cada día a la hora de `connectors.daily_at`
(`config/policies.yaml`) y al arrancar si se perdió alguna. Detalle de cada vía:
[`FUENTES_OFERTAS.md`](FUENTES_OFERTAS.md).

## 8. De la oferta al envío

1. **Extraer:** antes, si un título o una empresa no interesan, la oferta se quita desde la Bandeja
   («Por completar» o «Por leer») con «Descartar», una a una o seleccionando varias: no gasta agente
   y se puede deshacer. `process-jobs` convierte el texto de cada oferta en datos estructurados (es
   la primera fase de «Valorar las ofertas nuevas», que sigue con el paso 2). El texto de las
   ofertas es contenido no confiable: si trae texto oculto o frases dirigidas a una IA, la ficha lo
   avisa.
2. **Valorar:** la app calcula el encaje (de 0 a 100: «buen encaje», «encaje posible» o «encaje
   bajo», y al pasar el ratón, de dónde sale) y aplica los filtros duros. El encaje no solo mira las
   skills: cuenta también los requisitos habilitantes que pide la oferta (titulación, colegiación o
   habilitación, carné, idioma certificado), que salen en la ficha y en el desglose con lo que el
   perfil tiene y lo que no, y, en las ofertas que piden pocas skills, el parecido del puesto con los
   buscados. Así, una oferta de psicología o de hostelería se valora tan bien como una de datos.
   `assess-fit` añade una valoración razonada: «Valorar las ofertas nuevas» la hace justo después de leerlas,
   solo con esas; «Valorar las que faltan», en «Por revisar», con las que no la tienen o la tienen
   desfasada (p. ej. tras cambiar el perfil), y «Valorar esta oferta» en su ficha, para una sola. Si una oferta no tiene encaje, su ficha indica qué
   falta: el perfil, que el agente la lea o las dos cosas. Al terminar «Valorar las ofertas nuevas»
   sale un resumen (y, después, con «Ver resumen» en el aviso o en la conversación): cuántas
   encajan, cuántas son dudosas o no encajan, cuántas se quedaron sin valorar por el umbral, cuántas
   cerraron los filtros y cuántas no se pudieron leer, con una gráfica y una tabla; cada fila lleva a
   la Bandeja con solo esas ofertas.
3. **Revisar:** en la Bandeja, pestaña «Revisión rápida», las flechas `↑`/`↓` para moverse, `A` para aprobar,
   `D` para descartar (con motivo) y `O` para abrir la ficha. Un descarte se deshace en el aviso;
   una aprobación, con «Reabrir» en la ficha. Si ya hay candidaturas en curso en la misma empresa,
   una línea bajo la cabecera las enlaza con su etapa (y las cerradas, en «y N cerradas»).
4. **CV:** `generate-cv 42` redacta el contenido, el código lo valida y lo genera y el rol
   `verifier` lo revisa. Antes de redactar pregunta de una vez por lo que pide la oferta y el perfil
   no respalda. El CV cubre cada requisito que el perfil prueba (la sección CV dice «Cubre 9 de 11
   requisitos» y cuáles faltan), llena la página sin relleno y va entero en el idioma de la oferta. En la ficha, la pestaña «Candidatura» muestra el CV a tamaño de lectura y,
   a su lado, un panel con:
   - **Pedir cambios:** se escribe qué cambiar («el resumen más corto», «quita el proyecto X»), o se
     pulsan sugerencias como «Más corto» o «Que ocupe 1 página», que se combinan y se editan, y el
     agente (`correct-cv`) toca solo eso, sin inventar nada, y lo verifica. Si se pide que ocupe una
     página, una versión que no cabe no se guarda.
   - **Editar texto:** se cambian a mano el resumen, el puesto de cada experiencia (solo en
     ese CV) y las viñetas, se quitan o reordenan logros con
     sus flechas y se organizan las skills por grupos: cada grupo con su nombre y sus skills como
     etiquetas (× para quitar, Intro para añadir), y «Añadir grupo», subir, bajar o quitar grupos.
     Todo sin agente. Para añadir un logro, se piden cambios. La app avisa de lo que el perfil no
     respalda, y esa versión queda sin verificar hasta pulsar «Verificar esta versión» (`verify-cv`).
   - **Diseño:** plantilla, foto, color, secciones ocultas y si los enlaces de los proyectos van con
     la dirección escrita o en el nombre del proyecto, sin gastar agente.

   Cada corrección o edición es una versión nueva: la ficha muestra qué cambió, sección a sección,
   y «Volver a esta versión» no borra ninguna. Al descargarlo, el PDF se llama
   `Nombre_Apellidos_CV_Empresa.pdf` (y la carta, `…_Carta_…`); el patrón se cambia en «Mi perfil ›
   Documentos › CV».
5. **Carta:** «Escribir carta» en la ficha (o `generate-cover-letter 42`), con el mismo desplegable
   que «Generar CV». Sigue las indicaciones generales (perfil) y las de la oferta (ficha); en segundo
   plano, si no hay ninguna, usa las de por defecto. Sale a juego con el CV. Para retocarla, «Qué
   cambiar en la carta», con sugerencias como «Más corta» o «Más formal»: el agente
   (`correct-cover-letter`) toca solo lo pedido y verifica la versión nueva.
6. **Candidatura:** `prepare-application 42` prepara las respuestas de screening. En la ficha,
   «Preparar candidatura» abre un navegador propio (perfil en `data/browser-profile/`), rellena el
   formulario y se para. Tras la revisión, solo envía si se escribe el nombre de la empresa. Ante un
   captcha o un login, se para y deja la pestaña para seguir a mano. Si se envía por otro lado, se
   marca como enviada a mano.

**Cambiar la etapa a mano, sin el agente.** No hace falta pasar por los pasos de arriba si una
oferta ya se envió por otro lado o si se sabe qué hacer con ella: la etiqueta de etapa de cada fila
de la Bandeja (y la de la cabecera de la ficha) es un menú que la mueve al instante a «Aprobada»,
«Enviada» o «En proceso», saltándose los pasos intermedios, o la cierra (descartada, rechazada por
la empresa o retirada). No gasta agente. Al moverla a «Enviada» o «En proceso» se pide el día del
envío (hoy por defecto) y, si se quiere, por dónde se envió; queda anotada como enviada por cuenta
propia, sin CV de la app. Con las casillas se mueven muchas a la vez: «Seleccionar todas» marca las
de la página y, después, «Seleccionar las N que cumplen el filtro», todas las de la vista actual; la
barra de abajo tiene «Mover a…» y «Descartar». Tras cada cambio sale un aviso con «Deshacer» y, si
alguna no se podía mover (p. ej. ya estaba más adelante), el porqué. En el historial de la oferta
el cambio sale marcado como «Cambio manual», y en Resultados cuenta como cualquier otro envío. Una
oferta movida a mano no vuelve a «Por completar» si aparece en otra búsqueda. «Por leer» y «Por
revisar» no se eligen a mano: significan que el agente ya leyó la oferta. Después se puede pedir
igualmente que la lea y la valore; para tener un CV a medida, mejor moverla a «Aprobada».

**De dónde viene cada oferta y cuándo se publicó.** La columna «Origen» de la Bandeja dice el
portal (LinkedIn, InfoJobs, «Web de la empresa» si está en la web o el ATS de la propia empresa…)
y, con un icono, cómo llegó a la app: búsqueda del agente, alerta de correo, añadida a mano, portal
de la empresa o búsqueda automática (el texto sale al pasar el ratón). El embudo de su cabecera
filtra por portal y por cómo llegó, varios a la vez. La columna «Publicada» da la fecha de
publicación en relativo («hace 3 días»); con «~» es aproximada (el portal solo decía «hace 3
días»), y en cursiva («vista hace 2 días») es que no se sabe cuándo se publicó y se muestra cuándo
la detectó la app. Para no ver las antiguas, el interruptor «Ocultar las de más de N días» (7, 14,
30, 60 o 90; se recuerda) deja fuera las publicadas, o vistas, antes, y debajo de la lista dice
cuántas quedan fuera, con «Ver todas».

## 9. Seguimiento, respuestas y resultados

- **Tablero:** kanban por etapas. Una tarjeta solo cambia de columna registrando lo que pasó
  (respuesta, entrevista, prueba, oferta, rechazo), y las tarjetas solo van hacia una etapa
  posterior: al arrastrar una, se marcan las columnas a las que puede ir. Reabrir una oferta cerrada
  está en «Actualizar estado». Entrevistas y pruebas crean un hito con fecha, exportable al
  calendario (`.ics`). En la ficha, «¿Qué ha pasado?» registra también lo que no cambia de etapa
  (otra respuesta, otra entrevista, una prueba, la oferta) y enlaza a «Anotar oferta» y a «Hitos»
  para los detalles; «Aceptar la oferta» sale cuando ya hay una oferta.
  Con «Personalizar columnas» se eligen entre 3 y 5 columnas: cada etapa va a la columna elegida con
  su selector (p. ej. «Aprobada» y «CV listo» juntas), cada columna lleva sus etapas como etiquetas y
  un nombre, y se ordenan arrastrándolas o con sus flechas. Una vista previa muestra cómo quedará el
  tablero. Es solo la vista: las etapas de las ofertas no cambian y las tarjetas siguen avanzando
  solo a una etapa posterior. «Restablecer» vuelve a las de siempre al guardar. Se guarda en el
  navegador.
- **Calendario:** todos los hitos (entrevistas, pruebas, plazos y otros, también los pasados) por
  mes, semana, día o agenda. Al pulsar uno se ven sus datos y se puede ir a la oferta. Para añadir
  uno, «Añadir hito», el «+» de un día o una hora libre de la semana: se elige la oferta (con muchas,
  se busca por empresa o puesto) y se guarda en su ficha. Hoy, los fines de semana y los días de
  otro mes se distinguen a simple vista, y cada tipo de hito lleva su color y su icono.
- **Avisos:** el `.ics` y el feed llevan alarmas, para que el calendario avise sin que la app envíe
  correos: un día y una hora antes de cada hito con hora, y a las 9:00 del día anterior de cada
  plazo. Outlook y Apple Calendar las usan; Google Calendar aplica sus propias notificaciones.
  Además, con «Avisos del navegador» (en el Calendario) y la app abierta, el navegador avisa una hora
  antes de cada entrevista o prueba, el día anterior de cada plazo y una vez al día de los
  seguimientos pendientes.
- **Seguimientos:** la app avisa de las candidaturas sin respuesta; `draft-follow-up` deja los
  borradores (máximo 2 por candidatura) y el de agradecimiento tras una entrevista. Se envían a mano.
- **Respuestas:** si se activa en un buzón, la app lee los correos de las empresas de los procesos;
  `review-replies` propone qué ha pasado y la propuesta se acepta en «Respuestas». Al aceptar o
  ignorar, un aviso indica en qué oferta ha quedado, con su enlace; «Ignorar» se puede deshacer
  desde él. Con el teclado: `J`/`K` para pasar de un correo a otro, `A` para aceptar, `I` para
  ignorar. Sin activarlo, se anota en su ficha o en el tablero con «Actualizar estado». Las
  respuestas se leen de sus propias carpetas, aparte de la de las alertas: por defecto la bandeja de
  entrada, y se eligen en el buzón con **Elegir del buzón** (p. ej. también una etiqueta
  «Procesos»). Arriba, en «Respuestas», se ve de qué buzones y carpetas se leen, con **Cambiar**. Qué
  lee exactamente: [`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md#respuestas-de-las-empresas).
- **Resultados:** qué funciona. Arriba, frases sacadas de los datos: por qué canal responden más
  (referencia, web de la empresa, portales de empleo o las ofertas añadidas a mano), cuánto tardan
  las empresas en responder, por dónde responden antes y la mejor fuente. Cada frase sale cuando hay
  datos suficientes (unas 10 candidaturas enviadas por grupo; 5 respuestas para los tiempos) y una
  diferencia clara. Debajo, agrupado por pregunta: «¿Por dónde responden más y antes?» (por canal,
  con la tasa y la mediana de días, por fuente y por referencia); «¿Dónde se quedan las
  candidaturas?» («¿Cómo van las candidaturas?», también en Inicio, con una rama por cada grupo que
  paró, la primera respuesta y la gráfica por semana); «¿Qué puestos reciben respuesta?» y «¿Por qué
  se descartan ofertas?». En «Más análisis», plegado al final: «¿Acierta el encaje?» (por encaje,
  veredicto, plantilla, carta…), el coste del agente y «La búsqueda en números» (o
  `cai stats story`): las cifras desde el principio, sin empresas, con una línea para compartir si
  interesa. `review-search` hace la retrospectiva semanal.
- **Red:** los contactos de LinkedIn (exportación CSV) se importan con
  `cai contacts import-linkedin`, y las ofertas de sus empresas muestran «N contactos»;
  `draft-message` prepara el mensaje.

## 10. Entrevistas y ofertas recibidas

- **Varias rondas:** cada entrevista es un hito propio en la ficha (sección «Proceso»), con su
  **tipo** (RR. HH. o encaje cultural, técnica o práctica, caso práctico, final u otra), su guía, su
  plan y su repaso. La guía y el simulacro se adaptan al tipo y al oficio (por competencias, un caso
  clínico, una clase de prueba, la revisión del portfolio, un role-play de venta, una prueba práctica
  en cocina…; ejercicios de código solo en puestos de software o datos) y tienen en cuenta el repaso
  de las rondas anteriores.
- **Indicaciones para prepararla:** en una entrevista programada, la caja «Indicaciones para
  preparar y ensayar» guarda lo que deben tener en cuenta «Preparar» y «Simulacro» («habrá un caso
  práctico», «más peso a la experiencia con equipos», «feedback más duro»…). Son de esa entrevista y se quedan
  guardadas hasta que se cambien.
- **Corregir una entrevista:** el lápiz la edita mientras está programada; la X la cancela (se
  queda en la ficha). Si se anotó por error, la papelera la **borra** del todo, también del
  historial y de «Resultados», y la etapa de la oferta se recalcula. Vale para cualquier hito.
- `prepare-interview 42`: lee todo lo que hay de la oferta, el perfil, lo ya enviado y la web,
  pregunta lo que falte y deja en la ficha una **guía en PDF** (el rol, las responsabilidades
  desglosadas, el encaje, lo ya respondido, la empresa y el sector, conceptos a repasar, preguntas
  probables con idea de respuesta, preguntas que hacer, la presentación personal y el plan), con el
  color de la empresa y en el idioma de la entrevista, y el plan por días. Bajo la guía, «Pedir
  cambios a la guía» (`correct-interview-guide`) toca solo lo pedido, conserva la versión anterior y
  muestra qué cambió; «Volver a la versión anterior» rehace el PDF sin agente.
- `mock-interview 42`: una pregunta cada vez, con feedback y una versión mejor basada en el perfil.
- `debrief-interview 42`: a partir de cómo fue, guarda notas y próximos pasos y propone historias
  STAR nuevas para el perfil (con confirmación).
- **Ofertas recibidas:** se anotan en la ficha y se comparan en «Ofertas recibidas», al pie del
  **Tablero** (aparece con dos o más), con el sueldo mínimo y con el rango publicado.
  `prepare-negotiation 42` prepara argumentos y guion sin proponer cifras.

## 11. El agente desde la UI

Muchas pantallas tienen botones que lanzan el agente con la orden ya escrita:

- **Sin ventana, en el portal (por defecto):** si la acción puede ir en segundo plano con el agente
  elegido (ver más abajo), el botón principal la lanza sin abrir ninguna ventana. El aviso de abajo a
  la derecha dice en qué paso va («3/6 · Redactar» en «Generar CV») o qué herramienta usa, y el
  tiempo que lleva; **Ver conversación** abre un panel lateral con lo que hace el agente, en frases
  («Leyendo el perfil», «Redactando el CV») y lo que escribe, con su formato (listas, negritas,
  código, tablas). Las herramientas seguidas ya terminadas se pliegan en una línea; lo que hace un
  subagente va en la suya, que se despliega; un fallo que el agente reintenta bien no sale, y
  **Ver detalles** enseña todo lo técnico (`Read(docs/POLICIES.md)`, los reintentos). Mientras
  trabaja, una rueda al final lo dice; si se ha subido a leer, **Ir a lo último** baja y dice cuánto
  ha llegado. Si el agente lleva una lista de tareas, se ve al día (en pantallas anchas, la página se
  aparta para dejarle sitio). Si falla, el aviso
  ofrece **Abrir en una ventana**, que retoma la misma sesión. Con **Abrir en una ventana** activado
  en la página «Agente», el botón principal vuelve a abrir la ventana del agente.
  En el panel se le puede **escribir**: mientras trabaja, se le pasa en su siguiente paso; cuando
  ya ha terminado, retoma la misma conversación (p. ej. «acorta el resumen» saca otra versión del CV
  y la verifica), con Claude Code u OpenCode; con Codex, se sigue en una ventana. La pestaña
  **Terminal** enseña lo mismo como en una consola. Las conversaciones de cada oferta se vuelven a
  abrir desde su ficha, en «Historial».
- **En una ventana aparte:** abre una ventana con el agente, donde se ve y se aprueba lo que hace.
  Es lo que hace el botón principal en las acciones que usan el navegador (buscar ofertas, elegir
  las plataformas) y en «Convertir en plantilla», y una opción del desplegable en las demás. Esos
  botones lo dicen antes de pulsarlos, en su globo, con el porqué. Desde la fase 51, todo lo demás va sin ventana con Claude Code: también
  el simulacro de entrevista (cada pregunta se contesta en una tarjeta del panel), el repaso, la
  negociación, el plan de formación, los borradores de mensajes y lo que cambia el perfil. Si un botón no puede abrir el agente, muestra la orden
  entera en un recuadro con «Copiar» e indica dónde pegarla.
- **Avisos de lo que hace el agente:** lo que se lanza con un botón (leer y valorar ofertas, revisar
  respuestas, generar o corregir un CV, la carta, investigar la empresa, preparar una entrevista…)
  sale en un aviso en cualquier página, con lo que lleva hecho, y cambia cuando termina o si no ha
  podido. Se puede minimizar o cerrar; cerrarlo no para el agente. Cuando un CV o una guía de
  entrevista está listo, el aviso ofrece **Abrir PDF**; con permiso de notificaciones y otra ventana
  delante, también una notificación del sistema. El CV queda además en `data/cvs/` y la guía en
  `data/entrevistas/`.
- **El agente pregunta en la app:** si necesita un dato para escribir un CV, una carta o una guía,
  un aviso permite contestar ahí mismo. Sin ventana, el aviso se pone ámbar con **Responder** y la
  pregunta sale en el panel de su conversación. Puede preguntar varias cosas a la vez en una sola
  tarjeta: cada opción con una línea que explica lo que implica, la recomendada marcada, algunas con
  varias respuestas y siempre un campo para escribir otra cosa; se envía todo con **Enviar**. Si Claude Code
  necesita **permiso** para algo que la acción no tiene permitido de antemano, lo pide en el mismo
  panel: «Permitir una vez», «Permitir siempre en este proyecto» o «Denegar»; sin respuesta en 5
  minutos, se deniega. Lo permitido siempre se ve y se quita en la página «Agente». Un permiso nunca
  sustituye la confirmación de una candidatura. Con Codex u OpenCode no se pide: lo que la acción no
  permite se deniega. En el simulacro de entrevista, cada pregunta sale en una tarjeta con un campo grande (se envía con Ctrl+Intro) y el agente comenta la respuesta en el panel.
- **En segundo plano** (Claude Code y OpenCode; Codex, en todas salvo `process-jobs`): para
  los skills que no preguntan (`process-jobs`, `assess-fit`, `generate-cv`, `correct-cv`,
  `verify-cv`, `generate-cover-letter` y el resumen en inglés). Corre sin ventana, solo con las
  herramientas de la app que necesita, y el aviso dice cómo va. Si el agente no puede, el
  desplegable propone uno que sí. Necesita `cai worker` en marcha (lo arranca `cai start`).
  - **Coste:** la sección «Coste» de la página «Agente» suma tokens, tiempo y, si el agente lo da,
    dinero, por acción, agente y modelo (7 y 30 días), con lo que pesa cada skill; la ficha indica lo
    gastado en esa oferta y «Resultados», por candidatura enviada y por entrevista. Lo que se hace en una
    terminal no cuenta: ahí el agente no devuelve su uso.
  - **Umbral antes de gastar:** en segundo plano, «Valorar las ofertas nuevas» y `assess-fit` solo
    valoran las ofertas con un encaje mínimo (por defecto, el mínimo de «Por revisar» menos 10; se
    cambia en «Coste»). «Por revisar» indica por qué se queda sin valorar una oferta por debajo.
  - **Varias a la vez:** por defecto, de una en una. Con `background_runs.max_parallel` (hasta 4)
    en `config/policies.yaml` van varias a la vez, nunca dos de la misma oferta; con
    `per_agent: {opencode: 1}` se limita un modelo local.
- **Dejar para la próxima sesión:** guarda el encargo. En la página «Agente», **Atender sin
  ventana** lanza cada encargo como su propia tarea, con su aviso y su panel, y lo cierra solo al
  terminar; los que necesitan una ventana (buscar ofertas, plantillas) siguen pendientes y lo dice.
  **En una ventana** abre el agente con `handle-requests`, que los hace todos seguidos.

**Qué agente se abre.** La página «Agente» empieza por el agente y si está listo (o cómo instalar
uno). «Configurar agentes» muestra los agentes instalados, qué sabe hacer cada uno y cómo instalar
los que faltan. Ahí se eligen el agente por defecto, el modelo de cada agente y, en la tabla «Por
acción», otro agente o modelo para una acción concreta (p. ej. OpenCode con un modelo local para
procesar ofertas y Claude Code para el CV). El desplegable de cada botón (la flecha ▾) indica con qué
agente se abre y permite usar otro solo esa vez. Si un agente no sirve para una acción (le falta el
navegador para buscar ofertas, p. ej.), el botón lo indica y no lo lanza. Sin nada elegido, se usa
`CAI_AGENT` del `.env` o el primero instalado. Lo que solo se puede hacer en una ventana (p. ej.
«Buscar ofertas», «Atender encargos» o «Convertir en plantilla») se abre delante y con el foco. Lo
demás, si va en una ventana, se abre detrás del navegador, que sigue a la vista: en Windows, una ventana de PowerShell minimizada en la barra de tareas, con el
nombre de la acción (ahí se aprueban los permisos que pida). En la página «Agente», **Cómo se abre la
ventana** permite elegir otra forma: **a la vista, detrás del navegador**, o **en Windows Terminal**,
que sí se pone delante (lo mismo que `CAI_TERMINAL=wt` en el `.env`, mientras no se elija otra
cosa). El aviso de abajo a la derecha dice en qué ventana está y, en Windows, **Mostrar la ventana**
la restaura y la pone delante (si Windows no lo permite, la deja parpadeando en la barra de tareas;
una pestaña de Windows Terminal no se puede traer así). Si la ventana se cierra antes de terminar, el
aviso pasa a **La ventana se cerró**; si en 3 minutos el agente no ha hecho nada con la app (suele
ser que espera una respuesta en su ventana), pasa a **El agente no ha empezado**, con **Mostrar la
ventana**, **Lanzar de nuevo** y **Marcar como terminada**. En macOS y Linux, los botones abren
Terminal.app o la terminal del escritorio; para usar otra (iTerm2, kitty…), se pone
`CAI_TERMINAL=iterm` (o su nombre o ruta) en el `.env`.

**Niveles de gasto.** En la misma página, «Económico», «Equilibrado» y «Máximo» guardan el agente y
el modelo de las acciones principales. «Económico» usa un modelo local para procesar, valorar y
clasificar respuestas, y el agente más capaz para el CV. Se rellenan una vez y se aplica uno con un
clic. «Deshacer el último» deja las preferencias como estaban.

## 12. Configuración

- **`.env`** (en la raíz, fuera de git): `CAI_DATA_DIR`, `SOFFICE_PATH`, claves de InfoJobs y
  Adzuna, IMAP (`CAI_IMAP_HOST`, `CAI_IMAP_PORT`, `CAI_IMAP_USER`, `CAI_IMAP_PASSWORD`,
  `CAI_IMAP_FOLDER`, y `CAI_IMAP_REPLIES_FOLDER` hasta elegir las carpetas de respuestas en la UI),
  `CAI_BROWSER_CHANNEL` (`chrome` o `msedge` para la
  candidatura asistida), `CAI_OPEN_WITH=default` (`cai start` abre el portal en el navegador por
  defecto en vez de en Google Chrome, que es lo que hace si está instalado), `CAI_EMBEDDINGS=off`, `CAI_UPDATE_CHECK=off` (no pregunta a GitHub si hay
  una versión nueva), `UV_PATH` (uv fuera del PATH), `CAI_LANG` (`es` o
  `en`: idioma que va primero en los mensajes de `cai start` en la terminal, que salen en los dos, y de las órdenes al agente mientras no
  se elija idioma en el portal; sin ella, el del sistema). Nada es obligatorio. Las contraseñas y
  claves (`CAI_IMAP_PASSWORD`, `CAI_ADZUNA_APP_KEY`, `CAI_INFOJOBS_CLIENT_SECRET`) mejor en el
  llavero del sistema: si están en `.env`, la app ofrece moverlas allí.
- **`config/policies.yaml`:** umbral de score, pesos del score, hora de la ingesta diaria,
  frecuencia del correo, límites de la búsqueda con navegador y de la búsqueda pública de
  LinkedIn, frases de oferta cerrada… Tras cambiar el score, `cai match rescore` recalcula y
  `cai eval matching` mide el efecto.
- **El perfil:** preferencias (puestos, nivel, modalidad, zonas, idiomas), plantilla por defecto,
  reglas de plantilla y política de foto por país.

### Idioma

La interfaz está en **español** y en **inglés**. El botón del globo, abajo en la barra lateral, abre la lista
de idiomas; el cambio es instantáneo y la app lo recuerda
en ese navegador. La primera vez sigue el idioma del navegador: español si es español; si no,
inglés. Las fechas y los números también siguen el idioma. Al cambiarlo se vuelve a pintar la
página: un diálogo o un formulario a medias se cierran, así que conviene terminarlo antes.

Lo que la interfaz no traduce: los datos (ofertas, perfil, notas), lo que redacta el agente (los
CVs, las cartas y las valoraciones siguen el idioma de cada oferta) y algunos mensajes que escribe
el servidor sin un código que traducir (ciertos avisos y resultados de ejecuciones), que siguen en
español.

## 13. Actualizar

**El aviso de Inicio.** Cuando se publica una versión nueva, Inicio lo indica, con un enlace a sus
novedades. Para saberlo, la app pregunta a GitHub cuál es la última versión publicada, como mucho
cada 12 horas; la petición no lleva ningún dato del usuario (solo la versión de la app). No pregunta
en la demo ni con `CAI_UPDATE_CHECK=off` en `.env`. «Ahora no» oculta el aviso hasta la versión
siguiente.

- **Con el instalador de Windows**, **«Actualizar ahora»** lo hace todo: tras confirmarlo, la app
  se cierra y se abre una ventana que descarga la versión nueva, comprueba su suma SHA-256, la
  instala y vuelve a abrir CandidatAI; la pestaña del navegador se recarga sola. Si el agente de IA
  está abierto, su servidor MCP usa la app: la ventana lo indica y espera a que se cierre. Funciona
  cuando la app se ha abierto con su acceso directo (`cai start`).
- **En macOS y Linux, con Docker o desde el repositorio**, el aviso da la orden para copiarla o el
  enlace a esta sección.

**Con el instalador, a mano:** se vuelve a ejecutar la misma línea de la instalación; los datos
(`%LOCALAPPDATA%\CandidatAI\data`) no se tocan y las migraciones se aplican solas.

**Copias y versiones anteriores.** Antes de aplicar cambios a la base de datos, la app guarda una
copia en `data/backups/` (`antes-de-migrar-….db`, las 5 últimas). Una versión anterior no puede
abrir unos datos que ya ha puesto al día otra más nueva: el instalador no la instala encima, y si
llega a arrancar, la app lo dice y no toca nada. Para probar una versión anterior, hay que
instalarla en otra carpeta con `-InstallDir` (`--install-dir` en macOS y Linux).

**Desde el repositorio**, con el agente **cerrado** (su servidor MCP bloquea el entorno de Python):

```powershell
copy data\candidatai.db data\candidatai.db.bak     # copia de seguridad
git pull
cd backend; uv sync
cd ..\frontend; pnpm install; pnpm build
```

`cai start` aplica las migraciones al arrancar. Después se reinician CandidatAI y el agente.

## 14. Problemas frecuentes

| Síntoma | Solución |
|---|---|
| Algo no funciona y no se sabe qué | `uv run cai doctor` comprueba base de datos, PDF, Chromium, plantillas, foto, correo y captura |
| «Hay que ejecutar `cai db upgrade`» | Hay migraciones nuevas: `uv run cai db upgrade` |
| `uv sync` falla con «fichero en uso» | Hay que cerrar el agente (su servidor MCP usa `cai-mcp.exe`) y la app (`cai.exe`), y repetir |
| Los PDF no salen | Instalar LibreOffice o `uv run playwright install chromium`; `cai doctor` lo comprueba |
| La UI dice que no conecta con la API | Arrancar CandidatAI (`cai start` o el acceso directo) y no cerrar su ventana |
| «Los puertos del 8000 al 8009 los usan otros programas» | Cerrar alguno de ellos o usar `cai start --port <otro>` (con `--port`, la app no busca otro puerto si ese está ocupado) |
| No está la UI compilada | En el repositorio, `cd frontend; pnpm install; pnpm build` (con el instalador ya viene) |
| Nada entra solo por la mañana | CandidatAI tiene que estar abierta (`cai start` arranca el worker) |
| Una plantilla sale «Sin permiso para leer la carpeta» (o «Plantillas» da `PermissionError`) | La creó un agente con *sandbox* (Codex en Windows) sin dar permisos al usuario del sistema. En un PowerShell **como administrador**: `takeown /f "<carpeta>" /r /d S` y `icacls "<carpeta>" /reset /t` |
| Las tildes salen mal en `cai --help` | Problema conocido de la consola de Windows con cp1252; la salida `--json` está bien |

## 15. Desarrollo

```powershell
cd backend
uv run pytest                                   # tests
uv run ruff check --fix; uv run ruff format     # estilo
uv run cai eval matching                         # calidad del matching
cd ..\frontend
pnpm typecheck; pnpm test; pnpm build
pnpm gen:api                                    # regenera el cliente tras cambiar la API
cd ..
uv run scripts/sync_agents.py                   # regenera la configuración de agentes desde .agents/
```

Reglas del proyecto y arquitectura: [`AGENTS.md`](../AGENTS.md) y
[`ARCHITECTURE.md`](ARCHITECTURE.md).
Contribuir: [`CONTRIBUTING.md`](../CONTRIBUTING.md).
