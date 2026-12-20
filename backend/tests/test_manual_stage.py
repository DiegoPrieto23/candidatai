"""Fase 56.1: cambio manual de etapa, sin el agente, de una oferta o en lote, y «Deshacer»."""

from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.db import session_scope
from app.models import Job, Task
from app.models.base import utcnow
from app.schemas.llm_io import JobExtraction
from app.services import analytics, events, extractions, ingest, jobs, manual_stage
from app.services.manual_stage import ManualMove
from app.services.pipeline import Actor, EventType, Stage, job_events
from tests.agent_support import POSTING_TEXT, extraction

T0 = datetime(2026, 10, 1, 9, 0, tzinfo=UTC)
JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}


def _found(session: Session, job: Job, summary: bool = True, at: datetime = T0) -> None:
    payload = {"detail_level": "summary"} if summary else None
    events.record(session, job.id, EventType.FOUND, Actor.SYSTEM, payload=payload, occurred_at=at)


def _stage(session: Session, job: Job) -> Stage:
    return events.current_stage(session, job.id)


def test_pending_detail_straight_to_applied_without_agent(
    session: Session, make_job: Callable[..., Job]
) -> None:
    job = make_job()
    _found(session, job)
    result = manual_stage.move_jobs(session, [job.id], ManualMove(target="applied"))
    assert result.moved == [job.id] and result.skipped == []
    assert _stage(session, job) == Stage.APPLIED
    sent = job_events(session, job.id)[-1]
    assert sent.type == EventType.APPLIED_MANUALLY and sent.actor == "user"
    assert sent.payload["manual"] is True
    assert sent.payload["change_id"] == result.change_id
    assert sent.payload["outside_app"] is True
    assert "render_id" not in sent.payload  # sin CV de la app
    # Sin CV no hay nada que archivar.
    assert not session.scalars(select(Task).where(Task.kind == "archive_application")).all()


def test_in_process_records_the_minimum_chain(
    session: Session, make_job: Callable[..., Job]
) -> None:
    job = make_job()
    _found(session, job, summary=False)
    manual_stage.move_jobs(session, [job.id], ManualMove(target="in_process"))
    assert _stage(session, job) == Stage.IN_PROCESS
    types = [e.type for e in job_events(session, job.id)]
    assert types[1:] == ["applied_manually", "reply_received"]


def test_approve_before_reading_and_read_later_keeps_it_approved(
    session: Session, make_job: Callable[..., Job]
) -> None:
    job = make_job()
    _found(session, job, summary=False)
    manual_stage.move_jobs(session, [job.id], ManualMove(target="approved"))
    assert _stage(session, job) == Stage.APPROVED
    extractions.save_extraction(session, job.id, JobExtraction.model_validate(extraction()))
    assert _stage(session, job) == Stage.APPROVED


def test_sent_job_can_still_be_read_and_stays_sent(
    session: Session, make_job: Callable[..., Job]
) -> None:
    job = make_job()
    _found(session, job, summary=False)
    manual_stage.move_jobs(session, [job.id], ManualMove(target="applied"))
    extractions.save_extraction(session, job.id, JobExtraction.model_validate(extraction()))
    assert _stage(session, job) == Stage.APPLIED


def test_batch_moves_what_it_can_and_explains_the_rest(
    session: Session, make_job: Callable[..., Job]
) -> None:
    fresh, sent, interviewing, discarded = (make_job(f"Oferta {i}") for i in range(4))
    for job in (fresh, sent, interviewing, discarded):
        _found(session, job, summary=False)
    events.add_user_event(session, sent.id, "applied_manually")
    events.add_user_event(session, interviewing.id, "applied_manually")
    events.add_user_event(session, interviewing.id, "interview_scheduled")
    events.add_user_event(session, discarded.id, "discarded", reason="not_interested")

    ids = [fresh.id, sent.id, interviewing.id, discarded.id, 99_999, fresh.id]
    result = manual_stage.move_jobs(session, ids, ManualMove(target="applied"))
    assert result.moved == [fresh.id]
    reasons = {s.job_id: s.reason for s in result.skipped}
    assert reasons == {
        sent.id: "already_there",
        interviewing.id: "backwards",
        discarded.id: "closed",  # un lote no reabre las cerradas
        99_999: "not_found",
    }
    # Pidiéndolo (el menú de esa oferta), se reabre antes de moverla.
    result = manual_stage.move_jobs(
        session, [discarded.id], ManualMove(target="applied", reopen=True)
    )
    assert result.moved == [discarded.id]
    assert [e.type for e in job_events(session, discarded.id)][-2:] == [
        "reopened",
        "applied_manually",
    ]
    assert _stage(session, discarded) == Stage.APPLIED


