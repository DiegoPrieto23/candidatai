"""Medidor del perfil (fase 57.7): lo completo que está y qué mejorar primero, sin agente.

Cada comprobación mira una cosa que se puede medir en el perfil (logros sin cifra, experiencias sin
logros, historias STAR…), con un peso que depende del sector del perfil: GitHub no cuenta fuera de
tecnología y la colegiación solo donde se suele pedir. Las que no tienen sentido para ese perfil no
salen; las que el usuario marca «No aplica» dejan de contar (se guardan en `agent_preferences`,
`scope = "profile_meter"`, sin migración).

El porcentaje es la suma de lo cumplido de cada comprobación (de 0 a 1, proporcional en las que
cuentan elementos) por su peso, entre la suma de los pesos que cuentan. «Qué mejorar primero» son
las pendientes que más lo suben. Lo lee la UI y, para priorizar, `expand` (`get_profile_meter`).
"""

import re
from collections.abc import Set as AbstractSet
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AgentPreference
from app.schemas.profile import CandidateProfile, Sector
from app.services import profile as profile_service

SCOPE = "profile_meter"
TOP = 4  # los puntos de «qué mejorar primero»
MIN_SKILLS = 5
MIN_STORIES = 3

CheckId = Literal[
    "summary",
    "experience_achievements",
    "achievement_figures",
    "skills",
    "languages",
    "education",
    "stories",
    "project_links",
    "certification_links",
    "public_link",
    "credential",
]
# Dónde se arregla: el bloque de «Mi perfil» (los mismos ids que usa la página).
Block = Literal[
    "personal",
    "experience",
    "skills",
    "languages",
    "education",
    "stories",
    "projects",
    "certifications",
]
# La acción del agente que ayuda, si la hay (las de `agent_actions.ACTIONS`).
HelpAction = Literal["expand", "translate-summary", "propose-stories"]
CheckStatus = Literal["ok", "todo", "not_applicable"]

BLOCKS: dict[CheckId, Block] = {
    "summary": "personal",
    "experience_achievements": "experience",
    "achievement_figures": "experience",
    "skills": "skills",
    "languages": "languages",
    "education": "education",
    "stories": "stories",
    "project_links": "projects",
    "certification_links": "certifications",
    "public_link": "personal",
    "credential": "certifications",
}

BASE_WEIGHTS: dict[CheckId, int] = {
    "summary": 12,
    "experience_achievements": 14,
    "achievement_figures": 14,
    "skills": 8,
    "languages": 6,
    "education": 6,
    "stories": 10,
    "project_links": 3,
    "certification_links": 4,
    "public_link": 5,
}
# Lo que cambia con el sector. `0`: no cuenta para ese sector (no sale).
SECTOR_WEIGHTS: dict[Sector, dict[CheckId, int]] = {
    "technology": {"project_links": 8, "public_link": 8},
    "creative": {"project_links": 10, "public_link": 10},
    "health": {"credential": 14, "project_links": 0},
    "engineering": {"credential": 8},
    "education": {"credential": 8},
    "hospitality": {"project_links": 0},
    "industry": {"project_links": 0},
}
# Los enlaces públicos que cuentan en cada sector (además, en todos, el de un colegio profesional).
TECH_LINKS = {"portfolio", "website", "kaggle"}
CREATIVE_LINKS = {"portfolio", "website", "behance", "dribbble"}
RESEARCH_LINKS = {"scholar", "orcid"}

_DIGIT = re.compile(r"\d")


class MeterCheck(BaseModel):
    id: CheckId
    status: CheckStatus
    weight: int
    # Cuántos lo cumplen de cuántos (en las que no cuentan elementos, 1 de 1 o 0 de 1). En `skills`
    # y `stories`, `total` es el mínimo recomendado.
    done: int
    total: int
    # Lo que subiría el porcentaje si se arreglara del todo (0 si está bien o no aplica).
    gain: int
    block: Block
    action: HelpAction | None = None
    # Solo `summary`: los idiomas de trabajo sin resumen.
    missing: list[str] = []


class ProfileMeter(BaseModel):
    score: int  # 0-100
    sector: Sector | None
    checks: list[MeterCheck]  # las que salen para este perfil, en orden fijo
    top: list[CheckId]  # «qué mejorar primero»: las pendientes que más suben, como mucho `TOP`
    not_applicable: int  # cuántas ha marcado el usuario «No aplica»
    counted: int  # cuántas cuentan; 0 si todas están en «No aplica» (entonces `score` es 100)


class _Raw(BaseModel):
    id: CheckId
    done: int
    total: int
    action: HelpAction | None = None
    missing: list[str] = []

    @property
    def fraction(self) -> float:
        return min(self.done / self.total, 1.0) if self.total else 1.0


def _weights(sector: Sector | None) -> dict[CheckId, int]:
    weights = dict(BASE_WEIGHTS)
    weights.update(SECTOR_WEIGHTS.get(sector, {}) if sector else {})
    return {check: weight for check, weight in weights.items() if weight > 0}


def _has_figure(text: str, metrics: str | None) -> bool:
    return bool(metrics and metrics.strip()) or bool(_DIGIT.search(text))


