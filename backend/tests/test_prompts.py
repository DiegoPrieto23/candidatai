"""Avisos al usuario (captcha, login…): pop-up en la UI y espera limitada del agente."""

import threading
import time
from collections.abc import Iterator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.agent_interface.tools import AskUserInput
from app.api.main import create_app
from app.core import migrations
from app.core.config import get_settings
from app.core.db import session_scope
from app.models import ApplicationAttempt, Task, UserPrompt
from app.schemas.sources import AgentBrowseSource
from app.services import prompts
from app.services.ingestion import browse
from tests.applier_support import cv_ready_job

PLATFORM = {
    "name": "Tecnoempleo",
    "platform": "tecnoempleo",
    "search_urls": ["https://www.tecnoempleo.com/ofertas-trabajo/?te=data"],
}


@pytest.fixture
def db() -> Iterator[None]:
    migrations.upgrade()
    with session_scope() as session:
        browse.save_source(session, AgentBrowseSource.model_validate(PLATFORM))
    yield


def test_request_answer_and_supersede(db: None) -> None:
    with session_scope() as session:
        first = prompts.request(session, "captcha", "Completa el captcha.", source_id=1)
        assert (first.status, first.seconds_left, first.source_name) == (
            "pending",
            300,
            "Tecnoempleo",
        )
        second = prompts.request(session, "captcha", "Otra vez el captcha.", source_id=1)
        assert prompts.get(session, first.id).status == "expired"  # solo vale el último
        assert [p.id for p in prompts.list_pending(session).prompts] == [second.id]
        done = prompts.answer(session, second.id, "skipped")
        assert done.status == "skipped" and done.answered_at is not None
        with pytest.raises(ValueError, match="ya no está pendiente"):
            prompts.answer(session, second.id, "done")
        assert prompts.list_pending(session).prompts == []


def test_unanswered_prompt_expires(db: None) -> None:
    with session_scope() as session:
        view = prompts.request(session, "login_required", "Inicia sesión.", timeout_seconds=60)
        row = session.get(UserPrompt, view.id)
        assert row is not None
        row.expires_at = row.created_at - timedelta(seconds=1)
    with session_scope() as session:
        assert prompts.list_pending(session).prompts == []
        assert prompts.get(session, view.id).status == "expired"


def test_wait_returns_as_soon_as_the_user_answers(db: None) -> None:
    with session_scope() as session:
        prompt_id = prompts.request(session, "captcha", "Completa el captcha.").id

    def answer_later() -> None:
        time.sleep(0.5)
        with session_scope() as session:
            prompts.answer(session, prompt_id, "done")

    thread = threading.Thread(target=answer_later)
    started = time.monotonic()
    thread.start()
    view = prompts.wait(prompt_id, max_seconds=20)
    thread.join()
    assert view.status == "done" and time.monotonic() - started < 10
    with session_scope() as session:
        pending = prompts.request(session, "captcha", "Otro.").id
    assert prompts.wait(pending, max_seconds=0).status == "pending"  # vuelve enseguida


