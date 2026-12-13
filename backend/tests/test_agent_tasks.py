"""El aviso de lo que lanzan los botones: la app sabe cómo va por lo que el agente guarda."""

from collections.abc import Iterator
from datetime import timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.db import session_scope
from app.models import (
    AgentRun,
    AgentTask,
    Application,
    Company,
    Job,
    Match,
    McpCall,
    ProfileVersion,
    Source,
)
from app.models.base import utcnow
from app.services import agent_launch, agent_tasks, assess_threshold
from app.services.matching import service as matching
from app.services.pipeline import Stage

UI = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}


def call(session: Session, tool: str, ok: bool = True, job_id: int | None = None) -> None:
    session.add(McpCall(channel="mcp", tool=tool, ok=ok, job_id=job_id))
    session.flush()


def job(session: Session, stage: Stage = Stage.PENDING_EXTRACTION, title: str = "Analista") -> int:
    source = Source(kind="manual", name=f"src-{title}", active=True, config={})
    company = Company(name="Acme", normalized_name=f"acme-{title}")
    session.add_all([source, company])
    session.flush()
    row = Job(
        source_id=source.id,
        company_id=company.id,
        title=title,
        url=f"https://example.com/{title}",
        raw_text="texto",
        fingerprint=title,
    )
    session.add(row)
    session.flush()
    session.add(Application(job_id=row.id, stage=stage, last_event_at=utcnow()))
    session.flush()
    return row.id


def seen(session: Session) -> agent_tasks.AgentTaskView:
    tasks = agent_tasks.current(session).tasks
    assert len(tasks) == 1
    return tasks[0]


def test_a_single_result_finishes_it(session: Session) -> None:
    job_id = job(session)
    agent_tasks.start(session, "research-company", job_id)
    view = seen(session)
    assert (view.status, view.outcome, view.total) == ("running", None, 0)
    assert view.subject == "Analista · Acme"

    call(session, "get_extraction", job_id=job_id)  # leer no es terminar
    assert seen(session).status == "running"
    call(session, "save_company_research", ok=False, job_id=job_id)  # ni guardar mal
    assert seen(session).status == "running"

    call(session, "save_company_research", job_id=job_id)
    view = seen(session)
    assert (view.status, view.outcome) == ("finished", "done")
    assert view.finished_at is not None


def test_saving_another_job_does_not_finish_it(session: Session) -> None:
    job_id, other = job(session), job(session, title="Otra")
    agent_tasks.start(session, "research-company", job_id)
    call(session, "save_company_research", job_id=other)
    assert seen(session).status == "running"


def test_saving_before_the_button_does_not_count(session: Session) -> None:
    job_id = job(session)
    session.add(
        McpCall(
            channel="mcp",
            tool="save_company_research",
            ok=True,
            job_id=job_id,
            called_at=utcnow() - timedelta(hours=1),
        )
    )
    agent_tasks.start(session, "research-company", job_id)
    assert seen(session).status == "running"


def test_a_batch_counts_against_what_was_pending(session: Session) -> None:
    first, second = job(session, title="Uno"), job(session, title="Dos")
    agent_tasks.start(session, "process-jobs")
    view = seen(session)
    # Una sola tarea para leer y valorar: cuenta ofertas, y una solo leída aún no ha terminado.
    assert (view.total, view.done, view.status) == (2, 0, "running")

    call(session, "save_extraction", job_id=first)
    view = seen(session)
    assert (view.done, view.status) == (0, "running")

    call(session, "save_extraction", job_id=second)
    call(session, "save_fit_assessment", job_id=first)
    view = seen(session)
    assert (view.done, view.status) == (1, "running")

    call(session, "save_fit_assessment", job_id=second)
    view = seen(session)
    assert (view.done, view.status, view.outcome) == (2, "finished", "done")


