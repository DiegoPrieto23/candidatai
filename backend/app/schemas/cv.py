"""Esquemas del CV: contenido (`CvContent`), opciones de render, verificación y plantillas.

Ver `docs/AGENT_INTERFACE.md` y `docs/CV_TEMPLATES.md`. El contenido lo escribe el agente y no sabe
nada del estilo; la presentación la deciden la plantilla (`TemplateMeta`) y las `CvRenderOptions`.
"""

import re
from typing import Annotated, Literal, Self, get_args

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from app.schemas.profile import Id, ProjectLinks

CvLanguage = Literal["es", "en"]
SectionName = Literal[
    "summary",
    "experience",
    "projects",
    "education",
    "certifications",
    "extra_sections",
    "skills",
    "languages",
]
SECTIONS: tuple[str, ...] = get_args(SectionName)
PhotoMode = Literal["auto", "include", "exclude"]
PageSize = Literal["A4", "Letter"]
PhotoShape = Literal["circle", "square", "rounded"]
Engine = Literal["docx", "html"]

_HEX_COLOR = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _hex_color(value: str) -> str:
    if not _HEX_COLOR.match(value):
        raise ValueError("Color no válido: formato #RRGGBB (p. ej. #1F4E79).")
    return value.upper()


HexColor = Annotated[str, AfterValidator(_hex_color)]
Text = Annotated[str, Field(min_length=1)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


def fold_key(text: str) -> str:
    """Clave para comparar textos sin mayúsculas ni espacios de más."""
    return " ".join(text.casefold().split())


# --- Contenido (lo redacta el agente) -------------------------------------------------------


class CvBullet(_Strict):
    text: str = Field(min_length=1, max_length=400)
    evidence: list[Text] = Field(
        min_length=1, description="Ids de logros o elementos del perfil (`exp-acme/a2`)."
    )


class CvExperience(_Strict):
    experience_id: Id
    # El puesto que el usuario ha escrito a mano para este CV; sin él, el del perfil.
    role: str | None = Field(
        default=None,
        min_length=1,
        max_length=120,
        exclude_if=lambda v: v is None,
        description="Puesto escrito a mano por el usuario para este CV. No lo pongas tú: sin él "
        "sale el del perfil, y al corregir se conserva solo.",
    )
    bullets: list[CvBullet] = Field(min_length=1, max_length=12)


class CvProject(_Strict):
    project_id: Id
    bullets: list[CvBullet] = Field(min_length=1, max_length=6)


class CvSkillGroup(_Strict):
    group: str = Field(min_length=1, max_length=60)
    items: list[Text] = Field(min_length=1, max_length=20)


class CvExtraSection(_Strict):
    """Items de una sección extra del perfil; salen tal cual, sin reescribir."""

    section_id: Id
    item_ids: list[Id] = Field(min_length=1)


class CvLanguageItem(_Strict):
    language: Text
    level: Text


CoverageStatus = Literal["covered", "gap", "declined"]
CoverageWhere = Literal[
    "summary", "experience", "projects", "skills", "education", "certifications", "languages"
]
MAX_COVERAGE = 40


class CvCoverageItem(_Strict):
    """Un requisito de la oferta y cómo lo responde el CV (fase 49): la matriz de cobertura.

    `covered`: el CV lo cubre con pruebas del perfil (`evidence`) en las secciones de `where`.
    `gap`: el perfil no tiene prueba. `declined`: el candidato ha dicho que no la tiene.
    """

    requirement: str = Field(
        min_length=1,
        max_length=200,
        description="Texto literal de un requisito de la extracción (o una skill que pide).",
    )
    kind: Literal["basic", "preferred"]
    status: CoverageStatus
    evidence: list[Text] = Field(
        default=[],
        description="Ids del perfil que lo prueban, el nombre de una skill del perfil o un idioma "
        "del perfil («Inglés», o «Inglés (C1)» como lo da `get_requirements_coverage`).",
    )
    where: list[CoverageWhere] = []

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        if self.status == "covered":
            if not self.evidence or not self.where:
                raise ValueError(
                    "Un requisito `covered` necesita `evidence` (ids del perfil) y `where` "
                    "(dónde sale en el CV)."
                )
        elif self.evidence or self.where:
            raise ValueError(
                f"Un requisito `{self.status}` no sale en el CV: deja `evidence` y `where` vacíos."
            )
        return self


class CvContent(_Strict):
    """Contenido de un CV, independiente de la plantilla (`docs/AGENT_INTERFACE.md`)."""

    language: CvLanguage
    subtitle: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1, max_length=1200)
    experience: list[CvExperience] = Field(min_length=1)
    projects: list[CvProject] = []
    skills: list[CvSkillGroup] = []
    education_ids: list[Id] = []
    certification_ids: list[Id] = []
    extra_sections: list[CvExtraSection] = []
    languages: list[CvLanguageItem] = []
    include_regional_language: bool = False
    keywords_targeted: list[Text] = []
    # Fase 49: la matriz requisito → prueba o hueco. Vacía en los CVs anteriores.
    coverage: list[CvCoverageItem] = Field(default=[], max_length=MAX_COVERAGE)

    @model_validator(mode="after")
    def _no_repeated_ids(self) -> Self:
        requirements = [fold_key(c.requirement) for c in self.coverage]
        repeated_req = sorted({r for r in requirements if requirements.count(r) > 1})
        if repeated_req:
            raise ValueError(f"`coverage` repite requisitos: {', '.join(repeated_req)}.")
        for what, ids in (
            ("experience", [e.experience_id for e in self.experience]),
            ("projects", [p.project_id for p in self.projects]),
            ("education_ids", self.education_ids),
            ("certification_ids", self.certification_ids),
            ("extra_sections", [s.section_id for s in self.extra_sections]),
            *(
                (f"extra_sections[{i}].item_ids", s.item_ids)
                for i, s in enumerate(self.extra_sections)
            ),
        ):
            repeated = sorted({i for i in ids if ids.count(i) > 1})
            if repeated:
                raise ValueError(f"`{what}` repite ids: {', '.join(repeated)}.")
        return self


