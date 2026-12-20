"""Ideas de proyectos para demostrar las skills que faltan (fase 57.5).

El agente (`training-plan`, modo «Ideas de proyectos») propone 1-2 proyectos pequeños por cada
skill marcada «No la tengo», como mucho `MAX_PROPOSED`; el usuario los pone «En marcha», los termina
o los descarta en «Habilidades por desarrollar». Son propuestas, no hechos del perfil: un proyecto
entra en `data/profile.yaml` solo con `update-profile` y el OK del usuario, y entonces el agente la
marca `in_profile`.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.base import utcnow
from app.models.skills import ProjectIdea, SkillGapMark
from app.services.matching import skills

IdeaStatus = Literal["proposed", "in_progress", "done", "in_profile", "dismissed"]
# Lo que puede pedir la UI: `in_profile` lo pone el agente, tras aceptar el usuario el proyecto.
UserStatus = Literal["proposed", "in_progress", "done", "dismissed"]

MAX_PROPOSED = 5
MAX_PER_SKILL = 2
MAX_SKILLS = 3

# Al pulsar en la UI, de qué estados se puede venir. «Descartar» («Quitar» si está terminada o en el
# perfil) vale siempre y la guarda para no volver a proponerla; «Propuesta» deshace «En marcha».
_FROM: dict[str, frozenset[str]] = {
    "proposed": frozenset({"in_progress"}),
    "in_progress": frozenset({"proposed"}),
    "done": frozenset({"in_progress"}),
    "dismissed": frozenset({"proposed", "in_progress", "done", "in_profile"}),
}
# Orden en la página: lo que se hace, lo hecho por añadir, lo propuesto y lo ya en el perfil.
_ORDER = {"in_progress": 0, "done": 1, "proposed": 2, "in_profile": 3, "dismissed": 4}


class ProjectIdeaNotFoundError(LookupError):
    pass


class ProjectIdeaInput(BaseModel):
    """Una idea tal como la propone el agente."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=160, description="Nombre corto del proyecto.")
    what: str = Field(
        min_length=1,
        max_length=1000,
        description="Qué hacer, en una o dos frases concretas (con qué datos, materiales o caso).",
    )
    skills: list[str] = Field(
        min_length=1,
        max_length=MAX_SKILLS,
        description="Las skills que demuestra, todas marcadas «No la tengo», como en "
        "`get_skill_gaps`.",
    )
    hours: int = Field(ge=1, le=200, description="Horas estimadas en total.")
    deliverable: str = Field(
        min_length=1,
        max_length=200,
        description="Qué queda para enseñar: repositorio, portfolio, caso escrito, clase grabada, "
        "informe…",
    )
    profile_hint: str = Field(
        min_length=1,
        max_length=400,
        description="Cómo ponerlo luego en el perfil (qué sección y qué dato la hace creíble).",
    )


class ProjectIdeaView(BaseModel):
    id: int
    title: str
    what: str
    skills: list[str]
    hours: int
    deliverable: str
    profile_hint: str
    status: IdeaStatus
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    # Propuesta o en marcha, pero ninguna de sus skills sigue marcada «No la tengo» (se marcó «La
    # tengo» o entró en el perfil): la UI lo dice. Solo lo calcula `list_ideas`.
    stale: bool = False


class ProjectIdeasView(BaseModel):
    ideas: list[ProjectIdeaView]


class SaveProjectIdeasResult(BaseModel):
    saved: int  # las propuestas nuevas
    replaced: int  # las propuestas anteriores que sustituyen
    kept: int  # las que no se tocan: en marcha, terminadas, en el perfil o descartadas


def _view(idea: ProjectIdea) -> ProjectIdeaView:
    return ProjectIdeaView.model_validate(idea, from_attributes=True)


