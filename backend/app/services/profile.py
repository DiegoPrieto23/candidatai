"""Perfil del candidato: validar `data/profile.yaml`, versionarlo y exponer su vista pública.

`data/profile.yaml` es lo que edita la persona (o su agente con el skill `update-profile`); lo
que usa la app es la última versión importada en `profile_versions`. Ver `docs/POLICIES.md` §1 y §4.

Si se borra el perfil desde «Mi perfil», sus versiones se quedan (los CVs ya generados las citan),
pero se anota la última (`profile_erased_after`) y ninguna hasta ella cuenta como vigente.
"""

import difflib
import hashlib
import json
import shutil
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal, get_args

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import REPO_ROOT, get_settings
from app.core.validation import describe_error
from app.models import AgentPreference, ProfileVersion
from app.models.base import utcnow
from app.schemas.profile import (
    LOCALIZED_TAGS,
    CandidateProfile,
    ProfileConsistencyError,
    RemoteMode,
    Sector,
    Seniority,
)
from app.services import tasks

if TYPE_CHECKING:
    from app.services import profile_actions

EXAMPLE_PATH = REPO_ROOT / "demo" / "profile.example.yaml"

ProfileSection = Literal[
    "personal",
    "headline",
    "summary",
    "experience",
    "projects",
    "education",
    "certifications",
    "extra_sections",
    "languages",
    "skills",
    "basic_skills",
    "stories",
    "preferences",
]


def section_fields() -> str:
    """Los campos de cada sección, para quien propone cambios sin ver el esquema: con `*`, los
    obligatorios. Sale de los modelos, así que no se queda atrás."""

    def model_of(annotation: Any) -> type[BaseModel] | None:
        if isinstance(annotation, type) and issubclass(annotation, BaseModel):
            return annotation
        return next((m for a in get_args(annotation) if (m := model_of(a)) is not None), None)

    def fields(model: type[BaseModel], depth: int = 0) -> str:
        parts = []
        for name, info in model.model_fields.items():
            if name == "id":
                continue
            inner = model_of(info.annotation) if depth < 1 else None
            mark = "*" if info.is_required() else ""
            parts.append(f"{name}{mark}" + (f" ({fields(inner, depth + 1)})" if inner else ""))
        return ", ".join(parts)

    sections = ("experience", "projects", "education", "certifications", "languages", "skills")
    lines = []
    for name in (*sections, "stories", "extra_sections"):
        model = model_of(CandidateProfile.model_fields[name].annotation)
        assert model is not None
        lines.append(f"`{name}`: {fields(model)}")
    return "; ".join(lines)


# Lista blanca: un campo nuevo de `personal` o una sección nueva no salen hasta añadirlos aquí.
PUBLIC_SECTIONS: tuple[ProfileSection, ...] = get_args(ProfileSection)
PUBLIC_PERSONAL_FIELDS = (
    "name",
    "linkedin",
    "github",
    "links",
    "city",
    "profile_location",
    "availability",
    "mobility",
)
HIDDEN = "<oculto>"


class ProfileIssue(BaseModel):
    field: str  # p. ej. `experience[1].achievements[0].id`
    received: str | None
    reason: str


class ProfileValidationError(ValueError):
    """El fichero no es un perfil válido. `issues` trae un problema por campo."""

    def __init__(self, path: Path, issues: list[ProfileIssue]) -> None:
        self.path = path
        self.issues = issues
        count = len(issues)
        noun = "error" if count == 1 else "errores"
        super().__init__(f"Perfil no válido ({count} {noun}): {path}")


class ProfileNotFoundError(LookupError):
    pass


NO_PROFILE = (
    "Aún no hay perfil: se crea en «Mi perfil» (desde un CV o a mano) o con el skill "
    "`update-profile`."
)
SETTING_SCOPE = "setting"
ERASED_KEY = "profile_erased_after"  # `model`: el id de la última versión cuando se borró


class EvidenceNotFoundError(LookupError):
    pass


class ImportResult(BaseModel):
    profile_version_id: int
    created: bool  # False si el contenido es igual al de la versión actual
    content_hash: str


class StoredProfile(BaseModel):
    profile_version_id: int
    created_at: datetime
    profile: CandidateProfile


class PublicProfile(BaseModel):
    """Lo que devuelve `get_profile`: sin email, teléfono ni `private`."""

    profile_version_id: int
    created_at: datetime
    profile: dict[str, Any]


# De dónde viene una versión: guardada en la app, importada con `cai profile import` (lo que usa el
# agente), al deshacer, al volver a una versión anterior o al crear la demo.
VersionOrigin = Literal["ui", "agent", "undo", "restore", "demo"]


