# Plantillas de CV

El CV se genera en dos pasos independientes:

1. **Contenido** (`CvContent`): lo redacta el agente para cada oferta a partir de tu perfil. No
   sabe nada de colores, columnas ni fotos.
2. **Presentación**: el código combina ese contenido con una **plantilla** y unas **opciones de
   render** (foto, color, secciones…). Es determinista y no usa IA: cambiar de estilo o quitar la
   foto no gasta cuota.

Un mismo contenido puede tener varios renders (por ejemplo, uno sin foto para un ATS y otro con
foto para enviar por email), y tú marcas cuál se envía.

## Tu CV como base

El camino habitual es usar **tu propio CV** como plantilla («Mi perfil → Plantillas de CV → Subir nueva plantilla», fase 08.3;
desde PDF o imagen, fase 08b): lo subes, pulsas «Convertir en plantilla» y tu agente lo convierte **una vez** con el skill
`import-cv-template` (se abre en una terminal; también puedes copiar la orden) y lo marcas «Usar por defecto». A partir de ahí, cada CV a medida sale con
tu diseño, tu orden de secciones y una extensión parecida a la del original (la `capacity` se mide
en él), con el texto redactado desde tu perfil para cada oferta. La IA no reescribe tu Word en cada
oferta: así el estilo no se degrada, la verificación es la misma y cambiar de foto o color no gasta
cuota. Lo que tu CV tenga y el perfil no (incluidas secciones como voluntariado o premios) se pasa
antes al perfil con `update-profile`, a `extra_sections` si no encaja en otra sección.

## Dónde viven

| Carpeta | Qué contiene | En git |
|---|---|---|
| `templates/<id>/` | Plantillas integradas, genéricas y sin datos personales | Sí |
| `data/templates/<id>/` | Tus plantillas, creadas a partir de tus CVs o de diseños que tengas | No |
| `data/uploads/` | Los ficheros originales que subes para convertirlos en plantilla y, en `names.json`, el nombre que elegiste para cada una (el agente lo lee en `requested_name` de `inspect`) | No |
| `data/photo.<ext>` | Tu foto original (jpg, png, webp; heic si Pillow lo abre). Otra ruta dentro de `data/` con `preferences.cv.photo_file` | No |
| `data/cache/photo/` | La foto recortada para cada forma y tamaño (se regenera sola) | No |
| `data/cache/previews/` | Previews con tu perfil y de las integradas (se regeneran solas) | No |

Si una plantilla tuya tiene el mismo `id` que una integrada, gana la tuya.

## Estructura de una plantilla

```
<id>/
  template.yaml        metadatos (obligatorio)
  template.docx        motor docx: Word con marcadores docxtpl
  template.html        motor html: Jinja2 + HTML
  style.css            motor html
  fonts/               fuentes locales opcionales (.ttf, .otf, .woff2)
  letter.docx|html     diseño de carta a juego (opcional, fase 08c)
  letter.css           motor html: estilos propios de la carta (opcional; no cuentan para el CV)
  source.<ext>         original del que se creó (solo en data/, nunca en templates/)
  preview.pdf|png      generadas con el perfil y la foto demo (no se editan a mano); el PNG es la
                       primera página y es la miniatura de la UI
```

### `template.yaml`

```yaml
id: moderno-azul                  # igual que la carpeta; minúsculas, números y guiones
name: Moderno azul
engine: docx                      # docx | html
kind: cv                          # cv (por defecto) | letter: solo diseño de carta (`carta-simple`),
                                  # sin `template.*`; no se ofrece como plantilla de CV
origin: user                      # builtin | user
source_file: source.pdf           # solo en plantillas del usuario
description: Dos columnas, barra lateral azul con contacto y aptitudes.
tags: [moderno, tech]
layout:
  columns: 2
  uses_tables: true               # tablas o cuadros de texto para maquetar
  header_paragraphs: [0, 1, 2]    # solo docx importadas: párrafos de cabecera, para crear la carta
ats_friendly: false               # true solo si: 1 columna, sin tablas ni cuadros de texto de maquetación,
                                  # sin datos clave en cabecera o pie, y texto seleccionable en orden lógico
photo:
  supported: true
  shape: circle                   # circle | square | rounded
  size_mm: 32
page:
  size: A4                        # A4 | Letter
  max_pages: 1
capacity:                         # orientativo, para que el redactor ajuste la extensión; en las
                                  # importadas, medido en el original por `inspect`
  summary_chars: 450
  experience_bullets: 9
  skill_groups: 4
sections: [summary, experience, projects, education, certifications, extra_sections, skills, languages]
                                  # en el orden en que aparecen; en las importadas, el del original
letter:                           # opcional (fase 08c): diseño de carta a juego
  file: letter.docx               # letter.docx (docx) o letter.html (html, con su style.css)
options:
  accent_color:                   # opcional; solo si la plantilla usa {{ accent_color }}
    default: "#1F4E79"
    choices: ["#1F4E79", "#2E7D32", "#6A1B9A", "#37474F"]
    free: false                   # true: admite cualquier #RRGGBB (p. ej. `carta-simple`)
fonts: [Lato, Source Sans 3]      # las que usa; se comprueba que estén disponibles al renderizar
languages: [es, en]
style:                            # opcional: lo que escribe «Ajustar diseño» (ver más abajo)
  font: Georgia                   # de la lista del editor o de `fonts`
  font_scale: 0.9                 # 0.85–1.2; solo docx
  margins_mm: 15                  # 8–30; solo docx
  hidden_sections: [projects]     # ocultas por defecto, salvo que la oferta pida otra cosa
  photo_off: true                 # tiene hueco de foto, pero se quitó (`photo.supported: false`)
  photo_shape: square             # forma elegida en el editor (en html cambia el `border-radius`)
```