def test_a_read_job_that_will_not_be_assessed_is_finished(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    closed, low = job(session, title="Filtrada"), job(session, title="Floja")
    high = job(session, title="Buena")
    run = _run(session, closed)
    agent_tasks.start(session, "process-jobs", run_id=run.id)
    stages = {closed: Stage.CLOSED, low: Stage.PENDING_TRIAGE, high: Stage.PENDING_TRIAGE}
    for job_id, stage in stages.items():
        call(session, "save_extraction", job_id=job_id)
        session.scalars(select(Application).where(Application.job_id == job_id)).one().stage = stage
    session.flush()
    scores = {low: 10, high: 90}
    monkeypatch.setattr(matching, "latest_scores", lambda _s, ids: {i: scores[i] for i in ids})
    # La cerraron los filtros y la otra no llega al umbral: solo queda una por valorar.
    assert (seen(session).total, seen(session).done) == (3, 2)
    call(session, "save_fit_assessment", job_id=high)
    call(session, "save_fit_assessment", job_id=high)  # repetida: sigue siendo una oferta
    assert seen(session).done == 3
    # En una ventana no hay umbral: la floja también se valora.
    agent_tasks.start(session, "process-jobs")
    row = session.scalars(select(AgentTask).order_by(AgentTask.id.desc())).first()
    assert row is not None
    saved = list(session.scalars(select(McpCall).where(McpCall.tool == "save_extraction")))
    assert agent_tasks._finished_jobs(session, row, saved) == 1


def test_process_jobs_leaves_out_the_ones_already_to_review(session: Session) -> None:
    job(session, title="Nueva")
    job(session, Stage.PENDING_TRIAGE, title="Ya leída")
    agent_tasks.start(session, "process-jobs")
    assert seen(session).total == 1  # solo la nueva


def test_assessing_the_ones_to_review_counts_only_the_unassessed(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan = assess_threshold.AssessPlan(threshold=45, eligible=[1, 2], skipped={3: 41})
    monkeypatch.setattr(assess_threshold, "plan", lambda _session: plan)
    assert agent_tasks._pending(session, "assess-fit", background=True) == 2
    assert agent_tasks._pending(session, "assess-fit", background=False) == 3  # sin umbral


def assessed(session: Session, job_id: int, questions: list[str]) -> None:
    profile = ProfileVersion(data={}, content_hash=f"tareas-{job_id}")
    session.add(profile)
    session.flush()
    assessment = {"verdict": "possible", "questions_for_user": questions}
    session.add(
        Match(
            job_id=job_id,
            profile_version_id=profile.id,
            hard_filters={},
            score=70,
            breakdown={},
            assessment=assessment,
        )
    )
    session.flush()


def test_assessing_counts_the_jobs_left_with_questions(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Fase 54.1: «Ofertas valoradas · N con preguntas pendientes», sin parar la valoración."""
    asks, clear = (
        job(session, Stage.PENDING_TRIAGE, "Uno"),
        job(session, Stage.PENDING_TRIAGE, "Dos"),
    )
    plan = assess_threshold.AssessPlan(threshold=45, eligible=[asks, clear], skipped={})
    monkeypatch.setattr(assess_threshold, "plan", lambda _session: plan)
    agent_tasks.start(session, "assess-fit")
    assessed(session, asks, ["¿Hay experiencia con Databricks?"])
    assessed(session, clear, [])
    call(session, "save_fit_assessment", job_id=asks)
    call(session, "save_fit_assessment", job_id=clear)
    view = seen(session)
    assert (view.status, view.outcome, view.questions) == ("finished", "done", 1)


def test_only_assessing_tasks_count_questions(session: Session) -> None:
    job_id = job(session, Stage.APPROVED)
    agent_tasks.start(session, "research-company", job_id)
    assessed(session, job_id, ["¿Algo?"])
    call(session, "save_fit_assessment", job_id=job_id)
    assert seen(session).questions == 0


def test_the_agent_can_close_it_early(session: Session) -> None:
    job(session, Stage.PENDING_TRIAGE)
    agent_tasks.start(session, "assess-fit")
    result = agent_tasks.finish(session, "assess-fit", "done")
    assert result.closed is True
    assert (seen(session).status, seen(session).outcome) == ("finished", "done")


def test_finish_by_skill_reaches_the_single_job_variant(session: Session) -> None:
    agent_tasks.start(session, "assess-fit-job", job(session))
    assert agent_tasks.finish(session, "assess-fit", "stopped").closed is True
    assert seen(session).outcome == "stopped"


def test_finish_without_a_notice_is_not_an_error(session: Session) -> None:
    assert agent_tasks.finish(session, "process-jobs", "done").closed is False


def test_declining_a_correction_closes_it_as_stopped(session: Session) -> None:
    job_id = job(session, Stage.CV_READY)
    agent_tasks.start(session, "correct-cv", job_id)
    call(session, "decline_cv_correction", job_id=job_id)
    assert seen(session).outcome == "stopped"


def test_no_news_for_a_long_time_is_stale(session: Session) -> None:
    agent_tasks.start(session, "research-company", job(session))
    row = session.query(AgentTask).one()
    row.started_at = utcnow() - agent_tasks.STALE_AFTER - timedelta(minutes=1)
    session.flush()
    assert seen(session).status == "stale"


def test_recent_activity_keeps_it_running(session: Session) -> None:
    agent_tasks.start(session, "research-company", job(session))
    row = session.query(AgentTask).one()
    row.started_at = utcnow() - agent_tasks.STALE_AFTER - timedelta(minutes=1)
    session.add(McpCall(channel="mcp", tool="get_extraction", ok=True))
    # La llamada es de ahora: el agente sigue vivo aunque lleve mucho tiempo.
    session.flush()
    assert seen(session).status == "running"


@pytest.mark.parametrize(
    ("status", "outcome"),
    [("done", "done"), ("needs_user", "needs_user"), ("failed", "failed"), ("timeout", "failed")],
)
def test_background_follows_its_run(session: Session, status: str, outcome: str) -> None:
    job_id = job(session)
    run = AgentRun(
        action="generate-cv",
        job_id=job_id,
        agent="claude",
        status="running",
        prompt="x",
        command=[],
        unset_env=[],
        output_format="claude-stream-json",
        progress=[],
        questions=[],
        cancel_requested=False,
    )
    session.add(run)
    session.flush()
    agent_tasks.start(session, "generate-cv", job_id, run_id=run.id)
    view = seen(session)
    assert (view.background, view.status) == (True, "running")

    run.status = status
    session.flush()
    assert (seen(session).status, seen(session).outcome) == ("finished", outcome)


def _run(session: Session, job_id: int, status: str = "running") -> AgentRun:
    run = AgentRun(
        action="generate-cv",
        job_id=job_id,
        agent="claude",
        status=status,
        prompt="x",
        command=[],
        unset_env=[],
        output_format="claude-stream-json",
        progress=[],
        questions=[],
        cancel_requested=False,
    )
    session.add(run)
    session.flush()
    return run


def test_stopping_a_background_run_from_the_notice(session: Session) -> None:
    """Fase 47.4: el aviso lleva su ejecución; «Detener» la cancela con `agent_runs.cancel`."""
    from app.services import agent_runs

    job_id = job(session)
    run = _run(session, job_id)
    agent_tasks.start(session, "generate-cv", job_id, run_id=run.id)
    view = seen(session)
    assert (view.run_id, view.stopping, view.stopped_by_user) == (run.id, False, False)

    agent_runs.cancel(session, run.id)  # en curso: se pide y el worker para el proceso
    view = seen(session)
    assert (view.status, view.stopping) == ("running", True)

    run.status = "cancelled"  # lo que hace el worker al parar el proceso
    run.finished_at = utcnow()
    session.flush()
    view = seen(session)
    assert (view.status, view.outcome, view.stopping, view.stopped_by_user) == (
        "finished",
        "stopped",
        False,
        True,
    )


def test_a_queued_run_stops_at_once(session: Session) -> None:
    from app.services import agent_runs

    job_id = job(session)
    run = _run(session, job_id, status="queued")
    agent_tasks.start(session, "generate-cv", job_id, run_id=run.id)
    agent_runs.cancel(session, run.id)
    view = seen(session)
    assert (view.status, view.outcome, view.stopped_by_user) == ("finished", "stopped", True)


def test_the_agent_stopping_first_is_not_stopped_by_the_user(session: Session) -> None:
    job_id = job(session)
    run = _run(session, job_id)
    agent_tasks.start(session, "generate-cv", job_id, run_id=run.id)
    agent_tasks.finish(session, "generate-cv", "stopped")  # el agente dice que para
    run.status = "cancelled"
    session.flush()
    assert (seen(session).outcome, seen(session).stopped_by_user) == ("stopped", False)


def test_a_terminal_notice_has_no_run_to_stop(session: Session) -> None:
    job_id = job(session)
    agent_tasks.start(session, "generate-cv", job_id)
    view = seen(session)
    assert (view.background, view.run_id, view.stopping) == (False, None, False)
    # Si el agente dice que ha parado, no lo ha detenido el usuario.
    agent_tasks.finish(session, "generate-cv", "stopped")
    assert (seen(session).outcome, seen(session).stopped_by_user) == ("stopped", False)


def test_a_queued_background_run_never_goes_stale(session: Session) -> None:
    job_id = job(session)
    run = AgentRun(
        action="generate-cv",
        job_id=job_id,
        agent="claude",
        status="queued",
        prompt="x",
        command=[],
        unset_env=[],
        output_format="claude-stream-json",
        progress=[],
        questions=[],
        cancel_requested=False,
    )
    session.add(run)
    session.flush()
    agent_tasks.start(session, "generate-cv", job_id, run_id=run.id)
    row = session.query(AgentTask).one()
    row.started_at = utcnow() - timedelta(hours=2)
    session.flush()
    assert seen(session).status == "running"


def test_launching_again_replaces_the_previous_notice(session: Session) -> None:
    job_id = job(session)
    agent_tasks.start(session, "research-company", job_id)
    second = agent_tasks.start(session, "research-company", job_id)
    assert second is not None
    assert seen(session).id == second.id


def test_conversations_are_not_followed(session: Session) -> None:
    assert agent_tasks.start(session, "mock-interview", job(session)) is None
    assert agent_tasks.current(session).tasks == []


def test_profile_work_is_followed_only_without_a_window(session: Session) -> None:
    # En una terminal es una conversación: no se sigue.
    assert agent_tasks.start(session, "create-profile") is None
    run = _run(session, job(session))
    run.action, run.job_id = "create-profile", None
    session.flush()
    task = agent_tasks.start(session, "create-profile", run_id=run.id)
    assert task is not None
    view = seen(session)
    assert (view.background, view.status, [s.id for s in view.steps]) == (
        True,
        "running",
        ["read", "profile", "done"],
    )
    run.status = "needs_user"
    session.flush()
    assert (seen(session).status, seen(session).outcome) == ("finished", "needs_user")


@pytest.fixture
def client() -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app()) as client:
        yield client


def test_launching_from_a_button_starts_the_notice(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    with session_scope() as session:
        job(session)
    result = agent_launch.LaunchResult(agent="Claude Code", prompt="x", message="ok")
    monkeypatch.setattr(agent_launch, "pick", lambda *a, **k: SimpleNamespace(command=[]))
    monkeypatch.setattr(agent_launch, "_open", lambda *a, **k: result)
    monkeypatch.setattr(agent_launch, "check_target", lambda *a, **k: ("x", None, None))
    response = client.post("/agent/launch", json={"action": "process-jobs"}, headers=UI)
    assert response.status_code == 202, response.text

    tasks = client.get("/agent/tasks").json()["tasks"]
    assert [(t["action"], t["total"], t["status"]) for t in tasks] == [
        ("process-jobs", 1, "running")
    ]


def test_closing_the_notice(client: TestClient) -> None:
    with session_scope() as session:
        task = agent_tasks.start(session, "research-company", job(session))
        assert task is not None
        task_id = task.id
    closed = client.post(f"/agent/tasks/{task_id}/dismiss", headers=UI)
    assert closed.status_code == 200, closed.text
    assert closed.json()["tasks"] == []
    assert client.post("/agent/tasks/99/dismiss", headers=UI).status_code == 404


def test_without_a_window_it_is_done_only_when_the_run_is(session: Session) -> None:
    """Fase 54.5: una verificación guardada a mitad (que falla y se repite) no da el CV por hecho;
    «Listo» y el fin del aviso de arriba llegan juntos, cuando termina la ejecución."""
    job_id = job(session)
    run = _run(session, job_id)
    agent_tasks.start(session, "generate-cv", job_id, run_id=run.id)
    call(session, "save_cv_verification", job_id=job_id)
    view = seen(session)
    assert (view.status, view.outcome) == ("running", None)
    assert [s.state for s in view.steps][-1] != "done"
    run.status = "done"
    session.flush()
    view = seen(session)
    assert (view.status, view.outcome) == ("finished", "done")
    assert all(s.state == "done" for s in view.steps)


def test_a_run_that_died_without_closing_falls_back_to_what_was_saved(session: Session) -> None:
    """Fase 54.5: si el worker murió con la ejecución en `running`, lo guardado cierra el aviso."""
    job_id = job(session)
    run = _run(session, job_id)
    agent_tasks.start(session, "generate-cv", job_id, run_id=run.id)
    task = session.scalars(select(AgentTask)).one()
    task.started_at = utcnow() - timedelta(hours=2)
    call(session, "save_cv_verification", job_id=job_id)
    session.scalars(select(McpCall)).one().called_at = utcnow() - timedelta(hours=1)
    session.flush()
    assert seen(session).outcome == "done"


def test_a_batch_with_a_run_waits_for_the_run(session: Session) -> None:
    """Fase 54.5: en tanda con ejecución, todo valorado no es el final hasta que termina."""
    jobs = [job(session, Stage.PENDING_TRIAGE, f"Tanda{i}") for i in range(2)]
    run = _run(session, jobs[0])
    run.action = "assess-fit"
    run.job_id = None
    session.flush()
    agent_tasks.start(session, "assess-fit", run_id=run.id)
    for job_id in jobs:
        call(session, "save_fit_assessment", job_id=job_id)
    view = seen(session)
    assert (view.status, view.outcome, view.done) == ("running", None, 2)
    run.status = "done"
    session.flush()
    view = seen(session)
    assert (view.status, view.outcome, view.done) == ("finished", "done", 2)
