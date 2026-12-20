"""Duplicar, exportar e importar plantillas de CV (fase 57.9a).

- **Duplicar** copia la carpeta de una plantilla (de la app o propia) a `data/templates/` con un id
  nuevo, como plantilla propia. No copia el CV original del que salió (`source.*`).
- **Exportar** empaqueta una plantilla en un fichero `.cai-template`: un zip con `cai-template.json`
  (formato y datos de la plantilla) y los ficheros de la carpeta, sin el original ni las previews.
  Antes, comprueba en código que no lleva datos personales: ni el nombre, el correo, el teléfono o
  los enlaces del perfil, ni correos o teléfonos con forma de dato real, ni la foto del perfil; y
  vacía el autor de los metadatos de los Word.
- **Importar** abre el fichero en una carpeta temporal sin fiarse de él (sin rutas fuera de la
  carpeta, con límites de tamaño y solo los tipos de una plantilla), lo valida igual que
  `import-cv-template` (`templates.validate` y un render con la candidata de ejemplo) y genera su
  preview. Solo al aceptarlo pasa a `data/templates/`, con otro id si ya hay uno igual.

El formato es el mismo que el de una carpeta de plantilla, para una futura galería de plantillas
compartidas: una carpeta así, comprimida, es un `.cai-template`.
"""

import hashlib
import io
import json
import re
import secrets
import shutil
import threading
import time
import unicodedata
import zipfile
import zlib
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree

from pydantic import BaseModel, Field
from ruamel.yaml import YAML
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.schemas.profile import CandidateProfile
from app.services import profile as profile_service
from app.services.documents import photo, templates
from app.services.documents.templates import META_FILE

FORMAT = 1
EXTENSION = ".cai-template"
MANIFEST = "cai-template.json"
MAX_FILE_BYTES = 10 * 1_048_576
MAX_TOTAL_BYTES = 20 * 1_048_576
MAX_FILES = 80
MAX_NAME = 80
STAGING_TTL_S = 24 * 3600
MAX_META_BYTES = 256 * 1024
# Un Word dentro de la plantilla es otro zip: también con límites (una «bomba» de ceros comprimidos
# agotaría la memoria al leerlo).
MAX_DOCX_MEMBERS = 300
MAX_DOCX_MEMBER_BYTES = 10 * 1_048_576
MAX_DOCX_TOTAL_BYTES = 40 * 1_048_576
# Partes de un Word que pueden ejecutar o incrustar otros programas.
_DOCX_FORBIDDEN = ("vbaproject", "word/embeddings/", "word/activex/", "oleobject")
# Las partes con el texto del documento: solo en ellas se buscan correos y teléfonos sueltos (en
# `docProps/app.xml` los recuentos de páginas y palabras pegados parecerían un teléfono).
_DOCX_TEXT_PARTS = re.compile(r"^word/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$")
_WINDOWS_RESERVED = re.compile(r"^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$", re.IGNORECASE)
_RELS_NS = "{http://schemas.openxmlformats.org/package/2006/relationships}"
_import_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()

# Lo que puede llevar una plantilla: su motor, su carta, estilos, fuentes e imágenes de mapa de
# bits, y la licencia de las fuentes. Ni SVG (puede llevar scripts) ni nada ejecutable.
_ALLOWED_SUFFIXES = frozenset(
    {
        ".yaml",
        ".txt",
        ".docx",
        ".html",
        ".css",
        ".woff",
        ".woff2",
        ".ttf",
        ".otf",
        ".png",
        ".jpg",
        ".jpeg",
    }
)
_IMAGE_SUFFIXES = frozenset({".png", ".jpg", ".jpeg"})
_TEXT_SUFFIXES = frozenset({".yaml", ".txt", ".html", ".css"})  # `.txt`: licencias de fuentes
# Nunca salen: el CV original del que se creó y las previews (se generan de nuevo al importar).
_NOT_EXPORTED_PREFIXES = ("source.", "preview.")