`cai templates validate <id>` comprueba este fichero contra el modelo Pydantic `TemplateMeta` y
que el `template.*` solo usa variables del contrato (y el `letter.*`, solo las del contrato de la
carta).

## Contrato de variables

Lo que recibe cualquier plantilla, en los dos motores:

| Variable | Contenido |
|---|---|
| `name`, `subtitle`, `summary` | Texto |
| `contact.email`, `contact.phone`, `contact.city`, `contact.linkedin`, `contact.github` | Texto; vacíos si no aplican |
| `contact.links[]` | Desde la 55.4: los enlaces del perfil marcados para el CV (portfolio, web, Behance, la ficha del colegio…), cada uno con `kind`, `text` (sin `https://` ni `www.`) y `url`. Vacía si no hay. Las plantillas anteriores no la pintan: siguen valiendo |
| `photo` | Imagen ya recortada con la forma de `photo.shape`, o vacío si esta vez no lleva foto |
| `experience[]` | `role`, `company`, `city`, `start`, `end`, `bullets[]` |
| `projects[]` | `name`, `date`, `url` (enlace del proyecto, vacío si no tiene), `bullets[]` |
| `education[]` | `title` (en el idioma del CV, desde la 49.5), `center`, `start`, `end`, `detail` |
| `certifications[]` | `name` (en el idioma del CV, desde la 49.5), `issuer`, `date`. Desde la 55.4 también colegiaciones y carnés: su número va en `issuer` («COAG · nº 4567») y, si hay alguno, `labels.certifications` dice «Habilitaciones y certificaciones» / «Licences and certifications» |
| `skills[]` | `group`, `items[]` (objetos, no diccionarios: `{{ s.items }}` funciona) |
| `extra_sections[]` | `title` (en el idioma del CV), `items[]` con `text` y `date` (desde la 08.3) |
| `languages[]` | `language`, `level` |
| `labels.*` | Títulos de sección en el idioma del CV (`labels.experience` = «Experiencia» / «Experience») |
| `accent_color` | Color elegido, si la plantilla lo admite |
| `show.<sección>` | `false` si esa sección se ha ocultado para esta oferta o está vacía (así no quedan títulos sin contenido) |

Las fechas llegan ya formateadas en el idioma del CV: `start` = «mar. 2024» / «Mar 2024» y
`end` = «actualidad» / «Present» si sigue. El contacto lo pone el código desde el perfil (el
agente no lo ve). `education[].detail` va vacío de momento: el perfil no tiene ese campo.

**Enlaces:** `contact.linkedin`, `contact.github`, `contact.links[].text` y `projects[].url` se pintan como
texto; al renderizar, el código los convierte en enlaces que se pueden pulsar en el PDF, con el
formato que les dé la plantilla. La plantilla no pone `href` externos (en html los quita el
saneado). Si se elige que el nombre del proyecto sea el enlace, `projects[].url` va vacío y se
enlaza el nombre; pinta la dirección dentro de un `{% if p.url %}`. En html conviene `a { color: inherit; text-decoration: none; }` para que no cambie
el diseño.

### Motor docx (docxtpl)
- Variables `{{ subtitle }}`; bucles de párrafo `{%p for e in experience %}` … `{%p endfor %}`;
  filas de tabla `{%tr for … %}`; condicionales `{%p if photo %}`.
- La foto es un `InlineImage` y se coloca donde esté `{{ photo }}`.
- **No escribas los marcadores a mano en Word**: Word los parte en fragmentos y dejan de
  funcionar. Usa el skill `import-cv-template`, que marca la plantilla con
  `cai templates build-docx`: el código fusiona los fragmentos de cada párrafo e inserta cada
  marcador de una pieza.
- Genera DOCX y PDF (con LibreOffice o Word). Sin ninguno de los dos, una plantilla docx que
  eligieron las reglas o el valor por defecto se cambia por la HTML de reserva, con el aviso
  `docx_converter_missing`, en lugar de fallar: `cv.html_fallback_template` para el CV y
  `cover_letter.html_fallback_template` para la carta (las dos, `moderna-2col`, en
  `config/policies.yaml`). Si la elegiste tú, falla con `pdf_unavailable` y no se guarda nada. Si
  la oferta es de un ATS, sale además `not_ats_friendly`: la de reserva tiene dos columnas.

### Importar desde Word (fase 08.3)

Lo hace el skill `import-cv-template` con tres comandos que solo trabajan dentro de `data/`:

1. **`cai templates inspect <fichero> --json`**: página (tamaño, márgenes, columnas), fuentes que
   se ven (por caracteres, resolviendo estilos y tema), colores, tablas, cuadros de texto,
   imágenes (con su tamaño y si parecen una foto), cabecera y pie, las secciones en su orden (las
   que no están en el contrato salen como `extra`), la `capacity` medida en el original y una
   estimación de `ats_friendly` con sus motivos. Y los **párrafos numerados** (cuerpo, tablas y
   cuadros de texto, y después cabeceras y pies) con sus fragmentos ya fusionados cuando comparten
   formato.
2. **`cai templates build-docx --source <fichero> --mapping <json> --id <id> [--name N] [--force]`**
   aplica el mapeo del agente:
   ```json
   {"paragraphs": [
     {"index": 0, "action": "variable", "text": "{{ name }}", "header": true},
     {"index": 4, "action": "variable", "text": "{{ labels.experience|upper }}",
      "start": ["if show.experience"]},
     {"index": 5, "action": "variable", "start": ["for e in experience"],
      "runs": [{"text": "{{ e.role }}", "like": 0}, {"text": " | {{ e.company }}", "like": 1}]},
     {"index": 6, "action": "variable", "text": "{{ b }}",
      "start": ["for b in e.bullets"], "end": ["endfor", "endfor", "endif"]},
     {"index": 7, "action": "delete"}
   ]}
   ```
   - `action`: `static` (por defecto: se queda como está), `delete`, `variable` (`text`, o `runs`
     para mezclar formatos: cada parte copia el del fragmento `like`) o `photo` (la imagen del
     párrafo pasa a ser `{{ photo }}`).
   - `start` abre bloques antes del párrafo (`for x in y`, `if cond`) y `end` los cierra después
     (`endfor`, `endif`). Con `scope: row`, el bloque es la fila de tabla entera (`{%tr … %}`).
   - `header` marca la cabecera (nombre, subtítulo, contacto, foto): queda en
     `layout.header_paragraphs` para la carta a juego de la fase 08c.
   - Una fila de tabla cuyos párrafos se borran todos desaparece; las copias de compatibilidad de
     los cuadros de texto (`mc:Fallback`) se quitan para que no conserven el texto original.

   Antes de tocar el fichero, el mapeo se monta como una plantilla de borrador y se renderiza con
   todo el perfil demo: bloques sin cerrar, variables fuera del contrato o atributos que no existen
   (`e.rol`) salen juntos, con el `index` del párrafo. Después, cada párrafo mapeado se reescribe
   en un solo fragmento (o uno por parte de `runs`) con el formato del original. Escribe
   `template.docx`, `source.docx`, `source.png` (primera página del original) y un `template.yaml`
   con las secciones en el orden en que las usa el mapeo, la `capacity` y las páginas del
   original, la foto, la cabecera y el `ats_friendly` de `inspect`. Si la plantilla resultante no
   renderiza, no deja nada.
3. **`cai templates validate <id>`** (yaml, contrato y render con el perfil demo) y
   **`cai templates preview <id> [--profile demo|real]`**: PDF y PNG; con `demo`, en la carpeta de
   una plantilla tuya (es su miniatura); con `real` o en una integrada, en `data/cache/previews/`.
   Avisa si no cabe en `page.max_pages` o si falta una fuente.

Limitaciones: una foto flotante pasa a ir en línea en su párrafo (se avisa), y el color de acento
no se parametriza en las plantillas importadas (sigue el del original).

### Motor html (fase 08b)
- `template.html` es Jinja2 (sandbox, autoescape y variables estrictas: `e.rol` falla al validar)
  con las mismas variables que el docx: `{{ name }}`, `{% for e in experience %}`… La foto es
  una ruta local: `{% if photo %}<img src="{{ photo }}">{% endif %}`. El color de acento llega en
  `accent_color`; lo habitual es `<style>:root { --accent: {{ accent_color }}; }</style>` y usar
  `var(--accent)` en `style.css`.
- Se imprime a PDF con Chromium (Playwright) **sin JavaScript y sin red**: la página se carga
  desde un origen virtual y solo se sirven ficheros de la carpeta de la plantilla, `fonts/` (de la
  plantilla o, si no está ahí, de `data/fonts/`) y la foto recortada. Cualquier otra petición se
  aborta.
- Tamaño de página y márgenes, con CSS `@page` (`@page { size: A4; margin: 0; }`). El tamaño de
  las opciones de render (`page_size`) se impone sobre el de la plantilla.
- **Saneado** en dos capas. `cai templates validate` falla, indicando fichero y línea, si
  `template.html` o `style.css` tienen `<script>`, atributos `on*`, `<iframe>`, `<object>`,
  `<embed>`, `<base>`, `javascript:` o URLs remotas en `src`, `href`, `srcset`, `url()`,
  `image-set()` o `@import`. Al renderizar, además, se quitan del HTML generado y de los CSS
  servidos, y Chromium arranca sin resolución de nombres. Se admiten rutas relativas, `data:`, `mailto:`
  y `tel:`.
