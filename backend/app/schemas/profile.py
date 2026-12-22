"""`CandidateProfile`: estructura de `data/profile.yaml` (referencia: `demo/profile.example.yaml`).

Validación estricta: una clave mal escrita es un error, no un campo que se pierde en silencio. Las
comprobaciones entre secciones (ids únicos, skills declaradas, evidencias que existen) se hacen al
final y se lanzan juntas como `ProfileConsistencyError`, cada una con la ruta de su campo.
"""

import re
from collections.abc import Iterator
from pathlib import PureWindowsPath
from typing import Annotated, Any, Literal, Self
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Discriminator,
    Field,
    Tag,
    model_validator,
)

from app.schemas.file_name_pattern import MAX_PATTERN, unknown_variables

PROFILE_SCHEMA_VERSION = 1

SkillLevel = Literal["F", "C+", "C", "B"]
Seniority = Literal["intern", "junior", "mid", "senior", "lead"]
RemoteMode = Literal["onsite", "hybrid", "remote"]
# Fase 27.5: preferencias de contrato, jornada y tipo de empresa (los valores de la extracción,
# sin `unknown`, que nunca descarta).
ContractType = Literal["permanent", "fixed_term", "freelance"]
EmploymentType = Literal["full_time", "part_time", "internship"]
EmployerKind = Literal["consultancy", "agency"]
# Fase 55.3: el sector en el que se busca trabajo. Decide qué filtros, ejemplos y ayudas enseña la
# UI; sin sector (o con `other`), todo como antes.
Sector = Literal[
    "technology",
    "health",
    "engineering",
    "education",
    "business",
    "sales",
    "creative",
    "industry",
    "hospitality",
    "other",
]
SECTORS: tuple[Sector, ...] = (
    "technology",
    "health",
    "engineering",
    "education",
    "business",
    "sales",
    "creative",
    "industry",
    "hospitality",
    "other",
)
SALARY_FLOOR_KEY = "salary_floor_eur"  # en `private`: bruto anual (el nombre es de antes de 56.3)
# Fase 56.3: su moneda (ISO 4217); sin ella, euros, como antes.
SALARY_FLOOR_CURRENCY_KEY = "salary_floor_currency"
DEFAULT_SALARY_CURRENCY = "EUR"
_CURRENCY = re.compile(r"^[A-Z]{3}$")

_YEAR_MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_ID = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
_LANG = re.compile(r"^[a-z]{2}$")
_COUNTRY = re.compile(r"^[A-Z]{2}$")
PRESENT = "present"


def _year_month(value: Any) -> Any:
    # YAML convierte `2024-03-01` en una fecha: se rechaza con el mismo mensaje que un texto mal
    # formado, en vez de un «Debe ser texto» que despista.
    if not isinstance(value, str) or not _YEAR_MONTH.match(value):
        raise ValueError("Debe ser una fecha con formato AAAA-MM (p. ej. 2024-03).")
    return value


def _year_month_or_present(value: Any) -> Any:
    return value if value == PRESENT else _year_month(value)


def _id(value: str) -> str:
    if not _ID.match(value):
        raise ValueError(
            "Id no válido: minúsculas, dígitos, `-` o `_` (p. ej. `exp-acme`, `a1`), sin `/`."
        )
    return value


def _pattern(regex: re.Pattern[str], what: str) -> AfterValidator:
    def check(value: str) -> str:
        if not regex.match(value):
            raise ValueError(f"Formato no válido: {what}.")
        return value

    return AfterValidator(check)


def _public_url(value: str) -> str:
    # Se guarda tal cual (sin normalizar, como `HttpUrl`): el YAML no cambia al validarlo.
    parts = urlsplit(value)
    if (
        any(char.isspace() for char in value)
        or parts.scheme not in ("http", "https")
        or not parts.hostname
        or "." not in parts.hostname
        or parts.username is not None  # un enlace con usuario o contraseña no va en el perfil
    ):
        raise ValueError(
            "Debe ser una URL pública con http:// o https:// (p. ej. https://www.ejemplo.com)."
        )
    return value


