# `config/`

Reglas y listas **genéricas** de la app. Van en git y no llevan datos personales: lo tuyo vive en
`data/` (perfil, contexto, documentos) y en `.env`. El código las lee de aquí
(`backend/app/core/policies.py`); si editas una, el cambio vale para cualquiera que use el
repositorio.

| Fichero | Qué es | Quién lo cambia |
|---|---|---|
| `policies.yaml` | Deduplicación, filtros duros, pesos y umbral del score, CV, carta, conectores, alertas, búsqueda con navegador, seguimientos, calendario y candidatura asistida (`docs/POLICIES.md`) | Tú, a mano. Los pesos y el umbral se ajustan con `cai eval matching` |
| `skill_aliases.yaml` | Sinónimos de skills → nombre canónico, para que «PySpark» cuente como «Apache Spark» en el matching y en las comprobaciones del CV | Tú, a mano, o la página **Skills** con «Es lo mismo que…» (fase 14) |
| `title_aliases.yaml` | Equivalencias de puestos entre idiomas que valen para cualquier sector (producto, proyectos y negocio): cada puesto en inglés con sus formas en español. Los títulos de las ofertas, tus puestos buscados y las palabras de descarte se comparan en inglés, así que «Ingeniero de datos» casa con «Data Engineer» y al revés | Tú, a mano |
| `sectors/<sector>.yaml` | Los alias de cada sector (fase 55.5): `titles` (puestos, como `title_aliases.yaml`) y `skills` (sinónimos, como `skill_aliases.yaml`). Se suman a los generales según `preferences.sector` del perfil: sin sector, los de `technology.yaml` (datos y desarrollo, como antes de haber sectores); con «otro», los de todos. Un sinónimo no puede apuntar a dos nombres en ficheros distintos (un test lo comprueba) | Tú, a mano |
| `job_portals.yaml` | Portales de empleo que la app sugiere según el sector y los países del perfil (fase 55.6): dominios, países, sectores, búsquedas y si el agente puede recorrerlos (`agent`) o, si no, cómo se usan (`use`: alertas, botón de captura o API). Al añadir uno, se comprueba que responde sin cuenta ni captcha, su robots.txt (también para los agentes de IA) y sus condiciones de uso | Tú, a mano |
| `countries.yaml` | País de una oferta a partir de su ubicación (reglas de plantilla y política de foto) | Tú, a mano |
| `injection_patterns.yaml` | Frases de posible inyección de instrucciones en ofertas | Tú, a mano |
| `doubtful_patterns.yaml` | Agencias, nombres que ocultan la empresa y frases de cribado con IA para los puntos a revisar de cada oferta (fase 25.3). No cambian el score; tras editarlo, `cai jobs signals --recompute` | Tú, a mano |

## `skill_aliases.yaml`

Formato: `Nombre canónico: [sinónimo, otro sinónimo]`. Se compara sin tildes, mayúsculas ni signos
(salvo `+` y `#`, por C++ y C#). Un sinónimo solo puede apuntar a un canónico.

**Desde la UI** (página «Habilidades por desarrollar»): cuando una skill que piden tus ofertas es otra forma de
llamar a una de tu perfil, «Es lo mismo que…» la añade como sinónimo:

- en la entrada de esa skill si ya existe (también si tu perfil la llama por un sinónimo: si tienes
  «PySpark», va a «Apache Spark»); si no, en una entrada nueva al final con el nombre de tu perfil;
- conservando comentarios, orden, comillas y fin de línea del fichero (ruamel.yaml);
- nunca si el nombre ya es sinónimo de otra skill o tu perfil ya lo cubre: eso lo cambias a mano.

Cambiar este fichero (a mano o desde la UI) cambia el `scoring_key`: el worker recalcula los
matches de las ofertas abiertas sin reiniciarse. Lo añadido desde la UI aparece como cambio en git;
confírmalo si quieres conservarlo (un `git checkout` del fichero lo deshace). La UI no borra alias:
si te equivocas, edita el fichero.

Desde la fase 55.5, los de datos (Spark, dbt, Snowflake…) están en `sectors/technology.yaml`, y
aquí quedan los de cualquier sector (ofimática, carné de conducir) y los que añades desde la UI. Si
la skill ya tiene entrada en el fichero de su sector, la UI crea una con el mismo nombre aquí: los
sinónimos de un mismo nombre se suman, primero los del sector.
