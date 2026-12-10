"""El estado del fichero del perfil frente a la base de datos (fase 52.2).

`data/profile.yaml` es la fuente de verdad y la base guarda versiones importadas de él. Los dos
pueden desalinearse: el fichero se cambió a mano y no se importó, o es la copia de la candidata de
ejemplo (`demo/profile.example.yaml`) que dejaba `cai profile init`. Este módulo lo dice sin tocar
nada:

- `missing`: no hay fichero.
- `example`: es el perfil de ejemplo (lleva el nombre de la candidata ficticia): no es de la
  persona y no se importa ni se mejora.
- `invalid`: no se puede leer o no valida.
- `not_imported`: válido, pero distinto de la versión vigente (o no hay ninguna).
- `ok`: el fichero es la versión vigente.

Además, `example_fields` lista los campos que aún traen datos de la candidata de ejemplo, para un
perfil que mezcla los suyos con los propios. En el modo demo, el perfil es el de ejemplo a
propósito: no se marca nada.

Tras «Borrar perfil», la versión vigente no existe aunque sigan las anteriores en la base
(`profile.current_version`): un fichero nuevo, aunque sea igual que uno de antes, está sin importar.
"""

import functools
import re
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.schemas.profile import CandidateProfile
from app.services import profile as profiles

FileState = Literal["missing", "example", "invalid", "not_imported", "ok"]

# Los datos personales del ejemplo (`personal.*`) cuentan aunque sean cortos; del resto, solo
# textos largos (un logro, el resumen): «Python» o «Data Engineer» pueden ser de cualquiera. `url`,
# por los de `personal.links`.
_ALWAYS = {"name", "email", "phone", "linkedin", "github", "website", "url"}
_MIN_LENGTH = 25


class ProfileState(BaseModel):
    state: FileState
    # Los campos con datos del ejemplo (`personal.name`, `experience.0.achievements.1.text`).
    example_fields: list[str] = []


def _normal(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().casefold()


def _leaves(value: Any, path: tuple[str, ...] = ()) -> list[tuple[tuple[str, ...], str]]:
    if isinstance(value, dict):
        return [leaf for key, item in value.items() for leaf in _leaves(item, (*path, str(key)))]
    if isinstance(value, list):
        return [leaf for i, item in enumerate(value) for leaf in _leaves(item, (*path, str(i)))]
    if isinstance(value, str) and value.strip():
        return [(path, value)]
    return []


@functools.cache
def _markers() -> frozenset[str]:
    """Los textos que delatan a la candidata de ejemplo."""
    data = yaml.safe_load(profiles.EXAMPLE_PATH.read_text(encoding="utf-8")) or {}
    found = {
        _normal(text)
        for path, text in _leaves(data)
        if (len(path) == 2 and path[0] == "personal" and path[1] in _ALWAYS)
        or len(text.strip()) >= _MIN_LENGTH
    }
    return frozenset(found)


@functools.cache
def _example_name() -> str:
    data = yaml.safe_load(profiles.EXAMPLE_PATH.read_text(encoding="utf-8")) or {}
    return _normal(str((data.get("personal") or {}).get("name") or ""))


def example_fields(data: Any) -> list[str]:
    """Los campos de `data` (el perfil como dict) cuyo texto es el de la candidata de ejemplo."""
    if get_settings().demo_mode:
        return []
    markers = _markers()
    return [".".join(path) for path, text in _leaves(data) if _normal(text) in markers]


def looks_like_example(data: Any) -> bool:
    """El perfil de ejemplo: lleva el nombre de la candidata ficticia. Con otro nombre y datos
    del ejemplo es un perfil mezclado: se avisa con `example_fields`, pero es de la persona."""
    if get_settings().demo_mode or not isinstance(data, dict):
        return False
    name = _normal(str((data.get("personal") or {}).get("name") or ""))
    return name == _example_name()


# --- Estado ----------------------------------------------------------------------------------


def _current_hash(session: Session) -> str | None:
    try:
        return profiles.current_version(session).content_hash
    except profiles.ProfileNotFoundError:
        return None


def state(session: Session, path: Path | None = None) -> ProfileState:
    path = path or profiles.default_path()
    try:
        text = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return ProfileState(state="missing")
    except (OSError, UnicodeDecodeError):  # bytes que no son texto: se ve como un error del perfil
        return ProfileState(state="invalid")
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError:
        return ProfileState(state="invalid")
    fields = example_fields(data)
    if looks_like_example(data):
        return ProfileState(state="example", example_fields=fields)
    try:
        profile = CandidateProfile.model_validate(data)
    except ValidationError:
        return ProfileState(state="invalid", example_fields=fields)
    imported = _current_hash(session) == profiles.content_hash(profile)
    return ProfileState(state="ok" if imported else "not_imported", example_fields=fields)