YearMonth = Annotated[str, BeforeValidator(_year_month)]
YearMonthOrPresent = Annotated[str, BeforeValidator(_year_month_or_present)]
Id = Annotated[str, Field(min_length=1), AfterValidator(_id)]
Text = Annotated[str, Field(min_length=1)]
LanguageCode = Annotated[
    str, _pattern(_LANG, "código de idioma de 2 letras en minúsculas (p. ej. es, en)")
]
CountryCode = Annotated[
    str, _pattern(_COUNTRY, "código de país ISO 3166-1 de 2 letras en mayúsculas (p. ej. ES, GB)")
]


# Procedencia (fase 25.2, skill `expand`): la página pública de la que salió el dato. Vacía no se
# vuelca, así el hash de los perfiles que no la usan no cambia (no crea versión ni recalcula).
Source = Annotated[str | None, AfterValidator(lambda v: v if v is None else _public_url(v))]


def _source_field() -> Any:
    return Field(default=None, exclude_if=lambda value: value is None)


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


LinkKind = Literal[
    "portfolio",
    "website",
    "behance",
    "dribbble",
    "scholar",
    "orcid",
    "kaggle",
    "professional_body",
    "other",
]
LINK_KINDS: tuple[LinkKind, ...] = (
    "portfolio",
    "website",
    "behance",
    "dribbble",
    "scholar",
    "orcid",
    "kaggle",
    "professional_body",
    "other",
)