def _public_link(profile: CandidateProfile, sector: Sector | None) -> bool:
    personal = profile.personal
    kinds = {link.kind for link in personal.links}
    if "professional_body" in kinds:
        return True
    if sector == "technology":
        return bool(personal.github) or bool(kinds & TECH_LINKS)
    if sector == "creative":
        return bool(kinds & CREATIVE_LINKS)
    return bool(personal.linkedin) or bool(kinds & (RESEARCH_LINKS | {"portfolio", "website"}))


def _raw_checks(profile: CandidateProfile, sector: Sector | None) -> list[_Raw]:
    raw: list[_Raw] = []
    summaries = {"es": profile.summary.es, "en": profile.summary.en}
    written = [lang for lang, text in summaries.items() if (text or "").strip()]
    work = [lang for lang in profile.preferences.languages_for_work if lang in summaries]
    # Si trabaja en otros idiomas, el resumen solo existe en español e inglés: basta con uno.
    missing = [lang for lang in work if lang not in written] if work else []
    if not work:
        work = written or ["es"]
        missing = [] if written else ["es"]
    # Con el español y sin el inglés, la app lo traduce; si no, `expand` ayuda a escribirlo.
    translate = missing == ["en"] and bool((profile.summary.es or "").strip())
    raw.append(
        _Raw(
            id="summary",
            done=len(work) - len(missing),
            total=len(work),
            action="translate-summary" if translate else "expand",
            missing=missing,
        )
    )
    experience = profile.experience
    if experience:
        with_achievements = sum(1 for exp in experience if exp.achievements)
        raw.append(
            _Raw(
                id="experience_achievements",
                done=with_achievements,
                total=len(experience),
                action="expand",
            )
        )
    achievements = [ach for exp in experience for ach in exp.achievements]
    if achievements:
        raw.append(
            _Raw(
                id="achievement_figures",
                done=sum(1 for ach in achievements if _has_figure(ach.text, ach.metrics)),
                total=len(achievements),
                action="expand",
            )
        )
    raw.append(
        _Raw(
            id="skills",
            done=min(len(profile.skills), MIN_SKILLS),
            total=MIN_SKILLS,
            action="expand",
        )
    )
    raw.append(_Raw(id="languages", done=min(len(profile.languages), 1), total=1))
    raw.append(_Raw(id="education", done=min(len(profile.education), 1), total=1))
    raw.append(
        _Raw(
            id="stories",
            done=min(len(profile.stories), MIN_STORIES),
            total=MIN_STORIES,
            action="propose-stories" if experience else None,
        )
    )
    if profile.projects:
        raw.append(
            _Raw(
                id="project_links",
                done=sum(1 for prj in profile.projects if prj.url),
                total=len(profile.projects),
            )
        )
    if profile.certifications:
        raw.append(
            _Raw(
                id="certification_links",
                done=sum(1 for cert in profile.certifications if cert.source),
                total=len(profile.certifications),
            )
        )
    raw.append(
        _Raw(id="public_link", done=int(_public_link(profile, sector)), total=1, action="expand")
    )
    credential = any(c.kind in ("registration", "license") for c in profile.certifications)
    raw.append(_Raw(id="credential", done=int(credential), total=1))
    return raw


def not_applicable(session: Session) -> set[str]:
    rows = session.scalars(select(AgentPreference.key).where(AgentPreference.scope == SCOPE))
    return set(rows.all())


def set_not_applicable(session: Session, check: CheckId, value: bool) -> None:
    """«No aplica» (o volver a contarla). Solo la UI: el agente no puede marcarla."""
    row = session.scalars(
        select(AgentPreference).where(AgentPreference.scope == SCOPE, AgentPreference.key == check)
    ).first()
    if value and row is None:
        session.add(AgentPreference(scope=SCOPE, key=check, model="not_applicable"))
    elif not value and row is not None:
        session.delete(row)
    session.flush()


def measure(profile: CandidateProfile, skipped: AbstractSet[str] = frozenset()) -> ProfileMeter:
    sector = profile.preferences.sector
    weights = _weights(sector)
    raw = [check for check in _raw_checks(profile, sector) if check.id in weights]
    counted = [check for check in raw if check.id not in skipped]
    total = sum(weights[check.id] for check in counted)
    achieved = sum(weights[check.id] * check.fraction for check in counted)
    checks = []
    for check in raw:
        status: CheckStatus
        if check.id in skipped:
            status, gain = "not_applicable", 0
        elif check.fraction >= 1:
            status, gain = "ok", 0
        else:
            status = "todo"
            # Al menos 1: una pendiente nunca dice que no suma nada.
            gain = max(1, round(100 * weights[check.id] * (1 - check.fraction) / total))
        checks.append(
            MeterCheck(
                id=check.id,
                status=status,
                weight=weights[check.id],
                done=check.done,
                total=check.total,
                gain=gain,
                block=BLOCKS[check.id],
                action=check.action if status == "todo" else None,
                missing=check.missing,
            )
        )
    pending = sorted((c for c in checks if c.status == "todo"), key=lambda c: -c.gain)
    return ProfileMeter(
        score=round(100 * achieved / total) if total else 100,
        sector=sector,
        checks=checks,
        top=[c.id for c in pending[:TOP]],
        not_applicable=sum(1 for c in checks if c.status == "not_applicable"),
        counted=len(counted),
    )


def get_meter(session: Session) -> ProfileMeter:
    """El medidor del perfil vigente. Sin perfil, `ProfileNotFoundError`."""
    profile = profile_service.current(session).profile
    return measure(profile, not_applicable(session))
