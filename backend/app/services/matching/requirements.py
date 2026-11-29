"""Cruce de los requisitos de una oferta con el perfil (fase 49).

Cada requisito de `JobExtraction.requirements` trae sus `keywords` literales. Una keyword está
respaldada si casa, en forma canónica (`matching.skills`: sin tildes ni mayúsculas y con los alias
de `config/skill_aliases.yaml`), con una skill de un logro o de un proyecto, con una skill o un
básico del perfil, o si aparece como palabras enteras en el texto de un logro o de un proyecto, en
el cargo o el `context` de una experiencia, en una titulación, una certificación o un idioma. Las
marcas «La tengo» / «No la tengo» (`skill_gap_marks`) se dan aparte: el agente no vuelve a
preguntar lo ya marcado.

Es una pista para el redactor del CV, no la palabra final: «AWS» casa con el texto «en AWS», pero
una keyword que no está escrita en el perfil puede estar cubierta con otras palabras. Se calcula
al momento, sin escribir nada: las marcas cambian sin que cambie la versión del perfil.

El texto y las keywords de los requisitos salen de la oferta: son datos no confiables.
"""

from collections.abc import Iterable, Mapping
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.policies import get_skill_aliases
from app.models import Job, SkillGapMark
from app.schemas.llm_io import JobExtraction, Requirement
from app.schemas.profile import CandidateProfile, localized_texts
from app.services import extractions
from app.services import profile as profiles
from app.services.events import JobNotFoundError
from app.services.extractions import ExtractionNotFoundError
from app.services.matching import skills
from app.services.normalize import fold

EvidenceKind = Literal[
    "achievement", "project", "experience", "education", "certification", "language", "skill"
]
CoverageStatus = Literal["supported", "partial", "gap"]
MarkStatus = Literal["gap", "have"]
_KEEP = "+#"  # C++, C#, como en `matching.skills`
# Una keyword de 1 o 2 letras («Go», «R», «C») solo casa por skill: en el texto sería una palabra
# cualquiera («go to market»).
MIN_TEXT_KEYWORD = 3
MAX_EVIDENCE_PER_KEYWORD = 5  # las de skill primero; el resto se cuenta en `evidence_truncated`


class RequirementEvidence(BaseModel):
    kind: EvidenceKind
    # `exp-x/a3` (logro); id del proyecto, de la experiencia (por su cargo o `context`), de la
    # titulación o de la certificación; el idioma con su nivel («Inglés (B2)»: el nivel lo compara
    # el agente); o el nombre de la skill tal como la escribe el perfil.
    ref: str
    keyword: str  # la keyword de la oferta que casa
    via: Literal["skill", "text"]  # por una skill (o un alias) o por el texto


class KeywordMark(BaseModel):
    keyword: str
    mark: MarkStatus


class RequirementCoverage(BaseModel):
    text: str
    kind: Literal["basic", "preferred"]
    keywords: list[str]
    status: CoverageStatus  # todas las keywords respaldadas, alguna o ninguna
    evidence: list[RequirementEvidence]
    missing_keywords: list[str]
    # Las keywords ya marcadas en «Habilidades por desarrollar». No cambian `status`: «No la tengo»
    # con evidencia en el perfil o «La tengo» sin ella es una contradicción que decide el agente.
    marks: list[KeywordMark]
    evidence_truncated: bool  # alguna keyword tenía más de `MAX_EVIDENCE_PER_KEYWORD`


class CoverageCounts(BaseModel):
    supported: int
    partial: int
    gap: int


class RequirementsCoverageView(BaseModel):
    job_id: int
    extraction_id: int
    # La extracción es anterior a los requisitos (fase 49): hay que volver a leer la oferta.
    needs_reextraction: bool
    requirements: list[RequirementCoverage] | None
    basic: CoverageCounts
    preferred: CoverageCounts


def _forms(alias_names: Mapping[str, set[str]], key: str, keyword: str) -> set[str]:
    """Formas plegadas con que buscar la keyword en un texto: ella, su canónico y sus alias, y el
    singular o plural sencillo («pipeline» / «pipelines»)."""
    found = {skills.skill_key(keyword), key, *alias_names.get(key, set())}
    extra = set()
    for form in found:
        if len(form) > 3 and form.endswith("s"):
            extra.add(form[:-1])
        elif len(form) > 2:
            extra.add(form + "s")
    return {f for f in found | extra if f}


def _alias_names(aliases: Mapping[str, Iterable[str]]) -> dict[str, set[str]]:
    """Forma canónica plegada -> todas sus formas plegadas (canónico y alias)."""
    names: dict[str, set[str]] = {}
    for canonical, others in aliases.items():
        key = skills.skill_key(canonical)
        names.setdefault(key, set()).update(skills.skill_key(n) for n in (canonical, *others))
    return names


class _Source:
    """Un sitio del perfil donde buscar: sus skills canónicas y su texto plegado."""

    def __init__(
        self,
        kind: EvidenceKind,
        ref: str,
        skill_names: Iterable[str],
        texts: Iterable[str | None],
        index: Mapping[str, str],
    ) -> None:
        self.kind = kind
        self.ref = ref
        self.skill_keys = {skills.canonical(name, index) for name in skill_names}
        self.text = " " + " ".join(fold(t, keep=_KEEP) for t in texts if t) + " "

    def match(self, key: str, forms: set[str]) -> Literal["skill", "text"] | None:
        if key in self.skill_keys:
            return "skill"
        if any(len(form) >= MIN_TEXT_KEYWORD and f" {form} " in self.text for form in forms):
            return "text"
        return None


