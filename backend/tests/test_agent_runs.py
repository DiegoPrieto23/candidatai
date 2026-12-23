"""«En segundo plano» (fase 19): comando con solo las herramientas de la acción, cola de
una en una y el runner con un agente falso que imita `stream-json` (sin red ni LLM)."""

import json
import os
import re
import subprocess
import sys
import threading
import time
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.agent_interface.tools import TOOLS_BY_NAME
from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.config import REPO_ROOT
from app.core.db import session_scope
from app.models import AgentRun, McpCall, SkillGapMark, UserPrompt
from app.models.base import utcnow
from app.services import agent_launch, agent_runner, agent_runs, events, prompts
from app.services.agent_launch import ACTIONS, Headless, LaunchError, _Launcher
from app.services.agent_prefs import Resolution
from app.services.matching import skills
from app.services.pipeline import Actor, EventType
from tests.test_api_triage import add_extracted, import_profile

FAKE_AGENT = Path(__file__).parent / "fixtures" / "fake_agent.py"
JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}
PREFIX = "mcp__candidatai__"
# Herramientas que escriben o salen fuera y que ninguna ejecución desatendida debe tener.
RISKY = {
    "add_event",
    "add_job_from_url",
    "add_job_from_text",
    "save_source",
    "record_source_run",
    "request_user_action",
    "save_application_answers",
    "render_cv",
}


@pytest.fixture
def db() -> None:
    migrations.upgrade()


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    """Un agente cuyo `headless` es el agente falso. Devuelve el fichero donde deja su registro."""
    launcher = _Launcher(
        "claude",
        ["claude", "{prompt}"],
        ["ANTHROPIC_API_KEY"],
        ["claude", "--resume", "{session_id}"],
        Headless(
            [
                sys.executable,
                str(FAKE_AGENT),
                "{prompt}",
                "--disallowedTools",
                "{denied_tools}",
                "--allowedTools",
                "{allowed_tools}",
            ],
            ["Agent"],
            "Skill({skill})",
            "claude-stream-json",
            PREFIX,
        ),
    )
    real_which = agent_launch.shutil.which

    def which(name: str) -> str | None:
        return real_which(name) if Path(name).is_absolute() else f"C:/bin/{name}.exe"

    monkeypatch.setattr(agent_launch, "_launchers", lambda: [launcher])
    monkeypatch.setattr(agent_launch.shutil, "which", which)
    monkeypatch.setattr(agent_runner, "FLUSH_SECONDS", 0.1)
    monkeypatch.setattr(agent_runner, "RESULT_GRACE_SECONDS", 1.0)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-no-debe-llegar")
    log = tmp_path / "fake-agent.json"
    monkeypatch.setenv("FAKE_AGENT_LOG", str(log))
    monkeypatch.setenv("FAKE_AGENT_MODE", "ok")
    return log


def start(action: str = "process-jobs", job_id: int | None = None) -> int:
    with session_scope() as session:
        return agent_runs.start(session, action, job_id).id  # type: ignore[arg-type]


def run_row(run_id: int) -> AgentRun:
    with session_scope() as session:
        row = session.get(AgentRun, run_id)
        assert row is not None
        session.expunge(row)
        return row


def run_now(**kwargs: float) -> agent_runner.AgentRunOutcome:
    outcome = agent_runner.run_next(poll=0.05, **kwargs)
    assert outcome is not None
    return outcome


# --- Comando y herramientas --------------------------------------------------------------------


def test_only_these_actions_run_in_background() -> None:
    assert {a for a, spec in ACTIONS.items() if spec.background} == {
        # Fase 54.7: propone los portales (`propose_source`); los guarda el usuario.
        "configure-platforms",
        # Con el navegador de la app, para los agentes que no manejan el del usuario.
        "search-jobs",
        "process-jobs",
        "assess-fit",
        "assess-fit-job",
        "reextract-job",
        "generate-cv",
        "correct-cv",
        "verify-cv",
        "generate-cover-letter",
        "correct-cover-letter",
        "assistant",
        "translate-summary",
        "research-company",
        "prepare-interview",
        # Fase 51.2: el perfil sin ventana (propone; se guarda con el clic en el portal).
        "create-profile",
        "import-profile-from-cv",
        "improve-profile-item",
        "propose-stories",
        "add-skills",
        # Fase 51.3: las conversacionales y los borradores.
        "mock-interview",
        "debrief-interview",
        "offer-questions",
        "prepare-negotiation",
        "correct-interview-guide",
        "review-search",
        "broaden-search",
        "training-plan",
        # Fase 57.5: proponer ideas (sin web) y añadir las terminadas (propone el cambio).
        "project-ideas",
        "add-projects",
        "review-replies",
        "draft-follow-ups",
        "draft-follow-up",
        "draft-message",
        "expand",
    }


