"""Poner al día el fichero del perfil y la base, y borrar el perfil (fase 52.2).

Lo hace la app, nunca el usuario desde una terminal:

- `import_file`: «Importarlo» en «Mi perfil», cuando el fichero va por delante de la base (se
  cambió a mano). Valida, importa y crea la versión.
- `ensure_current`: lo mismo antes de que el agente lea o proponga: así lee lo que hay en el
  fichero aunque nadie lo importara. Si el fichero es el de ejemplo o no valida, lo dice en
  palabras (el agente no puede leerlo ni arreglarlo).
- `remove_example`: «Sustituirlo por uno nuevo» cuando el perfil es el de ejemplo (candidata
  ficticia): se quita y «Mi perfil» vuelve a «Crear desde un CV» o «Empezar a mano».
- `erase`: «Borrar perfil», con la confirmación escrita (el nombre del perfil, tal cual). Se van el
  fichero, la foto y las copias de «Deshacer» (`profile-history/`). Antes se copia todo en
  `data/backups/profile-<fecha>/`, que es la única forma de deshacerlo. Se quedan los documentos
  subidos, el contexto, los CVs ya generados y las versiones de la base que esos CVs citan, que
  dejan de contar como el perfil vigente (`profile.mark_erased`).

`remove_example` y `erase` hacen lo mismo con distinta confirmación: el ejemplo no tiene datos de
nadie, el perfil propio sí.
"""

import shutil
from datetime import datetime
from pathlib import Path

import yaml
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.services import profile as profiles
from app.services import profile_editor, profile_state
from app.services.documents import photo
from app.services.erase import ERASE_ALL_WORDS, backups_dir, relative_to_data

BACKUPS_KEPT = 10
EXAMPLE_IN_USE = (
    "El perfil actual es el de ejemplo (una candidata ficticia), no el de la persona: no se lee ni "
    "se mejora. Se empieza uno nuevo con `propose_profile_create` (al guardarlo, sustituye al de "
    "ejemplo), o desde «Mi perfil» con «Sustituirlo por uno nuevo»."
)


class ProfileStateError(ValueError):
    """La acción no vale para el estado del perfil (p. ej. «Sustituir» un perfil que no es el de
    ejemplo) o la confirmación escrita no coincide."""


class ImportFileResult(BaseModel):
    profile_version_id: int
    created: bool


class EraseProfileResult(BaseModel):
    ok: bool = True
    backup: str  # la copia previa, relativa a la carpeta de datos
    message: str


def _check_hash(path: Path, expected_hash: str | None) -> bytes | None:
    raw = profile_editor._read(path)
    current = profile_editor.file_hash(raw) if raw is not None else None
    if expected_hash != current:
        raise profile_editor.ProfileConflictError(current)
    return raw


# --- Importar ----------------------------------------------------------------------------------


def import_file(
    session: Session, expected_hash: str | None, path: Path | None = None
) -> ImportFileResult:
    """«Importarlo»: el fichero, tal cual está, pasa a ser la versión vigente."""
    path = path or profiles.default_path()
    with profile_editor._LOCK:
        raw = _check_hash(path, expected_hash)
        if raw is None:
            raise profiles.ProfileNotFoundError(profiles.NO_PROFILE)
        current = profile_state.state(session, path)
        if current.state == "example":
            raise ProfileStateError(
                "Es el perfil de ejemplo (una candidata ficticia): no se importa. Se sustituye "
                "por uno nuevo."
            )
        imported = profiles.import_profile(session, path, origin="ui")  # valida: si no, dice qué
    after = profile_editor.file_hash(raw)
    profile_editor.record_edit(session, "profile", None, "import", after, after)
    return ImportFileResult(
        profile_version_id=imported.profile_version_id, created=imported.created
    )


def ensure_current(session: Session, path: Path | None = None) -> None:
    """Antes de que el agente lea o proponga: si el fichero va por delante de la base, se importa.

    Sin fichero, la base manda (puede que se importara de otro sitio). El de ejemplo o uno que no
    valida no se importan: el error lo dice en palabras, para que el agente lo explique y pare."""
    path = path or profiles.default_path()
    with profile_editor._LOCK:
        current = profile_state.state(session, path)
        if current.state == "example":
            raise profiles.ProfileNotFoundError(EXAMPLE_IN_USE)
        if current.state == "invalid":
            try:
                profiles.load_from_yaml(path)
            except profiles.ProfileValidationError as exc:
                fields = ", ".join(issue.field for issue in exc.issues[:5])
                raise profiles.ProfileNotFoundError(
                    f"El perfil tiene errores ({fields}) y no se puede leer: se corrigen en «Mi "
                    "perfil», donde salen marcados."
                ) from exc
            except (yaml.YAMLError, UnicodeDecodeError, OSError) as exc:
                raise profiles.ProfileNotFoundError(
                    "El fichero del perfil no se puede leer: se corrige en «Mi perfil»."
                ) from exc
        if current.state != "not_imported":
            return
        imported = profiles.import_profile(session, path, origin="agent")
        after = profile_editor.file_hash(path.read_bytes())
    if imported.created:
        profile_editor.record_edit(session, "profile", None, "import", after, after)