- **Fuentes** con `@font-face` desde `fonts/` (woff2, ttf u otf). Si el PDF acaba con otra
  fuente, aviso `font_substituted`, como en docx. `moderna-2col` trae Lato (OFL) en sus `fonts/`.
- Solo genera PDF: cada render html lleva el aviso `pdf_only`. Si un portal exige Word, se
  renderiza ese CV con una plantilla docx (la UI lo indica).
- Requiere Chromium de Playwright: `uv run --directory backend playwright install chromium`.
  `cai doctor` comprueba que está y que imprime `moderna-2col` sin red. Cada render tarda unos
  2 s.

### Importar desde PDF, imagen o HTML (fase 08b)

El diseño no se puede reutilizar como en Word: se **recrea** en HTML. El agente necesita ver
imágenes. Los comandos, igual que en Word, solo trabajan dentro de `data/`:

1. **`cai templates inspect <fichero> --json`** (`.pdf`, `.png`, `.jpg` o `.html`):
   - **Páginas en PNG** en `data/tmp/inspect/<fichero>/` (`page_images`; hasta 3), para que el
     agente las vea.
   - **Bloques de texto** (PDF y HTML): cada línea con posición y tamaño en mm, cuerpo en pt,
     fuente, negrita y cursiva. **Imágenes**, con su posición y si parecen una foto
     (`photo_candidate`). **Fuentes** que usa.
   - **Paleta dominante** (`colors`, con la fracción de página) y **maquetación** estimada sobre
     la imagen (`layout`): columnas y dónde se separan, barra lateral a sangre y su color, banda
     de cabecera, fondo y márgenes.
   - Como en Word: **secciones en su orden**, con la columna de cada una (`extra` = fuera del
     contrato), la **`capacity` medida** (logros por experiencia, por viñeta o por sangría) y la
     estimación de **ATS** (una plantilla html nunca es `ats_friendly`).
   - Un HTML se imprime antes con el motor html (saneado, sin red ni JavaScript y sin cargar
     ningún otro fichero: su carpeta es `data/uploads/`, con tus otros CVs). Sus imágenes y
     fuentes propias no se ven; el agente recrea el diseño mirando la página. Una **imagen** no
     tiene texto: secciones y `capacity` salen vacías y `capacity_note` pide al agente que las
     lea en la imagen.
2. **`cai templates scaffold-html --source <fichero> --id <id> [--name N] [--sections a,b,c]
   [--side x,y] [--force]`** crea `data/templates/<id>/` con una base que ya se parece al
   original:
   - `template.html`: cabecera (con banda de color si la había), columna principal y lateral en
     su lado (la barra a sangre ocupa toda la página) y foto donde estaba.
   - `style.css`: márgenes, colores, fuentes del texto y de los títulos, y el acento como
     `var(--accent)`.
   - `template.yaml`, `source.<ext>` y `source.png`.

   Las secciones salen de `inspect` (primero la columna principal, después la lateral) o de
   `--sections`/`--side`, que en una imagen son obligatorias en la práctica. El acento detectado
   queda como color por defecto, con los cuatro habituales como alternativa. Si la base no
   renderiza con el perfil demo, no queda nada.
3. El agente **ajusta** `template.html` y `style.css` mirando `source.png`: tipografía, tamaños,
   separadores, iconos (CSS o SVG en línea, nada remoto) y la forma de la foto. Las fuentes que
   no estén instaladas van en `fonts/` (si su licencia lo permite) o se cambian por la libre más
   parecida.
4. **`cai templates validate <id>`** (yaml, saneado, contrato y render con el perfil demo) y
   **`cai templates compare <id> --source <fichero>`**: el original y la preview con el perfil
   demo lado a lado en `data/tmp/compare/<id>/comparacion.png`, con una **SSIM** (0-1) sobre las
   páginas desenfocadas y en baja resolución. Es orientativa: sirve para ver si un cambio acerca
   o aleja la recreación, no como nota (diseños distintos dan 0,4-0,65). Lo que cuenta es mirar la
   imagen.

Limitaciones: la recreación es aproximada; columnas, márgenes y logros se estiman y pueden
fallar en diseños muy irregulares. Una plantilla html solo da PDF. Su carta a juego (`letter.html`)
la escribe el skill `import-cv-template` desde la cabecera recreada (§Cartas de presentación).

## Opciones de render por oferta (`CvRenderOptions`)

```yaml
template_id: null          # null = según reglas
photo: auto                # auto | include | exclude
accent_color: null         # null = el de la plantilla
max_pages: null            # null = preferences.cv.max_pages o, si tampoco, el de la plantilla
hidden_sections: []        # p. ej. [projects, extra_sections]
page_size: null            # null = el de la plantilla
project_links: null        # url | name; null = preferences.cv.project_links o, si tampoco, url
```

Cómo se resuelve lo que queda en `null` o `auto`:

1. **Plantilla**: la opción explícita, si la hay; si no, la primera regla de
   `preferences.cv.template_rules` que encaje con la oferta; si no, `preferences.cv.default_template`;
   si no, la integrada `ats-simple`.