def test_background_tools_exist_and_are_minimal() -> None:
    for action, spec in ACTIONS.items():
        for tool in spec.background:
            assert tool in TOOLS_BY_NAME, f"{action}: {tool} no existe"
        # Buscar da de alta lo que encuentra («Por revisar») y anota el recorrido; nada más.
        own = {"add_job_from_text", "record_source_run"} if action == "search-jobs" else set()
        assert RISKY & set(spec.background) == own, action
    # «Valorar las ofertas nuevas»: leer (con el rol extractor, que lee el texto) y valorar.
    assert set(ACTIONS["process-jobs"].background) == {
        "get_status",
        "list_jobs",
        "get_job",
        "save_extraction",
        "get_profile",
        "get_context",
        "get_match",
        "get_extraction",
        "save_fit_assessment",
        # Fase 48.1b: el permiso se pide en el portal. Las preguntas, no: la sesión podría haber
        # leído texto de una oferta (`get_job`).
        "request_permission",
    }
    for action, spec in ACTIONS.items():
        if spec.background:
            assert "request_permission" in spec.background, action
            # Sin preguntas si la sesión puede leer texto crudo de una oferta o (51.3) un correo.
            raw = {"get_job", "get_reply", "open_portal_page"} & set(spec.background)
            assert ("ask_user" in spec.background) == (not raw), action
    # Volver a leer una oferta (fase 49): solo lo del rol extractor.
    assert set(ACTIONS["reextract-job"].background) == {
        "get_job",
        "save_extraction",
        "request_permission",
    }
    # Solo process-jobs y volver a leer (su subagente extractor) leen el texto de las ofertas.
    assert "get_job" not in ACTIONS["assess-fit"].background
    assert "get_job" not in ACTIONS["assess-fit-job"].background
    assert "get_job" not in ACTIONS["generate-cv"].background
    assert "get_job" not in ACTIONS["generate-cover-letter"].background


BACKGROUND = sorted(a for a, spec in ACTIONS.items() if spec.background)  # la lista, arriba


@pytest.mark.parametrize("action", BACKGROUND)
def test_manifest_command_allows_only_the_action_tools(action: str) -> None:
    """El comando real de Claude Code (manifiesto): sin terminal, la web solo en las acciones que la
    usan, solo el skill de la acción y todas las demás herramientas MCP denegadas (un deny gana a
    los allow de `settings.json`)."""
    launchers = {launcher.agent: launcher for launcher in agent_launch._launchers()}
    claude = launchers["claude"]
    assert claude.headless is not None and claude.headless.output == "claude-stream-json"
    assert launchers["qwen"].headless is None  # Qwen Code: sin segundo plano
    spec = ACTIONS[action]
    command = agent_launch.headless_command(claude, "ORDEN", action)

    assert command[:3] == ["claude", "-p", "ORDEN"]
    assert command[command.index("--output-format") + 1] == "stream-json"
    # Fase 48.1b: lo que necesitaría permiso se pregunta en el portal (solo en modo `default`).
    assert command[command.index("--permission-mode") + 1] == "default"
    tool = command[command.index("--permission-prompt-tool") + 1]
    assert tool == PREFIX + "request_permission"
    assert "request_permission" in spec.background  # nunca entre las denegadas
    assert "--strict-mcp-config" in command
    assert command[command.index("--mcp-config") + 1] == ".mcp.json"
    builtin = command[command.index("--tools") + 1].split(",")
    web = {"WebSearch", "WebFetch"} if spec.web else set()
    assert set(builtin) == {"Skill", "Agent", "Read"} | web  # nada de Bash ni PowerShell
    # Abrir una página sin preguntar, solo con `web: free`; con `ask`, una regla `ask` lo fuerza.
    ask = ["--settings", '{"permissions":{"ask":["WebFetch"]}}'] if spec.web == "ask" else []
    assert command[len(command) - len(ask) :] == ask
    allowed = command[command.index("--allowedTools") + 1 : len(command) - len(ask)]
    assert allowed == [
        "Agent",
        "Read(./docs/**)",
        "Read(./demo/profile.example.yaml)",
        # Solo sus skills, no cualquiera de los instalados.
        *(f"Skill({s})" for s in (spec.skill or action, *spec.extra_skills)),
        *(PREFIX + t for t in spec.background),
        *(["WebSearch"] if spec.web else []),
        *(["WebFetch"] if spec.web == "free" else []),
    ]
    assert [tool for tool in allowed if "*" in tool] == ["Read(./docs/**)"]
    denied = command[command.index("--disallowedTools") + 1 : command.index("--allowedTools")]
    assert {"Read(./.env)", "Read(./data/**)"} <= set(denied)
    denied_mcp = {t.removeprefix(PREFIX) for t in denied if t.startswith(PREFIX)}
    assert denied_mcp == set(TOOLS_BY_NAME) - set(spec.background)
    assert denied_mcp >= RISKY - set(spec.background)  # cuáles puede usar, en la prueba de arriba
    assert claude.unset_env == ["ANTHROPIC_API_KEY"]
    assert claude.resume == ["claude", "--resume", "{session_id}"]


# Fase 54.1: lo que un `SKILL.md` manda seguir de otro skill («sigue el skill `assess-fit`»). Sin
# él en `extra_skills`, el agente pide permiso para usarlo en segundo plano.
FOLLOWS_SKILL = re.compile(r"(?:sigue|usa|lo del)\s+(?:el\s+)?skill\s+`([a-z-]+)`", re.I)
# (acción, skill) que no se siguen en segundo plano, con el camino sin ventana en el propio skill.
FOLLOWS_ONLY_IN_WINDOW = {
    # «En tu ventana…»; sin ella, la ficha tiene «Volver a leer la oferta».
    ("generate-cv", "process-jobs"),
    # Sin ventana, las historias nuevas van con `propose_profile_change`.
    ("debrief-interview", "update-profile"),
    ("offer-questions", "update-profile"),
    # Su modo «volver a leer» no valora: la fase 2 (`assess-fit`) no se hace.
    ("reextract-job", "assess-fit"),
}


def test_skills_followed_in_background_are_allowed() -> None:
    """Cada skill que sigue una acción en segundo plano va en su techo: el suyo o `extra_skills`."""
    seen: set[tuple[str, str]] = set()
    for action, spec in ACTIONS.items():
        if not spec.background:
            continue
        own = spec.skill or action
        skill_md = REPO_ROOT / ".agents" / "skills" / own / "SKILL.md"
        text = " ".join(skill_md.read_text("utf-8").split())
        allowed = {own, *spec.extra_skills}
        for followed in FOLLOWS_SKILL.findall(text):
            if (action, followed) in FOLLOWS_ONLY_IN_WINDOW:
                seen.add((action, followed))
                continue
            assert followed in allowed, f"{action}: sigue el skill {followed} sin tenerlo permitido"
    # Una excepción que ya no hace falta, fuera.
    assert seen == FOLLOWS_ONLY_IN_WINDOW