# --- Quitar el de ejemplo y borrar ---------------------------------------------------------------


def _profile_files(path: Path, data_dir: Path) -> list[Path]:
    """El fichero, la foto (también la original y su encuadre) y las copias de «Deshacer». Solo
    lo que está dentro de la carpeta de datos: una foto enlazada desde fuera no es de la app."""
    files = [path]
    try:
        profile = profiles.load_from_yaml(path)
    except Exception:  # sin perfil que valide: la foto por su nombre de siempre
        profile = None
    current_photo = photo.current_photo(profile, data_dir)
    if current_photo is not None:
        files.append(current_photo)
    files += [p for p in data_dir.glob("photo.*") if p.is_file()]
    files += [p for p in data_dir.glob(f"{photo.ORIGINAL_STEM}.*") if p.is_file()]
    files.append(data_dir / photo.CROP_FILE)
    history = profile_editor.history_dir()
    if history.is_dir():
        files += sorted(history.glob("*.yaml"))
    root = data_dir.resolve()
    found: list[Path] = []
    seen: set[Path] = set()
    for file in files:
        resolved = file.resolve()
        if not file.is_file() or resolved in seen or not resolved.is_relative_to(root):
            continue
        seen.add(resolved)
        found.append(file)
    return found


def _backup_and_remove(session: Session, path: Path) -> Path:
    data_dir = get_settings().data_dir
    files = _profile_files(path, data_dir)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    target = backups_dir() / f"profile-{stamp}"
    target.mkdir(parents=True, exist_ok=True)
    try:  # primero copiar todo: si algo falla, no se ha borrado nada (ni queda una copia a medias)
        for file in files:
            relative = file.resolve().relative_to(data_dir.resolve())
            (target / relative).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, target / relative)
    except OSError:
        shutil.rmtree(target, ignore_errors=True)
        raise
    # Antes de borrar: si algo falla después, la base ya no da por vigente lo que se va.
    profiles.mark_erased(session)
    for file in files:
        file.unlink(missing_ok=True)
    shutil.rmtree(data_dir / "cache" / "photo", ignore_errors=True)  # recortes de la foto
    old = sorted(p for p in backups_dir().glob("profile-*") if p.is_dir())
    for folder in old[:-BACKUPS_KEPT]:
        shutil.rmtree(folder, ignore_errors=True)
    return target


def remove_example(
    session: Session, expected_hash: str | None, path: Path | None = None
) -> EraseProfileResult:
    """«Sustituirlo por uno nuevo»: solo si el perfil es el de ejemplo."""
    path = path or profiles.default_path()
    with profile_editor._LOCK:
        raw = _check_hash(path, expected_hash)
        if raw is None or profile_state.state(session, path).state != "example":
            raise ProfileStateError(
                "El perfil no es el de ejemplo: para quitarlo está «Borrar perfil»."
            )
        target = _backup_and_remove(session, path)
    profile_editor.record_edit(
        session, "profile", None, "remove_example", profile_editor.file_hash(raw), None
    )
    backup = relative_to_data(target)
    return EraseProfileResult(
        backup=backup, message=f"Perfil de ejemplo quitado. Queda una copia en {backup}."
    )


def confirm_word(path: Path | None = None) -> str | None:
    """Lo que hay que escribir para borrar: el nombre del perfil. `None` si no se puede leer
    (entonces vale «BORRAR» o «DELETE», como al vaciar las ofertas)."""
    path = path or profiles.default_path()
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, yaml.YAMLError):
        return None
    personal = data.get("personal") if isinstance(data, dict) else None
    name = personal.get("name") if isinstance(personal, dict) else None
    return name.strip() if isinstance(name, str) and name.strip() else None


def _matches(typed: str, expected: str | None) -> bool:
    if expected is None:
        return typed.strip() in ERASE_ALL_WORDS
    return typed.strip().casefold() == expected.casefold()


def erase(
    session: Session, confirm: str, expected_hash: str | None, path: Path | None = None
) -> EraseProfileResult:
    """«Borrar perfil»: `confirm` es el nombre del perfil, tal cual se ve en «Mi perfil»."""
    path = path or profiles.default_path()
    with profile_editor._LOCK:
        raw = _check_hash(path, expected_hash)
        if raw is None:
            raise profiles.ProfileNotFoundError("No hay perfil que borrar.")
        if not _matches(confirm, confirm_word(path)):
            raise ProfileStateError("Lo escrito no coincide con el nombre del perfil.")
        target = _backup_and_remove(session, path)
    profile_editor.record_edit(
        session, "profile", None, "erase", profile_editor.file_hash(raw), None
    )
    backup = relative_to_data(target)
    return EraseProfileResult(
        backup=backup, message=f"Perfil borrado. Queda una copia en {backup}."
    )