_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
# Un teléfono: 9 dígitos o más, con espacios, puntos, guiones o paréntesis entre ellos.
_PHONE = re.compile(r"(?<![\w#])\+?\d(?:[\s.\-()]?\d){8,14}(?![\w])")
# Correos de ejemplo que no son de nadie (los de la candidata ficticia y los de documentación).
_EXAMPLE_DOMAINS = ("example.com", "example.org", "example.net", "ejemplo.com")
# Teléfonos de relleno de la candidata ficticia.
_PLACEHOLDER_PHONE = re.compile(r"^\+?34?\s?600[\s.]?000[\s.]?000$")


class TemplateShareError(ValueError):
    """El fichero no es una plantilla que se pueda importar."""


class PersonalData(BaseModel):
    file: str  # ruta dentro de la plantilla
    what: str  # `name`, `email`, `phone`, `link` o `photo`


class ExportCheck(BaseModel):
    template_id: str
    ok: bool  # sin datos personales: se puede exportar
    personal_data: list[PersonalData]
    images: list[str]  # imágenes que irían en el fichero: que se vean antes de compartirlo


class DuplicateInput(BaseModel):
    name: str | None = Field(default=None, max_length=MAX_NAME)


class DuplicateResult(BaseModel):
    template_id: str
    name: str


class ImportIssue(BaseModel):
    field: str
    reason: str


class ImportPreview(BaseModel):
    token: str
    template_id: str  # el id que tendrá al aceptarla (otro si ya había uno igual)
    original_id: str
    renamed: bool  # ya había una con ese id
    name: str
    engine: str
    columns: int
    photo_supported: bool
    ats_friendly: bool
    valid: bool
    issues: list[ImportIssue]  # por qué no se puede añadir
    warnings: list[str]  # se puede añadir, pero conviene saberlo (p. ej. más páginas)
    has_preview: bool


class AcceptImportInput(BaseModel):
    name: str | None = Field(default=None, max_length=MAX_NAME)


# --- Utilidades ------------------------------------------------------------------------------


def _clean_name(name: str | None) -> str | None:
    clean = " ".join((name or "").split())[:MAX_NAME]
    return clean or None


def _slug(text: str) -> str:
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return "-".join(re.findall(r"[a-z0-9]+", plain))[:48].strip("-") or "plantilla"


def _taken_ids() -> set[str]:
    """Ids de todas las plantillas (de la app, propias y rotas) y de las carpetas propias."""
    found, invalid = templates._scan(None, None)
    taken = set(found) | set(invalid)
    root = get_settings().user_templates_dir
    if root.is_dir():
        taken |= {p.name for p in root.iterdir()}
    return taken


def _free_id(base: str) -> str:
    taken = _taken_ids()
    candidate, counter = base, 2
    while candidate in taken:
        candidate = f"{base}-{counter}"
        counter += 1
    return candidate


def _yaml() -> YAML:
    yaml = YAML()
    yaml.preserve_quotes = True
    yaml.width = 4096
    return yaml


def _rewrite_meta(folder: Path, template_id: str, name: str | None) -> str:
    """Pone el id (el de la carpeta), el nombre y el origen propio; quita el CV original."""
    path = folder / META_FILE
    yaml = _yaml()
    with path.open(encoding="utf-8") as fh:
        data = yaml.load(fh)
    data["id"] = template_id
    if name:
        data["name"] = name
    data["origin"] = "user"
    if "source_file" in data:
        del data["source_file"]
    with path.open("w", encoding="utf-8", newline="\n") as fh:
        yaml.dump(data, fh)
    return str(data.get("name") or template_id)


def _shareable_files(folder: Path) -> list[Path]:
    files = []
    for file in sorted(p for p in folder.rglob("*") if p.is_file()):
        relative = file.relative_to(folder).as_posix()
        if relative.startswith(_NOT_EXPORTED_PREFIXES):
            continue
        files.append(file)
    return files


# --- Duplicar --------------------------------------------------------------------------------


def duplicate(template_id: str, name: str | None = None) -> DuplicateResult:
    """Copia una plantilla (de la app o propia) como plantilla propia con un id nuevo."""
    source = templates.get(template_id, kind=None)
    new_id = _free_id(_slug(f"{source.id}-copia"))
    root = get_settings().user_templates_dir
    root.mkdir(parents=True, exist_ok=True)
    target = root / new_id
    staging = root / f".{new_id}.tmp"
    shutil.rmtree(staging, ignore_errors=True)
    try:
        for file in source.path.rglob("*"):
            relative = file.relative_to(source.path)
            if file.is_dir() or relative.as_posix().startswith("source."):
                continue
            (staging / relative).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, staging / relative)
        final_name = _rewrite_meta(
            staging, new_id, _clean_name(name) or f"{source.meta.name} (copia)"
        )
        staging.rename(target)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    return DuplicateResult(template_id=new_id, name=final_name)