def test_closing_targets(session: Session, make_job: Callable[..., Job]) -> None:
    fresh, sent = make_job("A"), make_job("B")
    for job in (fresh, sent):
        _found(session, job, summary=False)
    events.add_user_event(session, sent.id, "applied_manually")

    result = manual_stage.move_jobs(session, [fresh.id, sent.id], ManualMove(target="discarded"))
    assert result.moved == [fresh.id]
    assert result.skipped[0].reason == "not_allowed"  # una enviada no se descarta
    assert job_events(session, fresh.id)[-1].payload["reason"] == "not_interested"

    result = manual_stage.move_jobs(session, [sent.id], ManualMove(target="rejected"))
    assert result.moved == [sent.id]
    assert _stage(session, sent) == Stage.CLOSED


def test_sent_on_in_the_past(session: Session, make_job: Callable[..., Job]) -> None:
    now = utcnow()
    found_at = now - timedelta(days=10)
    before, after = make_job("Antes"), make_job("Después")
    _found(session, before, at=found_at)
    _found(session, after, at=found_at)

    day_after_found = (now - timedelta(days=3)).date()
    result = manual_stage.move_jobs(
        session, [after.id], ManualMove(target="applied", sent_on=day_after_found)
    )
    assert result.adjusted == []
    sent = job_events(session, after.id)[-1]
    assert sent.occurred_at.date() == day_after_found
    assert sent.payload["sent_on"] == day_after_found.isoformat()

    # Enviada antes de que la app la encontrara: se anota ahora y se guarda el día de verdad.
    long_ago = (now - timedelta(days=30)).date()
    result = manual_stage.move_jobs(
        session, [before.id], ManualMove(target="applied", sent_on=long_ago)
    )
    assert result.adjusted == [before.id]
    sent = job_events(session, before.id)[-1]
    assert sent.payload["sent_on"] == long_ago.isoformat()
    assert _stage(session, before) == Stage.APPLIED


@pytest.mark.parametrize(
    "move",
    [
        {"target": "applied", "sent_on": date(2999, 1, 1)},
        {"target": "approved", "sent_on": date(2026, 1, 1)},
        {"target": "applied", "reason": "skills"},
        {"target": "discarded", "reason": "other"},
    ],
)
def test_invalid_requests(
    session: Session, make_job: Callable[..., Job], move: dict[str, object]
) -> None:
    job = make_job()
    _found(session, job)
    with pytest.raises(ValueError):
        manual_stage.move_jobs(session, [job.id], ManualMove.model_validate(move))


def test_undo_restores_every_job(session: Session, make_job: Callable[..., Job]) -> None:
    a, b = make_job("A"), make_job("B")
    for job in (a, b):
        _found(session, job)
    before = [len(job_events(session, j.id)) for j in (a, b)]
    result = manual_stage.move_jobs(session, [a.id, b.id], ManualMove(target="in_process"))
    undone = manual_stage.undo_change(session, result.change_id)
    assert sorted(undone.restored) == sorted([a.id, b.id]) and undone.kept == []
    assert [_stage(session, j) for j in (a, b)] == [Stage.PENDING_DETAIL] * 2
    assert [len(job_events(session, j.id)) for j in (a, b)] == before
    with pytest.raises(LookupError):
        manual_stage.undo_change(session, result.change_id)


def test_undo_reopened_discard_closes_it_again(
    session: Session, make_job: Callable[..., Job]
) -> None:
    job = make_job()
    _found(session, job, summary=False)
    events.add_user_event(session, job.id, "discarded", reason="skills")
    result = manual_stage.move_jobs(session, [job.id], ManualMove(target="approved", reopen=True))
    manual_stage.undo_change(session, result.change_id)
    assert _stage(session, job) == Stage.CLOSED


def test_undo_keeps_a_job_with_something_newer_that_depends_on_it(
    session: Session, make_job: Callable[..., Job]
) -> None:
    kept, plain = make_job("A"), make_job("B")
    for job in (kept, plain):
        _found(session, job)
    result = manual_stage.move_jobs(session, [kept.id, plain.id], ManualMove(target="applied"))
    events.add_user_event(session, kept.id, "interview_scheduled")
    undone = manual_stage.undo_change(session, result.change_id)
    assert undone.restored == [plain.id]
    assert [k.job_id for k in undone.kept] == [kept.id]
    assert _stage(session, kept) == Stage.IN_PROCESS


def test_manual_sends_count_in_the_funnel(session: Session, make_job: Callable[..., Job]) -> None:
    a, b = make_job("A"), make_job("B")
    for job in (a, b):
        _found(session, job)
    manual_stage.move_jobs(session, [a.id], ManualMove(target="applied"))
    manual_stage.move_jobs(session, [b.id], ManualMove(target="in_process"))
    steps = {s.step: s.count for s in analytics.get_funnel_stats(session).steps}
    assert steps["applied"] == 2
    assert analytics.get_calibration(session).total.applied == 2