def _sources(profile: CandidateProfile, index: Mapping[str, str]) -> list[_Source]:
    sources: list[_Source] = []
    for exp in profile.experience:
        sources.append(_Source("experience", exp.id, (), (exp.role, exp.context), index))
        for ach in exp.achievements:
            sources.append(
                _Source(
                    "achievement", f"{exp.id}/{ach.id}", ach.skills, (ach.text, ach.metrics), index
                )
            )
    for project in profile.projects:
        sources.append(
            _Source("project", project.id, project.skills, (project.name, project.text), index)
        )
    for edu in profile.education:
        sources.append(
            _Source("education", edu.id, (), (*localized_texts(edu.title), edu.center), index)
        )
    for cert in profile.certifications:
        sources.append(
            _Source("certification", cert.id, (), (*localized_texts(cert.name), cert.issuer), index)
        )
    for lang in profile.languages:
        ref = f"{lang.language} ({lang.level})"
        sources.append(_Source("language", ref, (), (lang.language,), index))
    return sources


def _cover(
    req: Requirement,
    sources: list[_Source],
    levels: Mapping[str, tuple[str, skills.CoveredLevel]],
    index: Mapping[str, str],
    alias_names: Mapping[str, set[str]],
    marks: Mapping[str, str],
) -> RequirementCoverage:
    evidence: list[RequirementEvidence] = []
    missing: list[str] = []
    found_marks: list[KeywordMark] = []
    truncated = False
    for keyword in req.keywords:
        key = skills.canonical(keyword, index)
        forms = _forms(alias_names, key, keyword)
        hits = [
            RequirementEvidence(kind=s.kind, ref=s.ref, keyword=keyword, via=via)
            for s in sources
            if (via := s.match(key, forms)) is not None
        ]
        if key in levels:
            hits.append(
                RequirementEvidence(kind="skill", ref=levels[key][0], keyword=keyword, via="skill")
            )
        hits.sort(key=lambda e: e.via != "skill")  # estable: el orden del perfil dentro de cada una
        truncated = truncated or len(hits) > MAX_EVIDENCE_PER_KEYWORD
        if hits:
            evidence.extend(hits[:MAX_EVIDENCE_PER_KEYWORD])
        else:
            missing.append(keyword)
        mark = marks.get(key)
        if mark is not None:
            found_marks.append(
                KeywordMark(keyword=keyword, mark="gap" if mark == "gap" else "have")
            )
    status: CoverageStatus = (
        "gap" if len(missing) == len(req.keywords) else "partial" if missing else "supported"
    )
    return RequirementCoverage(
        text=req.text,
        kind=req.kind,
        keywords=req.keywords,
        status=status,
        evidence=evidence,
        missing_keywords=missing,
        marks=found_marks,
        evidence_truncated=truncated,
    )


def _counts(items: list[RequirementCoverage], kind: str) -> CoverageCounts:
    of_kind = [i.status for i in items if i.kind == kind]
    return CoverageCounts(
        supported=of_kind.count("supported"),
        partial=of_kind.count("partial"),
        gap=of_kind.count("gap"),
    )


def cover_requirements(
    requirements: list[Requirement],
    profile: CandidateProfile,
    marks: Mapping[str, str] | None = None,
    aliases: Mapping[str, Iterable[str]] | None = None,
) -> list[RequirementCoverage]:
    """El cruce, sin BD: cada requisito con sus evidencias del perfil, lo que falta y sus marcas
    (forma canónica -> `gap`/`have`)."""
    source_aliases = get_skill_aliases() if aliases is None else aliases
    index = skills.alias_index(source_aliases)
    levels = skills.profile_levels(profile, index)
    sources = _sources(profile, index)
    alias_names = _alias_names(source_aliases)
    return [_cover(req, sources, levels, index, alias_names, marks or {}) for req in requirements]


def get_requirements_coverage(session: Session, job_id: int) -> RequirementsCoverageView:
    """Los requisitos de la extracción vigente cruzados con el perfil vigente y las marcas.

    Sin perfil importado lanza `ProfileNotFoundError`; sin extracción, `ExtractionNotFoundError`."""
    if session.get(Job, job_id) is None:
        raise JobNotFoundError(f"No existe la oferta {job_id}.")
    row = extractions.latest_rows(session, [job_id]).get(job_id)
    if row is None:
        raise ExtractionNotFoundError(f"La oferta {job_id} aún no tiene extracción.")
    profile = profiles.current(session).profile
    ext = JobExtraction.model_validate(row.data)
    marks = {m.skill_key: m.status for m in session.scalars(select(SkillGapMark))}
    items = (
        None if ext.requirements is None else cover_requirements(ext.requirements, profile, marks)
    )
    return RequirementsCoverageView(
        job_id=job_id,
        extraction_id=row.id,
        needs_reextraction=ext.requirements is None,
        requirements=items,
        basic=_counts(items or [], "basic"),
        preferred=_counts(items or [], "preferred"),
    )