# Fase 54.3: lo que hace que un skill de CV termine sin CV mandando al usuario a otro sitio.
SENDS_ELSEWHERE = re.compile(
    r"abre una (?:nueva )?sesi[oó]n|vuelve a pedir|\*\*para\*\*|\bpara\b[^.]{0,80}`update-profile`"
    r"|primero (?:hay que|va a)[^.]{0,80}`update-profile`",
    re.IGNORECASE,
)
CV_SKILLS = (
    "generate-cv",
    "correct-cv",
    "verify-cv",
    "generate-cover-letter",
    "correct-cover-letter",
    "prepare-application",
)


@pytest.mark.parametrize("skill", CV_SKILLS)
def test_cv_skills_never_send_the_user_elsewhere(skill: str) -> None:
    """Con lo contestado en el portal, el CV se sigue redactando: nada de «para y usa
    `update-profile`», «abre una sesión» ni «vuelve a pedir el CV»."""
    skill_md = REPO_ROOT / ".agents" / "skills" / skill / "SKILL.md"
    text = " ".join(skill_md.read_text("utf-8").split())
    found = SENDS_ELSEWHERE.findall(text)
    assert not found, f"{skill}: {found}"


def test_the_old_generate_cv_text_would_fail() -> None:
    old = (
        "**Para**: primero hay que añadirla al perfil con el skill `update-profile`. "
        "**«Por encima»**: también **para** y añádela a `basic_skills` con `update-profile`."
    )
    assert SENDS_ELSEWHERE.search(old)


def test_process_jobs_may_follow_assess_fit() -> None:
    claude = {launcher.agent: launcher for launcher in agent_launch._launchers()}["claude"]
    command = agent_launch.headless_command(claude, "ORDEN", "process-jobs")
    assert "Skill(assess-fit)" in command
    assert "Skill(process-jobs)" in command


def test_web_actions_in_background() -> None:
    """Investigar la empresa no lee el perfil: abre páginas sin preguntar. Preparar la entrevista
    sí lo lee: cada página que abre se pregunta en el portal."""
    assert ACTIONS["research-company"].web == "free"
    assert "get_profile" not in ACTIONS["research-company"].background
    assert ACTIONS["prepare-interview"].web == "ask"
    assert ACTIONS["prepare-interview"].extra_skills == ("research-company",)
    # Lo que hace `research-company` dentro de la preparación tiene que caber en su techo.
    assert set(ACTIONS["research-company"].background) <= set(
        ACTIONS["prepare-interview"].background
    )
    assert {a for a, spec in ACTIONS.items() if spec.web} == {
        "research-company",
        "prepare-interview",
        # Fase 51.3: leen el perfil, así que cada página se pregunta.
        "training-plan",
        "configure-platforms",
        "expand",
    }
    assert ACTIONS["training-plan"].web == ACTIONS["expand"].web == "ask"


@pytest.mark.parametrize("agent", ["codex", "opencode"])
def test_web_actions_need_an_agent_that_bounds_the_web(agent: str) -> None:
    """Los agentes sin `launch.headless.web` (su techo no sabe abrir la web) las abren en
    terminal."""
    launcher = {launcher.agent: launcher for launcher in agent_launch._launchers()}[agent]
    assert launcher.headless is not None and launcher.headless.web is None
    res = Resolution(agent=agent, display_name=agent, reason="default", reason_text="")
    for action in ("research-company", "prepare-interview"):
        reason = agent_launch._no_background(launcher, res, action)
        assert reason is not None and "En terminal" in reason
        with pytest.raises(LaunchError):
            agent_launch.headless_command(launcher, "ORDEN", action)  # type: ignore[arg-type]


def test_start_rejects_actions_that_ask(db: None, fake: Path) -> None:
    with session_scope() as session, pytest.raises(LaunchError, match="En terminal"):
        agent_runs.start(session, "import-cv-template")


