# Changelog

Lo que cambia en cada versión de CandidatAI para quien la usa. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones,
[versionado semántico](https://semver.org/lang/es/). Cómo se versiona y se publica: `CONTRIBUTING.md`.

Cada fase añade lo suyo a «Sin publicar», y lo mismo en inglés a «Unreleased» de
[`CHANGELOG.en.md`](CHANGELOG.en.md): los dos tienen las mismas versiones, fechas y cambios. Al
publicar, esa sección pasa a ser la de la versión nueva, y las notas de la release en GitHub son su
texto en inglés con el español debajo (`scripts/release_notes.py`).

## [Sin publicar]

## [1.13.3] - 2026-12-14

### Cambiado

- «Cómo conectarla» y «Cómo solucionarlo» dicen en qué ventana se conecta la extensión del navegador
  a mano, y lo dejan para el final, solo por si el agente no la detecta.

## [1.13.2] - 2026-12-14

### Corregido

- El panel y el aviso del agente muestran el título de todas las tareas. En 16, como «Configurar con
  el agente», salía un código interno.
- Al detener una tarea se cierran las preguntas que había dejado abiertas.
- Una tarea en cola dice que también puede estar esperando a que termine la anterior.

## [1.13.1] - 2026-12-14

### Corregido

- «Configurar con el agente» pregunta una sola vez en qué portales buscar, se pueden marcar varios y
  prepara todos los marcados. Antes volvía a preguntarlo y el primer clic dejaba solo uno.

## [1.13.0] - 2026-12-14

### Añadido

- Al completar los primeros pasos, un aviso dice que ya se puede empezar a buscar y lleva a «Buscar ofertas».

### Cambiado

- «Ver conversación» minimiza el aviso del agente al abrir el panel lateral.
- En la conversación, lo que el agente corrige y repite ya no sale como «Ha fallado», y la nota sobre
  los permisos solo sale mientras trabaja.

### Corregido

- Con Codex, crear el perfil podía darse por terminado a medias si se tardaba en revisar una propuesta.
  Ahora espera la respuesta, y si un agente termina sin esperarla, la app lo dice.
- El agente recibe los campos de cada sección del perfil, para acertar antes con sus propuestas.

## [1.12.0] - 2026-12-14

### Añadido

- Buscar en los portales con Codex y con cualquier agente que no maneje el navegador: CandidatAI abre
  una ventana propia, lee las páginas y se las pasa al agente. Sin extensiones. Solo portales de
  acceso libre; respeta su robots.txt y se para ante un captcha o un bloqueo.

### Corregido

- Con Codex, «Crear el perfil desde un CV» guardaba solo el titular y el resumen. Sin ventana, Codex
  no podía leer las instrucciones completas de cada tarea; ahora las recibe siempre.
- Las búsquedas sugeridas de Infoempleo no filtraban por puesto ni ubicación. Las ya guardadas se
  corrigen en «Dónde buscar» o con «Configurar con el agente».

## [1.11.0] - 2026-12-14

### Añadido

- «Primeros pasos» empieza por elegir el agente de IA entre los instalados (Claude Code, Codex,
  Antigravity…), con lo que cambia de uno a otro, sin pasar antes por «Agente».

### Cambiado

- En «Primeros pasos», «Elegir dónde buscar» es solo «Configurar con el agente» (o añadir un portal a
  mano): el agente recomienda los portales según el sector elegido antes. La lista de portales
  sugeridos sigue en «Dónde buscar».

## [1.10.0] - 2026-12-14

### Añadido

- «Primeros pasos» tiene un paso más, «Conectar el agente con el navegador», que hace falta para buscar
  en los portales. Con Claude Code explica cómo instalar y conectar la extensión Claude in Chrome; con
  otros agentes, dice que no está comprobado y por dónde más llegan las ofertas. El mismo aviso sale en
  «Buscar ofertas» hasta que una búsqueda trae ofertas o se confirma. Antes solo se explicaba cuando la
  búsqueda ya había fallado.

## [1.9.2] - 2026-12-14

### Cambiado

- «Candidatura asistida» con una oferta de LinkedIn funciona como con los demás portales: la oferta se
  abre en el navegador habitual, con la sesión ya iniciada, y no en el de CandidatAI, que pedía iniciar
  sesión otra vez. Si lleva a la web de la empresa, se pega la dirección del formulario y CandidatAI lo
  rellena. Desaparecen «Abrir y preparar» y «Volver a abrir la oferta».
- «Abrir navegador» solo sale cuando CandidatAI va a rellenar la web de una empresa; en LinkedIn y en
  los portales no hacía falta.

### Corregido

- «Abrir navegador» ya no se mueve al pulsarlo, y «Preparar de nuevo» tiene forma de botón.

## [1.9.1] - 2026-12-13

### Corregido

- Cuando el agente no puede buscar porque no tiene acceso al navegador, el aviso dice la causa más
  habitual (falta la extensión Claude in Chrome o no está conectada), con su enlace, y «Cómo
  solucionarlo» abre los pasos para instalarla, conectarla y volver a buscar. Antes remitía a un
  apartado, «Antes de empezar», que ya no existe. También está en la ayuda.
- La app y la guía para empezar avisan de que en Opera la búsqueda con el agente puede fallar, aunque
  la extensión se instale: para buscar en los portales se recomienda Google Chrome.

## [1.9.0] - 2026-12-13

### Cambiado

- «Valorar las ofertas nuevas» lee y valora solo las ofertas de «Por leer». Antes volvía a valorar
  también las de «Por revisar» sin valoración o con una desfasada. Para esas hay un botón propio en
  «Por revisar»: «Valorar las que faltan». El aviso cuenta ofertas terminadas; antes contaba dos
  pasos por oferta (leerla y valorarla).
- En las propuestas de cambios del perfil, cada cambio que se acepta o se descarta se queda en una
  línea, con «Cambiar» por si hace falta volver a él, y al contestar el último se guarda solo. El
  botón de abajo acepta de una vez los que quedan, y una propuesta ya decidida sale plegada.
- La guía para instalar el botón del navegador tiene un paso menos: la ruta de la carpeta ya sale
  lista para copiar donde hace falta, sin abrirla antes.
- En la ficha de una oferta, «Candidatura asistida» va justo debajo del CV.
- En la barra lateral, al pasar el ratón por una página o por «Nueva oferta» sale para qué sirve.
- En «Nueva oferta», «el botón del navegador» enlaza con la página donde se instala.

### Corregido

- El botón «Enviar a CandidatAI» encuentra solo la descripción en LinkedIn: si «Acerca del empleo»
  aún no se ha cargado, baja hasta ella, la espera unos segundos y deja la página donde estaba. Antes
  pedía seleccionar el texto con el ratón. Para tenerlo hay que recargar (⟳) la extensión en la página
  de extensiones del navegador.
- Los botones que abren una carpeta la ponen delante del navegador en Windows; antes se abría detrás.
- El cursor cambia a la mano al pasar por encima de los botones.
- En las propuestas de cambios del perfil, «Aceptar» no parecía hacer nada: todos los cambios salían
  ya aceptados.
- Si la instalación de la comparación por significado se corta (por ejemplo, al actualizar la app), se
  repara sola la próxima vez que se abre CandidatAI y se recalcula el encaje de las ofertas
  afectadas. Antes se daba por instalada y esas ofertas se quedaban sin ella.
- Al desplegar «Indicaciones para este CV» ya no sale el título dos veces.
- En «Cubre N de M requisitos de la oferta», el estado de cada requisito sale siempre a la derecha;
  en los largos bajaba a la línea siguiente.

## [1.8.0] - 2026-12-11

### Cambiado

- Las skills de nivel B y las básicas pueden salir en la lista de skills del CV como las demás
  (si la oferta las pide), sin «Conocimientos de X» y sin que un logro o un proyecto las respalde.
  El verificador ya no lo marca como error; sí, que el resumen o un logro las presenten como
  experiencia.
- El instalador enseña una rueda con lo que está haciendo y los segundos que lleva
  («Descomprimiendo la app», «Instalando Python y las librerías de la app», «Descargando
  Chromium»…) en los pasos 3 y 4, que antes se quedaban un rato sin decir nada.

## [1.7.0] - 2026-12-11

### Cambiado

- La verificación del CV separa lo que hay que corregir de lo que no. Arriba, en rojo, solo los
  errores que impiden enviarlo («Quedan 2 errores por corregir antes de enviar este CV»), con un
  botón «Corregir con el agente» que le pasa justo esos errores. Las sugerencias de criterio y las
  notas sobre el recuento «cubre X de Y» (que no cambian el CV) salen aparte y plegadas.
- Los problemas del verificador (del CV y de la carta) se escriben en palabras de quien usa la
  app: sin referencias internas como «la política §1.2», nombres de campos o ids del perfil.
- Un requisito de idioma de la oferta («Inglés C1») cuenta como cubierto cuando el perfil tiene
  ese idioma: antes no había cómo y salía como «Sin prueba en el perfil» aunque estuviera. Y si
  un CV ya hecho lo deja fuera del recuento, la ficha dice «El perfil lo respalda, pero el CV no
  lo cuenta como cubierto», no que falte en el perfil.
- Las notas del verificador sobre el recuento de requisitos se llaman ahora «notas sobre la
  lista de requisitos», explican qué son y traen su botón para corregirlas con el agente, también
  cuando el CV ya ha pasado la verificación.
- La app no guarda un CV que presenta una skill de nivel básico como una más de la lista (tiene
  que decir «Conocimientos de X»), que destaca en el subtítulo una skill de nivel C o básico, o
  cuyo recuento de requisitos dice que algo sale en una sección donde no sale. El agente lo
  corrige antes de guardar, en vez de llegar como problema del verificador.
- Antes de guardar, el agente ve los requisitos que el perfil respalda y el recuento deja como
  hueco (un idioma, una titulación), y los resuelve. Si tras dos vueltas sigue habiendo un error,
  lo dice claro y avisa de que el CV no debe enviarse así.

### Corregido

- Borrar una conversación del Asistente o quitar un «permitir siempre» de los permisos del agente
  fallaba siempre con «La petición tiene que ser JSON y venir de la UI». Ahora funciona.
- El CV de ejemplo de la demo ponía dbt y Docker (conocimientos básicos) como skills de
  experiencia. Ahora dicen «Conocimientos de dbt» y «Conocimientos de Docker».
- En la demo, en macOS y Linux sin LibreOffice, el CV de ejemplo de la oferta de Data Engineer
  ocupaba dos páginas y la oferta no llegaba a «CV listo». Ahora cabe en una página.

## [1.6.0] - 2026-12-10

### Añadido

- El sector en el que se busca trabajo (tecnología y datos, salud y psicología, arquitectura e
  ingeniería, educación, administración y legal, comercial y marketing, diseño, industria y oficios,
  hostelería y atención al público, u otro). Se elige con unas tarjetas en Primeros pasos, antes de
  crear el perfil, o en «Mi perfil», y el agente lo propone al crear el perfil desde el CV. Sin
  sector, todo sigue como antes.
- Con el sector, «Más ajustes» de «Buscar ofertas» enseña solo lo que sirve: «Excluir consultoras
  que asignan a su personal» sale en tecnología, ingeniería y administración (si estaba puesto en
  otro sector, se sigue aplicando y se puede quitar), y hay sugerencias de palabras que descartan
  una oferta. El ejemplo del campo de puestos también es del sector.
- «Otros enlaces» en «Mi perfil»: portfolio, web, Behance, Dribbble, Google Scholar, ORCID, Kaggle,
  la ficha del colegio profesional u otro. Salen en el contacto del CV, con su enlace, salvo que se
  desmarque «En el CV».
- Las certificaciones admiten también una colegiación o habilitación profesional y un carné o
  licencia, con su número (que sale en el CV junto a quien lo expide, p. ej. «COAG · nº 4567») y, en
  una colegiación, el país. Con alguno de ellos, la sección del CV se llama «Habilitaciones y
  certificaciones».
- Al añadir una skill, se sugieren las categorías típicas del sector.
- El agente lee de cada oferta los requisitos que no son skills: titulación, colegiación o
  habilitación, carné e idioma certificado, imprescindibles o que se valoran. Salen en la ficha y en
  el desglose del encaje («Requisitos habilitantes»), con lo que el perfil tiene y lo que no, y
  cuentan en el encaje («Requisitos»).
- «Más ajustes» de «Buscar ofertas» puede descartar las ofertas que piden como imprescindible una
  colegiación o un carné que no está en el perfil. Es opcional y sale en todos los sectores salvo
  tecnología.
- Sinónimos de puestos y skills para cada sector (psicóloga sanitaria, jefa de obra, docente,
  contable, cocinero, carretillero…; AutoCAD, terapia cognitivo-conductual, APPCC, SAP…). Se usan
  los del sector del perfil; sin sector, los de tecnología, como antes.
- Portales sugeridos según el sector, en Primeros pasos y en «Dónde buscar → Portales de empleo»
  mientras no hay ninguno: los generalistas (Infoempleo, Trabajos.com, Talent.com) y los del sector
  (PortalesMedicos, Colejobs, Edutalent, Turijobs, Hosteleo, Manfred…), en España y en los países
  de las ubicaciones del perfil. «Añadir» abre «Añadir portal» ya relleno con las búsquedas de los
  puestos y las ubicaciones del perfil. Los que no permiten que un agente los recorra (InfoJobs,
  Indeed, LinkedIn, Tecnoempleo, Domestika…) salen aparte, con cómo usarlos: alertas por correo, el
  botón «Enviar a CandidatAI» o su API. «Configurar con el agente» parte de esas mismas
  sugerencias.

### Cambiado

- Los niveles se llaman «Prácticas», «Junior», «Intermedio», «Senior» y «Responsable o dirección».
  Elegirlos es opcional: sin ninguno, el nivel de la oferta no la descarta.
- «¿Cómo van las candidaturas?», en Inicio y en Resultados, tiene un dibujo nuevo: un flujo centrado
  que se estrecha fase a fase, con la conversión encima de cada franja, lo que se quedó en cada fase
  saliendo por debajo (lo que sigue abierto, a rayas) y un eje con el nombre y la cifra de cada fase.
  Arriba, una frase resume lo enviado, lo respondido y las entrevistas. «Ver las cifras» pasa a ser
  «Ver como tabla».
- En la app y las guías en inglés, el dosier de una empresa se llama «company brief» y el de una
  entrevista, «prep guide»; en español no cambia.
- El README y la web del proyecto tienen una estructura y un aspecto nuevos.
- Textos que solo servían para tecnología, ahora para cualquier profesión: «Prueba o ejercicio» en
  lugar de «Prueba técnica», la entrevista «Técnica o práctica», el motivo de descarte «No tiene lo
  que piden», y en el dosier de una empresa «Cómo trabajan» y «Herramientas y tecnologías». Los
  niveles de una skill se describen como «dominio alto», «con soltura en el trabajo», «conocida» y
  «básica».
- El campo de GitHub de «Mi perfil» solo se ve en tecnología, con otro sector o sin sector, o si ya
  tiene algo escrito.
- El encaje ya no castiga a las ofertas que piden pocas skills: con una sola, o ninguna, pesa más
  cuánto se parece el puesto a los buscados («Puesto» en el desglose). Un título con el puesto y
  más palabras («Arquitecta para despacho») también cuenta, y «jefe», «responsable» o «becario» se
  leen como nivel salvo que sean parte del puesto buscado. Los encajes se recalculan solos.
- El agente se adapta a la profesión del perfil:
  - la guía y el simulacro de una entrevista preparan la ronda que toca en cada oficio (un caso
    clínico, una clase de prueba, una revisión de portfolio, un role-play de venta, una prueba
    práctica…) y solo ponen código en puestos de software o datos;
  - la investigación de una empresa busca en las fuentes de su sector (cartera de servicios,
    proyectos publicados, certificaciones…);
  - «Mejorar el contenido del perfil» lee el portfolio, las publicaciones o la ficha del colegio profesional;
  - la valoración tiene en cuenta la colegiación o el carné que pide la oferta;
  - el CV incluye siempre la titulación, la colegiación o el carné que pide la oferta si el perfil
    los tiene, y la matriz de cobertura puede apuntar a «Formación» y «Certificaciones».
- La ayuda, las guías, el README y la web dicen que la app sirve para cualquier profesión y explican
  el sector, los enlaces, la colegiación y los carnés, los requisitos habilitantes y los portales
  sugeridos. La ayuda tiene tres preguntas nuevas: si sirve fuera de tecnología, para qué sirve el
  sector y dónde se pone el número de colegiación, un carné o el portfolio.
- Las capturas, animaciones y vídeos del README, la web y las guías enseñan la interfaz actual, con
  el embudo nuevo. La imagen que sale al compartir el enlace de la web es nueva, con el estilo de la
  web y una oferta de ejemplo de Data Engineer, igual que la tarjeta de ejemplo de la web.
- En la demo, el CV de ejemplo de la primera oferta aprovecha la hoja: la candidata (Lucía en
  español, Olivia en inglés) tiene algunos logros más, un proyecto y una charla. En la demo en
  inglés, esa oferta trae sus requisitos uno a uno, como en la española.

### Corregido

- Con la app en inglés, el aviso «Room left on the page» de un CV ya no añade una explicación en
  español: basta la que da cómo arreglarlo.

## [1.5.0] - 2026-12-08

### Añadido

- Al terminar «Valorar las ofertas nuevas» sale un resumen con gráfica y tabla: cuántas ofertas
  encajan, cuántas son dudosas o no encajan, cuántas se quedaron sin valorar por el umbral, cuántas
  cerraron los filtros y cuántas no se pudieron leer. Se vuelve a abrir con «Ver resumen» en el aviso
  o en la conversación, y cada fila lleva a la Bandeja con solo esas ofertas.
- En las preguntas de antes del CV, un «Sí» pide en la misma tarjeta el nivel (obligatorio), la
  categoría (la app propone una) y, si se quiere, en qué experiencia o proyecto se usó. Las skills
  marcadas «La tengo» que aún no están en el perfil también se preguntan, para su nivel.
- Las «Preguntas pendientes» de la valoración de una oferta se responden en su ficha con
  «Responder». La respuesta va al Asistente, que propone el cambio del perfil con su tarjeta y
  vuelve a valorar la oferta; la pregunta contestada pasa a «Preguntas contestadas» y no se repite.
- El Asistente cambia el perfil: a «Quiero añadir Kafka a las skills básicas» propone el cambio con
  la tarjeta de siempre (aceptar, editar o descartar) y pregunta lo que falte, como el nivel de una
  skill, en vez de explicar los pasos en «Mi perfil».

### Cambiado

- Todos los desplegables del portal (tipo de hito, canal, modalidad, nivel de una skill o de un
  idioma, diseño y color de la carta, columnas del tablero…) usan la lista propia de la app, con
  el mismo aspecto que el resto de menús, en lugar de la del navegador. Las sugerencias al escribir
  (categoría de una skill, idiomas, países, etiquetas) también salen en una lista de la app.
- «Añadir portal» ya no tiene el desplegable «Elegir un portal…»: basta con el nombre y las
  búsquedas (una dirección por línea, con un ejemplo); la app reconoce el portal y pone su id.
- Una oferta que no se pudo comprobar si sigue abierta se resuelve desde su ficha: «Sigue abierta»
  (queda comprobada a mano, con una nota en el historial), «Está cerrada» (se descarta como
  cerrada) o la X, que solo cierra el aviso.
- «Mi perfil → Experiencia y formación»: cada apartado ocupa todo el ancho, también en pantallas
  grandes, y las skills se reparten en tantas columnas como quepan. «Añadir skill» abre una ventana
  (nombre, nivel y categoría) que la guarda al aceptar. Skills e Idiomas ya no enseñan el recuadro
  «Así cambiará el perfil»: se guardan como los demás bloques, y el cambio se ve y se deshace en
  «Historial».
- «Revisión rápida»: se mueve entre ofertas solo con las flechas arriba y abajo (ya no con J/K).
- «Configurar con el agente» (en «Dónde buscar → Portales de empleo») ya no abre una terminal: la
  conversación va en el panel y cada portal se propone en una tarjeta con sus búsquedas, que se
  guarda con «Guardar» (o se piden cambios o se descarta). Lo que sigue necesitando una ventana
  («Buscar ofertas», «Atender encargos», «Convertir en plantilla») se abre delante y con el foco, no
  minimizado en la barra de tareas.
- El panel de la conversación con el agente se lee de un vistazo: frases en vez de nombres de
  herramientas («Leyendo las reglas de la app», no «Usando get_policies»), cada subagente en una
  línea («Redactando el CV», con su rueda) que se despliega, y sin los fallos que el agente
  reintenta bien. **Ver detalles** enseña todo lo técnico. Mientras trabaja, una rueda al final del
  chat; si se ha subido a leer, **Ir a lo último** baja y dice cuántos mensajes nuevos hay.
- El panel de la conversación con el agente baja solo cuando llega una petición nueva (una
  pregunta, un permiso, un cambio propuesto), aunque se hubiera subido a leer algo anterior, y
  sigue abajo mientras lo último crece.
- En las preguntas del agente, «Que siga sin ello» pasa a ser «Saltar la pregunta» o «Saltar todas
  las preguntas», con una explicación al pasar el ratón: salta la tanda entera; para saltar solo una
  parte, se dice en su respuesta.
- Al terminar «Valorar las ofertas nuevas», el aviso dice «Ofertas valoradas» con su check y, si
  alguna oferta deja preguntas, cuántas: se contestan en la ficha de cada una.
- Lo contestado antes del CV se guarda solo en el perfil: un «Sí» va a las skills con su nivel y
  un «Por encima», a las skills básicas, en una versión que se puede deshacer en el historial
  («Respuestas antes del CV»). El CV sigue redactándose en la misma ejecución, sin mandar a
  «Mi perfil» ni pedir que se vuelva a generar.
- En la ficha, en «Candidatura», el CV ocupa todo el ancho; el paquete, la candidatura asistida y la
  carta van debajo. Mientras el agente redacta o corrige el CV, la ficha dice que lo está haciendo
  en vez de enseñar versiones y verificaciones a medias: solo aparece el CV final.
- Al lanzar algo que no sale en el aviso de abajo a la derecha, el botón dice dónde aparecerá el
  resultado (p. ej. «Generando el resumen en inglés: aparecerá en su caja al terminar.»). En
  «Mi perfil», «Generar resumen en inglés» está justo debajo de su caja.
- El simulacro de entrevista sin ventana propone los hechos nuevos al perfil con la tarjeta de
  siempre (aceptar, editar o descartar), en vez de mandar a «Mi perfil».

### Corregido

- Al terminar de instalarse la comparación por significado, la rueda de «Instalando…» no se iba
  hasta recargar la página. Ahora cambia sola (también con la pestaña en segundo plano) y avisa:
  «Comparación por significado instalada: encaje recalculado».
- «Valorar las ofertas nuevas» ya no pide permiso para usar la valoración (`assess-fit`) a mitad
  de la ejecución.
- Al terminar de valorar, el aviso ya no dice «El agente necesita un dato» con un triángulo cuando
  lo único que queda son las preguntas de las ofertas: la valoración ha terminado.
- Al generar un CV, el panel ya no dice «Listo» mientras el agente sigue trabajando (por ejemplo,
  corrigiendo tras una verificación): «Listo» y el fin del aviso de arriba llegan a la vez.
- Una oferta que no se puede comprobar si sigue abierta (la web lo impide) ya no sale como un
  problema al generar el CV.

### Seguridad

- `filelock`, que usa la comparación por significado al descargar su modelo, pasa a la 4.3.3, que
  corrige varias vulnerabilidades (CVE-2026-144334 y otras).

## [1.4.5] - 2026-12-03

### Cambiado

- Cuando el agente pregunta el nivel de cada skill, ya no hay que escribirlo: sale una cuadrícula
  con una fila por skill y los niveles (F, C+, C, B) como botones, con lo que significa cada uno
  encima. Se elige con un clic y otro clic lo quita.
- El panel de la conversación con el agente (a la derecha) se ensancha o se estrecha arrastrando su
  borde izquierdo (o con las flechas del teclado), y recuerda la anchura. Doble clic en el borde: la
  de siempre.

## [1.4.4] - 2026-12-03

### Cambiado

- Crear el perfil desde un CV, importar información de un CV, mejorar el perfil y proponer historias
  STAR, cuando el agente trabaja sin ventana, tienen ahora su aviso abajo a la derecha, como generar
  un CV: los pasos, el tiempo que lleva, «Responder» cuando pregunta y «Detener».
- En las preguntas del agente, una opción marcada se desmarca con otro clic, y una opción suelta
  (como «Omitir esta historia») es una casilla.
- El agente puede pedir que se marquen opciones por orden de preferencia (p. ej. los puestos que se
  buscan): cada una lleva su número y la respuesta le llega en ese orden.

## [1.4.3] - 2026-12-03

### Añadido

- Si CandidatAI tarda más de 30 segundos en abrirse, la pantalla de carga avisa de qué pasa: que
  sigue arrancando, que se ha cerrado al arrancar (y dónde están los detalles), que los datos son de
  una versión más nueva, que los puertos están ocupados o que su ventana no ha llegado a arrancarla.
  Si la app se cierra al arrancar, el aviso sale enseguida, sin esperar.

## [1.4.2] - 2026-12-03

### Cambiado

- La pantalla de carga al abrir CandidatAI se queda solo con el logo, su anillo girando y el nombre,
  sin los textos en español e inglés. Si la app no arranca, sigue saliendo el botón para reintentar.

### Corregido

- Una dirección que no existe (p. ej. `http://127.0.0.1:8000/test`) abre la página «no encontrada»
  del portal, con un botón para volver al inicio, en vez de un texto `{"detail":"Not Found"}`.

### Seguridad

- `lxml-html-clean`, que limpia el HTML de las ofertas al leerlas, pasa a la 0.4.7, que corrige
  una vulnerabilidad (CVE-2026-141555).

## [1.4.1] - 2026-12-02

### Cambiado

- Las notas de cada versión en GitHub van en inglés, con las de español debajo en «Notas en
  español». El registro de cambios en inglés es `CHANGELOG.en.md`.
- «Primeros pasos», en Inicio, explica en un párrafo más corto qué hace la app y qué es el agente, y
  usa todo el ancho de la tarjeta.
- Sin ningún portal configurado, «Buscar ofertas» lleva en el menú el mismo punto de aviso que «Mi
  perfil» sin perfil, y también lo llevan sus pestañas «Dónde buscar» y «Portales».

## [1.4.0] - 2026-12-02

### Añadido

- Con la app recién instalada, si Google Chrome no está en el equipo y el portal se abre en Safari,
  Firefox u otro navegador que no es de la familia de Chrome, Inicio recomienda descargar Chrome,
  con su enlace oficial: con él funcionan la búsqueda de ofertas con el navegador del agente y el
  botón «Enviar a CandidatAI». En Mac, el aviso aclara que Brave, Opera o Edge también valen y que
  en Safari faltan esas dos funciones. «Ahora no» lo quita.

### Cambiado

- CandidatAI se abre en Google Chrome si está instalado, aunque el navegador por defecto sea otro.
  `CAI_OPEN_WITH=default` en `.env` vuelve al navegador por defecto.

## [1.3.0] - 2026-12-02

### Cambiado

- «Importar información desde un CV» se cierra en cuanto se pulsa el botón del agente, sin esperar:
  un aviso bajo el botón dice que el agente está leyendo el CV. Si no se puede lanzar, el pop-up
  vuelve con el error y con el CV ya subido.
- El aviso de arriba «El agente trabaja en segundo plano» lleva una X para detenerlo: pide
  confirmación en el propio aviso y pasa a «Deteniendo…» hasta que para (una petición del Asistente
  queda cancelada con él). Si la tarea está en cola, la X la quita de la cola sin preguntar.
- Al configurar un buzón de correo, «Servidor y cifrado» aparece plegado, también con un servidor
  propio (si falta el servidor, lo dice sin desplegarse). Se despliega solo si al probar o guardar
  falla algo de esos campos.
- En «Habilidades por desarrollar», «La tengo» se tiñe de verde suave al pasar el ratón y «No la
  tengo», de rojo suave, en modo claro y oscuro.
- En monitores anchos el portal aprovecha la pantalla, con el mismo tamaño de letra: el contenido
  crece hasta unos 1600 px y se centra junto a la barra lateral. «Mi perfil» pone los datos al lado
  de los resúmenes y los apartados cortos de dos en dos; la ficha de una oferta, el encaje al lado
  de la oferta y las demás pestañas en dos columnas; los portales y las empresas, de dos en dos; y
  «Buscar ofertas» y «Plantillas de CV», con más tarjetas por fila. «Cómo funciona», «Nueva oferta»
  y el botón del navegador siguen a un ancho cómodo de leer, centrados.

### Corregido

- Las propuestas de cambio del perfil ya no enseñan JSON en ningún caso (por ejemplo, en «Otras
  secciones»): cada valor se lee en palabras, los textos en dos idiomas salen en el del portal con
  el otro debajo, en gris, y las secciones con elementos, como un título y una lista con fechas. Lo
  mismo en el historial del perfil.
- En una pantalla estrecha, el aviso «Hace falta un agente de IA» ya no hace que la página se
  desplace hacia los lados.


## [1.2.0] - 2026-12-01

### Añadido

- «Borrar perfil» en «Mi perfil», para empezar de cero: quita el perfil, la foto y sus copias, con
  dos avisos y escribiendo el nombre del perfil. Antes guarda una copia en `data/backups/`; los
  documentos subidos, el contexto y los CVs ya generados se quedan, y la base de datos conserva las
  versiones anteriores que esos CVs citan, aunque dejan de usarse.
- «Mi perfil» avisa si el perfil es el de ejemplo (la candidata ficticia) y lo sustituye por uno
  nuevo con un clic; si el fichero se cambió a mano y no se importó, lo importa con «Importarlo»; y
  si un perfil propio aún trae datos del de ejemplo, dice en qué apartados.
- En la ayuda, una pregunta nueva sobre qué hacer si el perfil es el de ejemplo o se quiere empezar
  de cero; la del historial del perfil y la de crear el perfil, al día.

### Cambiado

- Las propuestas del agente para el perfil se leen sin YAML: una línea de resumen («3 logros
  reescritos · 2 habilidades añadidas»), cada cambio con el nombre de su elemento («Experiencia ›
  Empresa · Puesto»), el antes y el después de cada texto con las palabras cambiadas resaltadas y
  las skills como etiquetas (en verde las que se añaden, tachadas las que se quitan). Cada cambio se
  acepta, se corrige o se descarta, y «Guardar los aceptados» guarda solo esos. El fichero completo
  queda en «Ver en detalle», y la cuenta atrás dice solo «Pendiente de decisión · caduca en 14 min».
- El historial de «Mi perfil» enseña una entrada por acción, no una por sección: una importación
  desde un CV es una sola fila («Importación desde CV · hoy 18:48 · Experiencia (3 cambios) · Skills
  (4 cambios)…»), igual que lo que hace el agente en una ejecución o unos guardados seguidos en «Mi
  perfil» (con menos de 5 minutos entre uno y otro). Al abrirla se ve el detalle por secciones, y se
  puede volver a como quedó el perfil entero («Restaurar todo») o solo una sección («Restaurar solo
  esta sección»). Las versiones que ya había se agrupan igual al actualizar.
- «Deshacer el último cambio» deshace la última acción entera (por ejemplo, toda una importación
  desde un CV), y las copias guardadas cuentan acciones, no secciones, así que una importación ya no
  agota el límite.
- La extensión «Enviar a CandidatAI» (versión 0.4.0) sigue a la app aunque arranque en otro puerto:
  la app le dice dónde está al abrirla. Hay que recargarla una vez en `chrome://extensions`.
- `cai profile init` ya no copia la candidata de ejemplo sin pedirlo: hace falta `--example`. El
  perfil se crea en «Mi perfil» (desde un CV o a mano) o con el agente.
- El agente ya no pide ejecutar órdenes en una terminal: lo que haga falta lo hace él o la app, y si
  algo falla lo explica en palabras.

### Corregido

- Si otro programa usa el puerto 8000, CandidatAI ya no se para con un error: arranca en el
  siguiente libre (8001, 8002… hasta el 8009), lo dice en su ventana, abre el portal en ese puerto y
  lo recuerda para la próxima vez. Si ya estaba abierta en cualquiera de ellos, la abre en vez de
  arrancar otra. Con `cai start --port` se usa ese puerto o nada, como hasta ahora.
- La página «Arrancando CandidatAI…» ya no confunde la app con otro programa que responda en el
  8000.
- «Importar información desde un CV» ya no se bloquea con un perfil sin importar ni pide órdenes de
  terminal: la app importa el fichero antes de que el agente lo lea. Con el perfil de ejemplo, crea
  uno nuevo desde el CV que lo sustituye, sin rastro de la candidata ficticia.
- Al contestar una pregunta, un permiso o una propuesta del agente, su ventana se cierra al momento
  con el aviso «Respuesta enviada» y la pregunta deja de verse en el panel del agente y en su aviso,
  para no contestarla dos veces. Si el envío falla, la ventana vuelve a abrirse con el error.

## [1.1.0] - 2026-11-30

### Añadido

- «Crear el perfil desde un CV» ya no abre una terminal: el agente trabaja en el panel del portal,
  lee el CV subido, pregunta lo que falta en tarjetas y propone el perfil sección a sección. Cada
  cambio sale con su antes y después y se guarda con «Guardar»; con «Pedir cambios» se le dice qué
  corregir y lo vuelve a proponer, y «Descartar» lo deja como estaba. Lo mismo para «Importar
  información desde un CV», «Mejorar con el agente», «Proponer historias desde la experiencia» y
  «Añadir al perfil las marcadas «La tengo»».
- Sin terminal también el simulacro de entrevista (cada pregunta se contesta en una tarjeta del
  panel y el agente comenta la respuesta ahí), el repaso de una entrevista, las dudas antes de
  aceptar, la negociación, cambiar la guía, revisar y ampliar la búsqueda, el plan de formación,
  revisar las respuestas de las empresas, los seguimientos, los mensajes y «Mejorar perfil». Solo
  siguen en una ventana buscar ofertas, elegir las plataformas y convertir un CV en plantilla, y su
  botón lo dice antes de pulsarlo, con el porqué.
- «Atender sin ventana» en la página «Agente»: cada encargo que dejaste para la próxima sesión se
  lanza como su propia tarea, con su aviso y su panel, y se cierra solo al terminar.
- Con Codex, también sin ventana lo del perfil, el simulacro, el repaso, la negociación, la guía,
  la búsqueda y los borradores.

### Cambiado

- Las respuestas al agente y los mensajes que se le escriben admiten hasta 20 000 caracteres (cabe
  un contrato o unas notas largas). Una respuesta sin opciones tiene un campo más grande y se envía
  con Ctrl+Intro (⌘+Intro en Mac).
- Las preguntas del agente se contestan mejor desde el portal: puede preguntar varias cosas a la vez
  en una sola tarjeta, cada opción explica lo que implica, una puede venir marcada como recomendada,
  algunas admiten varias respuestas y siempre se puede escribir otra respuesta. Se envía todo con un
  solo «Enviar».
- La conversación con el agente en el panel se lee como en la terminal: su texto con formato
  (listas, negritas, código y tablas), cada herramienta con lo que usa (p. ej.
  `Read(docs/POLICIES.md)`), las herramientas seguidas ya terminadas plegadas en una línea y, con los
  agentes que la dan, su lista de tareas al día.
- Una pregunta de una tarea sin ventana ya no dice que se contestará «en la terminal»: si no se
  contesta, el agente sigue sin ello.

### Corregido

- «Mejorar con el agente» en un logro o una historia funciona también sin ventana.

## [1.0.3] - 2026-11-30

### Corregido

- En un Mac con chip de Apple (M1 a M5), abrir «CandidatAI» ya no pide instalar Rosetta. El
  instalador de macOS crea la app en el propio Mac como una app nativa (para chips de Apple y para
  Intel) en lugar de un script. Para tenerla, vuelve a ejecutar el instalador: tus datos no se tocan.

## [1.0.2] - 2026-11-30

### Añadido

- Antes de aplicar cambios a la base de datos al actualizar, la app guarda una copia en
  `data/backups/` (las 5 últimas).

### Cambiado

- La barra lateral se lee mejor: las páginas van en letra más grande, igual que el logo de
  CandidatAI; «Cómo funciona», «Acerca de», el idioma y el tema vuelven a la letra de antes, y
  «Plegar el menú» sigue un punto más pequeño. Con la ventana alta (desde 760 px), toda la barra
  es un 10 % más grande y ocupa el alto sin dejar hueco; en una más baja cabe igual que antes, sin
  scroll.

### Corregido

- Con unos datos que ya ha puesto al día una versión más nueva, una versión anterior de la app ya
  no se cierra con un error que manda a leer el log: la terminal explica que los datos son de una
  versión más nueva, que no se ha cambiado nada y que hay que instalar la más reciente. Los
  instaladores tampoco ponen una versión anterior encima de esos datos.

## [1.0.1] - 2026-11-29

### Añadido

- Al leer una oferta, el agente guarda también sus requisitos uno a uno, básicos y deseables, tal
  como los escribe la oferta. Así se guardan también los que no son una skill («code reviews»,
  «observability»…). La app los cruza con tu perfil y dice cuáles respalda algún logro, proyecto o
  skill y cuáles no. Es el primer paso para que el CV a medida responda a la oferta entera.
- «Volver a leer la oferta», en la sección CV de una oferta aprobada que se leyó antes de este
  cambio: vuelve a leerla para guardar sus requisitos, sin moverla de su etapa. Al generar el CV, el
  agente también lo propone si faltan.
- Antes de redactar un CV, el agente pregunta de una vez, en un aviso del portal, por todo lo que
  pide la oferta y tu perfil no respalda: skills obligatorias, también las deseables, y requisitos
  como «event streaming» u «observability». Cada una se contesta «Sí», «Por encima» o «No», y hay
  sitio para sus dudas sobre tu perfil (una skill que no casa con un logro, un cargo). Un «No»
  queda marcado como «No la tengo» en «Habilidades por desarrollar»: no vuelve a preguntarse ni
  sale en el CV. Un «Sí» o un «Por encima» pasa a tu perfil antes de redactar.
- El CV a medida se guarda con su matriz de requisitos, y la sección CV de la ficha la enseña:
  «Cubre 9 de 11 requisitos de la oferta», con los que no tienen prueba en tu perfil, los que
  marcaste como «No la tengo» y, al desplegarlo, dónde sale cada uno en el CV.
- El CV a medida aprovecha la hoja: si la última página queda por debajo del 90 %, el agente amplía
  con contenido de tu perfil relevante para la oferta (logros que había dejado fuera, más detalle en
  los que ya están, un proyecto más, skills), nunca con relleno. Si tu perfil no da para más, el CV
  se queda así y la ficha lo avisa con «Queda hueco en la hoja». Al corregir un CV no amplía: solo
  hace lo que pides. El umbral es `target_fill_pct` en `layout` de `config/policies.yaml`.
- La formación y las certificaciones de «Mi perfil» se escriben en español y en inglés (dos
  campos), y cada CV usa la versión de su idioma: un CV en inglés ya no sale con «Grado en…». Si
  falta la versión del idioma del CV, sale la que haya y el CV avisa con «Sin traducir» para que la
  añadas en tu perfil; la app nunca traduce. Los títulos que ya tenías siguen valiendo tal cual. El
  agente, al crear o mejorar tu perfil, te pide la versión que falte.
- En la ayuda del portal, qué significan «Cubre X de Y requisitos», «Queda hueco en la hoja» y «Sin
  traducir» en el CV.

### Cambiado

- El CV a medida responde mejor a la oferta: cada requisito que tu perfil prueba tiene que salir en
  el CV con el término de la oferta, la experiencia va antes que un proyecto que cuente lo mismo, el
  cargo es el de tu perfil y todo va en el idioma del CV, también los nombres de los grupos de
  skills (la app rechaza uno con palabras del otro idioma). El verificador para los cargos
  inventados, el alcance que tu perfil no dice («end-to-end», «owned») y lo que salga en otro
  idioma, y avisa de los requisitos con prueba que se quedan fuera.
- La barra lateral es algo más compacta (letra y entradas un poco más pequeñas): con el zoom al 100 %
  cabe entera sin barra de desplazamiento en la mayoría de pantallas.
- Leer las respuestas de las empresas es más fácil de activar. En «Respuestas», «Conectar el correo»
  abre ahí mismo tu buzón con las respuestas ya activadas (o el alta de uno nuevo). En la
  configuración del buzón es un interruptor que explica qué hace, y las carpetas se cambian solo si
  hace falta («Cambiar carpetas»; por defecto, la bandeja de entrada). «Editar» un buzón pasa a
  llamarse «Configurar».
- «Investigar empresa» y «Preparar» (entrevista) van en segundo plano con Claude Code, como
  «Generar CV»: sin ventana de terminal, con un aviso en el portal y la conversación a la vista.
  Investigar la empresa busca y abre páginas sin preguntar (no lee tu perfil). Preparar la
  entrevista sí lo lee, así que te pregunta en el portal antes de abrir cada página, y ahí también
  contestas sus preguntas. Con Codex y OpenCode siguen abriéndose en terminal.

## [1.0.0] - 2026-11-28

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
  tu navegador, con límites y pausas, y para ante un captcha.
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
- **Inicio** con lo pendiente de hoy, «Primeros pasos» con la app recién instalada y **Cómo
  funciona**, con el recorrido completo.
- **Bandeja** con filtros (varias etapas a la vez, modalidad, salario, encaje y motivo de cierre),
  búsqueda y explicación de cada etapa.
- **Filtros duros y un encaje de 0 a 100 explicado**, con similitud por significado local opcional.
- **Leer y valorar las ofertas nuevas en un solo paso:** tu agente extrae cada una con un subagente
  aislado y la valora frente al perfil, con riesgos y preguntas.
- **Revisar con el teclado** (`J`/`K`, `A`, `D`, `O` y Deshacer) y **puntos a revisar** en cada
  oferta (rango salarial muy amplio, agencia, contrato temporal…).
- **Ficha de la oferta** en pestañas, con extracción, desglose del encaje, señales, historial,
  notas y contactos de LinkedIn en la empresa.

**CV, carta y candidatura**
- **CV a medida** citando la evidencia del perfil de cada línea: el código rechaza lo que no está y
  otro rol lo verifica.
- **Editor del CV:** pedir cambios en palabras, editar el texto, versiones con «Volver a esta
  versión», y el mismo contenido en cualquier plantilla, foto, color y secciones, sin agente.
- **Plantillas de CV** integradas y propias, e **importar un diseño propio** desde Word, PDF, una
  imagen, HTML, Canva o Google Docs.
- **Carta de presentación** verificada, en TXT y PDF a juego con el CV.
- **Paquete de candidatura** con el CV, las respuestas de screening y la carta, y **candidatura
  asistida**, que rellena formularios de Greenhouse, Lever, Ashby o genéricos y solo envía tras
  escribir el nombre de la empresa.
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
  días, **simulacro**, **repaso** con historias STAR nuevas, **ofertas recibidas** comparadas con tu
  sueldo mínimo (que tu agente nunca ve) y **negociación** con la cifra en blanco.

**Estrategia y perfil**
- **Resultados:** de lo enviado a lo aceptado, tasa y tiempo de respuesta por canal, «¿Acierta el
  encaje?» y la búsqueda en números para compartir (`cai stats story`, solo cifras).
- **Retrospectiva semanal**, **habilidades por desarrollar**, **plan de formación** y **ampliar la
  búsqueda** con títulos cercanos.
- **Mi perfil, editable**, con historial de versiones, foto opcional, resumen en inglés, crear o
  importar el perfil desde un CV y **mejorarlo** (`expand`) con tus enlaces públicos, siempre con tu
  confirmación. Revisión del perfil de LinkedIn.

**La app y los agentes**
- **Cinco agentes:** Claude Code, Codex, Antigravity CLI, OpenCode y Qwen Code, por MCP o con
  `cai … --json`, también con modelos gratuitos y locales. Agente y modelo por acción, y niveles de
  gasto.
- **Botones del agente en toda la app:** con Claude Code, Codex u OpenCode, lo que no necesita
  preguntar va sin ventana; lo demás abre tu agente con la orden ya escrita en una ventana (en
  Windows, minimizada en la barra de tareas, detrás del navegador o en Windows Terminal, a elegir),
  y también se puede dejar para la próxima sesión. El aviso de abajo a la derecha dice en qué paso
  va, con «Detener»; si la ventana se cierra o el agente no empieza, lo dice, con «Lanzar de nuevo».
- **La conversación con el agente, en el portal:** «Ver conversación» muestra cada herramienta que
  usa y lo que escribe; ahí se responden sus preguntas y, con Claude Code, sus permisos («Permitir
  una vez», «Permitir siempre en este proyecto» o «Denegar»; sin respuesta en 5 minutos, se
  deniega). Lo que se le escribe le llega en su siguiente paso o retoma la misma conversación, y
  «Abrir en una ventana» la sigue en su terminal. Un permiso nunca sustituye la confirmación de
  una candidatura.
- **Asistente** en la esquina para pedirle cosas a tu agente en tus palabras, con conversaciones e
  historial, y **ayuda** en todas las páginas (tecla `?`), sin conexión.
- **Barra lateral** agrupada, tema claro y oscuro, español e inglés, navegación con el teclado y
  **Acerca de**, con la versión en uso y si hay una más nueva.
- **Borrar una oferta o vaciarlo todo**, con confirmación y copia de seguridad previa.
- **Modo demo** con una búsqueda ficticia.
- **Instalación** con una línea en Windows, macOS y Linux (en el idioma de la página desde la que se
  copia, y la app se abre sola al terminar), o con Docker; `cai doctor` lo revisa todo.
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

[Sin publicar]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.3...HEAD
[1.13.3]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.2...v1.13.3
[1.13.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.1...v1.13.2
[1.13.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.0...v1.13.1
[1.13.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.9.2...v1.10.0
[1.9.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.5...v1.5.0
[1.4.5]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.4...v1.4.5
[1.4.4]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.3...v1.4.4
[1.4.3]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.2...v1.4.3
[1.4.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.1...v1.4.2
[1.4.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.3...v1.1.0
[1.0.3]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/DiegoPrieto23/candidatai/releases/tag/v1.0.0