def test_a_moved_job_does_not_come_back_on_the_next_search(session: Session) -> None:
    """La misma oferta que vuelve en otra búsqueda (misma URL o misma huella) no crea otra ni la
    devuelve a «Por completar»: sigue en la etapa a la que la moviste."""
    first = ingest.add_from_text(
        session, "Data Engineer", "Nimbus", POSTING_TEXT, url="https://example.com/o/1"
    )
    manual_stage.move_jobs(session, [first.job_id], ManualMove(target="applied"))
    by_url = ingest.add_from_text(
        session, "Data Engineer", "Nimbus", POSTING_TEXT, url="https://example.com/o/1"
    )
    by_fingerprint = ingest.add_from_text(session, "Data Engineer", "Nimbus", POSTING_TEXT)
    for again in (by_url, by_fingerprint):
        assert not again.created
        assert again.job_id == first.job_id or again.duplicate_of == first.job_id
    assert events.current_stage(session, first.job_id) == Stage.APPLIED


def test_matching_ids_follows_the_inbox_filters(
    session: Session, make_job: Callable[..., Job]
) -> None:
    detail = [make_job(f"Data {i}") for i in range(3)]
    other = make_job("Cocinero")
    for job in (*detail, other):
        _found(session, job)
    assert jobs.matching_ids(session, stage="pending_detail") == [j.id for j in (*detail, other)]
    assert jobs.matching_ids(session, stage="pending_detail", q="data") == [j.id for j in detail]
    assert jobs.matching_ids(session, stage="applied") == []


@pytest.fixture
def client() -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app()) as client:
        yield client


def test_api_moves_by_filter_and_undoes_only_from_the_ui(client: TestClient) -> None:
    with session_scope() as session:
        added = [
            ingest.add_from_text(session, f"Data {i}", "Nimbus", POSTING_TEXT).job_id
            for i in range(3)
        ]
    body = {"target": "applied", "filter": {"stage": "pending_extraction", "q": "data"}}
    other_site = {"Origin": "https://evil.example", "Content-Type": "application/json"}
    assert client.post("/jobs/stage", json=body, headers=other_site).status_code == 403
    moved = client.post("/jobs/stage", json=body, headers=JSON)
    assert moved.status_code == 200, moved.text
    assert sorted(moved.json()["moved"]) == sorted(added)
    assert client.get("/jobs", params={"stage": "applied"}).json()["total"] == 3

    both = {"target": "applied", "job_ids": added, "filter": {"stage": "applied"}}
    assert client.post("/jobs/stage", json=both, headers=JSON).status_code == 422

    undo = {"change_id": moved.json()["change_id"]}
    undone = client.post("/jobs/stage/undo", json=undo, headers=JSON)
    assert undone.status_code == 200, undone.text
    assert client.get("/jobs", params={"stage": "pending_extraction"}).json()["total"] == 3
    assert client.post("/jobs/stage/undo", json=undo, headers=JSON).status_code == 404


def test_reopen_to_the_stage_it_had_when_closed(
    session: Session, make_job: Callable[..., Job]
) -> None:
    job = make_job()
    _found(session, job, summary=False)
    events.add_user_event(session, job.id, "applied_manually")
    events.add_user_event(session, job.id, "interview_scheduled")
    events.add_user_event(session, job.id, "rejected")
    result = manual_stage.move_jobs(session, [job.id], ManualMove(target="in_process", reopen=True))
    assert result.moved == [job.id]
    assert job_events(session, job.id)[-1].type == "reopened"
    assert _stage(session, job) == Stage.IN_PROCESS


def test_undo_keeps_a_job_with_a_later_manual_change(
    session: Session, make_job: Callable[..., Job]
) -> None:
    job = make_job()
    _found(session, job, summary=False)
    first = manual_stage.move_jobs(session, [job.id], ManualMove(target="approved"))
    manual_stage.move_jobs(session, [job.id], ManualMove(target="applied"))
    undone = manual_stage.undo_change(session, first.change_id)
    assert undone.restored == [] and [k.job_id for k in undone.kept] == [job.id]
    assert _stage(session, job) == Stage.APPLIED


def test_past_send_date_ignores_later_automatic_checks(
    session: Session, make_job: Callable[..., Job]
) -> None:
    now = utcnow()
    job = make_job()
    _found(session, job, summary=False, at=now - timedelta(days=10))
    events.record(
        session,
        job.id,
        EventType.CLOSURE_SUSPECTED,
        Actor.SYSTEM,
        payload={"reason": "stale"},
        occurred_at=now - timedelta(hours=1),
    )
    day = (now - timedelta(days=4)).date()
    result = manual_stage.move_jobs(session, [job.id], ManualMove(target="applied", sent_on=day))
    assert result.adjusted == []
    sent = next(e for e in job_events(session, job.id) if e.type == "applied_manually")
    assert sent.occurred_at.date() == day