2. **Foto** (`auto`): se incluye si la plantilla la admite, hay foto y
   `preferences.cv.photo_policy` la permite para el país de la oferta. La foto es
   `preferences.cv.photo_file` (relativa a `data/`) y, si ese fichero no existe, el primer
   `data/photo.*`. Se recorta centrada a la forma y tamaño de la plantilla (`circle` y `rounded`
   con fondo transparente), respetando la orientación EXIF.
3. **Páginas**: la opción > `preferences.cv.max_pages` > `page.max_pages` de la plantilla.
4. **Enlaces de los proyectos**: la opción > `preferences.cv.project_links` > `url`. Con `url` se ve
   la dirección; con `name`, el nombre del proyecto es el enlace (subrayado) y la dirección no sale.
   Funciona con cualquier plantilla que pinte `projects[].name`: `projects[].url` llega vacío.
5. Lo demás, lo que diga la plantilla.

Las reglas pueden mirar el país de la oferta, el ATS detectado por su URL
(`config/policies.yaml` → `ats_platforms`, el dominio o un subdominio suyo), el `domain` de la
extracción (palabras completas, sin tildes) y el idioma del CV. Encaja la regla que cumple
todas sus condiciones; la primera que encaje decide, y si su plantilla no existe se avisa
(`template_not_found`) y se sigue con `default_template`.

El **país** sale de las ubicaciones de la extracción y de la oferta con `config/countries.yaml`
(nombres de país, regiones y ciudades en es/en, por palabra completa y sin tildes; los nombres
ambiguos, como Valencia, no cuentan). Si la oferta está en varios países, una regla de país
encaja si alguno está en su lista y la foto `auto` solo va si la política la permite en todos.
Si no se reconoce ningún país, se aplica `photo_policy.default`.

```yaml
template_rules:
  - when: {ats: [workday, taleo, successfactors, icims]}
    use: ats-simple
  - when: {country: [GB, IE, US, NL]}
    use: ats-simple
  - when: {domain: [diseño, marketing, producto]}
    use: moderno-azul
```

## Avisos al renderizar

El render nunca se bloquea en silencio: devuelve avisos que ves en la UI y recibe el agente.

| Aviso | Cuándo |
|---|---|
| `too_long` | Supera `max_pages` |
| `template_not_found` | Una regla o `default_template` piden una plantilla que no existe o no es válida; se usa la siguiente opción |
| `not_ats_friendly` | La oferta usa un ATS conocido y la plantilla no es `ats_friendly` |
| `photo_excluded` | Pediste foto pero la plantilla no la admite o no hay foto |
| `section_not_supported` | El contenido tiene una sección que la plantilla no muestra |
| `untranslated` | Una formación o una certificación del CV no tiene versión en su idioma en el perfil y sale con la que hay (el render nunca traduce). Un título sin idioma (un texto) solo avisa si se lee como del otro idioma: dos o más palabras como «de», «en», «datos» en un CV en inglés |
| `copied_from_offer` | CV y carta: el subtítulo, el resumen, un logro o un párrafo de la carta copian de la oferta 8 o más palabras seguidas (sin contar mayúsculas, tildes ni puntuación). No cuentan para llegar a 8 (aunque salen en la frase) el título del puesto, las skills de la oferta y del perfil (con sus alias) ni las titulaciones y certificaciones del perfil, cada uno de hasta 4 palabras: una «skill» más larga de la extracción es una frase de la oferta y sí cuenta. Como mucho 10 por render. Lleva la frase de la oferta (`quote`) y dónde sale (`location`: `section`, y la empresa o el proyecto y el número de logro o de párrafo); la UI las agrupa en un aviso que se despliega |
| `font_substituted` | Falta una fuente de la plantilla y el PDF usa otra |
| `pdf_only` | Motor html: no hay DOCX |
| `letter_fallback` | Carta: la plantilla elegida no tiene diseño de carta y se usa `carta-simple` con su color |

**Maquetación del PDF** (fase 25.5, `documents/layout.py`). Sobre el PDF ya renderizado, para el
CV y la carta. Son avisos, nunca bloqueos (solo `too_long` impide «Usar este para enviar»), y
cada uno lleva la página afectada (`page`) y cómo se arregla (`fix`: `template`, con otra plantilla y
sin agente, o `content`, recortando o, con `underfilled`, ampliando). Umbrales en `layout` de `config/policies.yaml`.

| Aviso | Cuándo | `fix` |
|---|---|---|
| `orphan_heading` | Un título de sección o de puesto en el último 10 % de una página, con casi nada debajo, y su contenido en la siguiente | `content` |
| `large_gap` | Un hueco vertical de más del 15 % de la página entre dos líneas, o al pie de una página que no es la última | `template` |
| `footer_overlap` | Texto en el último 3 % de la página o a menos de 14 pt de un borde | `template` |
| `nearly_empty_last_page` | Más de una página y la última ocupa menos del 15 % de su alto | `content` |
| `text_layer` | El texto del PDF no trae el nombre, el correo o el teléfono tal cual (iconos, glifos rotos) o el nombre no sale antes que los títulos | `template` |
| `underfilled` | Solo el CV: la última página ocupa menos del 90 % de su alto útil (`target_fill_pct`), también con una sola página. No sale si el CV no cabe ni con otro aviso que pida recortar (`fix: content`) | `content` (ampliar) |

