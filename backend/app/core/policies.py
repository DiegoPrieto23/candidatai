"""Reglas genéricas de `config/`: `policies.yaml`, `injection_patterns.yaml`, `skill_aliases.yaml`,
`title_aliases.yaml`, los alias de cada sector (`sectors/<sector>.yaml`) y `countries.yaml`.

Solo se modelan las secciones que usa el código; el resto del YAML se ignora hasta que haga falta.
"""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from functools import lru_cache
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.config import REPO_ROOT

logger = logging.getLogger(__name__)

CONFIG_DIR = REPO_ROOT / "config"


class DedupPolicy(BaseModel):
    fuzzy_title_threshold: int = Field(ge=0, le=100)
    fuzzy_window_days: int = Field(gt=0)
    # Días cerrada a partir de los cuales la misma oferta (huella) que vuelve es una reapertura.
    reopen_after_days: int = Field(default=30, gt=0)


class HardFilterPolicy(BaseModel):
    years_tolerance: int = Field(ge=0)
    unknown_remote_mode_passes: bool
    discard_title_keywords: list[str] = []


class ScoringWeights(BaseModel):
    must_have_coverage: float = Field(ge=0)
    semantic_similarity: float = Field(ge=0)
    preferences_fit: float = Field(ge=0)
    nice_to_have_coverage: float = Field(ge=0)
    # Fase 55.5: titulación, colegiación, carné… obligatorios que pide la oferta.
    credentials_coverage: float = Field(default=0.0, ge=0)

    @model_validator(mode="after")
    def _some_weight(self) -> "ScoringWeights":
        if sum(self.model_dump().values()) <= 0:
            raise ValueError("Al menos un peso de `scoring.weights` debe ser mayor que 0.")
        return self


