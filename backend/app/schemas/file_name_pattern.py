"""Variables del patrón del nombre al descargar un CV o una carta (fase 57.1).

Sin dependencias de `services/`: lo usan el esquema del perfil (para validar el patrón al guardarlo)
y `services/documents/file_names.py` (para construir el nombre).
"""

import re

MAX_PATTERN = 120

# Alias en inglés -> nombre canónico.
VARIABLES: dict[str, str] = {
    "nombre": "nombre",
    "name": "nombre",
    "apellido": "apellido",
    "surname": "apellido",
    "documento": "documento",
    "document": "documento",
    "empresa": "empresa",
    "company": "empresa",
    "puesto": "puesto",
    "title": "puesto",
    "fecha": "fecha",
    "date": "fecha",
}

VARIABLE = re.compile(r"\{([^{}]*)\}")


def unknown_variables(pattern: str) -> list[str]:
    """Las variables del patrón que no existen (para validarlo al guardar el perfil)."""
    return [name for name in VARIABLE.findall(pattern) if name.strip() not in VARIABLES]
