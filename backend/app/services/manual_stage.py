"""Cambio manual de etapa desde la Bandeja o la ficha, sin el agente (fase 56).

Mueve una oferta o muchas a «Aprobada», «Enviada», «En proceso» o la cierra, saltándose los pasos
intermedios: registra la cadena mínima de eventos del usuario que lleva hasta allí (p. ej.
`applied_manually` y `reply_received` para «En proceso»). No hay etapas nuevas ni se escribe la
etapa a mano: cada paso es un evento y la etapa sale de la proyección, como siempre.

Cada evento lleva `payload.manual = true` (el historial lo muestra como «cambio manual») y el
`change_id` del cambio: «Deshacer» quita justo esos eventos, y solo si la oferta queda bien sin
ellos (`undo_change`). Una oferta cerrada se reabre antes de moverla.
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime, time
from typing import Any, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Event, Job, Task
from app.models.base import utcnow
from app.services import events
from app.services.events import ApplicationChannel, DiscardReason
from app.services.jobs import MAX_BULK
from app.services.pipeline import (
    BEFORE_APPLIED,
    WORKING_STAGES,
    Actor,
    EventType,
    InvalidTransitionError,
    ProjectionState,
    Stage,
    apply_event,
    job_events,
    project,
    rebuild_projection,
)

# A dónde se puede mover una oferta a mano. Las tres últimas cierran: `discarded` antes de
# enviarla; `rejected` (la empresa dijo que no) y `withdrawn` (se retiró la candidatura) en
# cualquier etapa de trabajo. «Por leer» y «Por revisar» no están: significan que el agente ya
# la leyó.
ManualTarget = Literal["approved", "applied", "in_process", "discarded", "rejected", "withdrawn"]

# Por qué una oferta no se movió. `already_there`: ya estaba en esa etapa; `backwards`: ya está más
# adelante (se vuelve atrás con «Deshacer»); `not_allowed`: ese destino no tiene sentido desde su
# etapa (p. ej. descartar una ya enviada); `not_found`: no existe; `conflict`: lo anotado en la
# oferta no deja registrar el cambio; `closed`: está cerrada y no se pidió reabrirla (un lote no
# reabre duplicadas, descartes ni las que cerraron los filtros).
SkipReason = Literal["already_there", "backwards", "not_allowed", "not_found", "conflict", "closed"]

# El mismo tope que «todas las que cumplen el filtro» de la Bandeja.
MAX_JOBS = MAX_BULK

# Eventos que no cambian la etapa y caben en cualquier etapa abierta (o en todas): un envío con
# fecha pasada puede quedar antes que ellos sin que la oferta deje de cuadrar.
_SOFT = frozenset(
    {
        EventType.SCORED,
        EventType.FIT_ASSESSED,
        EventType.CLOSURE_SUSPECTED,
        EventType.INJECTION_SUSPECTED,
        EventType.NOTE,
    }
)

PRE_APPLY = BEFORE_APPLIED | {Stage.PENDING_DETAIL}
_ORDER = (
    Stage.PENDING_DETAIL,
    Stage.PENDING_EXTRACTION,
    Stage.PENDING_TRIAGE,
    Stage.APPROVED,
    Stage.CV_READY,
    Stage.APPLIED,
    Stage.IN_PROCESS,
)
_CLOSING = {
    "discarded": EventType.DISCARDED,
    "rejected": EventType.REJECTED,
    "withdrawn": EventType.WITHDRAWN,
}


class ChangeNotFoundError(LookupError):
    """No queda ningún evento de ese cambio manual: ya se deshizo o nunca existió."""


class ManualMove(BaseModel):
    """Qué cambio pedir. `sent_on`: el día en que se envió («Enviada» y «En proceso»; hoy si no
    se indica). `channel`: por dónde. `reason` y `note`: el motivo de un descarte (por defecto,
    `not_interested`, el descarte rápido de la Bandeja). `reopen`: una oferta cerrada se reabre
    para moverla; sin él, se salta (lo pide el menú de una oferta, no un lote)."""

    target: ManualTarget
    reopen: bool = False
    sent_on: date | None = None
    channel: ApplicationChannel | None = None
    reason: DiscardReason | None = None
    note: str | None = Field(default=None, max_length=2000)


class ManualSkip(BaseModel):
    job_id: int
    title: str | None
    stage: Stage | None
    reason: SkipReason
    message: str


class ManualMoveResult(BaseModel):
    change_id: str
    target: ManualTarget
    moved: list[int]
    skipped: list[ManualSkip]
    # El día de envío no cabe antes de lo ya anotado en la oferta (p. ej. se envió antes de que la
    # app la encontrara): el evento se anota ahora y `sent_on` guarda el día indicado.
    adjusted: list[int] = []


class ManualUndoResult(BaseModel):
    change_id: str
    restored: list[int]
    # Las que no se pueden deshacer porque después se anotó algo que depende del cambio.
    kept: list[ManualSkip]


class _Probe:
    """Un evento de mentira para simular la cadena sin escribir nada."""

    def __init__(self, type: EventType, occurred_at: datetime) -> None:
        self.type = type.value
        self.payload: dict[str, Any] = {}
        self.occurred_at = occurred_at


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _later(stage: Stage, than: Stage) -> bool:
    return stage in _ORDER and than in _ORDER and _ORDER.index(stage) > _ORDER.index(than)


_TARGET_STAGE = {
    "approved": Stage.APPROVED,
    "applied": Stage.APPLIED,
    "in_process": Stage.IN_PROCESS,
}

_MESSAGES: dict[SkipReason, str] = {
    "already_there": "Ya estaba en esa etapa.",
    "backwards": "Ya está más adelante; para volver atrás, «Deshacer» el cambio que la movió.",
    "not_allowed": "Ese cambio no se puede hacer desde su etapa.",
    "not_found": "La oferta ya no existe.",
    "conflict": "Lo anotado en la oferta no deja hacer el cambio.",
    "closed": "Está cerrada: se reabre desde su propia etapa, no en un lote.",
}


def _chain(stage: Stage, target: ManualTarget) -> list[EventType] | SkipReason:
    """Los eventos que llevan de `stage` (abierta) a `target`, o por qué no se puede."""
    if target in _CLOSING:
        if target == "discarded":
            if stage in PRE_APPLY:
                return [EventType.DISCARDED]
            return "not_allowed"  # ya enviada: se cierra como rechazada o retirada
        return [_CLOSING[target]] if stage in WORKING_STAGES else "not_allowed"
    goal = _TARGET_STAGE[target]
    if stage == goal or (goal == Stage.APPROVED and stage == Stage.CV_READY):
        return "already_there"
    if _later(stage, goal):
        return "backwards"
    if target == "approved":
        return [EventType.APPROVED]
    if stage in PRE_APPLY:
        sent = [EventType.APPLIED_MANUALLY]
        return sent if target == "applied" else [*sent, EventType.REPLY_RECEIVED]
    return [EventType.REPLY_RECEIVED]  # de «Enviada» a «En proceso»


def _zone() -> ZoneInfo:
    from app.services.process import local_zone  # import diferido: process importa eventos

    return local_zone()


def _today() -> date:
    return utcnow().astimezone(_zone()).date()


def _sent_at(sent_on: date | None, now: datetime) -> datetime:
    """El momento que se anota para un envío del día `sent_on` (a mediodía, hora local)."""
    if sent_on is None or sent_on >= now.astimezone(_zone()).date():
        return now
    return datetime.combine(sent_on, time(12, 0), tzinfo=_zone()).astimezone(UTC)


def _skip(job: Job | None, job_id: int, stage: Stage | None, reason: SkipReason) -> ManualSkip:
    return ManualSkip(
        job_id=job_id,
        title=job.title if job else None,
        stage=stage,
        reason=reason,
        message=_MESSAGES[reason],
    )


def _validate(move: ManualMove) -> None:
    sends = move.target in ("applied", "in_process")
    if (move.sent_on is not None or move.channel is not None) and not sends:
        raise ValueError(
            "La fecha y el canal de envío solo se usan al mover a Enviada o En proceso."
        )
    if move.sent_on is not None and move.sent_on > _today():
        raise ValueError("La fecha de envío no puede ser futura.")
    if move.reason is not None and move.target != "discarded":
        raise ValueError("El motivo solo se usa al descartar.")
    if move.reason == "other" and not (move.note and move.note.strip()):
        raise ValueError("Con el motivo «other», hay que explicarlo en la nota.")
    if move.note is not None and move.target not in _CLOSING:
        raise ValueError("La nota solo se usa al cerrar la oferta.")


def move_jobs(session: Session, job_ids: Sequence[int], move: ManualMove) -> ManualMoveResult:
    """Mueve las ofertas a `move.target`. Cada oferta va en su propio punto de guardado: la que no
    se puede mover se salta con el motivo y no impide las demás."""
    _validate(move)
    unique = list(dict.fromkeys(job_ids))
    if not unique:
        raise ValueError("No hay ofertas que mover.")
    if len(unique) > MAX_JOBS:
        raise ValueError(f"Como mucho {MAX_JOBS} ofertas a la vez.")
    change_id = uuid4().hex[:16]
    result = ManualMoveResult(change_id=change_id, target=move.target, moved=[], skipped=[])
    note = move.note.strip() if move.note and move.note.strip() else None
    for job_id in unique:
        job = session.get(Job, job_id)
        previous = job_events(session, job_id) if job else []
        if job is None or not previous:
            result.skipped.append(_skip(job, job_id, None, "not_found"))
            continue
        state = project(previous)
        try:
            moved, adjusted = _move_one(session, job_id, state, previous, move, change_id, note)
        except InvalidTransitionError:
            result.skipped.append(_skip(job, job_id, state.stage, "conflict"))
            continue
        if isinstance(moved, str):
            result.skipped.append(_skip(job, job_id, state.stage, moved))
            continue
        result.moved.append(job_id)
        if adjusted:
            result.adjusted.append(job_id)
    return result


def _move_one(
    session: Session,
    job_id: int,
    state: ProjectionState,
    previous: list[Event],
    move: ManualMove,
    change_id: str,
    note: str | None,
) -> tuple[list[EventType] | SkipReason, bool]:
    now = utcnow()
    steps: list[EventType] = []
    stage = state.stage
    if stage == Stage.CLOSED:
        if move.target in _CLOSING:
            return "already_there", False
        if not move.reopen:
            return "closed", False
        steps.append(EventType.REOPENED)
        stage = apply_event(state, _Probe(EventType.REOPENED, now)).stage
    chain = _chain(stage, move.target)
    if chain == "already_there" and steps:
        chain = []  # reabrirla ya la deja en la etapa pedida (la que tenía al cerrarse)
    if isinstance(chain, str):
        return chain, False
    steps.extend(chain)

    last = max(_utc(e.occurred_at) for e in previous if EventType(e.type) not in _SOFT)
    sent_at = _sent_at(move.sent_on, now)
    # Un envío con fecha pasada se anota en su día solo si cae después de todo lo anotado y no
    # hay que reabrir antes; si no, ahora (y `sent_on` guarda el día de verdad).
    adjusted = False
    if sent_at < now and (sent_at <= last or steps[0] == EventType.REOPENED):
        sent_at, adjusted = now, True
    base: dict[str, Any] = {"manual": True, "change_id": change_id}
    with session.begin_nested():
        for step in steps:
            payload = dict(base)
            occurred_at: datetime | None = None
            if step == EventType.APPLIED_MANUALLY:
                from app.services.documents.service import selected_render_id

                # Ahora: `None`, y lo pone `record` (después de una reapertura recién anotada).
                occurred_at = sent_at if sent_at < now else None
                local_day = move.sent_on or _today()
                payload["sent_on"] = local_day.isoformat()
                payload["outside_app"] = True
                if move.channel:
                    payload["channel"] = move.channel
                render_id = selected_render_id(session, job_id)
                if render_id is not None:
                    payload["render_id"] = render_id
            elif step == EventType.DISCARDED:
                payload["reason"] = move.reason or "not_interested"
            if note and step in _CLOSING.values():
                payload["note"] = note
            event = events.record(
                session, job_id, step, Actor.USER, payload=payload, occurred_at=occurred_at
            )
            if step == EventType.APPLIED_MANUALLY and "render_id" in payload:
                # Solo hay algo que archivar si se envió un CV de la app.
                from app.services import application_archive

                application_archive.enqueue(session, job_id, event.id)
    return steps, adjusted


def change_events(session: Session, change_id: str) -> list[Event]:
    """Los eventos de un cambio manual, en orden de registro."""
    return list(
        session.scalars(
            select(Event)
            .where(Event.payload["change_id"].as_string() == change_id)
            .order_by(Event.id)
        )
    )


def undo_change(session: Session, change_id: str) -> ManualUndoResult:
    """Quita los eventos del cambio `change_id` y recalcula la etapa de cada oferta. Una oferta en
    la que después se anotó algo que solo encaja con el cambio (p. ej. una entrevista tras
    moverla a «Enviada») se queda como está y sale en `kept`."""
    found = change_events(session, change_id)
    if not found:
        raise ChangeNotFoundError("Ese cambio ya no se puede deshacer: no queda nada de él.")
    by_job: dict[int, set[int]] = {}
    for event in found:
        by_job.setdefault(event.job_id, set()).add(event.id)
    result = ManualUndoResult(change_id=change_id, restored=[], kept=[])
    for job_id, ids in by_job.items():
        history = job_events(session, job_id)
        remaining = [e for e in history if e.id not in ids]
        # Otro cambio manual posterior se apoya en este (p. ej. aprobarla y después enviarla):
        # deshacer el primero dejaría el segundo cojo. Se deja como está.
        later_manual = any(
            e.id > min(ids) and (e.payload or {}).get("manual") is True for e in remaining
        )
        try:
            if later_manual:
                raise InvalidTransitionError("Hay un cambio manual posterior.")
            project(remaining)
        except (InvalidTransitionError, ValueError):
            job = session.get(Job, job_id)
            stage = events.current_stage(session, job_id)
            result.kept.append(
                ManualSkip(
                    job_id=job_id,
                    title=job.title if job else None,
                    stage=stage,
                    reason="conflict",
                    message="Después se anotó algo que depende de este cambio: se deja como está.",
                )
            )
            continue
        with session.begin_nested():
            _drop_archive_tasks(session, ids)
            for event in found:
                if event.id in ids:
                    session.delete(event)
            session.flush()
            rebuild_projection(session, job_id)
        result.restored.append(job_id)
    return result


def _drop_archive_tasks(session: Session, event_ids: set[int]) -> None:
    """Quita de la cola el archivo de un envío que se deshace, si aún no corrió."""
    queued = session.scalars(
        select(Task).where(Task.kind == "archive_application", Task.status == "queued")
    )
    for task in queued:
        if (task.payload or {}).get("event_id") in event_ids:
            session.delete(task)
