"""Qué se pregunta antes de redactar el CV y cómo se guarda la respuesta (fase 49.2)."""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from typer.testing import CliRunner

from app import cli
from app.core import migrations
from app.core.db import session_scope
from app.models import SkillGapMark
from app.schemas.llm_io import JobExtraction
from app.services import prompts, skill_check, skill_gaps
from app.services.matching import skills
from tests.matching_support import demo_extraction_data, demo_profile
from tests.test_matching_service import add_job, extract, import_demo_profile

ALIASES = {"Apache Kafka": ["Kafka"], "Amazon Web Services": ["AWS"]}


def ext(**changes: Any) -> JobExtraction:
    data = demo_extraction_data("01-data-engineer")
    data.update(changes)
    return JobExtraction.model_validate(data)


def build(extraction: JobExtraction, marks: dict[str, str] | None = None):  # type: ignore[no-untyped-def]
    return skill_check.build_questions(1, extraction, demo_profile(), marks or {}, ALIASES)  # type: ignore[arg-type]


def names(items: list[Any]) -> list[str]:
    return [q.skill for q in items]


def req(text: str, kind: str, *keywords: str) -> dict[str, Any]:
    return {"text": text, "kind": kind, "keywords": list(keywords)}


def test_the_demo_job_has_nothing_to_ask() -> None:
    view = build(ext())  # el perfil de la demo respalda todo lo de la oferta 01
    assert (view.questions, view.omitted, view.marked) == ([], [], [])


def test_missing_preferred_skills_are_asked_too() -> None:
    view = build(ext(must_have_skills=["Python", "Kafka"], nice_to_have_skills=["Scala"]))
    assert [(q.skill, q.kind, q.origin) for q in view.questions] == [
        ("Kafka", "basic", "skill"),
        ("Scala", "preferred", "skill"),
    ]


def test_requirement_keywords_without_support_are_asked_with_their_text() -> None:
    view = build(
        ext(
            requirements=[
                req("Python y streaming de eventos", "basic", "Python", "event streaming"),
                req("Observabilidad de pipelines", "preferred", "observability"),
            ]
        )
    )
    assert [(q.skill, q.kind, q.origin, q.requirement) for q in view.questions] == [
        ("event streaming", "basic", "requirement", "Python y streaming de eventos"),
        ("observability", "preferred", "requirement", "Observabilidad de pipelines"),
    ]


def test_the_same_skill_is_asked_once_and_required_wins() -> None:
    view = build(
        ext(
            must_have_skills=["Python"],
            nice_to_have_skills=["Kafka"],
            requirements=[req("Streaming con Apache Kafka", "basic", "Apache Kafka")],
        )
    )
    (only,) = view.questions  # «Kafka» y «Apache Kafka» son la misma por el alias
    assert (only.skill, only.kind, only.requirement) == (
        "Kafka",
        "basic",
        "Streaming con Apache Kafka",
    )


def test_marked_skills_are_not_asked_again() -> None:
    view = build(
        ext(must_have_skills=["Kafka", "Scala"], nice_to_have_skills=["Rust"]),
        marks={"apache kafka": "gap", "scala": "have"},
    )
    assert names(view.questions) == ["Rust"]
    assert [(m.skill, m.mark) for m in view.marked] == [("Kafka", "gap"), ("Scala", "have")]


def test_required_first_and_at_most_eight() -> None:
    must = [f"Herramienta{i}" for i in range(6)]
    nice = [f"Extra{i}" for i in range(5)]
    view = build(ext(must_have_skills=must, nice_to_have_skills=nice))
    assert len(view.questions) == skill_check.MAX_SKILL_QUESTIONS
    assert names(view.questions) == [*must, "Extra0", "Extra1"]
    assert names(view.omitted) == ["Extra2", "Extra3", "Extra4"]


def test_old_extraction_only_counts_skills() -> None:
    view = build(ext(requirements=None, must_have_skills=["Kafka"]))
    assert view.needs_reextraction is True
    assert names(view.questions) == ["Kafka"]


# En la BD -----------------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def db(isolated_env: Path) -> Iterator[None]:
    migrations.upgrade()
    yield


def _job(**changes: Any) -> int:
    import_demo_profile()
    job_id = add_job()
    extract(job_id, **changes)
    return job_id


def _marks() -> dict[str, str]:
    with session_scope() as session:
        return {m.skill_key: m.status for m in session.scalars(select(SkillGapMark))}


def test_answers_save_marks_and_are_not_asked_again() -> None:
    job_id = _job(must_have_skills=["Python", "Kafka"], nice_to_have_skills=["Scala", "Rust"])
    with session_scope() as session:
        asked = prompts.ask_skills(
            session, job_id, doubts=["¿Se usó ADF en el proyecto de Brétema?"]
        )
    assert asked.kind == "skill_check" and asked.job_id == job_id
    assert names(asked.skills) == ["Kafka", "Scala", "Rust"]
    assert asked.doubts == ["¿Se usó ADF en el proyecto de Brétema?"]
    keys = {s.skill: s.key for s in asked.skills}
    with session_scope() as session:
        done = prompts.answer(
            session,
            asked.id,
            "done",
            skill_answers={keys["Kafka"]: "no", keys["Scala"]: "yes", keys["Rust"]: "basic"},
            doubt_answers=["No: fue Fabric (Dataflow Gen2)."],
        )
    assert done.status == "done"
    assert [(a.skill, a.answer) for a in done.skill_answers or []] == [
        ("Kafka", "no"),
        ("Scala", "yes"),
        ("Rust", "basic"),
    ]
    assert [(d.doubt, d.answer) for d in done.doubt_answers or []] == [
        ("¿Se usó ADF en el proyecto de Brétema?", "No: fue Fabric (Dataflow Gen2).")
    ]
    index = skills.alias_index()
    assert _marks() == {
        skills.canonical("Kafka", index): "gap",
        skills.canonical("Scala", index): "have",
    }  # «Por encima» no deja marca: va a los básicos del perfil
    with session_scope() as session:
        again = skill_check.get_skill_questions(session, job_id)
        waited = prompts.get(session, asked.id)
    assert names(again.questions) == ["Rust"]
    assert waited.skill_answers == done.skill_answers  # lo que lee `wait_user_action`


