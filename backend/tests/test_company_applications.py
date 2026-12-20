"""«Ya hay candidaturas en esta empresa» (fase 57.2)."""

from collections.abc import Callable, Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.main import create_app
from app.core import migrations
from app.core.db import session_scope
from app.models import Job
from app.services import company_applications, events, ingest, jobs, manual_stage
from app.services.events import JobNotFoundError
from app.services.manual_stage import ManualMove
from app.services.pipeline import Actor, EventType, Stage
from tests.agent_support import POSTING_TEXT

MakeIn = Callable[..., Job]


@pytest.fixture
def make_in(session: Session, make_job: Callable[..., Job]) -> MakeIn:
    """Una oferta de la empresa `company` (por su nombre tal cual llega) en la etapa `target`."""

    def _make(company: str, title: str, target: str | None = None) -> Job:
        job = make_job(title)
        job.company_id = ingest.get_or_create_company(session, company).id
        events.record(session, job.id, EventType.FOUND, Actor.SYSTEM)
        if target is not None:
            result = manual_stage.move_jobs(session, [job.id], ManualMove(target=target))  # type: ignore[arg-type]
            assert result.moved == [job.id], result.skipped
        session.flush()
        return job

    return _make


def test_same_company_by_normalized_name_split_into_active_and_closed(
    session: Session, make_in: MakeIn
) -> None:
    current = make_in("Ácme Analytics, S.L.", "Analytics Engineer")
    sent = make_in("ACME ANALYTICS S.A.", "Data Engineer", "applied")
    process = make_in("Acme Analytics", "BI Developer", "in_process")
    preparing = make_in("acme analytics, sl", "ML Engineer", "approved")
    rejected = make_in("Acme Analytics Inc.", "Data Analyst", "rejected")
    make_in("Acme Analytics", "Descartada al revisar", "discarded")
    make_in("Acme Analytics", "Sin revisar")
    make_in("Globex", "Otra empresa", "applied")

    result = company_applications.for_job(session, current.id)
    assert result.company == "Ácme Analytics, S.L."  # el nombre con el que se dio de alta
    assert {a.job_id for a in result.active} == {sent.id, process.id, preparing.id}
    assert [a.job_id for a in result.closed] == [rejected.id]
    assert result.closed[0].closed_by == EventType.REJECTED
    by_id = {a.job_id: a for a in result.active}
    assert by_id[preparing.id].stage == Stage.APPROVED and by_id[preparing.id].applied_at is None
    assert by_id[process.id].stage == Stage.IN_PROCESS
    assert all(a.closed_by is None for a in result.active)


def test_own_job_and_its_duplicates_do_not_count(session: Session, make_in: MakeIn) -> None:
    current = make_in("Acme", "Data Engineer", "applied")
    copy = make_in("Acme", "Data Engineer", "applied")
    copy.duplicate_of = current.id
    original = make_in("Acme", "Data Engineer (original)", "in_process")
    current.duplicate_of = original.id
    session.flush()
    assert company_applications.for_job(session, current.id).active == []
    assert company_applications.active_counts(session, [current.id]) == {}


def test_nothing_when_company_has_no_applications(session: Session, make_in: MakeIn) -> None:
    current = make_in("Acme", "Data Engineer")
    make_in("Acme", "Descartada", "discarded")
    result = company_applications.for_job(session, current.id)
    assert result.active == [] and result.closed == []


def test_unknown_job(session: Session) -> None:
    with pytest.raises(JobNotFoundError):
        company_applications.for_job(session, 999)


def test_active_counts_exclude_the_job_itself(session: Session, make_in: MakeIn) -> None:
    new = make_in("Acme", "Analytics Engineer")
    sent = make_in("Acme S.L.", "Data Engineer", "applied")
    process = make_in("ACME", "BI Developer", "in_process")
    make_in("Acme", "Data Analyst", "rejected")
    alone = make_in("Globex", "Solo una", "applied")
    counts = company_applications.active_counts(session, [new.id, sent.id, process.id, alone.id])
    assert counts == {new.id: 2, sent.id: 1, process.id: 1}
    assert company_applications.active_counts(session, []) == {}


def test_listing_rows_carry_the_count(session: Session, make_in: MakeIn) -> None:
    new = make_in("Acme", "Analytics Engineer")
    make_in("Acme", "Data Engineer", "applied")
    page = jobs.search_jobs(session, limit=50)
    rows = {row.id: row for row in page.items}
    assert rows[new.id].company_active == 1


def test_get_match_carries_company_applications(
    session: Session, make_in: MakeIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.services.matching import service as matching

    new = make_in("Acme", "Analytics Engineer")
    sent = make_in("Acme", "Data Engineer", "applied")
    base: Any = matching.MatchView.model_construct(signals=[], answered_questions=[])
    monkeypatch.setattr(matching, "current_match", lambda _s, _j: None)
    monkeypatch.setattr(matching, "_view", lambda _m, _ms: base)
    monkeypatch.setattr(matching, "_matches", lambda _s, _j: [])
    view = matching.get_match(session, new.id)
    assert view.company_applications is not None
    assert [a.job_id for a in view.company_applications.active] == [sent.id]


@pytest.fixture
def client() -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app()) as client:
        yield client


def test_api_route(client: TestClient) -> None:
    with session_scope() as session:
        new = ingest.add_from_text(session, "Analytics Engineer", "Acme", POSTING_TEXT).job_id
        sent = ingest.add_from_text(session, "Data Engineer", "ACME S.L.", POSTING_TEXT).job_id
        manual_stage.move_jobs(session, [sent], ManualMove(target="applied"))
    response = client.get(f"/jobs/{new}/company-applications")
    assert response.status_code == 200
    body = response.json()
    assert body["company"] == "Acme"
    assert [a["job_id"] for a in body["active"]] == [sent]
    assert body["active"][0]["stage"] == "applied"
    assert client.get("/jobs/999/company-applications").status_code == 404
