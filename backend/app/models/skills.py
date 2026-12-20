from datetime import datetime

from sqlalchemy import JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UTCDateTime, utcnow


class SkillGapMark(Base):
    """Lo que el usuario dijo de una skill que piden las ofertas y el perfil no cubre (fase 14).

    `gap`: «No la tengo», un hueco real que va al plan de formación. `have`: «La tengo», pendiente
    de que su agente la añada al perfil con `update-profile`. Se identifica por la forma
    canónica plegada de la skill (`skill_key`), la misma con la que compara el matching.
    """

    __tablename__ = "skill_gap_marks"

    id: Mapped[int] = mapped_column(primary_key=True)
    skill_key: Mapped[str] = mapped_column(String(200), unique=True)
    skill_name: Mapped[str] = mapped_column(String(200))  # como la escriben las ofertas
    status: Mapped[str] = mapped_column(String(8))  # gap | have
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class ProjectIdea(Base):
    """Una idea de proyecto para demostrar una skill que falta (fase 57.5).

    La propone el agente (`training-plan`) para las skills marcadas «No la tengo». Es una propuesta,
    no un hecho del perfil: solo entra en `data/profile.yaml` cuando el usuario la ha hecho y acepta
    la propuesta de cambio. Estados: `proposed` → `in_progress` (lo pulsa el usuario) → `done` →
    `in_profile` (el agente, tras aceptar el usuario el proyecto en el perfil); `dismissed` en
    cualquier momento, y se guarda para no volver a proponerla.
    """

    __tablename__ = "project_ideas"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(160))
    what: Mapped[str] = mapped_column(Text)
    skills: Mapped[list[str]] = mapped_column(JSON)  # como las escriben las ofertas
    hours: Mapped[int] = mapped_column()
    deliverable: Mapped[str] = mapped_column(String(200))
    profile_hint: Mapped[str] = mapped_column(Text)  # cómo ponerla luego en el perfil
    status: Mapped[str] = mapped_column(String(12), index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