def test_start_without_headless_agent(db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    launcher = _Launcher("codex", ["codex", "{prompt}"], ["OPENAI_API_KEY"])
    monkeypatch.setattr(agent_launch, "_launchers", lambda: [launcher])
    monkeypatch.setattr(agent_launch.shutil, "which", lambda name: f"C:/bin/{name}.exe")
    assert agent_launch.background_info().available is False
    with session_scope() as session, pytest.raises(LaunchError) as exc:
        agent_runs.start(session, "process-jobs")
    assert exc.value.code == "unavailable" and "headless" in str(exc.value)


def test_start_queues_once_and_stores_the_command(db: None, fake: Path) -> None:
    first = start()
    assert start() == first  # misma acción en cola: no se duplica
    row = run_row(first)
    assert row.status == "queued" and row.agent == "claude"
    assert row.prompt.startswith("Usa el skill process-jobs")
    assert "PREGUNTA:" in row.prompt and "segundo plano" in row.prompt
    tools = ACTIONS["process-jobs"].background
    assert row.command[-len(tools) :] == [f"{PREFIX}{t}" for t in tools]
    # Su fase 2 (valorar) lleva el umbral antes de gastar, como «Valorar las que están por revisar».
    assert "score de" in row.prompt and "fase 2" in row.prompt
    assert row.unset_env == ["ANTHROPIC_API_KEY"]


def _approved_job(**changes: object) -> int:
    import_profile()
    job_id = add_extracted("Data Engineer", "Acme", **changes)
    with session_scope() as session:
        events.record(session, job_id, EventType.APPROVED, actor=Actor.USER)
    return job_id


def test_generate_cv_in_background_needs_no_questions(db: None, fake: Path) -> None:
    job_id = _approved_job()  # el perfil de ejemplo cubre todas las obligatorias
    run_id = start("generate-cv", job_id)
    row = run_row(run_id)
    assert row.job_id == job_id and f"oferta {job_id}" in row.prompt
    assert "No la tengo" not in row.prompt


def test_generate_cv_with_unmarked_missing_skills_asks_in_the_portal(db: None, fake: Path) -> None:
    job_id = _approved_job(must_have_skills=["Python", "Kafka", "Scala"])
    # Sin marcar: se lanza igual y el skill pregunta con un aviso del portal.
    asked_id = start("generate-cv", job_id)
    asked = run_row(asked_id)
    assert {"ask_user", "wait_user_action"} <= set(ACTIONS["generate-cv"].background)
    assert "ask_user" in asked.prompt and "No la tengo" not in asked.prompt
    with session_scope() as session:  # deja libre la acción para el segundo lanzamiento
        session.get_one(AgentRun, asked_id).status = "succeeded"

    # Marcadas como «No la tengo» en la página Skills: ya no hay nada que preguntar.
    index = skills.alias_index()
    with session_scope() as session:
        for name in ("Kafka", "Scala"):
            key = skills.canonical(name, index)
            session.add(SkillGapMark(skill_key=key, skill_name=name, status="gap"))
    row = run_row(start("generate-cv", job_id))
    assert "No la tengo" in row.prompt
    assert "Kafka" not in row.prompt and "Scala" not in row.prompt  # nada de la oferta


def test_generate_cv_needs_an_approved_job(db: None, fake: Path) -> None:
    import_profile()
    job_id = add_extracted("Data Engineer", "Acme")
    with session_scope() as session, pytest.raises(LaunchError, match="aprobada"):
        agent_runs.start(session, "generate-cv", job_id)


def test_cover_letter_in_background_writes_saves_and_verifies(db: None, fake: Path) -> None:
    """«Escribir carta» en segundo plano: su skill, la oferta en la orden y solo las herramientas
    para leer las indicaciones, redactar, guardar y verificar (con el rol `verifier`)."""
    job_id = _approved_job()
    row = run_row(start("generate-cover-letter", job_id))
    assert row.prompt.startswith("Usa el skill generate-cover-letter")
    assert f"oferta {job_id}" in row.prompt and "PREGUNTA:" in row.prompt
    spec = ACTIONS["generate-cover-letter"]
    assert {"save_cover_letter", "save_cover_letter_verification"} <= set(spec.background)
    assert row.command[-len(spec.background) :] == [f"{PREFIX}{t}" for t in spec.background]
    assert spec.roles == ("verifier",)


def test_cover_letter_needs_an_approved_job(db: None, fake: Path) -> None:
    import_profile()
    job_id = add_extracted("Data Engineer", "Acme")
    with session_scope() as session, pytest.raises(LaunchError, match="aprobada"):
        agent_runs.start(session, "generate-cover-letter", job_id)


# --- Runner con el agente falso ----------------------------------------------------------------


def test_run_ok_saves_progress_result_and_usage(db: None, fake: Path) -> None:
    run_id = start()
    outcome = run_now()
    assert outcome.status == "done" and outcome.run_id == run_id
    row = run_row(run_id)
    assert row.status == "done" and row.result == "Procesadas 2 ofertas, 0 fallidas."
    assert row.session_id == "0f7c2d1e-aaaa-bbbb-cccc-123456789abc"
    assert row.usage == {"turns": 4, "duration_ms": 1234, "cost_usd": 0.0}
    assert row.started_at and row.finished_at and row.pid
    texts = [p["text"] for p in row.progress]
    assert "list_jobs" in texts
    assert "Subagente «extractor»" in texts
    assert "↳ get_job" in texts  # lo del subagente, marcado
    assert "Voy a procesar las ofertas pendientes." in texts
    assert "TEXTO DE LA OFERTA" not in json.dumps(row.progress)  # nunca las entradas

    seen = json.loads(fake.read_text(encoding="utf-8"))
    assert seen["api_key"] is False  # `unset_env` quitada
    assert seen["client_name"] == "claude"  # fase 24.4: lo que haga por la CLI, a su nombre
    assert seen["argv"][0].startswith("Usa el skill process-jobs")
    argv = seen["argv"]
    assert argv[argv.index("--allowedTools") + 1 :] == [
        "Agent",
        "Skill(process-jobs)",
        "Skill(assess-fit)",
    ] + [PREFIX + t for t in ACTIONS["process-jobs"].background]
    assert f"{PREFIX}add_event" in argv[: argv.index("--allowedTools")]  # denegada


def test_run_with_questions_needs_the_user(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "question")
    # Reanudar abre una terminal: en un Linux sin escritorio (la CI) no habría ninguna.
    monkeypatch.setattr(agent_launch, "no_terminal", lambda: None)
    run_id = start()
    assert run_now().status == "needs_user"
    with session_scope() as session:
        view = agent_runs.get_run(session, run_id)
    assert view.questions == [
        "La oferta 3 parece cerrada, ¿redacto igualmente?",
        "¿Con foto o sin foto?",
    ]
    assert view.can_resume is True


def _pending_prompt(run_id: int) -> None:
    with session_scope() as session:
        view = prompts.request(session, "captcha", "Completa el captcha.", timeout_seconds=600)
        row = session.get(UserPrompt, view.id)
        assert row is not None
        row.run_id = run_id


def test_run_that_ends_without_waiting_for_the_answer_is_not_done(db: None, fake: Path) -> None:
    run_id = start()
    _pending_prompt(run_id)
    assert run_now().status == "needs_user"
    with session_scope() as session:
        assert agent_runs.get_run(session, run_id).questions == [agent_runner.GAVE_UP]


def test_stopping_a_run_closes_its_questions(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "hang")
    run_id = start()
    _pending_prompt(run_id)
    with session_scope() as session:
        other = prompts.request(session, "captcha", "De otra ejecución.", timeout_seconds=600).id

    def stop() -> None:
        time.sleep(1)
        with session_scope() as session:
            agent_runs.cancel(session, run_id)

    thread = threading.Thread(target=stop)
    thread.start()
    assert run_now(timeout=30).status == "cancelled"
    thread.join()
    with session_scope() as session:
        assert [p.id for p in prompts.list_pending(session).prompts] == [other]


def test_time_waiting_for_the_user_does_not_count(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "slow")
    monkeypatch.setenv("FAKE_AGENT_SLEEP", "4")
    run_id = start()
    _pending_prompt(run_id)
    assert run_now(timeout=2).status == "needs_user"  # y no `timeout`


def test_assessment_questions_do_not_stop_the_run(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Fase 54.1: tras guardar alguna valoración en la ejecución, las «PREGUNTA:» del final son las
    de las ofertas (en su ficha): la valoración ha terminado."""
    monkeypatch.setenv("FAKE_AGENT_MODE", "assessed")
    run_id = start()
    assert run_now().status == "done"
    with session_scope() as session:
        assert agent_runs.get_run(session, run_id).questions == []


def test_questions_without_assessing_still_stop_it(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sin valorar nada en la ejecución, aunque otra (en paralelo) haya guardado una valoración,
    la pregunta sí la para."""
    monkeypatch.setenv("FAKE_AGENT_MODE", "question")
    monkeypatch.setattr(agent_launch, "no_terminal", lambda: None)
    start()
    with session_scope() as session:
        later = utcnow() + timedelta(minutes=1)
        session.add(McpCall(channel="mcp", tool="save_fit_assessment", ok=True, called_at=later))
    assert run_now().status == "needs_user"


def test_final_questions_of_other_actions_still_stop_them() -> None:
    progress: list[tuple[agent_runs.ProgressKind, str]] = [("tool", "save_fit_assessment")]
    assert agent_runner._questions_are_jobs("assess-fit-job", progress)
    assert not agent_runner._questions_are_jobs("generate-cv", progress)
    assert not agent_runner._questions_are_jobs("process-jobs", [("tool", "get_match")])


def test_only_assessing_actions_ignore_final_questions() -> None:
    assessing = {a for a, spec in ACTIONS.items() if spec.job_questions}
    assert assessing == {"process-jobs", "assess-fit", "assess-fit-job"}


@pytest.mark.parametrize(
    ("mode", "message"),
    [
        ("error", "error_max_turns"),
        ("crash", "boom"),
        ("nomcp", "no se conectó"),
    ],
)
def test_run_failures(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch, mode: str, message: str
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", mode)
    run_id = start()
    began = time.monotonic()
    outcome = run_now()
    assert outcome.status == "failed"
    assert message in (outcome.error or "")
    assert time.monotonic() - began < 20  # `nomcp` no espera a que el agente acabe
    assert run_row(run_id).error == outcome.error


def test_denied_tools_are_reported(db: None, fake: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "denied")
    run_id = start()
    assert run_now().status == "done"
    row = run_row(run_id)
    assert row.usage and row.usage["denied_tools"] == ["Bash"]
    assert any("denegadas: Bash" in p["text"] for p in row.progress)


def test_run_timeout_stops_the_process(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "hang")
    run_id = start()
    outcome = run_now(timeout=1.5)
    assert outcome.status == "timeout" and "tiempo máximo" in (outcome.error or "")
    row = run_row(run_id)
    assert row.session_id is not None  # el progreso de antes se conserva
    assert "list_jobs" in [p["text"] for p in row.progress]


def test_cancel_a_running_run(db: None, fake: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "hang")
    run_id = start()
    outcomes: list[agent_runner.AgentRunOutcome] = []
    worker = threading.Thread(target=lambda: outcomes.append(run_now(timeout=30)))
    worker.start()
    for _ in range(100):
        if run_row(run_id).status == "running":
            break
        time.sleep(0.05)
    with session_scope() as session:
        assert agent_runs.cancel(session, run_id).cancel_requested is True
    worker.join(timeout=20)
    assert outcomes and outcomes[0].status == "cancelled"
    assert run_row(run_id).status == "cancelled"


def test_cancel_queued_and_finished(db: None, fake: Path) -> None:
    run_id = start()
    with session_scope() as session:
        assert agent_runs.cancel(session, run_id).status == "cancelled"
    with session_scope() as session, pytest.raises(LaunchError, match="ya ha terminado"):
        agent_runs.cancel(session, run_id)
    assert agent_runner.run_next() is None  # la cancelada no se ejecuta


def test_one_run_at_a_time(db: None, fake: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Sin ofertas, «Valorar las que están por revisar» no se lanzaría (fase 25.4): aquí da igual
    # con cuáles.
    monkeypatch.setattr(agent_runs, "_assess_prompt", lambda *_a: "Usa el skill assess-fit con 1.")
    first = start("process-jobs")
    second = start("assess-fit")
    with session_scope() as session:
        row = session.get(AgentRun, first)
        assert row is not None
        row.status = "running"
    assert agent_runner.claim_next() is None  # hay otra en curso
    assert run_row(second).status == "queued"

    assert agent_runner.recover_interrupted() == 1
    row = run_row(first)
    assert row.status == "failed" and "No se repite" in (row.error or "")
    outcomes = agent_runner.run_pending(poll=0.05)
    assert [o.run_id for o in outcomes] == [second]


def test_open_in_terminal_resumes_the_session(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    opened: list[tuple[str, str]] = []
    monkeypatch.setattr(agent_launch, "_open_terminal", lambda t, c, *_: opened.append((t, c)))
    monkeypatch.setenv("FAKE_AGENT_MODE", "question")
    run_id = start()
    with session_scope() as session, pytest.raises(LaunchError, match="esperar"):
        agent_runs.open_in_terminal(session, run_id)
    run_now()  # el agente falso, en el sistema real (fase 26.1: también en Linux)
    monkeypatch.setattr(agent_launch.sys, "platform", "win32")  # la orden, en PowerShell
    with session_scope() as session:
        result = agent_runs.open_in_terminal(session, run_id)
    assert "misma sesión" in result.message
    [(title, command)] = opened
    assert title == "CandidatAI · Valorar las ofertas nuevas"
    assert command.endswith("& 'claude' '--resume' '0f7c2d1e-aaaa-bbbb-cccc-123456789abc'")
    assert "Remove-Item Env:ANTHROPIC_API_KEY" in command


def test_questions_parser() -> None:
    text = "Hecho.\nPREGUNTA: ¿Sigo?\n* **Pregunta:** ¿Con foto?\nNo es una PREGUNTA: aquí"
    assert agent_runner.questions_in(text) == ["¿Sigo?", "¿Con foto?"]


# --- API ---------------------------------------------------------------------------------------


@pytest.fixture
def client(db: None) -> Iterator[TestClient]:
    with TestClient(create_app()) as client:
        yield client


def test_api_start_list_get_and_cancel(client: TestClient, fake: Path) -> None:
    status = client.get("/agent").json()
    assert status["background"] == {
        "available": True,
        "agent": "claude",
        "reason": None,
        "suggested": None,
        "suggested_name": None,
    }
    actions = {a["id"]: a for a in status["actions"]}
    assert actions["process-jobs"]["background"] is True
    # Claude maneja el navegador del usuario: busca en su ventana, no sin ella.
    assert actions["search-jobs"]["portal"] is False
    assert actions["search-jobs"]["background_agent"]["available"] is False
    refused = client.post("/agent/runs", json={"action": "search-jobs"}, headers=JSON)
    assert refused.status_code >= 400

    response = client.post("/agent/runs", json={"action": "process-jobs"}, headers=JSON)
    assert response.status_code == 202
    run = response.json()
    assert run["status"] == "queued" and run["label"] == "Valorar las ofertas nuevas"
    assert run["allowed_tools"] == list(ACTIONS["process-jobs"].background)

    listed = client.get("/agent/runs").json()
    assert listed["active"] == 1 and [r["id"] for r in listed["runs"]] == [run["id"]]
    assert client.get(f"/agent/runs/{run['id']}").json()["id"] == run["id"]
    assert client.get("/agent/runs/999").status_code == 404

    cancelled = client.post(f"/agent/runs/{run['id']}/cancel", json={}, headers=JSON)
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"

    asks = client.post("/agent/runs", json={"action": "search-jobs"}, headers=JSON)
    assert asks.status_code == 422


def test_api_unavailable_returns_the_prompt(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(agent_launch, "_launchers", lambda: [])
    response = client.post("/agent/runs", json={"action": "assess-fit"}, headers=JSON)
    assert response.status_code == 503
    error = response.json()["error"]
    assert error["type"] == "agent_unavailable"
    assert error["details"][0]["received"].startswith("Usa el skill assess-fit")


@pytest.mark.parametrize("path", ["/agent/runs", "/agent/runs/1/cancel", "/agent/runs/1/open"])
def test_only_the_ui_can_start_or_cancel(client: TestClient, fake: Path, path: str) -> None:
    headers = {"Origin": "https://example.com", "Content-Type": "application/json"}
    response = client.post(path, content='{"action": "process-jobs"}', headers=headers)
    assert response.status_code == 403
    # Sin cuerpo JSON tampoco: un formulario de otra web no necesita comprobación CORS.
    assert client.post(path, headers={"Origin": UI_ORIGIN}).status_code == 403
    with session_scope() as session:
        assert session.scalars(select(AgentRun)).first() is None


def test_worker_once_runs_background_runs(db: None, fake: Path) -> None:
    from typer.testing import CliRunner

    from app import cli

    run_id = start()
    result = CliRunner().invoke(cli.app, ["worker", "--once", "--json"])
    assert result.exit_code == 0, result.stdout
    body = json.loads(result.stdout)
    assert body["agent_runs"] == [
        {
            "run_id": run_id,
            "action": "process-jobs",
            "status": "done",
            "error": None,
            "questions": 0,
        }
    ]


# --- Revisión: procesos que no deben quedar vivos y carreras -----------------------------------


def _alive(pid: int) -> bool:
    import subprocess

    if sys.platform != "win32":  # fase 26.1: macOS y Linux
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        return True
    out = subprocess.run(
        ["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, check=False
    ).stdout
    return str(pid) in out


def test_timeout_kills_the_whole_tree(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    child_file = tmp_path / "child.pid"
    monkeypatch.setenv("FAKE_AGENT_MODE", "child")
    monkeypatch.setenv("FAKE_AGENT_CHILD", str(child_file))
    start()
    assert run_now(timeout=3).status == "timeout"
    child = int(child_file.read_text(encoding="utf-8"))
    for _ in range(20):
        if not _alive(child):
            break
        time.sleep(0.2)
    assert not _alive(child)  # el hijo (como el cai-mcp) también se para


def test_non_json_output_is_ignored(db: None, fake: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "garbage")
    run_id = start()
    assert run_now().status == "done"
    assert run_row(run_id).result == "Procesadas 2 ofertas, 0 fallidas."


def test_agent_that_does_not_exit_after_its_result(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "linger")
    run_id = start()
    began = time.monotonic()
    assert run_now(timeout=30).status == "done"  # no espera al tiempo máximo
    assert time.monotonic() - began < 15
    assert run_row(run_id).result == "Procesadas 2 ofertas, 0 fallidas."


def test_an_exception_never_leaves_the_agent_running(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "hang")
    started: list[int] = []
    real_save = agent_runner._save

    def broken_save(run_id: int, **values: object) -> bool:
        if "pid" in values:
            started.append(int(str(values["pid"])))
            raise RuntimeError("database is locked")
        return real_save(run_id, **values)

    monkeypatch.setattr(agent_runner, "_save", broken_save)
    run_id = start()
    outcome = run_now(timeout=30)
    assert outcome.status == "failed" and "database is locked" in (outcome.error or "")
    assert started and not _alive(started[0])
    assert run_row(run_id).status == "failed"


def test_stopping_the_worker_stops_the_agent(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FAKE_AGENT_MODE", "hang")
    run_id = start()
    outcomes: list[agent_runner.AgentRunOutcome] = []
    worker = threading.Thread(target=lambda: outcomes.append(run_now(timeout=30)))
    worker.start()
    try:
        for _ in range(100):
            if run_row(run_id).pid:
                break
            time.sleep(0.05)
        assert agent_runner.stop_active() == 1
        worker.join(timeout=20)
        assert outcomes and outcomes[0].status == "failed"
        assert "Se paró el worker" in (outcomes[0].error or "")
        assert agent_runner.run_next() is None  # parado: no empieza otra
    finally:
        agent_runner._shutdown.clear()


def test_recover_kills_an_orphan_agent(
    db: None, fake: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    run_id = start()
    with session_scope() as session:
        row = session.get(AgentRun, run_id)
        assert row is not None
        row.status, row.pid = "running", 4242
    killed: list[int] = []
    monkeypatch.setattr(agent_runner, "_alive_as", lambda pid, program: pid == 4242)
    monkeypatch.setattr(agent_runner, "_kill_pid_tree", killed.append)
    assert agent_runner.recover_interrupted() == 1
    assert killed == [4242]
    assert run_row(run_id).status == "failed"


def test_recover_closes_the_questions_nobody_waits_for(db: None, fake: Path) -> None:
    run_id = start()
    with session_scope() as session:
        row = session.get(AgentRun, run_id)
        assert row is not None
        row.status = "running"
        for kind in ("skill_check", "profile_change"):
            session.add(
                UserPrompt(
                    kind=kind,
                    message="x",
                    run_id=run_id,
                    expires_at=utcnow() + timedelta(minutes=10),
                )
            )
    assert agent_runner.recover_interrupted() == 1
    with session_scope() as session:
        status = {p.kind: p.status for p in session.scalars(select(UserPrompt))}
    # Un cambio propuesto en el perfil se puede guardar igual.
    assert status == {"skill_check": "expired", "profile_change": "pending"}


def _running(pid: int) -> bool:
    found = subprocess.run(
        ["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, check=False
    )
    return str(pid) in found.stdout


@pytest.mark.skipif(sys.platform != "win32", reason="Job Object de Windows")
def test_the_agent_dies_with_the_worker(tmp_path: Path) -> None:
    """El worker muere sin poder hacer nada (como al cerrar su ventana): el agente, también."""
    pid_file = tmp_path / "agent.pid"
    code = (
        "import sys, time, pathlib\n"
        "from app.services import agent_runner\n"
        "p = agent_runner._popen([sys.executable, '-c', 'import time; time.sleep(60)'], [], 'x')\n"
        f"pathlib.Path({str(pid_file)!r}).write_text(str(p.pid))\n"
        "time.sleep(60)\n"
    )
    worker = subprocess.Popen([sys.executable, "-c", code], cwd=REPO_ROOT / "backend")
    try:
        deadline = time.monotonic() + 30
        while not (pid_file.exists() and pid_file.read_text()) and time.monotonic() < deadline:
            time.sleep(0.1)
        agent = int(pid_file.read_text())
        assert _running(agent)
    finally:
        worker.kill()  # solo él, sin su árbol
        worker.wait(timeout=10)
    deadline = time.monotonic() + 10
    while _running(agent) and time.monotonic() < deadline:
        time.sleep(0.1)
    assert not _running(agent)


def test_cancel_after_the_worker_claims_it(db: None, fake: Path) -> None:
    """Si el worker la reclama entre que la UI la lee y la cancela, queda pedida, no pisada."""
    run_id = start()
    claimed = agent_runner.claim_next()
    assert claimed is not None and claimed.id == run_id
    with session_scope() as session:
        view = agent_runs.cancel(session, run_id)
    assert view.status == "running" and view.cancel_requested is True


def test_tool_errors_do_not_leak_their_detail() -> None:
    from app.services.agent_output import ClaudeStreamParser

    parser = ClaudeStreamParser()
    use = {"type": "tool_use", "id": "t1", "name": f"{PREFIX}save_extraction", "input": {}}
    parser.feed(json.dumps({"type": "assistant", "message": {"content": [use]}}))
    error = {"type": "tool_result", "tool_use_id": "t1", "is_error": True, "content": "TEXTO"}
    parser.feed(json.dumps({"type": "user", "message": {"content": [error]}}))
    assert parser.state.progress[-1] == ("error", "Error en save_extraction")


# --- Fase 51.3: mensajes largos al retomar ----------------------------------------------------


def test_resume_lines_keep_whole_recent_messages_and_say_what_did_not_fit() -> None:
    from app.services.agent_runs import RESUME_CHARS, resume_lines

    assert resume_lines(["uno", "dos"]) == "- uno\n- dos"
    big = "x" * (RESUME_CHARS - 100)
    lines = resume_lines(["primero", "segundo " + "y" * 200, big])
    assert lines.endswith(big) and "primero" not in lines and "segundo" not in lines
    assert lines.startswith("(Hay 2 mensaje(s) anterior(es)")
    huge = "z" * (RESUME_CHARS * 2)
    alone = resume_lines([huge], "en")
    assert alone.startswith("- …") and len(alone) <= RESUME_CHARS


def test_the_longest_resume_fits_the_windows_command_line() -> None:
    """La orden de retomar va como argumento: con el mensaje más largo y lleno de comillas (cada
    una se escapa), el comando entero cabe en los 32 767 caracteres de Windows."""
    import subprocess

    from app.services.agent_runs import MAX_MESSAGE, resume_lines

    claude = {launcher.agent: launcher for launcher in agent_launch._launchers()}["claude"]
    prompt = "Mensajes:\n" + resume_lines(['"' * MAX_MESSAGE]) + agent_launch.background_note()
    worst = max(
        len(
            subprocess.list2cmdline(
                agent_launch.headless_resume_command(claude, prompt, action, "a" * 36)
            )
        )
        for action, spec in ACTIONS.items()
        if spec.background
    )
    assert worst < 32_767


def test_improving_a_profile_item_without_a_window(db: None, fake: Path) -> None:  # noqa: F811
    """Fase 51.4: «Mejorar con el agente» sin ventana lleva el id del elemento y, con otro
    elemento, es otra ejecución."""
    from tests.test_api_triage import import_profile

    import_profile()
    with session_scope() as session:
        first = agent_runs.start(
            session, "improve-profile-item", profile_item="exp-norteconsulting/a1"
        )
        again = agent_runs.start(
            session, "improve-profile-item", profile_item="exp-norteconsulting/a1"
        )
        other = agent_runs.start(session, "improve-profile-item", profile_item="st-migracion")
    assert again.id == first.id and other.id != first.id
    assert "exp-norteconsulting/a1" in run_row(first.id).prompt
    assert "st-migracion" in run_row(other.id).prompt
    with session_scope() as session, pytest.raises(LaunchError):
        agent_runs.start(session, "improve-profile-item")


# --- Fase 51.4: encargos atendidos sin ventana ------------------------------------------------


def test_pending_requests_run_without_a_window_and_close_themselves(
    db: None,  # noqa: F811
    fake: Path,
) -> None:
    from app.models import AgentRequest
    from app.services import agent_requests

    with session_scope() as session:
        portal = agent_requests.create(session, "review-search").id
        window = agent_requests.create(session, "search-jobs").id
        result = agent_requests.launch_pending(session)
    assert [item.request_id for item in result.launched] == [portal]
    assert [(item.request_id, "ventana" in item.reason) for item in result.kept] == [(window, True)]
    run_id = result.launched[0].run_id
    assert run_row(run_id).request_id == portal
    # Otra vez: no duplica la ejecución que ya está en cola.
    with session_scope() as session:
        again = agent_requests.launch_pending(session)
    assert [item.run_id for item in again.launched] == [run_id]

    assert run_now().status == "done"
    with session_scope() as session:
        closed = session.get(AgentRequest, portal)
        assert closed is not None and closed.status == "done" and closed.summary
        assert closed.agent_name == "claude"
        still = session.get(AgentRequest, window)
        assert still is not None and still.status == "pending"


def test_api_launches_pending_requests(db: None, fake: Path) -> None:  # noqa: F811
    from fastapi.testclient import TestClient

    from app.api.main import create_app
    from app.services import agent_requests

    with session_scope() as session:
        agent_requests.create(session, "review-search")
    with TestClient(create_app()) as client:
        sent = client.post(
            "/agent/requests/launch", json={}, headers={"Content-Type": "application/json"}
        )
        assert sent.status_code == 202, sent.text
        assert len(sent.json()["launched"]) == 1


def test_twin_requests_close_with_the_run_that_handled_them(
    db: None,  # noqa: F811
    fake: Path,
) -> None:
    """Dos encargos de lo mismo se juntan en una ejecución: al terminar, se cierran los dos."""
    from app.models import AgentRequest
    from app.services import agent_requests

    with session_scope() as session:
        first = agent_requests.create(session, "review-search").id
        session.add(
            AgentRequest(action="review-search", prompt="Otra orden igual.", status="pending")
        )
        session.flush()
        twin = (
            session.scalars(select(AgentRequest).where(AgentRequest.prompt == "Otra orden igual."))
            .one()
            .id
        )
        result = agent_requests.launch_pending(session)
    assert {item.run_id for item in result.launched} == {result.launched[0].run_id}
    assert run_now().status == "done"
    with session_scope() as session:
        for request_id in (first, twin):
            row = session.get(AgentRequest, request_id)
            assert row is not None and row.status == "done"


def test_configuring_platforms_without_a_window_only_proposes() -> None:
    """Fase 54.7: la sesión lee páginas web, así que no guarda portales: los propone y los guarda
    el clic del usuario. Cada página que abre se pregunta (lee el perfil)."""
    spec = ACTIONS["configure-platforms"]
    assert "save_source" not in spec.background
    assert {"propose_source", "ask_user", "wait_user_action"} <= set(spec.background)
    assert spec.web == "ask"
