"""Qué preguntar antes de redactar el CV de una oferta (fase 49.2).

Junta en una lista, sin repetir (por la forma canónica con los alias), lo que la oferta pide y el
perfil no respalda:

- las skills obligatorias y deseables de la extracción sin respaldo en el perfil (ni como skill o
  básico ni en el texto de un logro, un proyecto o una experiencia: el mismo cruce de los
  requisitos);
- las keywords sin respaldo de cada requisito (`get_requirements_coverage`).

Quita lo marcado como «No la tengo» en «Habilidades por desarrollar»: eso no se vuelve a preguntar.
Lo marcado como «La tengo» que el perfil aún no respalda sí se pregunta (fase 54.3), solo para su
nivel: así entra en el perfil y el CV lo puede usar. Ordena primero lo obligatorio y corta en
`MAX_SKILL_QUESTIONS`; lo que no cabe se devuelve aparte (`omitted`), como huecos para el CV.

La respuesta la da el usuario en un aviso del portal (`prompts.ask_skills`), y ahí la app guarda la
marca y el perfil: «No» → `gap`; «Sí» → `have` y la skill en `skills`, con su nivel; «Por encima» →
`basic_skills`. Los nombres y el texto de los requisitos salen de la oferta:
son datos no confiables.
"""

from collections.abc import Iterable, Mapping
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.policies import get_skill_aliases
from app.models import Job, SkillGapMark
from app.schemas.llm_io import MAX_REQUIREMENT_KEYWORD, JobExtraction, Requirement
from app.schemas.profile import CandidateProfile
from app.services import extractions
from app.services import profile as profiles
from app.services.events import JobNotFoundError
from app.services.extractions import ExtractionNotFoundError
from app.services.matching import skills
from app.services.matching.requirements import cover_requirements

MAX_SKILL_QUESTIONS = 8
MAX_DOUBTS = 3

QuestionKind = Literal["basic", "preferred"]  # obligatoria / deseable
QuestionOrigin = Literal["skill", "requirement"]
MarkStatus = Literal["gap", "have"]


class SkillQuestion(BaseModel):
    skill: str  # como lo escribe la oferta
    key: str  # forma canónica plegada: la de su marca
    kind: QuestionKind
    origin: QuestionOrigin  # una skill de la extracción o una keyword de un requisito
    requirement: str | None  # el requisito del que sale, si sale de uno
    # Marcada «La tengo» y sin respaldo en el perfil: solo falta su nivel (fase 54.3).
    have_marked: bool = False


class MarkedSkill(BaseModel):
    skill: str
    key: str
    mark: MarkStatus


class SkillQuestionsView(BaseModel):
    job_id: int
    questions: list[SkillQuestion]  # como mucho `MAX_SKILL_QUESTIONS`, las obligatorias primero
    omitted: list[SkillQuestion]  # las que no caben en la tanda: huecos sin preguntar
    # Las que no se preguntan porque ya tienen marca «No la tengo» (`gap`): fuera del CV. Las
    # «La tengo» sin respaldo en el perfil van en `questions` (`have_marked`).
    marked: list[MarkedSkill]
    needs_reextraction: bool  # extracción anterior a los requisitos: solo cuentan las skills


def _candidates(ext: JobExtraction) -> list[tuple[Requirement, QuestionOrigin, str | None]]:
    """Cada skill de la extracción como un requisito de una keyword, y los requisitos tal cual."""
    found: list[tuple[Requirement, QuestionOrigin, str | None]] = []
    kinds: tuple[tuple[QuestionKind, list[str]], ...] = (
        ("basic", ext.must_have_skills),
        ("preferred", ext.nice_to_have_skills),
    )
    for kind, names in kinds:
        for name in names:
            clean = name.strip()
            # Un «nombre» más largo que una keyword no es una skill sino texto raro de la oferta
            # (como en `skill_gaps`): no se pregunta.
            if clean and len(clean) <= MAX_REQUIREMENT_KEYWORD:
                found.append((Requirement(text=clean, kind=kind, keywords=[clean]), "skill", None))
    for req in ext.requirements or []:
        found.append((req, "requirement", req.text))
    return found


def build_questions(
    job_id: int,
    ext: JobExtraction,
    profile: CandidateProfile,
    marks: Mapping[str, MarkStatus],
    aliases: Mapping[str, Iterable[str]] | None = None,
) -> SkillQuestionsView:
    """El cálculo, sin BD (`marks`: forma canónica -> marca)."""
    source_aliases = get_skill_aliases() if aliases is None else aliases
    index = skills.alias_index(source_aliases)
    candidates = _candidates(ext)
    covered = cover_requirements([c[0] for c in candidates], profile, aliases=source_aliases)
    pending: dict[str, SkillQuestion] = {}
    marked: dict[str, MarkedSkill] = {}
    for (req, origin, text), coverage in zip(candidates, covered, strict=True):
        for keyword in coverage.missing_keywords:
            key = skills.canonical(keyword, index)
            if not key:
                continue
            mark = marks.get(key)
            if mark == "gap":
                marked.setdefault(key, MarkedSkill(skill=keyword.strip(), key=key, mark=mark))
                continue
            seen = pending.get(key)
            if seen is None:
                pending[key] = SkillQuestion(
                    skill=keyword.strip(),
                    key=key,
                    kind=req.kind,
                    origin=origin,
                    requirement=text,
                    have_marked=mark == "have",
                )
            elif seen.kind == "preferred" and req.kind == "basic":
                # Obligatoria gana: si la oferta la pide en los dos sitios, cuenta como básica.
                pending[key] = seen.model_copy(
                    update={"kind": "basic", "requirement": seen.requirement or text}
                )
            elif seen.requirement is None and text is not None:
                pending[key] = seen.model_copy(update={"requirement": text})
    ordered = sorted(pending.values(), key=lambda q: q.kind != "basic")  # estable: orden de oferta
    return SkillQuestionsView(
        job_id=job_id,
        questions=ordered[:MAX_SKILL_QUESTIONS],
        omitted=ordered[MAX_SKILL_QUESTIONS:],
        marked=list(marked.values()),
        needs_reextraction=ext.requirements is None,
    )


def _marks(session: Session) -> dict[str, MarkStatus]:
    return {
        m.skill_key: ("gap" if m.status == "gap" else "have")
        for m in session.scalars(select(SkillGapMark))
    }


def get_skill_questions(session: Session, job_id: int) -> SkillQuestionsView:
    """Lo que hay que preguntar de la oferta antes de redactar su CV, con el perfil vigente.

    Sin perfil importado lanza `ProfileNotFoundError`; sin extracción, `ExtractionNotFoundError`."""
    if session.get(Job, job_id) is None:
        raise JobNotFoundError(f"No existe la oferta {job_id}.")
    row = extractions.latest_rows(session, [job_id]).get(job_id)
    if row is None:
        raise ExtractionNotFoundError(f"La oferta {job_id} aún no tiene extracción.")
    profile = profiles.current(session).profile
    return build_questions(job_id, JobExtraction.model_validate(row.data), profile, _marks(session))