class ProfileLink(_Strict):
    """Un enlace público más allá de LinkedIn y GitHub (fase 55.4): portfolio, web, Behance, la
    ficha del colegio profesional… `label` dice qué es con `other`. Sale en el contacto de los CVs
    salvo con `hide_in_cv` (así lo que no se escribe es lo de por defecto)."""

    kind: LinkKind
    url: Annotated[str, AfterValidator(_public_url)]
    label: Annotated[str, Field(min_length=1, max_length=40)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    hide_in_cv: bool = Field(default=False, exclude_if=lambda value: not value)


class Personal(_Strict):
    name: Text
    email: str | None = None  # nunca sale por `get_profile`
    phone: str | None = None  # nunca sale por `get_profile`; solo en el CV entregado
    linkedin: str | None = None
    github: str | None = None
    # Fase 55.4. Vacía no se vuelca: el hash de los perfiles que no la usan no cambia.
    links: list[ProfileLink] = Field(
        default_factory=list, max_length=8, exclude_if=lambda value: not value
    )
    city: str | None = None
    profile_location: str | None = None
    availability: str | None = None
    mobility: str | None = None


class Summary(_Strict):
    es: str | None = None
    en: str | None = None

    @model_validator(mode="after")
    def _at_least_one(self) -> Self:
        if not (self.es or self.en):
            raise ValueError("Hace falta el resumen en al menos un idioma (`es` o `en`).")
        return self


class Achievement(_Strict):
    id: Id
    text: Text
    metrics: str | None = None
    skills: list[str] = []
    nda: bool = False
    source: Source = _source_field()


class Experience(_Strict):
    id: Id
    company: Text
    city: str | None = None
    role: Text
    start: YearMonth
    end: YearMonthOrPresent
    context: str | None = None
    achievements: list[Achievement] = []

    @model_validator(mode="after")
    def _end_not_before_start(self) -> Self:
        if self.end != PRESENT and self.end < self.start:
            raise ValueError("`end` no puede ser anterior a `start`.")
        return self


class Project(_Strict):
    id: Id
    name: Text
    date: YearMonth | None = None
    text: Text
    # Enlace público (repo, demo): sale en el CV como enlace, no en `text`.
    url: Annotated[str, Field(pattern=r"^\S+$")] | None = None
    skills: list[str] = []
    nda: bool = False
    source: Source = _source_field()


class LocalizedTitle(_Strict):
    es: str | None = None
    en: str | None = None

    @model_validator(mode="after")
    def _at_least_one(self) -> Self:
        if not ((self.es or "").strip() or (self.en or "").strip()):
            raise ValueError("Hace falta el título en al menos un idioma (`es` o `en`).")
        return self


# Fase 49.5: lo que sale tal cual del perfil en el CV (el título de una formación, el nombre de
# una certificación) va en un idioma (`str`, el de siempre) o por idioma (`{es, en}`): el CV usa
# el de su idioma y nunca se traduce al renderizar.
# Tags de las dos formas: con ellas, un error dice solo el campo (`education[0].title`) y una vez,
# no una por cada forma. `services.profile.field_path` las quita de la ruta.
TEXT_TAG, LOCALIZED_TAG = "plain-text", "by-language"
LOCALIZED_TAGS = frozenset({TEXT_TAG, LOCALIZED_TAG})
LocalizedText = Annotated[
    Annotated[Text, Tag(TEXT_TAG)] | Annotated[LocalizedTitle, Tag(LOCALIZED_TAG)],
    Discriminator(lambda v: LOCALIZED_TAG if isinstance(v, dict | LocalizedTitle) else TEXT_TAG),
]


def localized(value: str | LocalizedTitle, language: str) -> tuple[str, bool]:
    """El texto en `language` y si está en ese idioma (`False`: es el del otro idioma, a falta del
    suyo). Un `str` no dice su idioma: se da por bueno."""
    if isinstance(value, str):
        return value, True
    own = (getattr(value, language, None) or "").strip()
    if own:
        return own, True
    return (value.es or "").strip() or (value.en or "").strip(), False


def localized_texts(value: str | LocalizedTitle) -> list[str]:
    """Todas sus versiones (para buscar en ellas)."""
    if isinstance(value, str):
        return [value]
    return [v.strip() for v in (value.es, value.en) if v and v.strip()]


def localized_label(value: str | LocalizedTitle) -> str:
    """Para describirlo fuera del CV: las dos versiones, «es / en», si las hay."""
    return " / ".join(dict.fromkeys(localized_texts(value)))


class Education(_Strict):
    id: Id
    title: LocalizedText
    center: Text
    start: YearMonth | None = None
    end: YearMonthOrPresent | None = None

    @model_validator(mode="after")
    def _end_not_before_start(self) -> Self:
        if self.start and self.end and self.end != PRESENT and self.end < self.start:
            raise ValueError("`end` no puede ser anterior a `start`.")
        return self


CredentialKind = Literal["certification", "registration", "license"]


class Certification(_Strict):
    """Una certificación y, desde la fase 55.4, también una colegiación o habilitación profesional
    (`registration`, con su número) o un carné o certificado de oficio (`license`). Los campos
    nuevos vacíos no se vuelcan."""

    id: Id
    name: LocalizedText
    issuer: str | None = None  # quien la expide: el colegio, la DGT, la academia…
    date: YearMonth | None = None
    source: Source = _source_field()  # enlace de verificación
    kind: CredentialKind | None = Field(default=None, exclude_if=lambda value: value is None)
    number: Annotated[str, Field(min_length=1, max_length=40)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )  # nº de colegiado, de carné…; sale en el CV
    country: CountryCode | None = Field(default=None, exclude_if=lambda value: value is None)


class ExtraItem(_Strict):
    id: Id
    text: Text
    date: YearMonth | None = None
    source: Source = _source_field()


class ExtraSection(_Strict):
    """Sección fuera del contrato común (voluntariado, premios, publicaciones…).

    Sus items se citan como evidencia con `<sección>/<item>` y salen en el CV tal cual.
    """

    id: Id
    title: LocalizedTitle
    items: list[ExtraItem] = Field(min_length=1)


class Language(_Strict):
    language: Text
    level: Text  # libre: «Nativo», «B2», «C1 (Cambridge)»…
    regional: str | None = None  # comunidad donde tiene sentido ponerlo en el CV


class Skill(_Strict):
    name: Text
    level: SkillLevel
    category: str | None = None


class Story(_Strict):
    """Historia STAR. `evidence` cita logros (`exp-x/a1`) u otros elementos del perfil por id."""

    id: Id
    title: Text
    situation: Text
    task: Text
    action: Text
    result: Text
    evidence: list[str] = Field(min_length=1)


class Locations(_Strict):
    preferred: list[str] = []
    allowed: list[str] = []  # solo si es híbrido o remoto
    excluded: list[str] = []


class PhotoPolicy(_Strict):
    default: bool
    by_country: dict[CountryCode, bool] = {}


def _data_relative_path(value: str) -> str:
    # Ruta dentro de `data/`. `PureWindowsPath` también entiende `/`, así que su `anchor` cubre
    # `/x`, `\x` (en Windows, `data / "\x"` acaba en la raíz de la unidad), `C:x`, `C:\x` y UNC.
    path = PureWindowsPath(value)
    if path.anchor or ".." in path.parts:
        raise ValueError(
            "Debe ser una ruta relativa dentro de `data/`, sin `..` ni unidad (p. ej. `photo.jpg`)."
        )
    return value


DataRelativePath = Annotated[str, Field(min_length=1), AfterValidator(_data_relative_path)]


class TemplateRuleWhen(_Strict):
    """Condiciones de una regla: encaja si la oferta cumple todas las listas informadas."""

    ats: list[Text] = []
    country: list[CountryCode] = []
    domain: list[Text] = []
    language: list[LanguageCode] = []

    @model_validator(mode="after")
    def _at_least_one(self) -> Self:
        if not (self.ats or self.country or self.domain or self.language):
            raise ValueError(
                "La regla necesita al menos una condición: `ats`, `country`, `domain` o `language`."
            )
        return self


class TemplateRule(_Strict):
    when: TemplateRuleWhen
    use: Id  # id de plantilla; su existencia se comprueba al renderizar (fase 08)


def _file_name_pattern(value: str) -> str | None:
    value = value.strip()
    if len(value) > MAX_PATTERN:
        raise ValueError(f"El patrón admite {MAX_PATTERN} caracteres como mucho.")
    unknown = unknown_variables(value)
    if unknown:
        raise ValueError(
            f"Variable desconocida: {{{unknown[0]}}}. Se admiten {{nombre}}, {{apellido}}, "
            "{documento}, {empresa}, {puesto} y {fecha} (o en inglés: {name}, {surname}, "
            "{document}, {company}, {title} y {date})."
        )
    return value or None


# Cómo salen en el CV los enlaces de los proyectos: la dirección escrita, o el nombre del proyecto
# como enlace, sin la dirección a la vista.
ProjectLinks = Literal["url", "name"]


class CvPreferences(_Strict):
    default_template: Id | None = None  # id de plantilla; ver docs/CV_TEMPLATES.md
    photo_file: DataRelativePath = "photo.jpg"
    # Máximo de páginas de tus CVs; `null` = el de cada plantilla. Una opción de render manda.
    max_pages: int | None = Field(default=None, ge=1, le=3)
    photo_policy: PhotoPolicy
    template_rules: list[TemplateRule] = []  # la primera que encaje gana
    # Indicaciones generales de redacción (énfasis, estilo). Orientan; nunca respaldan hechos.
    instructions: str | None = None
    avoid: list[Text] = []  # lo que no quieres que diga ningún CV
    # Fase 57.1: patrón del nombre al descargar el CV y la carta (`{nombre}_{apellido}_…`). Vacío,
    # el de por defecto; no se vuelca, así que no cambia el hash de los perfiles que no lo usan.
    file_name: Annotated[str, AfterValidator(_file_name_pattern)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    # `null` = la dirección escrita; tampoco se vuelca si no se usa. Una opción de render manda.
    project_links: ProjectLinks | None = Field(default=None, exclude_if=lambda value: value is None)


MAX_LETTER_WORDS = 600


class SignOff(_Strict):
    """Despedida de la carta por idioma («Un saludo,», «Kind regards,»)."""

    es: str | None = None
    en: str | None = None


class CoverLetterPreferences(_Strict):
    """Indicaciones generales para las cartas (fase 08c). Las de cada oferta mandan sobre estas."""

    max_words: int | None = Field(default=None, ge=50, le=MAX_LETTER_WORDS)
    tone: str | None = None  # «cercano», «formal»…
    sign_off: SignOff = SignOff()
    instructions: str | None = None  # lo que quieres decir siempre (respaldo `user`)
    avoid: list[Text] = []  # lo que no quieres que diga nunca
    default_format: Literal["text", "pdf"] | None = None  # cómo sueles enviarla


class Preferences(_Strict):
    roles: list[str] = Field(min_length=1)
    # Todos los niveles a los que se presentaría, por arriba y por abajo: los demás se descartan.
    # Vacía (fase 55.3), el nivel no descarta ninguna oferta.
    seniority_target: list[Seniority] = Field(default_factory=list)
    # Fase 55.3: el sector principal y, con `other`, cuál. Vacíos no se vuelcan, así que no
    # cambian el hash de los perfiles que no los usan.
    sector: Sector | None = Field(default=None, exclude_if=lambda value: value is None)
    sector_other: Annotated[str, Field(min_length=1, max_length=80)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    # Fase 56.3: el país donde buscas (sin él, España, como antes), con `other` y cuál; la ciudad o
    # región donde buscas y si quieres también ofertas en remoto de cualquier país. Vacíos no se
    # vuelcan, así que no cambian el hash de los perfiles que no los usan.
    search_country: Literal["other"] | CountryCode | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    search_country_other: Annotated[str, Field(min_length=1, max_length=80)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    search_region: Annotated[str, Field(min_length=1, max_length=100)] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    remote_international: bool = Field(default=False, exclude_if=lambda value: not value)
    max_years_required: int | None = Field(default=None, ge=0, le=40)
    remote_modes: list[RemoteMode] = Field(min_length=1)
    locations: Locations = Locations()
    languages_for_work: list[LanguageCode] = Field(min_length=1)
    cv: CvPreferences
    cover_letter: CoverLetterPreferences | None = None  # fase 08c; opcional
    # Fase 25.3: señales de oferta dudosa que quieres como filtro duro. Vacía no se vuelca, así
    # que no cambia el hash de los perfiles que no la usan.
    exclude_signals: list[Literal["employer_hidden", "fixed_term"]] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    # Fase 27.5: más filtros duros. Vacíos no se vuelcan, como `exclude_signals`.
    min_years_required: int | None = Field(
        default=None, ge=0, le=40, exclude_if=lambda value: value is None
    )
    # Se suman a `hard_filters.discard_title_keywords` de `config/policies.yaml`.
    discard_title_keywords: list[Text] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    # Los que aceptas; vacía = sin filtro. `fixed_term` en `exclude_signals` equivale a no
    # aceptarlo aquí.
    contract_types: list[ContractType] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    employment_types: list[EmploymentType] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    excluded_employer_kinds: list[EmployerKind] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    # Fase 55.5: descartar las ofertas que piden como imprescindible una colegiación o un carné
    # que no está en el perfil. `false` no se vuelca.
    require_credentials: bool = Field(default=False, exclude_if=lambda value: not value)

    @model_validator(mode="after")
    def _sector_other_only_with_other(self) -> Self:
        if self.sector_other is not None and self.sector != "other":
            raise ValueError("`sector_other` solo va con `sector: other`.")
        return self


class ConsistencyIssue(BaseModel):
    """Un problema de coherencia del perfil, con la ruta de su campo."""

    loc: tuple[str | int, ...]
    reason: str
    received: str | None = None


class ProfileConsistencyError(ValueError):
    """Errores entre secciones. Pydantic la envuelve en su `ValidationError` (en `ctx.error`)."""

    def __init__(self, issues: list[ConsistencyIssue]) -> None:
        self.issues = issues
        super().__init__("; ".join(f"{issue.loc}: {issue.reason}" for issue in issues))


class CandidateProfile(_Strict):
    """Perfil del candidato (schema_version 1): la única fuente de verdad para CVs y respuestas."""

    schema_version: Literal[1]
    personal: Personal
    headline: Text
    summary: Summary
    experience: list[Experience] = []
    projects: list[Project] = []
    education: list[Education] = []
    certifications: list[Certification] = []
    extra_sections: list[ExtraSection] = []  # voluntariado, premios… (fase 08.3)
    languages: list[Language] = []
    skills: list[Skill] = []
    basic_skills: list[str] = []  # solo si la oferta lo pide; nunca como experiencia
    stories: list[Story] = []
    preferences: Preferences
    private: dict[str, Any] = {}  # nunca sale por la MCP ni en ningún documento

    def evidence_refs(self) -> dict[str, str]:
        """Referencias citables como evidencia y su texto: `exp-x`, `exp-x/a1`, `prj-x`…"""
        refs: dict[str, str] = {}
        for exp in self.experience:
            refs[exp.id] = f"{exp.role} en {exp.company} ({exp.start} – {exp.end})"
            for ach in exp.achievements:
                text = ach.text + (f" (métrica: {ach.metrics})" if ach.metrics else "")
                refs[f"{exp.id}/{ach.id}"] = text + (" [NDA]" if ach.nda else "")
        for prj in self.projects:
            refs[prj.id] = f"{prj.name}: {prj.text}" + (" [NDA]" if prj.nda else "")
        for edu in self.education:
            refs[edu.id] = f"{localized_label(edu.title)}, {edu.center}"
        for cert in self.certifications:
            details = ", ".join(part for part in (cert.issuer, cert.date) if part)
            refs[cert.id] = localized_label(cert.name) + (f" ({details})" if details else "")
        for section in self.extra_sections:
            for item in section.items:
                refs[f"{section.id}/{item.id}"] = item.text
        return refs

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        issues = [
            *self._duplicate_ids(),
            *self._undeclared_skills(),
            *self._broken_evidence(),
            *self._search_ranges(),
        ]
        if issues:
            raise ProfileConsistencyError(issues)
        return self

    def _search_ranges(self) -> Iterator[ConsistencyIssue]:
        prefs = self.preferences
        low, high = prefs.min_years_required, prefs.max_years_required
        if low is not None and high is not None and low > high:
            yield ConsistencyIssue(
                loc=("preferences", "min_years_required"),
                reason="El mínimo de años no puede ser mayor que el máximo.",
                received=str(low),
            )
        floor = self.private.get(SALARY_FLOOR_KEY)
        # `null` vale (sin mínimo). Sin `received`: la cifra es privada y el error puede llegar al
        # agente.
        valid = isinstance(floor, int) and not isinstance(floor, bool) and floor > 0
        if floor is not None and not valid:
            yield ConsistencyIssue(
                loc=("private", SALARY_FLOOR_KEY),
                reason="El sueldo mínimo es un número entero mayor que 0.",
            )
        currency = self.private.get(SALARY_FLOOR_CURRENCY_KEY)
        if currency is not None and not (isinstance(currency, str) and _CURRENCY.match(currency)):
            yield ConsistencyIssue(
                loc=("private", SALARY_FLOOR_CURRENCY_KEY),
                reason="La moneda del sueldo mínimo es un código de 3 letras, como EUR o MXN.",
            )

    def _duplicate_ids(self) -> Iterator[ConsistencyIssue]:
        # Los ids de primer nivel son únicos en todo el perfil (las evidencias los citan sin
        # sección); los de logro, dentro de su experiencia (`exp-x/a1`).
        seen: set[str] = set()
        sections: tuple[tuple[str, list[Any]], ...] = (
            ("experience", self.experience),
            ("projects", self.projects),
            ("education", self.education),
            ("certifications", self.certifications),
            ("stories", self.stories),
            ("extra_sections", self.extra_sections),
        )
        for section, items in sections:
            for i, item in enumerate(items):
                if item.id in seen:
                    loc = (section, i, "id")
                    yield ConsistencyIssue(loc=loc, reason="Id repetido.", received=item.id)
                seen.add(item.id)
        for i, exp in enumerate(self.experience):
            seen_ach: set[str] = set()
            for j, ach in enumerate(exp.achievements):
                if ach.id in seen_ach:
                    yield ConsistencyIssue(
                        loc=("experience", i, "achievements", j, "id"),
                        reason=f"Id de logro repetido dentro de `{exp.id}`.",
                        received=ach.id,
                    )
                seen_ach.add(ach.id)
        for i, section in enumerate(self.extra_sections):
            seen_items: set[str] = set()
            # `<sección>/<item>` no puede parecerse a `exp-x/a1`: ids distintos a los de primer
            # nivel ya lo garantiza el bucle anterior (la sección cuenta en `seen`).
            for j, item in enumerate(section.items):
                if item.id in seen_items:
                    yield ConsistencyIssue(
                        loc=("extra_sections", i, "items", j, "id"),
                        reason=f"Id de item repetido dentro de `{section.id}`.",
                        received=item.id,
                    )
                seen_items.add(item.id)
        seen_skills: set[str] = set()
        for i, skill in enumerate(self.skills):
            if skill.name.casefold() in seen_skills:
                yield ConsistencyIssue(
                    loc=("skills", i, "name"), reason="Skill repetida.", received=skill.name
                )
            seen_skills.add(skill.name.casefold())
        for i, name in enumerate(self.basic_skills):
            if name.casefold() in seen_skills:
                yield ConsistencyIssue(
                    loc=("basic_skills", i),
                    reason="Ya está en `skills` o repetida: cada skill va en un solo sitio.",
                    received=name,
                )
            seen_skills.add(name.casefold())

    def _undeclared_skills(self) -> Iterator[ConsistencyIssue]:
        declared = {s.name.casefold() for s in self.skills} | {
            name.casefold() for name in self.basic_skills
        }
        reason = "Skill no declarada: añádela a `skills` (con su nivel) o a `basic_skills`."
        for i, exp in enumerate(self.experience):
            for j, ach in enumerate(exp.achievements):
                for k, name in enumerate(ach.skills):
                    if name.casefold() not in declared:
                        loc = ("experience", i, "achievements", j, "skills", k)
                        yield ConsistencyIssue(loc=loc, reason=reason, received=name)
        for i, prj in enumerate(self.projects):
            for k, name in enumerate(prj.skills):
                if name.casefold() not in declared:
                    loc = ("projects", i, "skills", k)
                    yield ConsistencyIssue(loc=loc, reason=reason, received=name)

    def _broken_evidence(self) -> Iterator[ConsistencyIssue]:
        refs = self.evidence_refs()
        for i, story in enumerate(self.stories):
            for k, ref in enumerate(story.evidence):
                if ref not in refs:
                    yield ConsistencyIssue(
                        loc=("stories", i, "evidence", k),
                        reason="La evidencia no existe: usa `exp-x/a1`, `<sección>/<item>` de "
                        "una sección extra o el id de un proyecto, formación o certificación.",
                        received=ref,
                    )