# --- Opciones de render ---------------------------------------------------------------------


class CvRenderOptions(_Strict):
    """Presentación de un CV. `null`/`auto`: lo decide la app (`docs/CV_TEMPLATES.md` §Opciones)."""

    template_id: Id | None = None
    photo: PhotoMode = "auto"
    accent_color: HexColor | None = None
    max_pages: int | None = Field(default=None, ge=1, le=3)
    hidden_sections: list[SectionName] = []
    page_size: PageSize | None = None
    project_links: ProjectLinks | None = Field(
        default=None,
        description="`url`: la dirección escrita; `name`: el nombre del proyecto es el enlace.",
    )


# --- Verificación (la escribe el verificador) -----------------------------------------------


class VerificationIssue(_Strict):
    severity: Literal["blocker", "warning"]
    location: str = Field(min_length=1, max_length=200)
    problem: str = Field(min_length=1, max_length=1000)
    suggestion: str = Field(default="", max_length=1000)
    # `coverage`: la matriz de requisitos (el «cubre X de Y» de la ficha), que no cambia el
    # documento; `content`, todo lo demás. Las verificaciones anteriores no lo traen: se deduce de
    # `location`.
    area: Literal["content", "coverage"] = Field(
        default="content",
        description="`coverage` si el problema es de la matriz `coverage` y no del texto.",
    )

    @model_validator(mode="after")
    def _coverage_area(self) -> Self:
        if self.location.strip().casefold().startswith("coverage"):
            self.area = "coverage"
        return self


class CvVerification(_Strict):
    passed: bool
    issues: list[VerificationIssue] = Field(default=[], max_length=50)

    @model_validator(mode="after")
    def _blockers_fail(self) -> Self:
        if self.passed and any(i.severity == "blocker" for i in self.issues):
            raise ValueError("`passed` no puede ser true si hay algún problema `blocker`.")
        return self


# Lo que delata un texto escrito para el agente y no para quien lee la ficha: una sección de las
# políticas («§1.2») o un nombre técnico entre comillas invertidas (`where`, `covered`, un id).
_INTERNAL_MARKS = ("§", "`")


def require_plain_issues(verification: CvVerification) -> CvVerification:
    """`problem` y `suggestion` los lee el usuario en la ficha: en palabras suyas, sin referencias
    internas. Se comprueba al guardar, no al leer, para que las verificaciones antiguas se sigan
    viendo."""
    bad = [
        f"issues[{n}].{field}"
        for n, issue in enumerate(verification.issues)
        for field in ("problem", "suggestion")
        if any(mark in getattr(issue, field) for mark in _INTERNAL_MARKS)
    ]
    if bad:
        raise ValueError(
            "Estos textos los lee el usuario en la ficha y llevan referencias internas (una "
            "sección de las políticas con «§» o un nombre técnico entre comillas invertidas): "
            + ", ".join(bad)
            + ". Explica qué pasa y qué cambiar en palabras («el resumen dice “experiencia con "
            "Kafka” y en el perfil es un conocimiento básico», «marcarlo como cubierto en el "
            "resumen»), "
            "sin «§», campos, ids ni nombres de herramientas."
        )
    return verification


# --- Plantillas (`template.yaml`) -----------------------------------------------------------


class TemplateLayout(_Strict):
    columns: int = Field(default=1, ge=1, le=3)
    uses_tables: bool = False
    # Plantillas docx importadas: párrafos (índices de `inspect`) de la cabecera del CV, para
    # crear la carta a juego (fase 08c).
    header_paragraphs: list[int] = []