def list_ideas(session: Session) -> ProjectIdeasView:
    """Todas, también las descartadas (para no volver a proponerlas), en el orden de la página."""
    ideas = session.scalars(select(ProjectIdea)).all()
    ordered = sorted(ideas, key=lambda i: (_ORDER.get(i.status, 9), i.id))
    gaps = _gap_keys(session)
    aliases = skills.alias_index()

    def view(idea: ProjectIdea) -> ProjectIdeaView:
        open_ = idea.status in ("proposed", "in_progress")
        stale = open_ and not any(skills.canonical(n, aliases) in gaps for n in idea.skills)
        return _view(idea).model_copy(update={"stale": stale})

    return ProjectIdeasView(ideas=[view(i) for i in ordered])


def _gap_keys(session: Session) -> set[str]:
    return set(
        session.scalars(select(SkillGapMark.skill_key).where(SkillGapMark.status == "gap")).all()
    )


def save_proposed(session: Session, ideas: list[ProjectIdeaInput]) -> SaveProjectIdeasResult:
    """Sustituye las ideas propuestas por estas. Las demás (en marcha, terminadas, en el perfil o
    descartadas) se quedan como están. Cada skill tiene que estar marcada «No la tengo»."""
    if len(ideas) > MAX_PROPOSED:
        raise ValueError(f"Como mucho {MAX_PROPOSED} ideas de proyecto a la vez.")
    gaps = _gap_keys(session)
    aliases = skills.alias_index()
    per_skill: dict[str, int] = {}
    for idea in ideas:
        keys: set[str] = set()
        for name in idea.skills:
            key = skills.canonical(name, aliases)
            if key not in gaps:
                raise ValueError(
                    f"«{name.strip()}» no está marcada «No la tengo»: las ideas son solo para "
                    "esas skills."
                )
            keys.add(key)
        for key in keys:
            per_skill[key] = per_skill.get(key, 0) + 1
            if per_skill[key] > MAX_PER_SKILL:
                raise ValueError(
                    f"Como mucho {MAX_PER_SKILL} ideas por skill; «{idea.title}» es una de más."
                )

    old = session.scalars(select(ProjectIdea).where(ProjectIdea.status == "proposed")).all()
    for idea in old:
        session.delete(idea)
    for idea in ideas:
        session.add(
            ProjectIdea(
                title=idea.title.strip(),
                what=idea.what.strip(),
                skills=[name.strip() for name in idea.skills],
                hours=idea.hours,
                deliverable=idea.deliverable.strip(),
                profile_hint=idea.profile_hint.strip(),
                status="proposed",
            )
        )
    session.flush()
    others = select(ProjectIdea.id).where(ProjectIdea.status != "proposed")
    kept = len(session.scalars(others).all())
    return SaveProjectIdeasResult(saved=len(ideas), replaced=len(old), kept=kept)


def _get(session: Session, idea_id: int) -> ProjectIdea:
    idea = session.get(ProjectIdea, idea_id)
    if idea is None:
        raise ProjectIdeaNotFoundError(f"No hay ninguna idea de proyecto con id {idea_id}.")
    return idea


def set_status(session: Session, idea_id: int, status: UserStatus) -> ProjectIdeaView:
    """«En marcha», «Terminado», «Descartar» o volver a «Propuesta», desde la UI."""
    idea = _get(session, idea_id)
    if idea.status == status:
        return _view(idea)
    if idea.status not in _FROM[status]:
        raise ValueError(f"Una idea en «{idea.status}» no puede pasar a «{status}».")
    if status == "in_progress":
        idea.started_at = idea.started_at or utcnow()
        idea.finished_at = None
    elif status == "proposed":
        idea.started_at = None
        idea.finished_at = None
    elif status == "done":
        idea.finished_at = utcnow()
    idea.status = status
    session.flush()
    return _view(idea)


def mark_in_profile(session: Session, idea_id: int) -> ProjectIdeaView:
    """El proyecto ya está en el perfil: lo marca el agente cuando el usuario ha aceptado la
    propuesta de cambio, nunca antes. Solo de una idea terminada."""
    idea = _get(session, idea_id)
    if idea.status == "in_profile":
        return _view(idea)
    if idea.status != "done":
        raise ValueError("Solo una idea terminada puede marcarse como añadida al perfil.")
    idea.status = "in_profile"
    session.flush()
    return _view(idea)