class ProfileDiff(BaseModel):
    from_version: int | None  # None si solo hay una versión
    to_version: int
    diff: str  # diff unificado del YAML de las dos versiones; vacío si no hay con qué comparar


def default_path() -> Path:
    return get_settings().data_dir / "profile.yaml"


def field_path(loc: tuple[str | int, ...]) -> str:
    """`("experience", 1, "achievements", 0, "id")` -> `experience[1].achievements[0].id`."""
    out = ""
    for part in loc:
        if part == "[key]":  # Pydantic lo añade cuando falla la clave de un diccionario
            continue
        if part in LOCALIZED_TAGS:  # la forma de un título por idioma (`str` o `{es, en}`)
            continue
        out += f"[{part}]" if isinstance(part, int) else (f".{part}" if out else str(part))
    return out or "(perfil)"


def issues_of(exc: ValidationError) -> list[ProfileIssue]:
    """Los problemas de un `ValidationError` del perfil, uno por campo."""
    issues: list[ProfileIssue] = []
    for error in exc.errors(include_url=False):
        cause = (error.get("ctx") or {}).get("error")
        if isinstance(cause, ProfileConsistencyError):
            issues.extend(
                ProfileIssue(field=field_path(i.loc), received=i.received, reason=i.reason)
                for i in cause.issues
            )
            continue
        received, reason = describe_error(error)
        field = field_path(error["loc"])
        issues.append(ProfileIssue(field=field, received=received, reason=reason))
    return issues


def load_from_yaml(path: Path) -> CandidateProfile:
    """Lee y valida un perfil. Lanza `ProfileValidationError` con todos los problemas a la vez."""
    try:
        text = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError as exc:
        raise ProfileNotFoundError(f"No existe {path}. Créalo con `cai profile init`.") from exc
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        mark = getattr(exc, "problem_mark", None)
        where = f"línea {mark.line + 1}, columna {mark.column + 1}: " if mark else ""
        problem = getattr(exc, "problem", None) or str(exc)
        issue = ProfileIssue(field="(yaml)", received=None, reason=f"{where}{problem}")
        raise ProfileValidationError(path, [issue]) from exc
    if not isinstance(data, dict):
        issue = ProfileIssue(field="(perfil)", received=None, reason="Debe ser un objeto YAML.")
        raise ProfileValidationError(path, [issue])
    try:
        return CandidateProfile.model_validate(data)
    except ValidationError as exc:
        raise ProfileValidationError(path, issues_of(exc)) from exc


