"""Lo contestado en la tanda de antes del CV, al perfil (fase 54.3).

El usuario contesta en el portal (`prompts.ask_skills`) y la app lo guarda sola, sin pasar por el
agente: «Por encima» → `basic_skills`; «Sí» → `skills`, con el nivel y la categoría que eligió y,
si dijo dónde la usó, en la lista `skills` de ese logro o proyecto (lo que la respalda en el CV).
Todo en una sola escritura (`profile_editor.save_sections`): una versión nueva, una acción
«Respuestas antes del CV» en el historial (con «Deshacer») y el encaje recalculado.

Los nombres de las skills salen de la oferta (datos no confiables): se guardan como texto, tal
cual los confirmó el usuario.
"""

from collections import Counter
from copy import deepcopy
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.schemas.profile import CandidateProfile, SkillLevel
from app.services import profile_editor
from app.services.matching import skills as skill_names

MAX_CATEGORY = 60
MAX_TARGET_LABEL = 120


class SkillTarget(BaseModel):
    """Un logro (`exp-x/a1`) o un proyecto (`proj-x`) donde se pudo usar la skill."""

    id: str
    label: str
    kind: Literal["achievement", "project"]


class SkillAnswerIn(BaseModel):
    """La respuesta a una skill con su detalle. «Sí» lleva nivel; lo demás, opcional."""

    model_config = ConfigDict(extra="forbid")

    answer: Literal["yes", "basic", "no"]
    level: SkillLevel | None = None
    category: str | None = Field(default=None, max_length=MAX_CATEGORY)
    used_in: str | None = Field(default=None, max_length=200)


def targets(profile: CandidateProfile) -> list[SkillTarget]:
    """Los logros de cada experiencia y los proyectos, para elegir dónde se usó."""
    found: list[SkillTarget] = []
    for exp in profile.experience:
        for item in exp.achievements:
            label = f"{exp.company} · {item.text}"
            found.append(
                SkillTarget(id=f"{exp.id}/{item.id}", label=_cut(label), kind="achievement")
            )
    for project in profile.projects:
        found.append(SkillTarget(id=project.id, label=_cut(project.name), kind="project"))
    return found


def categories(profile: CandidateProfile) -> list[str]:
    """Las categorías que ya usa el perfil, la más usada primero."""
    counts = Counter(s.category for s in profile.skills if s.category)
    return [name for name, _ in counts.most_common()]


def suggest_category(profile: CandidateProfile, skill: str) -> str | None:
    """La categoría de esa skill si el perfil ya la tiene con otro nombre (un alias); si no, la de
    la skill del perfil que más se le parece por nombre (comparten una palabra: «Azure Data
    Factory» → la de «Azure»); si no, la más usada del perfil. Es una propuesta: el usuario la
    cambia en la tarjeta."""
    index = skill_names.alias_index()
    key = skill_names.canonical(skill, index)
    words = set(_fold(skill).split())
    best: tuple[int, str] | None = None
    for item in profile.skills:
        if not item.category:
            continue
        if skill_names.canonical(item.name, index) == key:
            return item.category
        shared = len(words & set(_fold(item.name).split()))
        if shared and (best is None or shared > best[0]):
            best = (shared, item.category)
    if best is not None:
        return best[1]
    every = categories(profile)
    return every[0] if every else None


def _cut(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= MAX_TARGET_LABEL else text[: MAX_TARGET_LABEL - 1] + "…"


def _fold(name: str) -> str:
    return " ".join(name.split()).casefold()


class SavedSkills(BaseModel):
    skills: list[str] = []  # añadidas o actualizadas en `skills`
    basic_skills: list[str] = []
    profile_version_id: int | None = None


def save(
    session: Session, answers: list[tuple[str, SkillAnswerIn]], run_id: int | None
) -> SavedSkills:
    """Guarda en el perfil lo contestado (`(nombre, respuesta)`). «No» no toca el perfil."""
    useful = [(name, a) for name, a in answers if a.answer in ("yes", "basic")]
    if not useful:
        return SavedSkills()
    editable = profile_editor.get_editable(session)
    if not editable.exists or editable.profile is None:
        raise ValueError("No hay perfil donde guardar las skills: se crea en «Mi perfil».")
    data = deepcopy(editable.profile)
    skills: list[dict[str, Any]] = list(data.get("skills") or [])
    basic: list[str] = list(data.get("basic_skills") or [])
    experience: list[dict[str, Any]] = list(data.get("experience") or [])
    projects: list[dict[str, Any]] = list(data.get("projects") or [])
    touched: set[str] = set()
    saved = SavedSkills()
    for name, given in useful:
        clean = " ".join(name.split())
        fold = _fold(clean)
        in_skills = next((s for s in skills if _fold(str(s.get("name", ""))) == fold), None)
        if given.answer == "basic":
            # Si ya está en `skills` con su nivel, se queda así: «Por encima» no la rebaja.
            if in_skills is None and fold not in {_fold(b) for b in basic}:
                basic.append(clean)
                touched.add("basic_skills")
                saved.basic_skills.append(clean)
            continue
        if given.level is None:
            raise ValueError(f"Falta el nivel de «{clean}».")
        category = (given.category or "").strip() or None
        if in_skills is None:
            entry: dict[str, Any] = {"name": clean, "level": given.level}
            if category:
                entry["category"] = category
            skills.append(entry)
        else:
            in_skills["level"] = given.level
            if category:
                in_skills["category"] = category
        # Si estaba como básica, pasa a skill con nivel.
        kept = [b for b in basic if _fold(b) != fold]
        if len(kept) != len(basic):
            basic = kept
            touched.add("basic_skills")
        touched.add("skills")
        saved.skills.append(clean)
        if given.used_in:
            touched.add(_attach(experience, projects, given.used_in, clean))
    changes: dict[str, Any] = {}
    if "skills" in touched:
        changes["skills"] = skills
    if "basic_skills" in touched:
        changes["basic_skills"] = basic
    if "experience" in touched:
        changes["experience"] = experience
    if "projects" in touched:
        changes["projects"] = projects
    if not changes:
        return saved
    result = profile_editor.save_sections(
        session,
        changes,  # type: ignore[arg-type]
        editable.file_hash,
        origin="ui",
        run_id=run_id,
        action_kind="skill_check",
    )
    saved.profile_version_id = result.profile_version_id
    return saved


def _attach(
    experience: list[dict[str, Any]], projects: list[dict[str, Any]], target: str, name: str
) -> str:
    """Añade la skill a la lista `skills` del logro o proyecto. Devuelve la sección tocada."""
    if "/" in target:
        exp_id, item_id = target.split("/", 1)
        for exp in experience:
            if exp.get("id") != exp_id:
                continue
            for item in exp.get("achievements") or []:
                if item.get("id") == item_id:
                    _add(item, name)
                    return "experience"
    else:
        for project in projects:
            if project.get("id") == target:
                _add(project, name)
                return "projects"
    raise ValueError(
        "El logro o proyecto elegido en «Dónde se usó» ya no está en el perfil: hay que elegir "
        "otro o dejarlo sin indicar."
    )


def _add(item: dict[str, Any], name: str) -> None:
    current = list(item.get("skills") or [])
    if _fold(name) not in {_fold(str(s)) for s in current}:
        item["skills"] = [*current, name]