def test_every_skill_needs_an_answer() -> None:
    job_id = _job(must_have_skills=["Kafka", "Scala"])
    with session_scope() as session:
        asked = prompts.ask_skills(session, job_id)
        kafka = asked.skills[0].key
        with pytest.raises(ValueError, match="Scala"):
            prompts.answer(session, asked.id, "done", skill_answers={kafka: "no"})
    assert _marks() == {}


def test_skipping_saves_nothing() -> None:
    job_id = _job(must_have_skills=["Kafka"])
    with session_scope() as session:
        asked = prompts.ask_skills(session, job_id)
        skipped = prompts.answer(session, asked.id, "skipped")
    assert (skipped.status, skipped.skill_answers) == ("skipped", None)
    assert _marks() == {}


def test_a_subset_and_only_pending_skills() -> None:
    job_id = _job(must_have_skills=["Kafka", "Scala"])
    with session_scope() as session:
        skill_gaps.set_mark(session, "Scala", "gap")
        asked = prompts.ask_skills(session, job_id, skills=["kafka", "Kafka"])
        assert names(asked.skills) == ["Kafka"]
        with pytest.raises(prompts.SkillCheckError, match="Scala"):
            prompts.ask_skills(session, job_id, skills=["Scala"])  # ya marcada
        with pytest.raises(prompts.SkillCheckError, match="Python"):
            prompts.ask_skills(session, job_id, skills=["Python"])  # respaldada por el perfil


def test_only_doubts_or_nothing_to_ask() -> None:
    job_id = _job()
    with session_scope() as session:
        with pytest.raises(prompts.SkillCheckError, match="nada que preguntar"):
            prompts.ask_skills(session, job_id)
        only = prompts.ask_skills(session, job_id, doubts=["  ", "¿Cargo en Brétema?"])
        assert (only.skills, only.doubts) == ([], ["¿Cargo en Brétema?"])
        done = prompts.answer(session, only.id, "done")  # una duda sin contestar vale
        assert [d.answer for d in done.doubt_answers or []] == [""]
        with pytest.raises(prompts.SkillCheckError, match="3 dudas"):
            prompts.ask_skills(session, job_id, doubts=["a", "b", "c", "d"])


def test_cli_lists_what_to_ask() -> None:
    job_id = _job(must_have_skills=["Python", "Kafka"])
    result = CliRunner().invoke(cli.app, ["match", "questions", str(job_id)])
    assert result.exit_code == 0, result.output
    assert "Kafka · obligatoria" in result.output
    raw = CliRunner().invoke(cli.app, ["match", "questions", str(job_id), "--json"])
    assert names_from_json(raw.output) == ["Kafka"]


def names_from_json(output: str) -> list[str]:
    return [q["skill"] for q in json.loads(output)["questions"]]


def test_answers_must_match_what_was_asked_and_only_once() -> None:
    job_id = _job(must_have_skills=["Kafka"])
    with session_scope() as session:
        asked = prompts.ask_skills(session, job_id)
        kafka = asked.skills[0].key
        with pytest.raises(ValueError, match="No se preguntó"):
            prompts.answer(session, asked.id, "done", skill_answers={kafka: "no", "scala": "no"})
        with pytest.raises(ValueError, match="dudas"):
            prompts.answer(
                session, asked.id, "done", skill_answers={kafka: "no"}, doubt_answers=["x"]
            )
    assert _marks() == {}
    with session_scope() as session:
        prompts.answer(session, asked.id, "done", skill_answers={kafka: "no"})
    with session_scope() as session, pytest.raises(ValueError, match="ya no está pendiente"):
        prompts.answer(session, asked.id, "done", skill_answers={kafka: "yes"})
    assert set(_marks().values()) == {"gap"}


def test_long_doubts_and_omitted_skills_are_rejected_with_a_reason() -> None:
    job_id = _job(must_have_skills=[f"Herramienta{i}" for i in range(9)])
    with session_scope() as session:
        with pytest.raises(prompts.SkillCheckError, match="300 caracteres"):
            prompts.ask_skills(session, job_id, doubts=["x" * 301])
        with pytest.raises(prompts.SkillCheckError, match="omitted"):
            prompts.ask_skills(session, job_id, skills=["Herramienta8"])
        twice = prompts.ask_skills(session, job_id, doubts=["¿Cargo?", "¿Cargo?"])
        assert twice.doubts == ["¿Cargo?"]


def test_background_note_when_everything_left_is_marked() -> None:
    from app.services import agent_runs

    job_id = _job(must_have_skills=["Python"], nice_to_have_skills=["Scala"])
    with session_scope() as session:
        assert agent_runs._cv_gaps_note(session, job_id) == ""  # Scala está por preguntar
        skill_gaps.set_mark(session, "Scala", "gap")  # una deseable: también cuenta
        assert "No la tengo" in agent_runs._cv_gaps_note(session, job_id)