# --- Datos personales ------------------------------------------------------------------------


def _docx_parts(data: bytes, name: str = "Word") -> dict[str, bytes]:
    """Las partes de un Word, con límites de número y tamaño (lo descomprimido, no lo declarado)."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = [info for info in archive.infolist() if not info.is_dir()]
            if len(infos) > MAX_DOCX_MEMBERS:
                raise TemplateShareError(f"«{name}» tiene demasiadas partes.")
            parts: dict[str, bytes] = {}
            total = 0
            for info in infos:
                if info.file_size > MAX_DOCX_MEMBER_BYTES:
                    raise TemplateShareError(f"«{name}» tiene una parte demasiado grande.")
                with archive.open(info) as fh:
                    content = fh.read(MAX_DOCX_MEMBER_BYTES + 1)
                total += len(content)
                if len(content) > MAX_DOCX_MEMBER_BYTES or total > MAX_DOCX_TOTAL_BYTES:
                    raise TemplateShareError(f"«{name}» ocupa demasiado descomprimido.")
                parts[info.filename] = content
            return parts
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, zlib.error, EOFError) as exc:
        raise TemplateShareError(f"«{name}» no es un Word válido o está dañado.") from exc


def _without_tags(text: str) -> str:
    # Las etiquetas parten las palabras (`<w:t>Luc</w:t><w:t>ía</w:t>`): se buscan sin ellas, con
    # un espacio en su lugar para no pegar números de celdas distintas.
    return re.sub(r"<[^>]+>", " ", text)


def _docx_findings(parts: dict[str, bytes], values: list[tuple[str, str]]) -> set[str]:
    """Datos del perfil en cualquier parte XML; correos y teléfonos sueltos, solo en el texto."""
    found: set[str] = set()
    for part, content in parts.items():
        if not part.endswith((".xml", ".rels")):
            continue
        raw = content.decode("utf-8", "ignore")
        text = _without_tags(raw)
        # Un nombre partido en varias etiquetas solo se junta quitándolas sin espacio.
        joined = re.sub(r"<[^>]+>", "", raw)
        generic = bool(_DOCX_TEXT_PARTS.match(part))
        found |= _found_in(text + "\n" + joined, values, generic=False)
        if generic:
            found |= _found_in(text, [], generic=True)
    return found


def _docx_images(parts: dict[str, bytes]) -> list[bytes]:
    return [
        content
        for part, content in parts.items()
        if part.startswith(("word/media/", "docProps/thumbnail"))
    ]


def _normalized(text: str) -> str:
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return " ".join(plain.casefold().split())


def _personal_values(profile: CandidateProfile | None) -> list[tuple[str, str]]:
    if profile is None:
        return []
    personal = profile.personal
    values: list[tuple[str, str]] = []
    if len(personal.name.strip()) >= 4:
        values.append(("name", personal.name))
    if personal.email:
        values.append(("email", personal.email))
    if personal.phone:
        values.append(("phone", re.sub(r"\D", "", personal.phone)))
    links = [personal.linkedin, personal.github, *(link.url for link in personal.links)]
    for url in filter(None, links):
        bare = re.sub(r"^https?://(www\.)?", "", url.strip()).rstrip("/")
        if len(bare) >= 6:
            values.append(("link", bare))
    return values


def _found_in(text: str, values: list[tuple[str, str]], generic: bool = True) -> set[str]:
    """Qué datos del perfil aparecen en `text` y, con `generic`, correos o teléfonos con forma de
    dato real (no en las licencias de las fuentes, que llevan el correo de quien las diseñó)."""
    found: set[str] = set()
    normalized = _normalized(text)
    digits_only = re.sub(r"\D", "", text)
    for what, value in values:
        if what == "phone":
            if len(value) >= 9 and value in digits_only:
                found.add(what)
        elif _normalized(value) in normalized:
            found.add(what)
    if not generic:
        return found
    for email in _EMAIL.findall(text):
        domain = email.rsplit("@", 1)[1].casefold()
        if not domain.endswith(_EXAMPLE_DOMAINS):
            found.add("email")
    for phone_text in _PHONE.findall(text):
        if not _PLACEHOLDER_PHONE.match(phone_text.strip()):
            found.add("phone")
    return found


def _photo_hashes(profile: CandidateProfile | None) -> set[str]:
    if profile is None:
        return set()
    found = photo.find_photo(profile)
    hashes = set()
    if found is not None:
        hashes.add(hashlib.sha256(found.read_bytes()).hexdigest())
        original = found.with_name(f"{found.stem}.original{found.suffix}")
        if original.is_file():
            hashes.add(hashlib.sha256(original.read_bytes()).hexdigest())
    return hashes


def _current_profile(session: Session | None) -> CandidateProfile | None:
    if session is None:
        return None
    try:
        return profile_service.current(session).profile
    except profile_service.ProfileNotFoundError:
        return None


def check_export(session: Session | None, template_id: str) -> ExportCheck:
    """Lo que impide compartir una plantilla (datos personales) y las imágenes que llevaría."""
    template = templates.get(template_id, kind=None)
    profile = _current_profile(session)
    values = _personal_values(profile)
    photos = _photo_hashes(profile)
    findings: list[PersonalData] = []
    images: list[str] = []
    for file in _shareable_files(template.path):
        relative = file.relative_to(template.path).as_posix()
        suffix = file.suffix.casefold()
        data = file.read_bytes()
        whats: set[str] = set()
        # Se mira lo que saldría de verdad: el `template.yaml` sin el CV original y el Word sin
        # autor (si no, la plantilla de quien hizo el Word nunca se podría exportar).
        if relative == META_FILE:
            data = _meta_for_sharing(data)
        if suffix in _TEXT_SUFFIXES:
            whats = _found_in(data.decode("utf-8", "ignore"), values, generic=suffix != ".txt")
        elif suffix == ".docx":
            try:
                parts = _docx_parts(_without_author(data), relative)
            except TemplateShareError:
                parts = {}
            whats = _docx_findings(parts, values)
            media = _docx_images(parts)
            if any(hashlib.sha256(image).hexdigest() in photos for image in media):
                whats.add("photo")
            if media:
                images.extend(f"{relative} · {n + 1}" for n in range(len(media)))
        elif suffix in _IMAGE_SUFFIXES:
            images.append(relative)
            if hashlib.sha256(data).hexdigest() in photos:
                whats.add("photo")
        findings.extend(PersonalData(file=relative, what=what) for what in sorted(whats))
    return ExportCheck(
        template_id=template.id, ok=not findings, personal_data=findings, images=images
    )


def _without_author(data: bytes) -> bytes:
    """El Word sin autor ni «modificado por» en sus metadatos (`docProps/core.xml`)."""
    parts = _docx_parts(data)
    source = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with source, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            if info.is_dir():
                continue
            content = parts[info.filename]
            if info.filename == "docProps/core.xml":
                text = content.decode("utf-8")
                for tag in ("dc:creator", "cp:lastModifiedBy"):
                    text = re.sub(rf"<{tag}>[^<]*</{tag}>", f"<{tag}></{tag}>", text)
                content = text.encode("utf-8")
            target.writestr(info, content)
    return out.getvalue()


def export(session: Session | None, template_id: str) -> tuple[str, bytes]:
    """El nombre y el contenido del `.cai-template`. Con datos personales, `TemplateShareError`."""
    check = check_export(session, template_id)
    if not check.ok:
        where = ", ".join(sorted({f.file for f in check.personal_data}))
        raise TemplateShareError(
            f"La plantilla lleva datos personales ({where}): no se exporta. Hay que quitarlos "
            "antes de compartirla."
        )
    template = templates.get(template_id, kind=None)
    manifest = {
        "format": FORMAT,
        "id": template.id,
        "name": template.meta.name,
        "engine": template.meta.engine,
        "exported_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(MANIFEST, json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
        for file in _shareable_files(template.path):
            relative = file.relative_to(template.path).as_posix()
            data = file.read_bytes()
            if relative == META_FILE:
                data = _meta_for_sharing(data)
            elif file.suffix.casefold() == ".docx":
                data = _without_author(data)
            archive.writestr(relative, data)
    return f"{template.id}{EXTENSION}", out.getvalue()


def _meta_for_sharing(data: bytes) -> bytes:
    """`template.yaml` sin el nombre del CV original del que se creó."""
    yaml = _yaml()
    meta = yaml.load(data.decode("utf-8"))
    if "source_file" in meta:
        del meta["source_file"]
    out = io.StringIO()
    yaml.dump(meta, out)
    return out.getvalue().encode("utf-8")


# --- Importar --------------------------------------------------------------------------------


def _staging_root() -> Path:
    return get_settings().tmp_dir / "template-import"


def _clean_stale() -> None:
    root = _staging_root()
    if not root.is_dir():
        return
    limit = time.time() - STAGING_TTL_S
    for folder in root.iterdir():
        if folder.is_dir() and folder.stat().st_mtime < limit:
            shutil.rmtree(folder, ignore_errors=True)


def _token_dir(token: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,64}", token):
        raise templates.TemplateNotFoundError("Esa importación no existe o ya caducó.")
    folder = _staging_root() / token
    if not folder.is_dir():
        raise templates.TemplateNotFoundError("Esa importación no existe o ya caducó.")
    return folder


def _safe_member(name: str) -> PurePosixPath:
    path = PurePosixPath(name.replace("\\", "/"))
    bad = (
        path.is_absolute()
        or not path.parts
        or any(
            part in ("", ".", "..")
            or ":" in part  # unidades y flujos alternos de NTFS
            or part != part.rstrip(". ")  # Windows quita puntos y espacios finales
            or _WINDOWS_RESERVED.match(part)
            for part in path.parts
        )
    )
    if bad:
        raise TemplateShareError(f"El fichero lleva una ruta no válida: «{name}».")
    return path


def _check_docx(name: str, data: bytes) -> None:
    """Un Word de plantilla: sin macros, objetos incrustados ni recursos de internet."""
    parts = _docx_parts(data, name)
    if any(marker in part.casefold() for part in parts for marker in _DOCX_FORBIDDEN):
        raise TemplateShareError(f"«{name}» lleva macros u objetos incrustados: no se admite.")
    for part, content in parts.items():
        if not part.endswith(".rels"):
            continue
        try:
            root = ElementTree.fromstring(content)
        except ElementTree.ParseError as exc:
            raise TemplateShareError(f"«{name}» no es un Word válido.") from exc
        for rel in root.iter(f"{_RELS_NS}Relationship"):
            external = (rel.get("TargetMode") or "").strip().casefold() == "external"
            if external and not (rel.get("Type") or "").endswith("/hyperlink"):
                raise TemplateShareError(f"«{name}» carga recursos de internet: no se admite.")


def _unpack(data: bytes, target: Path) -> dict[str, object]:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise TemplateShareError("El fichero no es una plantilla de CandidatAI.") from exc
    with archive:
        infos = [info for info in archive.infolist() if not info.is_dir()]
        if len(infos) > MAX_FILES:
            raise TemplateShareError(f"El fichero lleva más de {MAX_FILES} ficheros.")
        if sum(info.file_size for info in infos) > MAX_TOTAL_BYTES:
            raise TemplateShareError(
                f"Descomprimido ocupa más de {MAX_TOTAL_BYTES // 1_048_576} MB."
            )
        names = {info.filename for info in infos}
        if MANIFEST not in names or META_FILE not in names:
            raise TemplateShareError(
                "El fichero no es una plantilla de CandidatAI (le falta "
                f"`{MANIFEST}` o `{META_FILE}`)."
            )
        try:
            manifest = json.loads(archive.read(MANIFEST).decode("utf-8"))
        except (UnicodeError, json.JSONDecodeError) as exc:
            raise TemplateShareError(f"`{MANIFEST}` no se puede leer.") from exc
        if not isinstance(manifest, dict) or manifest.get("format") != FORMAT:
            raise TemplateShareError(
                "El fichero es de otra versión del formato de plantillas: no se puede importar."
            )
        for info in infos:
            if info.filename == MANIFEST:
                continue
            path = _safe_member(info.filename)
            if path.suffix.casefold() not in _ALLOWED_SUFFIXES:
                raise TemplateShareError(f"«{info.filename}» no es un tipo de fichero admitido.")
            if path.as_posix().startswith(_NOT_EXPORTED_PREFIXES):
                continue  # un original o una preview ajena: la preview se genera aquí
            limit = MAX_META_BYTES if path.as_posix() == META_FILE else MAX_FILE_BYTES
            if info.file_size > limit:
                raise TemplateShareError(f"«{info.filename}» ocupa demasiado.")
            try:
                content = archive.read(info)
            except (zipfile.BadZipFile, RuntimeError, NotImplementedError, zlib.error) as exc:
                raise TemplateShareError("El fichero está dañado o cifrado.") from exc
            if path.as_posix() == META_FILE:
                _check_meta_text(content)
            if path.suffix.casefold() == ".docx":
                _check_docx(info.filename, content)
            destination = target.joinpath(*path.parts)
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(content)
    return manifest


def _check_meta_text(content: bytes) -> None:
    """`template.yaml` sin anclas ni alias de YAML: con ellos, unos KB se convierten en GB."""
    import yaml

    try:
        tokens = list(yaml.scan(content.decode("utf-8")))
    except (UnicodeError, yaml.YAMLError) as exc:
        raise TemplateShareError(f"`{META_FILE}` no se puede leer: {exc}") from exc
    if any(isinstance(token, yaml.AliasToken | yaml.AnchorToken) for token in tokens):
        raise TemplateShareError(f"`{META_FILE}` usa anclas o alias de YAML: no se admiten.")


def stage_import(data: bytes, filename: str = "") -> ImportPreview:
    """Abre un `.cai-template` en una carpeta temporal, lo valida y genera su preview."""
    if len(data) > MAX_TOTAL_BYTES:
        raise TemplateShareError(f"El fichero ocupa más de {MAX_TOTAL_BYTES // 1_048_576} MB.")
    _clean_stale()
    token = secrets.token_urlsafe(18)
    root = _staging_root() / token
    unpacked = root / "unpacked"
    unpacked.mkdir(parents=True)
    try:
        _unpack(data, unpacked)
    except Exception:
        shutil.rmtree(root, ignore_errors=True)
        raise
    return _evaluate(token)


def _evaluate(token: str) -> ImportPreview:
    root = _token_dir(token)
    unpacked = root / "unpacked"
    yaml = _yaml()
    try:
        with (unpacked / META_FILE).open(encoding="utf-8") as fh:
            raw = yaml.load(fh)
    except Exception as exc:
        shutil.rmtree(root, ignore_errors=True)
        raise TemplateShareError(f"`{META_FILE}` no se puede leer: {exc}") from exc
    if not isinstance(raw, dict):
        shutil.rmtree(root, ignore_errors=True)
        raise TemplateShareError(f"`{META_FILE}` no tiene el formato de una plantilla.")
    original_id = str(raw.get("id") or "")
    base = original_id if re.fullmatch(r"[a-z0-9][a-z0-9_-]*", original_id) else ""
    new_id = _free_id(base or _slug(str(raw.get("name") or "plantilla")))
    # La carpeta se llama como el id nuevo, para validarla tal como quedará.
    candidate_root = root / "candidate"
    shutil.rmtree(candidate_root, ignore_errors=True)
    folder = candidate_root / new_id
    shutil.copytree(unpacked, folder)
    try:
        name = _rewrite_meta(folder, new_id, None)
    except Exception as exc:
        shutil.rmtree(root, ignore_errors=True)
        raise TemplateShareError(f"`{META_FILE}` no se puede leer: {exc}") from exc
    issues: list[ImportIssue] = []
    warnings: list[str] = []
    meta = None
    has_preview = False
    empty_builtin = root / "no-builtin"
    empty_builtin.mkdir(exist_ok=True)
    try:
        template = templates.validate(
            new_id, builtin_dir=empty_builtin, user_dir=candidate_root, kind=None
        )
        meta = template.meta
        from app.services.documents import preview

        if meta.kind == "cv":
            preview.check_renders(template)
        preview.check_letter_renders(template)
        if meta.kind == "cv":
            from app.services.documents import pdf

            pdf_path, png_path = root / "preview.pdf", root / "preview.png"
            candidate = profile_service.load_from_yaml(profile_service.EXAMPLE_PATH)
            preview.render_preview(
                template,
                candidate,
                pdf_path,
                photo_source=preview.DEMO_PHOTO,
                output_png=png_path,
            )
            has_preview = png_path.is_file()
            info = pdf.read_pdf(pdf_path)
            if info.pages > meta.page.max_pages:
                warnings.append(
                    f"Con el perfil de ejemplo ocupa {info.pages} páginas y la plantilla admite "
                    f"{meta.page.max_pages}."
                )
            missing = pdf.missing_fonts(meta.fonts, info.fonts)
            if missing:
                warnings.append(f"Falta la fuente {', '.join(missing)}: el PDF usa otra.")
    except templates.TemplateInvalidError as exc:
        issues = [ImportIssue(field=i.field, reason=i.reason) for i in exc.issues]
    except templates.TemplateNotFoundError as exc:
        issues = [ImportIssue(field=META_FILE, reason=str(exc))]
    except Exception as exc:  # un render que falla: el conversor no está, un Word roto…
        issues = [ImportIssue(field="render", reason=str(exc) or type(exc).__name__)]
    if meta is None:
        try:
            meta = templates.load_meta(folder)
        except templates.TemplateInvalidError as exc:
            if not issues:
                issues = [ImportIssue(field=i.field, reason=i.reason) for i in exc.issues]
    return ImportPreview(
        token=token,
        template_id=new_id,
        original_id=original_id,
        renamed=bool(base) and new_id != base,
        name=name,
        engine=meta.engine if meta else str(raw.get("engine") or ""),
        columns=meta.layout.columns if meta else 1,
        photo_supported=meta.photo.supported if meta else False,
        ats_friendly=meta.ats_friendly if meta else False,
        valid=not issues,
        issues=issues,
        warnings=warnings,
        has_preview=has_preview,
    )


def import_preview_png(token: str) -> Path:
    png = _token_dir(token) / "preview.png"
    if not png.is_file():
        raise templates.TemplateNotFoundError("Esta importación no tiene vista previa.")
    return png


def _lock_for(token: str) -> threading.Lock:
    with _locks_guard:
        return _import_locks.setdefault(token, threading.Lock())


def accept_import(token: str, name: str | None = None) -> DuplicateResult:
    """Añade a `data/templates/` la plantilla ya comprobada. Se vuelve a validar al moverla.

    Un token a la vez (doble clic, dos pestañas): el segundo ve que ya no existe."""
    lock = _lock_for(token)
    with lock:
        try:
            return _accept(token, name)
        except FileNotFoundError as exc:
            raise templates.TemplateNotFoundError("Esa importación no existe o ya caducó.") from exc
        finally:
            with _locks_guard:
                _import_locks.pop(token, None)


def _accept(token: str, name: str | None) -> DuplicateResult:
    root = _token_dir(token)
    result = _evaluate(token)
    if not result.valid:
        raise TemplateShareError("La plantilla no es válida: no se puede añadir.")
    folder = root / "candidate" / result.template_id
    final_name = _rewrite_meta(folder, result.template_id, _clean_name(name))
    target_root = get_settings().user_templates_dir
    target_root.mkdir(parents=True, exist_ok=True)
    target = target_root / result.template_id
    if target.exists():  # otra se llevó el id mientras tanto
        raise TemplateShareError("Ya hay una plantilla con ese id: hay que importarla de nuevo.")
    for preview_file in ("preview.png", "preview.pdf"):  # la galería enseña la preview
        if (root / preview_file).is_file():
            shutil.copy2(root / preview_file, folder / preview_file)
    # Se copia a una carpeta oculta y se renombra: nunca queda una plantilla a medias.
    staging = target_root / f".{result.template_id}.tmp"
    shutil.rmtree(staging, ignore_errors=True)
    try:
        shutil.copytree(folder, staging)
        staging.rename(target)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    shutil.rmtree(root, ignore_errors=True)
    return DuplicateResult(template_id=result.template_id, name=final_name)


def cancel_import(token: str) -> None:
    try:
        shutil.rmtree(_token_dir(token), ignore_errors=True)
    except templates.TemplateNotFoundError:
        return
