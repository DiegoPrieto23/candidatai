"""Resumen de una valoración en segundo plano: lo calcula la app con lo que guardó la ejecución."""

from collections.abc import Iterator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agent_interface.registry import CallContext
from app.agent_interface.runner import call_tool
from app.agent_interface.tools import TOOLS_BY_NAME
from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.db import session_scope
from app.models import AgentRun, Event, Match, McpCall, ProfileVersion
from app.models.base import utcnow
from app.services import assessment_summary
from app.services.agent_permissions import RUN_ENV
from app.services.pipeline import EventType, Stage
from tests.test_agent_tasks import job

UI = {"Origin": UI_ORIGIN}


def run(session: Session, action: str = "process-jobs") -> int:
    row = AgentRun(
        action=action,
        agent="claude",
        status="done",
        prompt="x",
        command=[],
        unset_env=[],
        output_format="claude-stream-json",
        progress=[],
        questions=[],
        cancel_requested=False,
        started_at=utcnow() - timedelta(minutes=5),
    )
    session.add(row)
    session.flush()
    return row.id


def call(session: Session, run_id: int, tool: str, job_id: int, ok: bool = True) -> None:
    session.add(McpCall(channel="mcp", tool=tool, ok=ok, job_id=job_id, run_id=run_id))
    session.flush()


def event(
    session: Session, job_id: int, kind: EventType, actor: str = "system", ago: int = 0
) -> None:
    """`ago`: minutos antes de ahora (la ejecución de ejemplo empezó hace 5)."""
    at = utcnow() - timedelta(minutes=ago)
    session.add(Event(job_id=job_id, type=kind.value, actor=actor, occurred_at=at, recorded_at=at))
    session.flush()


def assessed(session: Session, job_id: int, verdict: str) -> None:
    profile = ProfileVersion(data={}, content_hash=f"resumen-{job_id}")
    session.add(profile)
    session.flush()
    session.add(
        Match(
            job_id=job_id,
            profile_version_id=profile.id,
            hard_filters={},
            score=60,
            breakdown={},
            assessment={"verdict": verdict, "questions_for_user": []},
        )
    )
    session.flush()


def counts(summary: assessment_summary.AssessmentSummary) -> dict[str, int]:
    return {group.key: group.count for group in summary.groups}


def test_each_job_falls_in_one_group(session: Session) -> None:
    run_id = run(session)
    strong, weak, possible = (job(session, Stage.PENDING_TRIAGE, t) for t in ("A", "B", "C"))
    filtered = job(session, Stage.CLOSED, "Filtrada")
    broken = job(session, Stage.PENDING_EXTRACTION, "Rota")
    skipped = job(session, Stage.PENDING_TRIAGE, "Baja")
    discarded = job(session, Stage.CLOSED, "Descartada")
    for job_id in (strong, weak, possible, filtered, skipped, discarded):
        call(session, run_id, "save_extraction", job_id)
    call(session, run_id, "save_extraction", broken, ok=False)
    for job_id, verdict in ((strong, "strong"), (weak, "weak"), (possible, "possible")):
        assessed(session, job_id, verdict)
        call(session, run_id, "save_fit_assessment", job_id)
    call(session, run_id, "get_match", skipped)  # bajo el umbral: solo se consultó
    event(session, filtered, EventType.HARD_FILTER_FAILED)
    event(session, discarded, EventType.DISCARDED, actor="user")
    event(session, weak, EventType.INJECTION_SUSPECTED)

    summary = assessment_summary.summarize(session, run_id)
    assert counts(summary) == {
        "strong": 1,
        "possible": 1,
        "weak": 1,
        "skipped": 1,
        "filtered": 1,
        "discarded": 1,
        "failed": 1,
    }
    # En el orden de la gráfica: primero lo que encaja.
    assert [g.key for g in summary.groups][:3] == ["strong", "possible", "weak"]
    assert (summary.read, summary.total) == (6, 7)
    assert summary.injection is not None and summary.injection.job_ids == [weak]
    by_key = {g.key: g.job_ids for g in summary.groups}
    assert by_key["filtered"] == [filtered] and by_key["failed"] == [broken]


