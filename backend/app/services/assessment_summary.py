"""Resumen de una valoración en segundo plano («Valorar las ofertas nuevas»): qué pasó con cada
oferta que tocó la ejecución.

Lo calcula la app con lo que se guardó en la ejecución (las llamadas a la interfaz para agentes
llevan su `run_id`), nunca con el texto final del agente. Cada oferta cae en un solo grupo, por
este orden: no se pudo leer, la cerraron los filtros, valorada (por veredicto), descartada por el
usuario mientras tanto (antes de valorarla) o sin valorar (por debajo del umbral de valoración).
Las de posible inyección se cuentan aparte: también están en su grupo.
"""

from collections.abc import Iterable
from datetime import datetime
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AgentRun, Application, Event, Match, McpCall
from app.services.pipeline import EventType, Stage

SUMMARY_ACTIONS = frozenset({"process-jobs", "assess-fit"})

GroupKey = Literal[
    "failed", "filtered", "strong", "possible", "weak", "discarded", "skipped", "injection"
]
# El orden en que se enseñan (el de la gráfica y la tabla).
GROUP_ORDER: tuple[GroupKey, ...] = (
    "strong",
    "possible",
    "weak",
    "skipped",
    "filtered",
    "discarded",
    "failed",
)


class SummaryGroup(BaseModel):
    key: GroupKey
    count: int
    job_ids: list[int]


class AssessmentSummary(BaseModel):
    run_id: int
    action: str
    # Ofertas leídas en la ejecución (extracción guardada) y ofertas que tocó en total.
    read: int
    total: int
    # Solo los grupos con alguna oferta, en `GROUP_ORDER`.
    groups: list[SummaryGroup]
    # Aparte: también están en su grupo.
    injection: SummaryGroup | None = None


class SummaryUnavailable(Exception):
    """La ejecución no existe o no es una valoración."""


def summarize(session: Session, run_id: int) -> AssessmentSummary:
    run = session.get(AgentRun, run_id)
    if run is None or run.action not in SUMMARY_ACTIONS:
        raise SummaryUnavailable(run_id)
    calls = list(
        session.scalars(
            select(McpCall)
            .where(McpCall.run_id == run_id, McpCall.job_id.is_not(None))
            .order_by(McpCall.id)
        )
    )
    touched = sorted({call.job_id for call in calls if call.job_id is not None})
    extracted_ok = _jobs(calls, "save_extraction", ok=True)
    extracted_bad = _jobs(calls, "save_extraction", ok=False) - extracted_ok
    assessed = _jobs(calls, "save_fit_assessment", ok=True)
    since = run.started_at or run.created_at
    filtered = _with_event(session, touched, EventType.HARD_FILTER_FAILED, since)
    discarded = _with_event(session, touched, EventType.DISCARDED, since)
    injection = _with_event(session, touched, EventType.INJECTION_SUSPECTED, None)
    verdicts = _verdicts(session, assessed)
    stage_rows = session.execute(
        select(Application.job_id, Application.stage).where(Application.job_id.in_(touched))
    )
    stages = {job_id: stage for job_id, stage in stage_rows}

    groups: dict[GroupKey, list[int]] = {key: [] for key in GROUP_ORDER}
    for job_id in touched:
        key: GroupKey | None
        if job_id in extracted_bad:
            key = "failed"
        elif job_id in filtered:
            key = "filtered"
        elif job_id in verdicts:
            key = verdicts[job_id]
        elif job_id in discarded:
            key = "discarded"
        elif stages.get(job_id) == Stage.PENDING_TRIAGE.value:
            key = "skipped"
        else:
            key = None  # p. ej. solo la consultó: no cuenta
        if key is not None:
            groups[key].append(job_id)
    counted = sum(len(ids) for ids in groups.values())
    flagged = [job_id for job_id in touched if job_id in injection]
    return AssessmentSummary(
        run_id=run.id,
        action=run.action,
        read=len(extracted_ok),
        total=counted,
        groups=[SummaryGroup(key=k, count=len(v), job_ids=v) for k, v in groups.items() if v],
        injection=SummaryGroup(key="injection", count=len(flagged), job_ids=flagged)
        if flagged
        else None,
    )


def _jobs(calls: Iterable[McpCall], tool: str, ok: bool) -> set[int]:
    return {c.job_id for c in calls if c.tool == tool and c.ok is ok and c.job_id is not None}


def _with_event(
    session: Session, job_ids: list[int], kind: EventType, since: datetime | None
) -> set[int]:
    if not job_ids:
        return set()
    query = select(Event.job_id).where(Event.job_id.in_(job_ids), Event.type == kind.value)
    if since is not None:
        query = query.where(Event.recorded_at >= since)
    return set(session.scalars(query))


def _verdicts(session: Session, job_ids: set[int]) -> dict[int, GroupKey]:
    """El veredicto de la valoración vigente (la más reciente con valoración) de cada oferta."""
    if not job_ids:
        return {}
    rows = session.execute(
        select(Match.job_id, Match.assessment)
        .where(Match.job_id.in_(job_ids))
        .order_by(Match.id.desc())
    )
    found: dict[int, GroupKey] = {}
    for job_id, assessment in rows:
        if job_id in found or not assessment:
            continue
        verdict = assessment.get("verdict")
        if verdict in ("strong", "possible", "weak"):
            found[job_id] = verdict
    return found