**Aprovechar la hoja.** `check_cv_fit` dice cuánto ocupa la última página sobre su alto útil
(`last_page_fill_pct`) y cuántas líneas caben aún (`free_lines`). El alto útil va de donde empieza el
texto hasta la misma distancia del pie: la plantilla no expone sus márgenes y se suponen iguales
arriba y abajo, y lo que cae por debajo o en la zona del pie (un número de página) no cuenta. Con `underfilled`, el
redactor amplía con contenido del perfil relevante para la oferta (logros que dejó fuera, más
detalle, un proyecto, skills), nunca con relleno; si el perfil no da para más, el hueco se queda y
el aviso lo dice. Al corregir un CV no se amplía: solo se hace lo pedido.

Los títulos no se adivinan por la fuente: son los de las secciones que tiene el CV y el puesto de
cada experiencia. Una plantilla importada con dos columnas debe poner en el HTML primero el
contenido con el nombre y después la barra lateral (como `moderna-2col`): si no, el texto del PDF,
que es lo que lee un ATS, empieza por la barra y salta `text_layer`.

Límite conocido: las líneas de las dos columnas se juntan por altura, así que en un diseño de dos
columnas un título huérfano o un hueco de una columna puede quedar tapado por la otra (falta un
aviso, nunca sobra).

## Renders

Cada render guarda sus opciones resueltas, sus ficheros en `data/cvs/<job_id>/<document_id>/<render_id>/`
y el hash de la plantilla. En la ficha de la oferta, sección «CV», eliges plantilla (con su
miniatura), foto, color y secciones ocultas y pulsas «Generar»: crea un render nuevo con el
mismo contenido verificado, sin agente. Puedes ver dos renders lado a lado y marcar con «Usar este
para enviar» el que irá en la candidatura (uno por CV). Si los ficheros de una plantilla cambian
después de un render, la UI lo marca como «Plantilla cambiada».

## Nombre del fichero al descargar

Los ficheros se guardan en disco con un nombre técnico (`CV-Lucia-Varela.pdf`); al descargarlos, el
nombre sale del patrón `preferences.cv.file_name` del perfil vigente, así que un cambio vale también
para los CVs ya generados. Vacío, el de por defecto: `{nombre}_{apellido}_{documento}_{empresa}`
(`Lucia_Varela_Otero_CV_Acme_Analytics.pdf`).

| Variable | Alias | Valor |
|---|---|---|
| `{nombre}` | `{name}` | la primera palabra del nombre del perfil |
| `{apellido}` | `{surname}` | el resto del nombre |
| `{documento}` | `{document}` | `CV` o `Resume` y `Carta` o `Cover_Letter`, según el idioma del documento |
| `{empresa}` | `{company}` | la empresa de la oferta, sin forma jurídica (S.L., Inc.…) |
| `{puesto}` | `{title}` | el título de la oferta |
| `{fecha}` | `{date}` | el día del render, `AAAA-MM-DD` |

El resultado es ASCII (sin tildes ni signos que Windows no admite), con `_` en lugar de espacios,
40 caracteres como mucho por dato y 100 en total. Un dato que falta desaparece con su separador. El
mismo nombre se usa para el Word, la carta en TXT y la copia en `data/documentos/candidaturas/`
(ahí, si el CV y la carta coincidieran porque el patrón no lleva `{documento}`, la segunda acaba en
`_2`). Una variable desconocida no se guarda: el perfil no valida.

## Plantillas integradas

| id | Motor | Fase | Estilo |
|---|---|---|---|
| `ats-simple` | docx | 08 | Una columna, sin foto, tipografía estándar. La opción segura para portales con ATS |
| `clasica-foto` | docx | 08 | Una columna con cabecera y foto circular, sobria; color de acento a elegir entre 4. No apta para ATS (cabecera en tabla) |
| `moderna-2col` | html | 08b | Dos columnas con barra lateral de color a sangre (foto circular, contacto, habilidades, idiomas y certificaciones), 4 colores de acento y fuente Lato incluida. Solo PDF; no apta para ATS |
| `carta-simple` | docx | 08c | Solo carta: cabecera sobria sin foto y color de acento libre. Respaldo cuando la plantilla del CV no trae carta |

Desde la 08c, `ats-simple`, `clasica-foto` y `moderna-2col` traen también su `letter.*`.

## Renombrar, eliminar y restaurar

En «Mi perfil → Plantillas de CV», todas las plantillas tienen «Usar por defecto» y, en su menú «···», «Eliminar»:

- **Las tuyas** (`data/templates/`) se renombran con el lápiz (solo cambia el nombre que se ve: el
  `id` sigue igual, porque los CVs ya hechos lo usan) y se eliminan de verdad, junto con el CV que
  subiste para crearlas. Los CVs ya generados conservan su PDF y su Word.
