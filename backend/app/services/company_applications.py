"""Otras candidaturas en la misma empresa de una oferta (fase 57.2).

Al revisar una oferta, la app avisa si ya hay otra de la misma empresa **en curso** (aprobada o con
CV, preparándose; enviada; en proceso) y, aparte, las **cerradas** que se llegaron a enviar
(rechazada, retirada, caducada…). Las descartadas al revisar no son candidaturas y no salen, ni los
duplicados de la propia oferta.

«La misma empresa» es el mismo `company_id`: al dar de alta una oferta, la empresa se busca por su
nombre normalizado (`normalize.normalize_company`: sin S.L., S.A., Inc., mayúsculas, tildes ni
signos), así que «ACME, S.A.» y «Acme S.L.» ya comparten empresa.
"""

from datetime import datetime

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Application, Company, Job
from app.services.events import JobNotFoundError
from app.services.pipeline import EventType, Stage

ACTIVE_STAGES: tuple[Stage, ...] = (
    Stage.APPROVED,
    Stage.CV_READY,
    Stage.APPLIED,
    Stage.IN_PROCESS,
)


_AFTER_SENDING = frozenset({EventType.REJECTED, EventType.WITHDRAWN, EventType.ACCEPTED})


def _was_sent(applied_at: datetime | None, closed_by: str | None) -> bool:
    """Una rechazada, retirada o aceptada se envió aunque no conste la fecha (un cambio manual
    directo a «Rechazada»); una descartada o caducada solo cuenta si se había enviado."""
    if closed_by == EventType.DUPLICATE_DETECTED:
        return False
    return applied_at is not None or closed_by in _AFTER_SENDING


class CompanyApplication(BaseModel):
    job_id: int
    title: str
    stage: Stage
    applied_at: datetime | None  # cuándo se envió; `None` si aún se está preparando
    closed_by: str | None  # el evento que la cerró (`rejected`, `withdrawn`…); solo en cerradas


class CompanyApplications(BaseModel):
    """Las otras candidaturas en la empresa de una oferta: en curso y cerradas tras enviarlas."""

    company: str
    active: list[CompanyApplication]
    closed: list[CompanyApplication]


def for_job(session: Session, job_id: int) -> CompanyApplications:
    job = session.get(Job, job_id)
    if job is None:
        raise JobNotFoundError(f"No existe la oferta {job_id}.")
    company = session.get(Company, job.company_id)
    rows = session.execute(
        select(Job.id, Job.title, Application.stage, Application.applied_at, Application.closed_by)
        .join(Application, Application.job_id == Job.id)
        .where(
            Job.company_id == job.company_id,
            Job.id != job_id,
            # Los duplicados de esta oferta (o la oferta de la que esta es duplicado) no cuentan.
            Job.duplicate_of.is_distinct_from(job_id),
            Job.id.is_distinct_from(job.duplicate_of),
        )
        .order_by(Application.applied_at.desc().nulls_last(), Application.last_event_at.desc())
    ).all()
    active: list[CompanyApplication] = []
    closed: list[CompanyApplication] = []
    for other_id, title, stage, applied_at, closed_by in rows:
        item = CompanyApplication(
            job_id=other_id,
            title=title,
            stage=Stage(stage),
            applied_at=applied_at,
            closed_by=closed_by if stage == Stage.CLOSED else None,
        )
        if stage in ACTIVE_STAGES:
            active.append(item)
        elif stage == Stage.CLOSED and _was_sent(applied_at, closed_by):
            closed.append(item)
    name = company.name if company else ""
    return CompanyApplications(company=name, active=active, closed=closed)


def active_counts(session: Session, job_ids: list[int]) -> dict[int, int]:
    """Cuántas candidaturas en curso hay en la empresa de cada oferta, sin contarla a ella ni a
    sus duplicados (lo mismo que `for_job`).

    Para las listas (Bandeja, revisión rápida): dos consultas para toda la página. Solo devuelve
    las ofertas con alguna.
    """
    if not job_ids:
        return {}
    jobs = session.execute(
        select(Job.id, Job.company_id, Job.duplicate_of).where(Job.id.in_(job_ids))
    ).all()
    company_ids = {company_id for _, company_id, _ in jobs}
    active: dict[int, list[tuple[int, int | None]]] = {}
    for other_id, company_id, duplicate_of in session.execute(
        select(Job.id, Job.company_id, Job.duplicate_of)
        .join(Application, Application.job_id == Job.id)
        .where(Job.company_id.in_(company_ids), Application.stage.in_(ACTIVE_STAGES))
    ):
        active.setdefault(company_id, []).append((other_id, duplicate_of))
    out: dict[int, int] = {}
    for job_id, company_id, own_original in jobs:
        count = sum(
            1
            for other_id, other_original in active.get(company_id, [])
            if other_id not in (job_id, own_original) and other_original != job_id
        )
        if count > 0:
            out[job_id] = count
    return out
