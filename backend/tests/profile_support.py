"""El perfil de la persona en los tests (fase 52.2): el de ejemplo con otro nombre.

`demo/profile.example.yaml` copiado tal cual es «el perfil de ejemplo» (la app lo detecta por su
nombre y no deja leerlo ni mejorarlo). Los tests que trabajan con el perfil propio usan este, que
tiene los mismos datos ficticios con otro nombre, también ficticio.
"""

from pathlib import Path

from app.services import profile

EXAMPLE_NAME = "Lucía Varela Otero"
OWN_NAME = "Candidata de Prueba"


def own_profile_text() -> str:
    text = profile.EXAMPLE_PATH.read_text(encoding="utf-8")
    assert EXAMPLE_NAME in text
    return text.replace(EXAMPLE_NAME, OWN_NAME)


def write_own_profile(target: Path | None = None) -> Path:
    target = target or profile.default_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(own_profile_text(), encoding="utf-8", newline="\n")
    return target