- **Las de la app** no se renombran ni se borran del disco: una actualización las repondría y son
  el respaldo de la app. «Eliminar» las quita de tu lista, del selector de cada oferta y de lo que
  ve tu agente (se apuntan en `data/templates-hidden.json`), y vuelven con «Restaurar», en
  «Plantillas eliminadas». Un CV ya hecho con una de ellas se puede seguir regenerando.
- Si la eliminada era tu plantilla por defecto, deja de serlo y la elige la app. Las reglas de
  `template_rules` no se tocan: si piden una plantilla que falta, la app avisa y sigue con la
  siguiente opción.

## Duplicar, exportar e importar

En el menú «···» de cada tarjeta de «Mi perfil → Plantillas de CV»:

- **Duplicar** copia la carpeta de la plantilla (de la app o tuya) a `data/templates/<id>-copia`
  (o `-copia-2`…) como plantilla tuya, con «(copia)» en el nombre. No copia el CV original del que
  salió (`source.*`). Así se retoca una de la app sin perderla.
- **Exportar a un fichero** descarga `<id>.cai-template`. Antes, la app comprueba que no lleva
  datos personales: ni el nombre, el correo, el teléfono o los enlaces de tu perfil, ni correos o
  teléfonos con forma de dato real (los de ejemplo, como `@example.com`, no cuentan), ni tu foto
  (en la carpeta o dentro del Word). Si encuentra alguno, no exporta y dice en qué fichero. Si la
  plantilla lleva imágenes, las enseña para que compruebes que ninguna es personal. Nunca van el
  CV original ni las previews, y los Word salen sin autor en sus propiedades. La comprobación busca
  lo que el perfil tiene ahora (el nombre completo, no solo el de pila) y lo que tiene forma de
  correo o teléfono: ayuda, pero no sustituye a mirar el fichero antes de compartirlo.
- **Importar una plantilla** (junto a «Todas las plantillas») abre un `.cai-template` en una
  carpeta temporal de `data/tmp/` sin fiarse de él: sin rutas fuera de la carpeta, como mucho 80
  ficheros y 20 MB, solo los tipos de una plantilla (`template.yaml`, `.docx`, `.html`, `.css`,
  fuentes, PNG o JPG y la licencia de las fuentes en `.txt`; ni SVG ni ejecutables) y Word sin
  macros, objetos incrustados ni recursos de internet (también con límites de tamaño dentro del
  Word), y un `template.yaml` sin anclas ni alias de YAML. El CV original y las previews que traiga
  se descartan. Lo valida igual que una plantilla creada desde un CV (variables
  del contrato, saneado del motor html y un render con la candidata de ejemplo) y enseña su vista
  previa. Solo con «Añadir la plantilla» pasa a `data/templates/`; si ya hay una con ese `id`, entra
  con otro (`<id>-2`).

### El formato `.cai-template`

Un zip con los ficheros de la carpeta de la plantilla, tal cual, y un `cai-template.json`:

```json
{ "format": 1, "id": "elegante", "name": "Elegante", "engine": "html", "exported_at": "2026-12-20T10:00:00+00:00" }
```

`format` es la versión del formato (hoy, `1`): un fichero de otra versión no se importa. Al
importarlo, `id` y `origin` de `template.yaml` se reescriben (`origin: user`) y se quita
`source_file`. Una carpeta de plantilla comprimida con ese `cai-template.json` es un
`.cai-template`: es el formato de las plantillas compartidas de `templates/community/` (ver su
README).

## Ajustar el diseño

«Ajustar diseño», en el menú «···» de una plantilla propia, abre una ventana con los controles a la
izquierda y la vista previa a la derecha, que se rehace con la candidata de ejemplo poco después de
cada cambio (`POST /templates/{id}/style/preview`, sin guardar). En una plantilla de la app la
opción es «Duplicar y ajustar»: se crea una copia propia y se ajusta esa. Se puede cambiar:

| Ajuste | docx | html | Cómo se aplica |
|---|---|---|---|
| Color de acento | ✓ | ✓ | Solo si la plantilla tiene `options.accent_color`: pasa a ser su `default` (y se añade a `choices` si es otro `#RRGGBB`). |
| Tipografía | ✓ | ✓ | Calibri, Arial, Cambria, Georgia, Garamond o Times New Roman, más las de `fonts`. En docx se cambian las fuentes del documento generado (estilos, texto, cabeceras y pies); en html se añade una hoja al final con la fuente y un respaldo del mismo tipo. |
| Tamaño del texto | ✓ | — | Del 85 % al 120 %: se multiplican los tamaños del documento generado. |
| Márgenes | ✓ | — | De 8 a 30 mm, iguales en los cuatro lados. |
| Foto | ✓ | ✓ | Con o sin, si la plantilla tiene hueco, y la forma (círculo, cuadrada o redondeada). |
| Secciones visibles | ✓ | ✓ | Las que se quitan quedan ocultas por defecto; si las opciones de una oferta ocultan otras, mandan esas. Siempre queda al menos una. |

