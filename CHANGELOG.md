# Changelog

Lo que cambia en cada versión de CandidatAI para quien la usa. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones,
[versionado semántico](https://semver.org/lang/es/). Cómo se versiona y se publica: `CONTRIBUTING.md`.

Cada fase añade lo suyo a «Sin publicar», y lo mismo en inglés a «Unreleased» de
[`CHANGELOG.en.md`](CHANGELOG.en.md): los dos tienen las mismas versiones, fechas y cambios. Al
publicar, esa sección pasa a ser la de la versión nueva, y las notas de la release en GitHub son su
texto en inglés con el español debajo (`scripts/release_notes.py`).

## [Sin publicar]

## [1.2.0] - 2026-12-23

### Añadido

- **Buscar en «Dónde se usó».** Al contestar qué habilidades se tienen antes del CV, la lista de
  logros y proyectos se filtra escribiendo palabras de la empresa, el logro o el proyecto.
- **Cerrar el aviso de ofertas que pueden estar cerradas.** En la Bandeja, una X lo cierra sin
  descartar nada. Vuelve si aparece otra oferta así o al pulsar «Comprobar ahora».
- **Aviso de lo que se quedó a medias.** Al volver a abrir la app, un aviso dice qué estaba haciendo
  el agente cuando se cerró, con un botón para lanzarlo de nuevo. Las preguntas de esa ejecución ya
  no salen: nadie esperaba la respuesta.

### Corregido

- En Windows, al cerrar la ventana de la app se para también el agente que trabajaba en segundo
  plano. Antes seguía, gastando tokens, sin nadie que recogiera su resultado.
- La lista de «Dónde se usó» ya no vuelve al principio ni cambia de ancho al desplazarse por ella.
- En Windows, la ventana de la app dice en su título que hay que dejarla abierta: cerrarla para la
  app y lo que esté haciendo el agente en segundo plano queda a medias. Además,
  `data/logs/start-app.log` guarda cuándo arrancó la app y por qué se cerró.

### Seguridad

- `pypdf`, `es-toolkit` y `pnpm` pasan a versiones que corrigen vulnerabilidades conocidas.

## [1.1.0] - 2026-12-22

### Añadido

- **Ajustar el diseño de una plantilla.** En el menú «···» de una plantilla propia, «Ajustar
  diseño» abre una ventana con vista previa al momento para cambiar el color de acento, la
  tipografía, el tamaño del texto y los márgenes (en las de Word), la foto (con o sin, y su forma)
  y las secciones que se ven por defecto. En las de la app, «Duplicar y ajustar» crea antes una
  copia propia. Los cambios no tocan el código de la plantilla y solo se guardan con «Guardar».
- **Duplicar, exportar e importar plantillas.** En «Mi perfil → Plantillas de CV», el menú «···»
  de cada tarjeta duplica una plantilla (también una de la app, para retocarla sin perderla) y la
  exporta a un fichero `.cai-template` para pasársela a otra persona. Antes de exportar, la app
  comprueba que no lleva datos personales (nombre, correo, teléfono, enlaces o foto del perfil) y
  enseña las imágenes que lleva. «Importar una plantilla» la comprueba igual que una creada desde un
  CV y enseña su vista previa antes de añadirla.
- **Medidor del perfil.** En «Mi perfil», lo completo que está el perfil (de 0 a 100) y qué mejorar
  primero: logros sin cifra, experiencias sin logros, resumen vacío, pocas historias STAR,
  proyectos o certificaciones sin enlace… Lo calcula la app, sin agente, con pesos según el sector
  (GitHub no cuenta fuera de tecnología; la colegiación, donde se suele pedir). Cada punto dice
  cuánto sube, lleva a su bloque y ofrece la ayuda del agente cuando la hay; «No aplica» lo deja de
  contar. «Mejorar el contenido del perfil» empieza por ahí.
- **Sugerencias rápidas al corregir el CV o la carta.** Junto a «Qué corregir», botones agrupados
  en extensión, tono y contenido («Más corto», «Que ocupe 1 página», «Destacar los logros con
  cifras», «Más formal»…) que rellenan la petición en el idioma del documento; se combinan, se
  quitan con otro clic y se puede añadir texto propio. La carta gana su propio «Qué cambiar en la
  carta»: el agente toca solo lo pedido, con el mismo diseño, y verifica la versión nueva.
- **Ideas de proyectos para las skills que faltan.** En «Habilidades por desarrollar», «Proponer
  proyectos» pide al agente 1 o 2 proyectos pequeños y demostrables por cada skill marcada «No la
  tengo» (como mucho 5), para cualquier profesión: qué hacer, tiempo estimado, qué entregable queda
  y cómo ponerlo luego en el perfil. Cada idea se pone «En marcha», se termina o se descarta; al
  terminarla, «Añadir al perfil» pregunta qué se hizo de verdad y lo propone como proyecto, que se
  guarda solo con confirmación. El plan de formación también las guarda ahí.
- **Aviso de frases copiadas de la oferta.** Si el CV o la carta copian de la oferta una frase
  larga tal cual (8 o más palabras seguidas), la versión lo avisa: «2 frases copiadas tal cual
  de la oferta», que se despliega con cada frase y dónde sale (el resumen, un logro de una experiencia,
  un párrafo de la carta). No cuentan el título del puesto, las herramientas ni las titulaciones.
  Es un aviso, no un bloqueo, y el agente reformula esas frases al redactar o corregir.
- **«Ya hay candidaturas en esta empresa».** Al revisar una oferta, en la revisión rápida y en la
  ficha, una línea bajo la cabecera enlaza las otras candidaturas en curso en la misma empresa
  (preparándose, enviadas o en proceso) con su etapa; las cerradas tras enviarlas salen en «y N
  cerradas». En la Bandeja, un número junto a la empresa. Reconoce la empresa aunque se escriba
  distinto (S.L., S.A., Inc., mayúsculas), y el agente lo menciona al valorar la oferta.
- **Nombre profesional al descargar el CV y la carta.** Se descargan como
  `Nombre_Apellidos_CV_Empresa.pdf` («Resume» si el CV está en inglés; «Carta» o «Cover_Letter» en
  la carta), sin tildes ni espacios. El patrón se cambia en «Mi perfil › Documentos › CV» con
  `{nombre}`, `{apellido}`, `{documento}`, `{empresa}`, `{puesto}` y `{fecha}`, y un ejemplo en vivo
  enseña cómo quedan. Vale también para los CVs ya hechos, el Word, la carta en TXT y la copia de
  lo enviado en cada candidatura.
- **Cambiar la etapa a mano, sin el agente y sin gastar tokens.** En la Bandeja y en la ficha, la
  etiqueta de etapa es un menú que mueve la oferta al instante a «Aprobada», «Enviada» o «En
  proceso», saltándose pasos (p. ej. de «Por completar» directa a «Enviada»), o la cierra. Al
  moverla a «Enviada» se pide el día del envío (hoy por defecto) y queda anotada como enviada por
  cuenta propia, sin CV de la app; después se puede pedir igualmente que el agente la lea y la
  valore. El historial lo marca como «Cambio manual» y Resultados la cuenta como cualquier envío.
- **Mover muchas ofertas a la vez.** Casillas en todas las etapas de la Bandeja, «Seleccionar las N
  que cumplen el filtro» y una barra con «Mover a…» y «Descartar». Cada cambio sale en un aviso con
  «Deshacer» y el porqué de las que no se podían mover.
- **De dónde viene cada oferta, en la Bandeja.** Columna «Origen» con el portal (LinkedIn,
  InfoJobs, «Web de la empresa»…) y un icono que dice al pasar el ratón cómo llegó: búsqueda del
  agente, alerta de correo, añadida a mano, portal de la empresa o búsqueda automática. Su cabecera
  tiene un filtro por portal y por cómo llegó.
- **Ocultar las ofertas antiguas.** Interruptor «Ocultar las de más de N días» (7 a 90, se
  recuerda) en la Bandeja, que dice cuántas deja fuera y tiene «Ver todas».
- La búsqueda del agente guarda la fecha de publicación que enseña el portal, y las alertas, el
  botón del navegador y el texto pegado la sacan de la página o de un «hace 3 días» del texto.
- **Elegir el país donde se busca.** En «Primeros pasos» (en el paso del sector) y en «Mi perfil →
  Dónde se busca»: los países habituales con un botón y el resto en «Otro país…», donde también se
  puede escribir uno que no está; después, si se quiere, la ciudad o región y «También ofertas en
  remoto de cualquier país». Los portales sugeridos son los de ese país en vez de los de España. Los
  perfiles de antes siguen buscando en España sin tocar nada.
- Al cambiar de país con plataformas ya guardadas, «Plataformas» avisa con los portales probados del
  país nuevo; las de antes se quedan. Cada plataforma lleva «Probado» (un portal comprobado) o
  «Genérico» (el agente la recorre de forma genérica), y con un país sin portales probados se
  explica que se añaden a mano.
- **Portales de más países.** Los sugeridos incluyen ahora los de México, Argentina, Colombia,
  Chile, Perú, Ecuador, Uruguay, Costa Rica, República Dominicana, Venezuela, Estados Unidos, Reino
  Unido, Irlanda, Portugal, Alemania y Francia, y los de ofertas en remoto. Los que el agente
  puede recorrer, comprobados (Chiletrabajos, Reed, SAPO Emprego, ITJobs.pt), salen con sus
  búsquedas; los que lo prohíben o cuyas condiciones aún no se han podido comprobar (Computrabajo,
  Bumeran, OCC Mundial, StepStone…), con sus alertas por correo o el botón «Enviar a CandidatAI». La app reconoce más ciudades de
  Latinoamérica en las ubicaciones.
- **El sueldo mínimo, en la moneda del país.** En «Buscar ofertas → Más ajustes» se elige su moneda
  (para uno nuevo, la del país donde se busca). Solo se compara con sueldos en esa moneda, sin
  convertir nunca, en los filtros y en la comparación de ofertas recibidas; si el país cambia y el
  mínimo está en otra moneda, un aviso propone escribirlo en la del país.
- El agente busca en los portales con los términos del país (en Reino Unido, en inglés; «Contador»
  en México), y las fechas y los números salen con el formato del país elegido (es-MX, en-US).
- En «Editar texto» del CV se cambia también el puesto de cada experiencia, solo para ese CV. El
  agente lo conserva al corregir o volver a redactar.
- Los enlaces de los proyectos pueden ir en el nombre del proyecto, sin la dirección escrita. Se
  elige en «Diseño» para un CV, o en «Mi perfil › Documentos» para todos, y vale para cualquier
  plantilla.

### Cambiado

- **La demo enseña el aviso de frases copiadas.** El CV de ejemplo de la oferta de Data Engineer
  repite una frase de la oferta tal cual, para ver el aviso sin generar nada.
- «Descartar» de la Bandeja guarda todas las ofertas elegidas de una vez y «Deshacer» las devuelve
  tal como estaban.
- La Bandeja enseña y ordena por la **fecha de publicación** («hace 3 días», con «~» si es
  aproximada) en vez de la de alta; si no se sabe cuándo se publicó, sale cuándo la vio la app. Las
  ofertas que ya había se completan solas al actualizar, sin gastar agente: el portal sale del
  enlace y la fecha, de un «hace N días» del texto si lo hay.
- En el CV de una oferta, «Plantilla cambiada» trae «Aplicar la plantilla actual», que genera el
  diseño nuevo con el mismo texto y sin agente, y los avisos que piden cambiar el texto,
  «Volver a redactar».
- Las pestañas «Pedir cambios», «Editar texto» y «Diseño» ocupan lo mismo, no se mueven al cambiar
  de una a otra y la activa va en color.

### Corregido

- La vista previa de las plantillas integradas hablaba de la candidata de ejemplo en masculino
  («Me muevo cómodo»).
- En «Mi perfil», con el panel del agente abierto, «Borrar perfil» quedaba suelto a la derecha.
- El agente ya no pide permiso para abrir un enlace que se le acaba de escribir en una respuesta o
  en un mensaje. Y al abrir páginas, el botón dice lo que cubre: «Permitir siempre esta página».
- Tras elegir el nivel de unas skills en una pregunta del agente, se guardan en el perfil sin una
  segunda tarjeta para confirmarlo. Las frases y los textos se siguen confirmando.
- Una oferta repetida entraba como nueva si un portal firmaba la empresa con su web
  («Idealista.com» e «Idealista»). Ahora cuentan como la misma empresa, también las ya guardadas.
- Las sugerencias y los errores del verificador dicen dónde están con el nombre del proyecto o de
  la experiencia, y no con referencias internas («projects.prj-…»).

### Seguridad

- La librería de la similitud semántica (`transformers`) sube a la versión que corrige
  CVE-2026-145808. El fallo está en un servidor que la app no usa.

## [1.0.0] - 2026-12-14

Primera versión de CandidatAI: una app local para llevar la búsqueda de empleo de principio a fin
(ofertas, revisión con score, CV a medida, candidatura asistida, seguimiento y resultados) con el
agente de IA que ya usas. La app no llama a ningún modelo: el razonamiento lo pone tu agente, y las
reglas (qué se envía, qué no se inventa, qué ve tu agente) las aplica el código.

**Madurez:** es una herramienta para una persona en su propio ordenador (no para el móvil), y hace
falta un agente de IA, que la app no incluye. Windows 11 y Claude Code son lo más probado; el
detalle de sistemas y agentes, en «Limitaciones conocidas» del README y en `docs/AGENTS_COMPAT.md`.

**Cómo instalar:** una línea en Windows (se pega en Windows+R), macOS o Linux, o con Docker; los
pasos, en el README y en `docs/GUIA.md`. Tus datos van aparte y actualizar nunca los toca.

### Añadido

**Conseguir ofertas**
- **Alta de una oferta** pegando su URL o su texto; la misma oferta con otro enlace o un título casi
  igual no se da de alta otra vez, se anota en la original.
- **Empresas con portal propio:** sus ofertas llegan cada día desde Greenhouse, Lever, Ashby,
  Personio, Teamtailor, Workable, SmartRecruiters y Recruitee (APIs públicas, sin scraping), solo
  las que encajan con tu perfil.
- **Buscar ofertas en un solo sitio:** portales y empresas en «Buscar ofertas», con «Buscar ahora»,
  que trae solo ofertas nuevas, y un resumen de cada búsqueda. Tu agente recorre los portales con
  tu navegador, con límites y pausas, y para ante un captcha. Si no maneja el navegador (Codex),
  CandidatAI abre una ventana propia y le pasa las páginas de los portales de acceso libre.
- **Portales sugeridos** según tu sector y tus ubicaciones, con las búsquedas ya preparadas:
  «Configurar con el agente» los propone en tarjetas. Los que no permiten que un agente los recorra
  salen aparte, con cómo usarlos.
- **Alertas de empleo por correo** (LinkedIn, InfoJobs, Indeed…), por IMAP en solo lectura y con
  varios buzones, con guías para Gmail, Outlook, Yahoo e iCloud; las ofertas resumen se completan
  una a una en «Por completar».
- **Botón «Enviar a CandidatAI»:** una extensión de Chrome, Edge o Brave que manda la oferta abierta
  en el navegador, y se conecta con un clic.
- **Búsqueda pública de LinkedIn**, apagada por defecto: una vez al día, sin cuenta ni cookies, y
  solo si la activas tú.
- **¿Sigue abierta?:** la app comprueba cada día si las ofertas siguen publicadas, sin abrir nunca
  un navegador (si el portal bloquea la comprobación, como Indeed, queda como «no se sabe»), y marca
  las de más de un mes. El aviso de la Bandeja las reúne, con «Descartar las N» y «Comprobar
  ahora». Nada se cierra sin tu confirmación.
- **Ofertas repetidas y republicadas:** se detectan y se anotan en la original; las que vuelven a
  publicarse tras cerrarlas se pueden reabrir.

**Revisar**
- **Inicio** con lo pendiente de hoy y el embudo de tus candidaturas, **Primeros pasos** con la app
  recién instalada (elegir el agente y el sector, crear el perfil, conectar el navegador y elegir
  dónde buscar) y **Cómo funciona**, con el recorrido completo.
- **Bandeja** con filtros (varias etapas a la vez, modalidad, salario, encaje y motivo de cierre),
  búsqueda y explicación de cada etapa.
- **Filtros duros y un encaje de 0 a 100 explicado**, con similitud por significado local opcional y
  los requisitos que no son skills: titulación, colegiación, carné o idioma certificado.
- **Leer y valorar las ofertas nuevas en un solo paso:** tu agente extrae cada una con un subagente
  aislado y la valora frente al perfil, con riesgos y preguntas que respondes en la ficha. Al
  terminar, un resumen con gráfica dice cuántas encajan y cuántas no.
- **Revisar con el teclado** (flechas, `A`, `D`, `O` y Deshacer) y **puntos a revisar** en cada
  oferta (rango salarial muy amplio, agencia, contrato temporal…).
- **Ficha de la oferta** en pestañas, con extracción, desglose del encaje, señales, historial,
  notas y contactos de LinkedIn en la empresa.

**CV, carta y candidatura**
- **CV a medida** citando la evidencia del perfil de cada línea: el código rechaza lo que no está y
  otro rol lo verifica. Antes de redactar, el agente pregunta por lo que pide la oferta y tu perfil
  no respalda, y la ficha enseña cuántos requisitos cubre el CV y dónde sale cada uno.
- **Editor del CV:** pedir cambios en palabras, «Corregir con el agente» lo que marque la
  verificación, editar el texto, versiones con «Volver a esta versión», y el mismo contenido en
  cualquier plantilla, foto, color y secciones, sin agente.
- **Plantillas de CV** integradas y propias, e **importar un diseño propio** desde Word, PDF, una
  imagen, HTML, Canva o Google Docs.
- **Carta de presentación** verificada, en TXT y PDF a juego con el CV.
- **Paquete de candidatura** con el CV, las respuestas de screening y la carta, y **candidatura
  asistida**, que rellena formularios de Greenhouse, Lever, Ashby o genéricos y solo envía tras
  escribir el nombre de la empresa. Las de LinkedIn se abren en tu navegador y las envías tú.
- **Correos de candidatura y mensajes de LinkedIn** como borradores que envías tú, y **archivo** de
  lo enviado.

**Seguimiento, entrevistas y ofertas**
- **Tablero** que solo avanza con eventos registrados, con columnas a tu gusto, y **ficha del
  proceso** con hitos, contactos y «¿Qué ha pasado?».
- **Calendario** con entrevistas, pruebas y plazos, un `.ics` por hito y un feed para tu calendario.
- **Respuestas de las empresas:** la app lee el correo en solo lectura, de las carpetas que elijas
  en cada buzón (la bandeja de entrada por defecto, o una etiqueta «Procesos» de Gmail), aparte de
  las alertas; tu agente las clasifica (entrevista, prueba, oferta, rechazo) y nada cambia de etapa
  hasta que lo aceptas.
- **Seguimientos y agradecimientos** como borradores.
- **Investigar la empresa** con fuentes, **preparar la entrevista** con una guía en PDF y un plan por
  días, **simulacro** con el formato de cada profesión, **repaso** con historias STAR nuevas,
  **ofertas recibidas** comparadas con tu sueldo mínimo (que tu agente nunca ve) y **negociación**
  con la cifra en blanco.

**Estrategia y perfil**
- **Resultados:** de lo enviado a lo aceptado, tasa y tiempo de respuesta por canal, «¿Acierta el
  encaje?» y la búsqueda en números para compartir (`cai stats story`, solo cifras).
- **Retrospectiva semanal**, **habilidades por desarrollar**, **plan de formación** y **ampliar la
  búsqueda** con títulos cercanos.
- **Para cualquier profesión:** el sector adapta los portales, los sinónimos de puestos y skills, los
  filtros y las entrevistas, y el perfil admite colegiaciones, carnés y enlaces como un portfolio.
- **Mi perfil, editable**, con foto opcional, formación en español y en inglés, crear o importar el
  perfil desde un CV y **mejorarlo** (`expand`) con tus enlaces públicos. Cada cambio del agente se
  ve con su antes y su después y solo se guarda si lo aceptas; el historial deshace acciones
  enteras, y «Borrar perfil» empieza de cero. Revisión del perfil de LinkedIn.

**La app y los agentes**
- **Cinco agentes:** Claude Code, Codex, Antigravity CLI, OpenCode y Qwen Code, por MCP o con
  `cai … --json`, también con modelos gratuitos y locales. Agente y modelo por acción, y niveles de
  gasto.
- **Botones del agente en toda la app:** con Claude Code, Codex u OpenCode, casi todo va sin ventana;
  lo demás abre tu agente con la orden ya escrita en una ventana, y también se puede dejar para la
  próxima sesión. El aviso de abajo a la derecha dice en qué paso va, con «Detener»; si la ventana
  se cierra o el agente no empieza, lo dice, con «Lanzar de nuevo».
- **La conversación con el agente, en el portal:** «Ver conversación» cuenta en frases lo que hace,
  con «Ver detalles» para lo técnico; ahí se responden sus preguntas en tarjetas y, con Claude Code,
  sus permisos («Permitir una vez», «Permitir siempre en este proyecto» o «Denegar»; sin respuesta
  en 5 minutos, se deniega). Lo que se le escribe le llega en su siguiente paso o retoma la misma
  conversación, y «Abrir en una ventana» la sigue en su terminal. Un permiso nunca sustituye la
  confirmación de una candidatura.
- **Asistente** en la esquina para pedirle cosas a tu agente en tus palabras, también cambios del
  perfil, con conversaciones e historial, y **ayuda** en todas las páginas (tecla `?`), sin conexión.
- **Barra lateral** agrupada, tema claro y oscuro, español e inglés, navegación con el teclado y
  **Acerca de**, con la versión en uso y si hay una más nueva.
- **Borrar una oferta o vaciarlo todo**, con confirmación y copia de seguridad previa. También se
  guarda una copia antes de cada actualización que cambia la base de datos.
- **Modo demo** con una búsqueda ficticia.
- **Instalación** con una línea en Windows, macOS y Linux (en el idioma de la página desde la que se
  copia, y la app se abre sola al terminar), o con Docker; `cai doctor` lo revisa todo. En macOS es
  una app nativa. Se abre en Google Chrome si está instalado y, si el puerto 8000 está ocupado, usa
  el siguiente libre.
- **Aviso de versión nueva** en Inicio; con el instalador de Windows, «Actualizar ahora» la instala
  y vuelve a abrir la app sin tocar tus datos. `CAI_UPDATE_CHECK=off` lo desactiva.

### Seguridad
- El texto de ofertas, correos y webs se trata siempre como datos: se detectan las instrucciones
  ocultas y las frases de inyección, la oferta queda marcada y nunca sale como encaje fuerte.
- Nada sale hacia terceros sin tu confirmación en la UI: la app nunca envía correos ni mensajes, y
  una candidatura solo se envía con una confirmación de un solo uso.
- La API escucha solo en 127.0.0.1, solo acepta cambios de su propia ventana, de la CLI y de tu
  agente, y las descargas rechazan direcciones locales y privadas.
- Las contraseñas de los buzones y las claves de los portales se guardan en el llavero del sistema.
- Tu agente no ve tu email, tu teléfono, tu sueldo mínimo ni esas contraseñas, y no tiene
  herramientas para escribir tu perfil sin tu confirmación.
- Los instaladores no instalan una release cuya suma SHA-256 no coincide con la publicada.

[Sin publicar]: https://github.com/DiegoPrieto23/candidatai/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/DiegoPrieto23/candidatai/releases/tag/v1.0.0