def test_waiting_says_to_call_again_and_can_wait_longer(
    db: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    with session_scope() as session:
        prompt_id = prompts.request(session, "captcha", "Completa el captcha.").id
    view = prompts.wait(prompt_id, max_seconds=0)
    assert view.status == "pending" and "wait_user_action" in (view.next_step or "")
    # Una ejecución sin ventana que admite llamadas largas espera aunque el modelo pida poco.
    monkeypatch.setattr(get_settings(), "agent_wait_seconds", 20)

    def answer_later() -> None:
        time.sleep(0.5)
        with session_scope() as session:
            prompts.answer(session, prompt_id, "done")

    thread = threading.Thread(target=answer_later)
    thread.start()
    view = prompts.wait(prompt_id, max_seconds=0)
    thread.join()
    assert view.status == "done" and view.next_step is None


def test_done_on_an_assisted_application_fills_the_page_again(db: None) -> None:
    with session_scope() as session:
        job_id = cv_ready_job(session, "https://empresa.example.com/empleo")
        row = ApplicationAttempt(
            job_id=job_id, platform="generic", mode="fill", url="https://empresa.example.com",
            status="needs_user", fields=[], warnings=[],
        )  # fmt: skip
        session.add(row)
        session.flush()
        prompt_id = prompts.request(session, "captcha", "Captcha.", attempt_id=row.id).id
        prompts.answer(session, prompt_id, "done")
        tasks = [t.kind for t in session.query(Task).all()]
        assert "apply_fill_page" in tasks
        assert session.get(ApplicationAttempt, row.id).status == "queued"


def test_api_lists_and_answers(db: None) -> None:
    with session_scope() as session:
        prompt_id = prompts.request(session, "anti_bot", "Comprueba que eres una persona.").id
    with TestClient(create_app()) as client:
        pending = client.get("/prompts/pending").json()["prompts"]
        assert [(p["id"], p["title"]) for p in pending] == [
            (prompt_id, "La web pide comprobar que eres una persona")
        ]
        answered = client.post(f"/prompts/{prompt_id}/answer", json={"outcome": "done"})
        assert answered.status_code == 200 and answered.json()["status"] == "done"
        assert client.get("/prompts/pending").json()["prompts"] == []
        again = client.post(f"/prompts/{prompt_id}/answer", json={"outcome": "skipped"})
        assert again.status_code in (400, 409, 422)
        missing = client.post("/prompts/99/answer", json={"outcome": "done"})
        assert missing.status_code == 404


def test_a_question_returns_the_answer(session: Session) -> None:
    asked = prompts.ask(session, "¿Has trabajado con Airflow?", options=["Sí", "No"], job_id=None)
    assert (asked.kind, asked.title, asked.options) == (
        "question",
        "Tu agente te pregunta",
        ["Sí", "No"],
    )
    assert asked.seconds_left > 300

    answered = prompts.answer(session, asked.id, "done", " No, nunca ")
    assert (answered.status, answered.answer) == ("done", "No, nunca")
    assert prompts.get(session, asked.id).answer == "No, nunca"


def test_a_question_needs_an_answer_to_be_done(session: Session) -> None:
    asked = prompts.ask(session, "¿Con foto?")
    with pytest.raises(ValueError, match="respuesta"):
        prompts.answer(session, asked.id, "done", "   ")
    assert prompts.get(session, asked.id).status == "pending"


def test_skipping_a_question_sends_it_back_to_the_terminal(session: Session) -> None:
    asked = prompts.ask(session, "¿Con foto?")
    skipped = prompts.answer(session, asked.id, "skipped")
    assert (skipped.status, skipped.answer) == ("skipped", None)


# --- Fase 51.1: la tanda de `ask_user` ---------------------------------------------------------

BATCH = [
    prompts.Question(
        question="¿A qué niveles se presentaría?",
        header="Seniority",
        options=[
            prompts.QuestionOption(label="Junior", description="Hasta 2 años."),
            prompts.QuestionOption(label="Mid", recommended=True),
            prompts.QuestionOption(label="Senior"),
        ],
        multi_select=True,
    ),
    prompts.Question(
        question="¿Qué nivel tiene en SQL?",
        header="SQL",
        options=[prompts.QuestionOption(label="F"), prompts.QuestionOption(label="C")],
    ),
    prompts.Question(question="¿Cuántas personas había en el equipo?"),
]


def test_a_batch_of_questions_is_answered_one_by_one(session: Session) -> None:
    asked = prompts.ask(session, questions=BATCH)
    assert asked.kind == "question" and asked.options == []
    assert [q.header for q in asked.questions] == ["Seniority", "SQL", None]
    assert asked.message.startswith("1. ¿A qué niveles") and "\n3. ¿Cuántas" in asked.message
    answered = prompts.answer(
        session,
        asked.id,
        "done",
        question_answers=[
            prompts.QuestionAnswerIn(selected=["Senior", "Mid"]),
            prompts.QuestionAnswerIn(selected=["C"], text="lo uso a diario"),
            prompts.QuestionAnswerIn(text=" 6 "),
        ],
    )
    assert answered.question_answers is not None
    # Las elegidas, en el orden de las opciones; el texto, limpio.
    assert [(a.selected, a.text) for a in answered.question_answers] == [
        (["Mid", "Senior"], ""),
        (["C"], "lo uso a diario"),
        ([], "6"),
    ]
    assert answered.answer == "Seniority: Mid; Senior\nSQL: C; lo uso a diario\nPregunta 3: 6"
    again = prompts.get(session, asked.id)
    assert again.question_answers == answered.question_answers


def test_a_ranked_question_keeps_the_order_given(session: Session) -> None:
    ranked = prompts.Question(
        question="¿Qué puestos busca, por orden de preferencia?",
        header="Puestos",
        options=[
            prompts.QuestionOption(label="Data Engineer"),
            prompts.QuestionOption(label="Data Analyst"),
            prompts.QuestionOption(label="BI Developer"),
        ],
        ranked=True,
    )
    asked = prompts.ask(session, questions=[ranked])
    assert asked.questions[0].ranked and asked.questions[0].multi_select
    answered = prompts.answer(
        session,
        asked.id,
        "done",
        question_answers=[prompts.QuestionAnswerIn(selected=["BI Developer", "Data Engineer"])],
    )
    assert answered.question_answers is not None
    assert answered.question_answers[0].selected == ["BI Developer", "Data Engineer"]
    assert answered.answer == "Puestos: 1. BI Developer; 2. Data Engineer"


def test_a_grid_question_is_answered_row_by_row(session: Session) -> None:
    grid = prompts.Question(
        question="¿Qué nivel tiene en cada una?",
        header="Datos",
        items=["SQL", "Python", "DuckDB"],
        options=[
            prompts.QuestionOption(label="F", description="Fuerte"),
            prompts.QuestionOption(label="C"),
            prompts.QuestionOption(label="B"),
        ],
    )
    asked = prompts.ask(session, questions=[grid])
    assert asked.questions[0].items == ["SQL", "Python", "DuckDB"]
    with pytest.raises(ValueError, match="Falta elegir alguna fila"):
        prompts.answer(
            session,
            asked.id,
            "done",
            question_answers=[prompts.QuestionAnswerIn(rows=["F", "", "B"])],
        )
    with pytest.raises(ValueError, match="no tiene la opción «X»"):
        prompts.answer(
            session,
            asked.id,
            "done",
            question_answers=[prompts.QuestionAnswerIn(rows=["F", "X", "B"])],
        )
    answered = prompts.answer(
        session,
        asked.id,
        "done",
        question_answers=[
            prompts.QuestionAnswerIn(rows=["F", "C", "B"], text="DuckDB, solo en un proyecto")
        ],
    )
    assert answered.question_answers is not None
    assert [(r.item, r.selected) for r in answered.question_answers[0].rows] == [
        ("SQL", "F"),
        ("Python", "C"),
        ("DuckDB", "B"),
    ]
    assert answered.answer == "Datos: SQL: F, Python: C, DuckDB: B; DuckDB, solo en un proyecto"


@pytest.mark.parametrize(
    ("kwargs", "error"),
    [
        (
            {"items": ["SQL"], "options": [prompts.QuestionOption(label="F")]},
            "al menos dos opciones",
        ),
        (
            {
                "items": ["SQL"],
                "options": [prompts.QuestionOption(label="F"), prompts.QuestionOption(label="C")],
                "multi_select": True,
            },
            "una opción por fila",
        ),
        (
            {
                "items": ["SQL", "SQL "],
                "options": [prompts.QuestionOption(label="F"), prompts.QuestionOption(label="C")],
            },
            "no pueden repetirse",
        ),
    ],
)
def test_a_grid_needs_options_and_distinct_rows(kwargs: dict, error: str) -> None:
    with pytest.raises(ValueError, match=error):
        prompts.Question(question="¿Nivel?", **kwargs)


def test_a_ranked_question_needs_options() -> None:
    with pytest.raises(ValueError, match="`ranked` necesita opciones"):
        prompts.Question(question="¿Orden?", ranked=True)


@pytest.mark.parametrize(
    ("given", "error"),
    [
        ([prompts.QuestionAnswerIn(selected=["Mid"])], "falta contestar"),
        (
            [
                prompts.QuestionAnswerIn(selected=["Mid"]),
                prompts.QuestionAnswerIn(selected=["F", "C"]),
                prompts.QuestionAnswerIn(text="6"),
            ],
            "una sola opción",
        ),
        (
            [
                prompts.QuestionAnswerIn(selected=["Lead"]),
                prompts.QuestionAnswerIn(selected=["F"]),
                prompts.QuestionAnswerIn(text="6"),
            ],
            "no tiene la opción «Lead»",
        ),
        (
            [
                prompts.QuestionAnswerIn(selected=["Mid"]),
                prompts.QuestionAnswerIn(selected=["F"]),
                prompts.QuestionAnswerIn(text="  "),
            ],
            "Falta contestar la pregunta 3",
        ),
    ],
)
def test_a_batch_answer_is_checked(
    session: Session, given: list[prompts.QuestionAnswerIn], error: str
) -> None:
    asked = prompts.ask(session, questions=BATCH)
    with pytest.raises(ValueError, match=error):
        prompts.answer(session, asked.id, "done", question_answers=given)
    assert prompts.get(session, asked.id).status == "pending"


def test_a_long_batch_answer_keeps_one_line_per_question(session: Session) -> None:
    asked = prompts.ask(session, questions=BATCH)
    answered = prompts.answer(
        session,
        asked.id,
        "done",
        question_answers=[
            prompts.QuestionAnswerIn(selected=["Mid"], text="x" * 2000),
            prompts.QuestionAnswerIn(selected=["F"], text="y\n" * 900),
            prompts.QuestionAnswerIn(text="6"),
        ],
    )
    lines = (answered.answer or "").split("\n")
    assert len(lines) == 3 and lines[2] == "Pregunta 3: 6"
    assert len(answered.answer or "") <= prompts.MAX_ANSWER
    assert answered.question_answers and len(answered.question_answers[0].text) == 2000


def test_a_long_list_is_not_answered_with_one_click() -> None:
    assert AskUserInput(question="¿Sigo?", options=["Sí", "No", "Más tarde"])
    with pytest.raises(ValueError, match="multi_select"):
        AskUserInput(question="¿Qué portales?", options=["A", "B", "C", "D"])


def test_a_question_needs_one_form(session: Session) -> None:
    with pytest.raises(ValueError, match="no los dos"):
        prompts.ask(session, "¿Con foto?", questions=BATCH)
    with pytest.raises(ValueError, match="Falta la pregunta"):
        prompts.ask(session)
    with pytest.raises(ValueError, match="vacío"):
        prompts.ask(session, questions=[])
    with pytest.raises(ValueError, match="recomendada"):
        prompts.Question(
            question="¿Sí?",
            options=[
                prompts.QuestionOption(label="Sí", recommended=True),
                prompts.QuestionOption(label="No", recommended=True),
            ],
        )
    with pytest.raises(ValueError, match="repetirse"):
        prompts.Question(
            question="¿Sí?",
            options=[prompts.QuestionOption(label="Sí"), prompts.QuestionOption(label="Sí")],
        )


def test_api_answers_a_batch(db: None) -> None:
    with session_scope() as session:
        prompt_id = prompts.ask(session, questions=BATCH).id
    with TestClient(create_app()) as client:
        pending = client.get("/prompts/pending").json()["prompts"]
        assert pending[0]["questions"][0]["options"][1] == {
            "label": "Mid",
            "description": None,
            "recommended": True,
        }
        answered = client.post(
            f"/prompts/{prompt_id}/answer",
            json={
                "outcome": "done",
                "question_answers": [
                    {"selected": ["Junior"]},
                    {"selected": ["F"]},
                    {"text": "4"},
                ],
            },
        )
        assert answered.status_code == 200
        assert answered.json()["answer"] == "Seniority: Junior\nSQL: F\nPregunta 3: 4"