def content_hash(profile: CandidateProfile) -> str:
    """sha256 de los datos validados: comentarios, espacios u orden de claves no cuentan."""
    canonical = json.dumps(
        profile.model_dump(mode="json"), sort_keys=True, ensure_ascii=False, separators=(",", ":")
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _latest(session: Session, limit: int = 1) -> list[ProfileVersion]:
    stmt = select(ProfileVersion).order_by(ProfileVersion.id.desc()).limit(limit)
    return list(session.scalars(stmt))


def _erased_row(session: Session) -> AgentPreference | None:
    return session.scalars(
        select(AgentPreference).where(
            AgentPreference.scope == SETTING_SCOPE, AgentPreference.key == ERASED_KEY
        )
    ).first()


def erased_after(session: Session) -> int | None:
    """La última versión que había al borrar el perfil: ninguna hasta ella es la vigente."""
    row = _erased_row(session)
    try:
        return int(row.model) if row is not None and row.model else None
    except ValueError:
        return None


def mark_erased(session: Session) -> None:
    """Tras borrar el perfil: las versiones que hay dejan de contar como vigentes."""
    latest = _latest(session)
    if not latest:
        return
    row = _erased_row(session)
    if row is None:
        session.add(AgentPreference(scope=SETTING_SCOPE, key=ERASED_KEY, model=str(latest[0].id)))
    else:
        row.model = str(latest[0].id)
    session.flush()


def current_version(session: Session) -> ProfileVersion:
    """La versión vigente: la última importada, salvo que el perfil se borrara después."""
    latest = _latest(session)
    erased = erased_after(session)
    if not latest or (erased is not None and latest[0].id <= erased):
        raise ProfileNotFoundError(NO_PROFILE)
    return latest[0]


def import_profile(
    session: Session,
    path: Path,
    origin: VersionOrigin | None = None,
    *,
    run_id: int | None = None,
    pending: "profile_actions.Pending | None" = None,
) -> ImportResult:
    """Valida el fichero y crea una versión nueva, salvo que sea igual a la actual.

    `origin` dice de dónde viene (lo enseña el historial) y, con `run_id` (la ejecución del agente
    en el portal), a qué acción del historial va (fase 52.5); `pending`, si quien llama ya lo
    decidió con `profile_actions.begin` (para saber si guardar copia antes). Una versión nueva
    encola `rescore_all`: el worker recalcula los matches de las ofertas abiertas.
    """
    from app.services import profile_actions  # importa este módulo

    profile = load_from_yaml(path)
    digest = content_hash(profile)
    try:
        latest: ProfileVersion | None = current_version(session)
    except ProfileNotFoundError:
        latest = None  # sin perfil o borrado: aunque sea igual que uno anterior, versión nueva
    if latest is not None and latest.content_hash == digest:
        return ImportResult(profile_version_id=latest.id, created=False, content_hash=digest)
    pending = pending or profile_actions.begin(session, origin, run_id)
    version = ProfileVersion(
        data=profile.model_dump(mode="json"),
        content_hash=digest,
        origin=origin,
        created_at=utcnow(),
    )
    session.add(version)
    session.flush()
    profile_actions.attach(session, version, pending)
    tasks.enqueue(session, "rescore_all")
    return ImportResult(profile_version_id=version.id, created=True, content_hash=digest)


def _stored(version: ProfileVersion) -> StoredProfile:
    return StoredProfile(
        profile_version_id=version.id,
        created_at=version.created_at,
        profile=CandidateProfile.model_validate(version.data),
    )


def current(session: Session) -> StoredProfile:
    """La versión vigente (la última importada, si no se borró el perfil después)."""
    return _stored(current_version(session))


def get_version(session: Session, version_id: int) -> StoredProfile:
    version = session.get(ProfileVersion, version_id)
    if version is None:
        raise ProfileNotFoundError(f"No existe la versión de perfil {version_id}.")
    return _stored(version)


def public_view(
    profile: CandidateProfile, sections: list[ProfileSection] | None = None
) -> dict[str, Any]:
    """El perfil sin teléfono, email ni `private` (lo que devuelve la MCP), por secciones."""
    data = profile.model_dump(mode="json")
    wanted = [s for s in PUBLIC_SECTIONS if sections is None or s in sections]
    view: dict[str, Any] = {"schema_version": data["schema_version"]}
    for section in wanted:
        view[section] = data[section]
    if "personal" in view:
        # `links` vacía no se vuelca: solo los campos que hay.
        view["personal"] = {
            k: data["personal"][k] for k in PUBLIC_PERSONAL_FIELDS if k in data["personal"]
        }
    return view


def get_public_profile(
    session: Session, sections: list[ProfileSection] | None = None
) -> PublicProfile:
    stored = current(session)
    return PublicProfile(
        profile_version_id=stored.profile_version_id,
        created_at=stored.created_at,
        profile=public_view(stored.profile, sections),
    )


def _diffable_yaml(data: dict[str, Any]) -> list[str]:
    # `private` no se enseña ni en local: el agente que lee el diff no necesita esos datos.
    shown = {**data, "private": HIDDEN} if data.get("private") else data
    text = yaml.safe_dump(shown, allow_unicode=True, sort_keys=False, width=100)
    return text.splitlines(keepends=True)


def diff_last_two(session: Session) -> ProfileDiff:
    """Diff unificado entre las dos últimas versiones. `private` sale como `<oculto>`."""
    current_version(session)  # sin perfil, o borrado: no hay nada que comparar
    versions = _latest(session, limit=2)
    new = versions[0]
    if len(versions) == 1:
        return ProfileDiff(from_version=None, to_version=new.id, diff="")
    old = versions[1]
    return ProfileDiff(from_version=old.id, to_version=new.id, diff=diff_versions(old, new))


def diff_versions(old: ProfileVersion, new: ProfileVersion) -> str:
    """Diff unificado del YAML de dos versiones. `private` sale como `<oculto>`."""
    old_lines, new_lines = _diffable_yaml(old.data), _diffable_yaml(new.data)
    if old.data.get("private") != new.data.get("private"):
        new_lines = [*new_lines, "# private: ha cambiado\n"]
    diff = difflib.unified_diff(
        old_lines, new_lines, fromfile=f"versión {old.id}", tofile=f"versión {new.id}"
    )
    return "".join(diff)


class MinimalProfile(BaseModel):
    """Lo justo para empezar sin agente («Empezar a mano» en «Mi perfil»).

    Lo que dice de ti lo escribes tú; las preferencias de búsqueda (modalidad, foto) arrancan con
    valores amplios que cambias después en el editor. Nada se inventa: sin resumen, el resumen es tu
    titular.
    """

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=120)
    headline: str = Field(min_length=1, max_length=200)
    role: str = Field(min_length=1, max_length=120, description="El puesto que buscas.")
    seniority: list[Seniority] = Field(
        default_factory=list, description="Los niveles que aceptas; vacía, no filtra por nivel."
    )
    sector: Sector | None = Field(default=None, description="El sector en el que buscas.")
    sector_other: str | None = Field(
        default=None, min_length=1, max_length=80, description="Con `sector: other`, cuál."
    )
    search_country: str | None = Field(
        default=None,
        pattern=r"^(other|[A-Z]{2})$",
        description="País donde busca (ISO de 2 letras, p. ej. MX) u `other`; sin él, España.",
    )
    search_country_other: str | None = Field(
        default=None, min_length=1, max_length=80, description="Con `search_country: other`, cuál."
    )
    search_region: str | None = Field(
        default=None, min_length=1, max_length=100, description="Ciudad o región donde busca."
    )
    remote_international: bool = Field(
        default=False, description="También ofertas en remoto de cualquier país."
    )
    summary: str | None = Field(default=None, max_length=2000)
    language: Literal["es", "en"] = Field(
        default="es", description="El idioma del resumen y el de trabajo."
    )

    def _search_data(self) -> dict[str, Any]:
        return search_fields(
            self.search_country,
            self.search_country_other,
            self.search_region,
            self.remote_international,
        )

    def to_data(self) -> dict[str, Any]:
        remote_modes: list[RemoteMode] = ["onsite", "hybrid", "remote"]
        return {
            "schema_version": 1,
            "personal": {"name": self.name},
            "headline": self.headline,
            "summary": {self.language: self.summary or self.headline},
            "preferences": {
                **({"sector": self.sector} if self.sector else {}),
                **(
                    {"sector_other": self.sector_other}
                    if self.sector == "other" and self.sector_other
                    else {}
                ),
                **self._search_data(),
                "roles": [self.role],
                "seniority_target": list(dict.fromkeys(self.seniority)),
                "remote_modes": remote_modes,
                "languages_for_work": [self.language],
                "cv": {"photo_policy": {"default": False}},
            },
        }