class TemplatePhoto(_Strict):
    supported: bool = False
    shape: PhotoShape = "circle"
    size_mm: float = Field(default=30, ge=10, le=60)


class TemplatePage(_Strict):
    size: PageSize = "A4"
    max_pages: int = Field(default=1, ge=1, le=3)


class TemplateCapacity(_Strict):
    summary_chars: int = Field(default=450, ge=0)
    experience_bullets: int = Field(default=9, ge=0)
    skill_groups: int = Field(default=4, ge=0)


class AccentColorOption(_Strict):
    default: HexColor
    choices: list[HexColor] = Field(min_length=1)
    # Admite cualquier #RRGGBB además de `choices` (p. ej. `carta-simple`, que toma el del CV).
    free: bool = False

    @model_validator(mode="after")
    def _default_in_choices(self) -> Self:
        if self.default not in self.choices:
            raise ValueError("`default` debe estar entre `choices`.")
        return self


# Fuentes de la lista del editor de ajustes (fase 57.9b): las habituales en Windows, con
# equivalentes métricos en LibreOffice (Carlito, Caladea, Liberation). Una plantilla también puede
# usar las que declara en `fonts`.
FONT_CHOICES = ("Calibri", "Arial", "Cambria", "Georgia", "Garamond", "Times New Roman")
_FONT_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 \-]{0,39}$")


def _font_name(value: str) -> str:
    if not _FONT_NAME.match(value):
        raise ValueError("Nombre de fuente no válido: letras, dígitos, espacios o `-`.")
    return value


class TemplateStyle(_Strict):
    """Ajustes de diseño de una plantilla propia (fase 57.9b), aplicados al renderizar: no se toca
    el código de la plantilla. `font_scale` y `margins_mm` solo se aplican en el motor docx."""

    font: Annotated[str, AfterValidator(_font_name)] | None = None
    font_scale: float | None = Field(default=None, ge=0.85, le=1.2)
    margins_mm: float | None = Field(default=None, ge=8, le=30)
    hidden_sections: list[SectionName] = []  # ocultas por defecto, si la oferta no pide otra cosa
    photo_off: bool = False  # la plantilla tiene hueco de foto, pero se quitó en el editor
    # Forma elegida en el editor. En HTML, la hoja de la plantilla suele fijar la forma de la foto
    # (`border-radius`): con esto se añade una regla que la cambia.
    photo_shape: PhotoShape | None = None


class TemplateOptions(_Strict):
    accent_color: AccentColorOption | None = None


_LETTER_FILE = re.compile(r"^letter\.(docx|html)$")


def _letter_file(value: str) -> str:
    if not _LETTER_FILE.match(value):
        raise ValueError("El diseño de carta es `letter.docx` (motor docx) o `letter.html` (html).")
    return value


class TemplateLetter(_Strict):
    """Diseño de carta de presentación a juego con el CV (fase 08c), en la misma carpeta."""

    file: Annotated[str, AfterValidator(_letter_file)]


class TemplateMeta(_Strict):
    """`template.yaml` de una plantilla (`docs/CV_TEMPLATES.md` §Estructura)."""

    id: Id
    name: Text
    engine: Engine
    # `letter`: solo diseño de carta (p. ej. `carta-simple`); no se ofrece como plantilla de CV.
    kind: Literal["cv", "letter"] = "cv"
    origin: Literal["builtin", "user"]
    source_file: str | None = None
    description: str = ""
    tags: list[str] = []
    layout: TemplateLayout = TemplateLayout()
    ats_friendly: bool
    photo: TemplatePhoto = TemplatePhoto()
    page: TemplatePage = TemplatePage()
    capacity: TemplateCapacity = TemplateCapacity()
    sections: list[SectionName] = []  # al menos una en las de CV
    options: TemplateOptions = TemplateOptions()
    style: TemplateStyle = TemplateStyle()
    fonts: list[str] = []
    languages: list[CvLanguage] = ["es", "en"]
    letter: TemplateLetter | None = None  # sin él, la carta sale con `carta-simple` (08c)

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        if self.letter and not self.letter.file.endswith(f".{self.engine}"):
            raise ValueError(f"Una plantilla {self.engine} lleva `letter.{self.engine}`.")
        if self.kind == "cv" and not self.sections:
            raise ValueError("Una plantilla de CV necesita al menos una sección en `sections`.")
        if self.style.font and self.style.font not in (*FONT_CHOICES, *self.fonts):
            raise ValueError(
                f"La fuente «{self.style.font}» no está en la lista ni la declara la plantilla."
            )
        if self.kind == "letter" and self.letter is None:
            raise ValueError("Una plantilla solo de carta (`kind: letter`) necesita `letter`.")
        return self