def test_another_run_does_not_mix(session: Session) -> None:
    """Dos ejecuciones a la vez: cada una cuenta solo sus llamadas."""
    mine, other = run(session), run(session, "assess-fit")
    first, second = (
        job(session, Stage.PENDING_TRIAGE, "Uno"),
        job(session, Stage.PENDING_TRIAGE, "Dos"),
    )
    assessed(session, first, "strong")
    assessed(session, second, "weak")
    call(session, mine, "save_fit_assessment", first)
    call(session, other, "save_fit_assessment", second)
    session.add(McpCall(channel="mcp", tool="save_fit_assessment", ok=True, job_id=second))
    assert counts(assessment_summary.summarize(session, mine)) == {"strong": 1}
    assert counts(assessment_summary.summarize(session, other)) == {"weak": 1}


def test_a_retry_that_worked_is_not_a_failure(session: Session) -> None:
    run_id = run(session)
    job_id = job(session, Stage.PENDING_TRIAGE)
    call(session, run_id, "save_extraction", job_id, ok=False)
    call(session, run_id, "save_extraction", job_id)
    assert counts(assessment_summary.summarize(session, run_id)) == {"skipped": 1}


def test_what_happened_before_the_run_does_not_count(session: Session) -> None:
    """Una oferta que cerraron los filtros en una ejecución anterior y esta solo consultó."""
    run_id = run(session)
    old = job(session, Stage.CLOSED, "Vieja")
    call(session, run_id, "get_extraction", old)
    event(session, old, EventType.HARD_FILTER_FAILED, ago=60)
    event(session, old, EventType.DISCARDED, actor="user", ago=60)
    assert assessment_summary.summarize(session, run_id).groups == []


def test_discarded_before_being_assessed(session: Session) -> None:
    run_id = run(session)
    job_id = job(session, Stage.CLOSED)
    call(session, run_id, "save_extraction", job_id)
    event(session, job_id, EventType.DISCARDED, actor="user")
    assert counts(assessment_summary.summarize(session, run_id)) == {"discarded": 1}


def test_only_assessments_have_a_summary(session: Session) -> None:
    run_id = run(session, "generate-cv")
    with pytest.raises(assessment_summary.SummaryUnavailable):
        assessment_summary.summarize(session, run_id)
    with pytest.raises(assessment_summary.SummaryUnavailable):
        assessment_summary.summarize(session, 9999)


@pytest.fixture
def client() -> Iterator[TestClient]:
    migrations.upgrade()  # con la migración de `mcp_calls.run_id`
    with TestClient(create_app()) as client:
        yield client


def test_api_summary_and_inbox_by_ids(client: TestClient) -> None:
    with session_scope() as session:
        run_id = run(session)
        keep = job(session, Stage.PENDING_TRIAGE, "Sí")
        other = job(session, Stage.PENDING_TRIAGE, "No")
        assessed(session, keep, "possible")
        call(session, run_id, "save_fit_assessment", keep)

    body = client.get(f"/agent/runs/{run_id}/assessment-summary", headers=UI).json()
    assert body["groups"] == [{"key": "possible", "count": 1, "job_ids": [keep]}]
    # Cada fila lleva a la Bandeja con solo esas ofertas.
    page = client.get(f"/jobs?ids={keep}", headers=UI).json()
    assert [item["id"] for item in page["items"]] == [keep]
    assert other not in [item["id"] for item in page["items"]]
    missing = client.get(f"/agent/runs/{run_id + 1}/assessment-summary", headers=UI)
    assert missing.status_code == 404
    too_many = "&".join(f"ids={n}" for n in range(1, 502))
    assert client.get(f"/jobs?{too_many}", headers=UI).status_code == 422


def test_calls_from_a_run_carry_its_id(monkeypatch: pytest.MonkeyPatch) -> None:
    """El servidor MCP y la CLI heredan `CAI_RUN_ID` de la ejecución: cada llamada lo guarda."""
    migrations.upgrade()
    ctx = CallContext(channel="mcp", client_name="test")
    monkeypatch.setenv(RUN_ENV, "41")
    call_tool(TOOLS_BY_NAME["get_status"], {}, ctx)
    monkeypatch.delenv(RUN_ENV)
    call_tool(TOOLS_BY_NAME["get_status"], {}, ctx)
    with session_scope() as session:
        rows = session.scalars(select(McpCall.run_id).order_by(McpCall.id)).all()
    assert rows[-2:] == [41, None]