def search_fields(
    country: str | None, other: str | None, region: str | None, remote: bool
) -> dict[str, Any]:
    """Los campos del país de búsqueda (fase 56.3) que van al perfil: solo los que tienen valor."""
    return {
        **({"search_country": country} if country else {}),
        **({"search_country_other": other} if country == "other" and other else {}),
        **({"search_region": region} if region else {}),
        **({"remote_international": True} if remote else {}),
    }


MINIMAL_HEADER = (
    "# El perfil: la fuente de verdad de los CVs, las cartas y las respuestas. Creado desde «Mi "
    "perfil»\n"
    "# («Empezar a mano»); se completa allí o con el agente (skill `update-profile`).\n"
)


class ExampleNotRequestedError(ValueError):
    """`init_profile` sin perfil mínimo ni `example`: la candidata ficticia no se copia sin más."""


def init_profile(
    dest: Path | None = None, minimal: MinimalProfile | None = None, *, example: bool = False
) -> Path:
    """Crea `data/profile.yaml`: con `minimal`, tu perfil mínimo (validado); con `example`, una
    copia del perfil de ejemplo (candidata ficticia, para ver el formato). Nunca sobrescribe uno
    existente (`FileExistsError`).

    Sin ninguno de los dos, no hace nada (`ExampleNotRequestedError`): antes copiaba el ejemplo, y
    la candidata ficticia acababa en «Mi perfil» mezclada con los datos de la persona."""
    dest = dest or default_path()
    if minimal is None and not example:
        raise ExampleNotRequestedError(
            "El perfil se crea en «Mi perfil» (desde un CV o a mano) o con el skill "
            "`update-profile`. Para copiar el perfil de ejemplo (candidata ficticia), `--example`."
        )
    if dest.exists():
        raise FileExistsError(f"Ya existe {dest}: no se sobrescribe.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if minimal is None:
        shutil.copyfile(EXAMPLE_PATH, dest)
        return dest
    data = minimal.to_data()
    CandidateProfile.model_validate(data)  # los valores amplios de `to_data` siempre validan
    text = MINIMAL_HEADER + yaml.safe_dump(data, allow_unicode=True, sort_keys=False)
    # `x`: si otro lo crea a la vez, `FileExistsError` en vez de pisarlo.
    with dest.open("x", encoding="utf-8", newline="\n") as handle:
        handle.write(text)
    return dest


def resolve_evidence(profile: CandidateProfile, ref: str) -> str:
    """Texto de una evidencia (`exp-acme/a2`, `prj-x`…), con su métrica y la marca NDA si la hay.

    Recibe el perfil de una versión concreta: un CV se verifica contra la versión con la que se
    redactó, no contra la actual.
    """
    refs = profile.evidence_refs()
    if ref not in refs:
        raise EvidenceNotFoundError(f"La evidencia «{ref}» no existe en el perfil.")
    return refs[ref]