class LevelWeights(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    F: float = Field(ge=0, le=1)
    C_plus: float = Field(ge=0, le=1, alias="C+")
    C: float = Field(ge=0, le=1)
    B: float = Field(ge=0, le=1)

    def for_level(self, level: str) -> float:
        return {"F": self.F, "C+": self.C_plus, "C": self.C, "B": self.B}[level]


class SemanticPolicy(BaseModel):
    model: str = Field(min_length=1)
    similarity_floor: float = Field(ge=-1, le=1)
    similarity_ceiling: float = Field(ge=-1, le=1)

    @model_validator(mode="after")
    def _floor_below_ceiling(self) -> "SemanticPolicy":
        if self.similarity_floor >= self.similarity_ceiling:
            raise ValueError("`similarity_floor` debe ser menor que `similarity_ceiling`.")
        return self


class PreferencesPolicy(BaseModel):
    role_min_similarity: int = Field(ge=0, le=100)


class ScoringPolicy(BaseModel):
    weights: ScoringWeights
    level_weights: LevelWeights
    triage_threshold: int = Field(ge=0, le=100)
    semantic: SemanticPolicy
    preferences: PreferencesPolicy
    # Fase 55.5: con menos skills obligatorias que estas, su peso baja en proporción (con una de
    # dos, a la mitad): una oferta que pide una sola skill no se decide solo por ella.
    full_weight_skills: int = Field(default=2, ge=1)


class CvPolicy(BaseModel):
    fallback_template: str
    # Sin LibreOffice ni Word, las plantillas de Word no sacan PDF: se usa esta (HTML, Chromium).
    html_fallback_template: str = Field(default="moderna-2col", min_length=1)
    # ATS -> dominios de sus URLs (se compara el dominio de la oferta y sus subdominios).
    ats_platforms: dict[str, list[str]]
    pdf_timeout_seconds: int = Field(gt=0)


class CoverLetterPolicy(BaseModel):
    """Cartas de presentación (fase 08c). Las indicaciones del perfil y de la oferta mandan."""

    max_words: int = Field(gt=0)
    fallback_template: str = Field(min_length=1)  # diseño si la plantilla del CV no tiene carta
    html_fallback_template: str = Field(default="moderna-2col", min_length=1)  # sin LibreOffice


class ConnectorsPolicy(BaseModel):
    """Conectores de ATS y portales (fase 09)."""

    daily_at: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")  # HH:MM, hora local de `timezone`
    timezone: str = Field(min_length=1)
    timeout_seconds: float = Field(gt=0)
    max_jobs_per_source: int = Field(gt=0)
    # «Buscar ahora» (fase 45): una empresa revisada hace menos no se vuelve a revisar.
    min_hours_between_runs: float = Field(default=6, ge=0)

    @model_validator(mode="after")
    def _known_timezone(self) -> "ConnectorsPolicy":
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError(f"Zona horaria desconocida: «{self.timezone}».") from exc
        return self


class EmailAlertsPolicy(BaseModel):
    """Alertas de empleo por correo (fase 09b)."""

    poll_minutes: int = Field(gt=0)
    summary_expire_days: int = Field(gt=0)
    # Plataforma -> dominios del remitente (se compara el dominio y sus subdominios).
    platforms: dict[str, list[str]]


class AgentBrowsePolicy(BaseModel):
    """Límites de la búsqueda con el navegador del agente (fase 09b, skill `search-jobs`)."""

    max_result_pages: int = Field(gt=0)  # páginas de resultados por búsqueda
    delay_seconds: float = Field(ge=0)  # pausa entre páginas
    default_max_offers: int = Field(gt=0)  # ofertas por plataforma si no dice `max_offers`
    # Conocidas seguidas en una búsqueda a partir de las cuales el agente deja de leerla.
    stop_after_known: int = Field(default=5, gt=0)


class LinkedInPublicPolicy(BaseModel):
    """Búsqueda pública de LinkedIn sin sesión (fase 22). Límites estrictos: el mínimo de
    la pausa está en el esquema para que no se pueda bajar editando el YAML."""

    max_searches_per_run: int = Field(default=5, ge=1, le=10)
    max_pages_per_search: int = Field(default=2, ge=1, le=2)
    delay_seconds: float = Field(default=10, ge=10)
    min_hours_between_runs: float = Field(default=20, ge=20)
    block_cooldown_days: int = Field(default=3, ge=1)
    max_details_per_run: int = Field(default=10, ge=0, le=25)
    timeout_seconds: float = Field(default=20, gt=0)
    default_time_posted: str | None = Field(default="r86400", pattern=r"^r\d{1,8}$")


class FollowupsPolicy(BaseModel):
    """Seguimientos (fase 10): días sin respuesta tras enviar la candidatura. Fase 15: tope de
    seguimientos por candidatura y días para agradecer una entrevista."""

    days_without_reply: int = Field(gt=0)
    max_followups: int = Field(default=2, ge=1)
    thank_you_days: int = Field(default=3, ge=1)


class RepliesPolicy(BaseModel):
    """Respuestas de las empresas por correo (fase 15)."""

    max_days: int = Field(gt=0)  # como mucho, correos de los últimos N días
    max_body_chars: int = Field(gt=0)  # el cuerpo que se guarda, recortado
    # Remitentes de ATS: casan si la empresa aparece en el nombre del remitente o en el asunto.
    ats_sender_domains: list[str]
    # Avisos de portales («tu candidatura ha sido vista»): igual que los ATS. Vacío por defecto.
    portal_sender_domains: list[str] = Field(default_factory=list)
    # Proveedores de correo personal: con ellos solo casa la dirección exacta de un contacto.
    personal_mail_domains: list[str]


class CalendarPolicy(BaseModel):
    """Hitos y calendario `.ics` (fase 10)."""

    timezone: str = Field(min_length=1)  # la de la UI y del calendario
    default_duration_minutes: int = Field(gt=0)  # hitos sin hora de fin

    @model_validator(mode="after")
    def _known_timezone(self) -> "CalendarPolicy":
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError(f"Zona horaria desconocida: «{self.timezone}».") from exc
        return self


class ApplierPolicy(BaseModel):
    """Candidatura asistida (fase 11): rellenar con Playwright y enviar solo tras confirmación."""

    step_timeout_seconds: float = Field(gt=0)
    confirm_wait_seconds: float = Field(gt=0)
    token_ttl_seconds: int = Field(gt=0)
    answer_min_similarity: int = Field(ge=50, le=100)


class LivenessPolicy(BaseModel):
    """¿Sigue abierta? (fase 16). Nunca cierra una oferta: solo avisa y propone descartarla."""

    fresh_hours: int = Field(default=20, gt=0)  # no se repite antes (salvo «Comprobar otra vez»)
    timeout_seconds: float = Field(default=15, gt=0)
    max_bytes: int = Field(default=2_000_000, gt=0)  # lo que se lee de la página, como mucho
    # Frases de «oferta cerrada» por plataforma (`any`: todas). Se comparan sin tildes ni
    # mayúsculas con el texto visible de la página.
    closed_phrases: dict[str, list[str]] = Field(default_factory=dict)
    # Frases de los controles anti-bot que algunos portales sirven con HTTP 200: dan `unknown`.
    blocked_phrases: list[str] = Field(default_factory=list)
    # Caducidad por antigüedad: días desde la publicación (o desde que se vio). 0: desactivada.
    stale_after_days: int = Field(default=30, ge=0)


class RepostsPolicy(BaseModel):
    """Republicadas (fase 16): misma empresa y título, otra publicación en el mismo canal."""

    window_days: int = Field(default=90, gt=0)
    min_count: int = Field(default=2, ge=2)  # días distintos con publicación nueva para avisar


class DoubtfulPolicy(BaseModel):
    """Señales de oferta dudosa (fase 25.3): observaciones; no cambian el score ni los filtros."""

    salary_range_max_pct: float = Field(default=60, gt=0)
    stale_repost_min_count: int = Field(default=4, ge=2)
    stale_repost_min_span_days: int = Field(default=60, gt=0)


class LayoutPolicy(BaseModel):
    """Maquetación del PDF (fase 25.5): avisos, no bloqueos. Porcentajes del alto de la página."""

    enabled: bool = True
    orphan_bottom_pct: float = Field(default=10, gt=0, lt=50)  # «al pie»: el último 10 %
    large_gap_pct: float = Field(default=15, gt=0, lt=100)
    bottom_margin_pct: float = Field(default=8, ge=0, lt=50)  # margen normal al pie
    footer_zone_pct: float = Field(default=3, ge=0, lt=20)  # el texto no debería entrar aquí
    edge_margin_pt: float = Field(default=14, ge=0)  # ni acercarse más a un borde
    last_page_min_pct: float = Field(default=15, gt=0, lt=100)
    # `underfilled` (solo el CV): la última página, por debajo de este % de su alto útil.
    target_fill_pct: float = Field(default=90, gt=0, le=100)


class ProfileEditingPolicy(BaseModel):
    """«Mi perfil» editable (fase 25.7): copias del perfil y muestras de estilo."""

    history_keep: int = Field(default=20, ge=1, le=200)  # copias en data/profile-history/
    style_max_files: int = Field(default=10, ge=1, le=100)
    style_max_upload_mb: float = Field(default=5, gt=0, le=50)
    style_max_text_kb: int = Field(default=20, ge=1, le=200)  # todas juntas, en `get_context`


MAX_PARALLEL_RUNS = 4


class BackgroundRunsPolicy(BaseModel):
    """«En segundo plano» (fase 19): el agente sin ventana, desde el worker. Fase 25.4: hasta
    `max_parallel` a la vez (con un tope por agente) y un umbral de score para `assess-fit`."""

    timeout_minutes: float = Field(default=30, gt=0)  # después se para el proceso (`timeout`)
    max_progress_lines: int = Field(default=200, gt=0)  # las últimas que se guardan
    max_parallel: int = Field(default=1, ge=1, le=MAX_PARALLEL_RUNS)
    per_agent: dict[str, int] = Field(default_factory=dict)  # tope por agente (p. ej. local: 1)
    # Score mínimo para valorar en segundo plano; `None`: el de triaje menos 10. La UI lo cambia.
    assess_min_score: int | None = Field(default=None, ge=0, le=100)

    @field_validator("per_agent")
    @classmethod
    def _limits(cls, value: dict[str, int]) -> dict[str, int]:
        if any(not 1 <= n <= MAX_PARALLEL_RUNS for n in value.values()):
            raise ValueError(f"Cada tope por agente va de 1 a {MAX_PARALLEL_RUNS}.")
        return value


class Policies(BaseModel):
    model_config = ConfigDict(extra="ignore")

    dedup: DedupPolicy
    hard_filters: HardFilterPolicy
    scoring: ScoringPolicy
    cv: CvPolicy
    cover_letter: CoverLetterPolicy
    connectors: ConnectorsPolicy
    email_alerts: EmailAlertsPolicy
    agent_browse: AgentBrowsePolicy
    linkedin_public: LinkedInPublicPolicy = Field(default_factory=LinkedInPublicPolicy)
    followups: FollowupsPolicy
    replies: RepliesPolicy
    calendar: CalendarPolicy
    applier: ApplierPolicy
    liveness: LivenessPolicy = Field(default_factory=LivenessPolicy)
    reposts: RepostsPolicy = Field(default_factory=RepostsPolicy)
    doubtful: DoubtfulPolicy = Field(default_factory=DoubtfulPolicy)
    layout: LayoutPolicy = Field(default_factory=LayoutPolicy)
    profile_editing: ProfileEditingPolicy = Field(default_factory=ProfileEditingPolicy)
    background_runs: BackgroundRunsPolicy = Field(default_factory=BackgroundRunsPolicy)


class InjectionPatterns(BaseModel):
    phrases: list[str]
    hidden_text_min_chars: int = Field(ge=0)


def _read_yaml(path: Path) -> object:
    with path.open(encoding="utf-8") as fh:
        return yaml.safe_load(fh)


@lru_cache
def get_policies() -> Policies:
    return Policies.model_validate(_read_yaml(CONFIG_DIR / "policies.yaml"))


@lru_cache
def get_injection_patterns() -> InjectionPatterns:
    return InjectionPatterns.model_validate(_read_yaml(CONFIG_DIR / "injection_patterns.yaml"))


class DoubtfulPatterns(BaseModel):
    """Patrones de `config/doubtful_patterns.yaml` (fase 25.3). Se comparan sin tildes ni
    mayúsculas: los de empresa, como palabras del nombre; los de cribado, dentro del texto."""

    agencies: list[str] = []
    hidden_employer: list[str] = []
    ai_screening: list[str] = []


@lru_cache
def get_doubtful_patterns() -> DoubtfulPatterns:
    return DoubtfulPatterns.model_validate(_read_yaml(CONFIG_DIR / "doubtful_patterns.yaml"))


SKILL_ALIASES_PATH = CONFIG_DIR / "skill_aliases.yaml"
TITLE_ALIASES_PATH = CONFIG_DIR / "title_aliases.yaml"
SECTORS_DIR = CONFIG_DIR / "sectors"
# Fase 55.5: sin sector en el perfil se usan los de tecnología, como antes de haber sectores.
NO_SECTOR_ALIASES = ("technology",)
OTHER_SECTOR = "other"  # con «otro» se usan los de todos los sectores

AliasKind = Literal["skills", "titles"]
Stamp = tuple[str, int, int]


def _stamp(path: Path) -> Stamp:
    """Ruta, fecha de modificación y tamaño: cambian si alguien edita el fichero."""
    stat = path.stat()
    return str(path), stat.st_mtime_ns, stat.st_size


def _as_aliases(data: object, where: str, what: str) -> dict[str, list[str]]:
    data = data or {}
    if not isinstance(data, dict):
        raise ValueError(f"{where} debe ser un diccionario {what} -> sinónimos.")
    return {str(name): [str(alias) for alias in (aliases or [])] for name, aliases in data.items()}


@lru_cache(maxsize=32)
def _read_aliases(stamp: Stamp, kind: AliasKind, sector_file: bool) -> dict[str, list[str]]:
    """Un fichero de alias: el general de `kind` o la sección `kind` de uno de sector."""
    path = Path(stamp[0])
    what = "nombre" if kind == "skills" else "puesto"
    if not path.is_file():
        return {}
    if sector_file:
        data = _read_yaml(path) or {}
        if not isinstance(data, dict):
            raise ValueError(f"config/sectors/{path.name} debe tener `titles` y `skills`.")
        return _as_aliases(data.get(kind), f"config/sectors/{path.name} › {kind}", what)
    return _as_aliases(_read_yaml(path), f"config/{path.name}", what)


@lru_cache(maxsize=16)
def _merged(stamps: tuple[Stamp, ...], kind: AliasKind) -> dict[str, list[str]]:
    """Los de los sectores y los generales, en ese orden (el general, el último). Un mismo nombre
    suma sus sinónimos."""
    out: dict[str, list[str]] = {}
    for i, stamp in enumerate(stamps):
        for name, aliases in _read_aliases(stamp, kind, i < len(stamps) - 1).items():
            merged = out.setdefault(name, [])
            merged.extend(a for a in aliases if a not in merged)
    return out


# Sector cuyos alias se usan. `None`: el del perfil activo (`data/profile.yaml`); dentro de
# `alias_sector(...)`, el que se fije (el eval puntúa con perfiles de otros sectores).
_SECTOR_OVERRIDE: ContextVar[tuple[str | None] | None] = ContextVar("alias_sector", default=None)


@contextmanager
def alias_sector(sector: str | None) -> Iterator[None]:
    """Usa los alias de `sector` (o los de sin sector, con `None`) en lugar de los del perfil."""
    token = _SECTOR_OVERRIDE.set((sector,))
    try:
        yield
    finally:
        _SECTOR_OVERRIDE.reset(token)


@lru_cache(maxsize=4)
def _sector_in_profile(stamp: Stamp) -> str | None:
    try:
        data = _read_yaml(Path(stamp[0]))
    except (OSError, yaml.YAMLError):
        logger.warning("No se pudo leer el sector de %s: se usan los alias sin sector.", stamp[0])
        return None
    prefs = data.get("preferences") if isinstance(data, dict) else None
    sector = prefs.get("sector") if isinstance(prefs, dict) else None
    return sector if isinstance(sector, str) else None


def active_sector() -> str | None:
    """El sector de los alias: el fijado con `alias_sector` o el de `preferences.sector`."""
    override = _SECTOR_OVERRIDE.get()
    if override is not None:
        return override[0]
    from app.core.config import get_settings  # sin ciclo: config no importa policies

    path = get_settings().data_dir / "profile.yaml"
    return _sector_in_profile(_stamp(path)) if path.is_file() else None


def sector_alias_files(sector: str | None) -> list[Path]:
    """Los ficheros de sector que se suman a los generales: sin sector, los de tecnología; con
    «otro», todos; con uno de la lista, el suyo (si existe)."""
    if sector == OTHER_SECTOR:
        return sorted(SECTORS_DIR.glob("*.yaml"))
    names = NO_SECTOR_ALIASES if sector is None else (sector,)
    return [path for name in names if (path := SECTORS_DIR / f"{name}.yaml").is_file()]


def _aliases(general: Path, kind: AliasKind, sector: str | None) -> dict[str, list[str]]:
    # Los del sector primero: lo que se añade al general (también desde la UI) va detrás.
    # El general siempre va (vacío si falta): `_merged` lo reconoce por ser el último.
    files = [*sector_alias_files(sector), general]
    return _merged(tuple(_stamp(f) if f.is_file() else (str(f), 0, 0) for f in files), kind)


def get_skill_aliases() -> dict[str, list[str]]:
    """Nombre canónico -> sinónimos: los de `config/skill_aliases.yaml` y los del sector
    (`active_sector`). Un canónico sin sinónimos puede venir como `[]` o `null`.

    La caché depende de la fecha de modificación de los ficheros, no del proceso: un alias añadido
    desde la UI (fase 14) o a mano lo ven también el worker y la API sin reiniciarlos."""
    return _aliases(SKILL_ALIASES_PATH, "skills", active_sector())


def get_title_aliases() -> dict[str, list[str]]:
    """Puesto en inglés -> otras formas de escribirlo («ingeniero de datos» -> «data engineer»),
    generales y del sector, como `get_skill_aliases`."""
    return _aliases(TITLE_ALIASES_PATH, "titles", active_sector())


@lru_cache
def get_countries() -> dict[str, list[str]]:
    """Código ISO 3166-1 -> nombres de país, regiones y ciudades que lo identifican."""
    data = _read_yaml(CONFIG_DIR / "countries.yaml") or {}
    if not isinstance(data, dict):
        raise ValueError("config/countries.yaml debe ser un diccionario código -> nombres.")
    return {str(code): [str(name) for name in (names or [])] for code, names in data.items()}