En html no se escala el texto ni se cambian los márgenes: cada diseño fija sus medidas y algunos
llegan al borde de la hoja. Nada de esto toca el código de la plantilla (`template.docx`,
`template.html`, `style.css`): se guarda en `template.yaml` (`style`, `photo`,
`options.accent_color`) y se aplica al renderizar. «Guardar» (`PUT /templates/{id}/style`) primero
renderiza con los ajustes nuevos y solo si sale bien escribe el fichero y rehace la preview de la
galería. El editor manda todos los ajustes a la vez: guardar reemplaza el bloque `style` entero,
y quitar un ajuste (la fuente, el tamaño o los márgenes) vuelve a lo de la plantilla. La fuente
tiene que estar en la lista o en `fonts` (`cai templates validate` lo comprueba). Si no está
instalada, la vista previa lo avisa: el PDF usa otra. En html, la fuente se aplica a todo el texto
salvo el código (`code`, `pre`). En docx, el tamaño escala los tamaños que fija el documento; el
texto sin tamaño propio sigue con el de Word. La carta a juego de la plantilla (`letter.*`) recibe
la misma fuente, tamaño y márgenes.

## Cartas de presentación (fase 08c)

La carta sigue la misma separación que el CV: el agente redacta `CoverLetterContent` (saludo,
párrafos con evidencias y despedida) según tus indicaciones, y el código la presenta.

- **A juego con el CV**: por defecto se renderiza con la plantilla, la foto y el color del render
  seleccionado del CV de esa oferta, usando el `letter.*` de la plantilla. Si no tiene, se usa
  `carta-simple` con el mismo color y se avisa (`letter_fallback`).
- **Integradas**:
  - `ats-simple` y `clasica-foto` traen `letter.docx`, con su misma cabecera (la de
    `clasica-foto`, con foto en tabla), generado por `scripts/build_builtin_templates.py`;
  - `moderna-2col` trae `letter.html` y `letter.css`, con la barra lateral (foto y contacto) y la
    cabecera del CV.
- **`cai templates build-letter <id> [--force] [--json]`** (plantillas docx del usuario):
  - parte de su `template.docx`;
  - conserva los bloques del principio (párrafos y tablas) que solo usan variables de cabecera
    (`name`, `subtitle`, `contact`, `photo`), con los párrafos de control que los cierran;
  - quita el resto y añade el cuerpo de la carta con el formato del primer párrafo de contenido
    del CV (no de los títulos);
  - lo comprueba con el contrato de la carta y renderizándolo, y declara `letter` en
    `template.yaml`.

  Errores:
  - sin cabecera (`layout.header_paragraphs` vacío), o con la cabecera mezclada con el cuerpo
    (p. ej. en una tabla a dos columnas): error claro, y la carta sigue saliendo con
    `carta-simple`;
  - una integrada o una html: error;
  - si ya tiene carta: `exists` salvo con `--force`.

  En html, el skill `import-cv-template` escribe `letter.html` desde la cabecera del diseño
  recreado.
- **Ver y validar**: `cai templates preview <id> --letter` la renderiza con una carta de muestra
  (en `data/cache/previews/`). `cai templates validate <id>` también renderiza la carta. Una
  plantilla cuyo `letter` declarado no existe, o usa variables fuera del contrato de la carta, es
  inválida.
- **Hash**: el del CV no mira `letter.*` ni el bloque `letter:` de `template.yaml`, y el de la
  carta no mira `template.docx|html`. Añadir o retocar la carta no marca los CVs ya renderizados
  como «Plantilla cambiada», ni al revés.
- **Contrato de la carta**: la cabecera del CV (`name`, `subtitle`, `contact.*`, `photo`,
  `accent_color`, `labels`) más `date` (hoy en Europe/Madrid, «3 de octubre de 2026» / «3 October
  2026»), `place` (tu ciudad), `recipient` (vacío si es genérica), `greeting`, `paragraphs[]`
  (textos) y `sign_off`. `subtitle` es el del CV de la oferta o, si no lo hay, tu `headline`.
- **Resolución** (`CoverLetterRenderOptions`, todo `null`/`auto` por defecto):
  - plantilla base: la de la opción > la del render seleccionado del CV > las reglas del perfil;
  - si la base no tiene `letter`, se usa `cover_letter.fallback_template` (`carta-simple`) con el
    aviso `letter_fallback`;
  - color, foto y tamaño de página, los del render seleccionado del CV (o los de las reglas): el
    color se mantiene si el diseño de carta lo admite (o es `free`); si no, el suyo por defecto;
  - una plantilla elegida a mano que no tiene carta da `not_found`.
- **Renders**: van con los del CV en `data/cvs/<job_id>/<document_id>/<render_id>/` como
  `Carta-<Nombre>.pdf|docx`. No registran eventos. El primero que cabe queda seleccionado. La
  fecha es la del día del render: renderizar de nuevo una carta antigua la actualiza.
- **Texto plano**: saludo, párrafos, despedida y nombre, separados por líneas en blanco, en UTF-8
  con saltos `\r\n`. Sin destinatario, fecha ni contacto: es para pegar en un formulario.
- **Formatos**: PDF (y DOCX en motor docx) por render, una página como máximo (`too_long` si no
  cabe), y **texto plano** generado al vuelo desde el contenido, para pegarlo en formularios.
