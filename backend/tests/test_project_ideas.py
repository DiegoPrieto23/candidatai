"""Ideas de proyectos para las skills que faltan (fase 57.5): validación, estados y paridad."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from app.core import migrations
from app.core.db import session_scope
from app.services import project_ideas, skill_gaps
from app.services.project_ideas import ProjectIdeaInput
from tests.skills_support import use_aliases_copy


@pytest.fixture(autouse=True)
def db(isolated_env: Path) -> Iterator[None]:
    migrations.upgrade()
    yield


@pytest.fixture(autouse=True)
def aliases_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    return use_aliases_copy(tmp_path, monkeypatch)


@pytest.fixture(autouse=True)
def gaps() -> None:
    with session_scope() as session:
        for skill in ("Kafka", "dbt", "Terraform"):
            skill_gaps.set_mark(session, skill, "gap")
        skill_gaps.set_mark(session, "Spark", "have")


def idea(
    title: str = "Pipeline con Kafka", skills: list[str] | None = None, **kw: Any
) -> ProjectIdeaInput:
    data: dict[str, Any] = {
        "title": title,
        "what": "Leer eventos simulados y agregarlos por minuto.",
        "skills": skills or ["Kafka"],
        "hours": 12,
        "deliverable": "Repositorio con README",
        "profile_hint": "Un proyecto con el enlace al repositorio.",
    }
    return ProjectIdeaInput(**(data | kw))


def save(*ideas: ProjectIdeaInput) -> project_ideas.SaveProjectIdeasResult:
    with session_scope() as session:
        return project_ideas.save_proposed(session, list(ideas))


def listed() -> list[project_ideas.ProjectIdeaView]:
    with session_scope() as session:
        return project_ideas.list_ideas(session).ideas


def status(idea_id: int, value: project_ideas.UserStatus) -> project_ideas.ProjectIdeaView:
    with session_scope() as session:
        return project_ideas.set_status(session, idea_id, value)


def test_guarda_las_propuestas_y_las_lista() -> None:
    result = save(idea(), idea("Modelo con dbt", ["dbt"]))
    assert (result.saved, result.replaced, result.kept) == (2, 0, 0)
    ideas = listed()
    assert [i.title for i in ideas] == ["Pipeline con Kafka", "Modelo con dbt"]
    assert ideas[0].status == "proposed" and ideas[0].skills == ["Kafka"]


def test_solo_skills_marcadas_no_la_tengo() -> None:
    for skills in (["Spark"], ["Python"]):
        with pytest.raises(ValueError, match="no está marcada «No la tengo»"):
            save(idea(skills=skills))
    # Cualquier forma de escribirla vale: se compara por la forma canónica.
    save(idea(skills=["KAFKA"]))


def test_topes_por_skill_y_en_total() -> None:
    with pytest.raises(ValueError, match="Como mucho 2 ideas por skill"):
        save(idea("A"), idea("B"), idea("C"))
    with pytest.raises(ValueError, match="Como mucho 5"):
        names = ["Kafka", "Kafka", "dbt", "dbt", "Terraform", "Terraform"]
        save(*[idea(str(i), [name]) for i, name in enumerate(names)])
    with pytest.raises(ValidationError):
        idea(skills=["Kafka", "dbt", "Terraform", "Kafka"])


def test_volver_a_proponer_solo_sustituye_las_propuestas() -> None:
    save(idea("Kafka 1"), idea("dbt 1", ["dbt"]), idea("Terraform 1", ["Terraform"]))
    first = {i.title: i.id for i in listed()}
    status(first["Kafka 1"], "in_progress")
    status(first["dbt 1"], "dismissed")
    result = save(idea("Kafka 2"))
    assert (result.saved, result.replaced, result.kept) == (1, 1, 2)
    assert [(i.title, i.status) for i in listed()] == [
        ("Kafka 1", "in_progress"),
        ("Kafka 2", "proposed"),
        ("dbt 1", "dismissed"),
    ]


def test_estados_desde_la_ui() -> None:
    save(idea())
    (only,) = listed()
    started = status(only.id, "in_progress")
    assert started.started_at is not None
    assert status(only.id, "proposed").started_at is None
    with pytest.raises(ValueError, match="no puede pasar"):
        status(only.id, "done")  # sin empezar
    status(only.id, "in_progress")
    done = status(only.id, "done")
    assert done.finished_at is not None
    with pytest.raises(LookupError):
        status(999, "done")


def test_en_el_perfil_solo_tras_terminarla() -> None:
    save(idea())
    (only,) = listed()
    with session_scope() as session, pytest.raises(ValueError, match="Solo una idea terminada"):
        project_ideas.mark_in_profile(session, only.id)
    status(only.id, "in_progress")
    status(only.id, "done")
    with session_scope() as session:
        assert project_ideas.mark_in_profile(session, only.id).status == "in_profile"
    with pytest.raises(ValueError, match="no puede pasar"):
        status(only.id, "in_progress")
    assert status(only.id, "dismissed").status == "dismissed"  # «Quitar»


def test_una_idea_cuya_skill_ya_no_es_hueco_se_marca() -> None:
    save(idea(), idea("Modelo con dbt", ["dbt"]))
    with session_scope() as session:
        skill_gaps.set_mark(session, "Kafka", "have")
    stale = {i.title: i.stale for i in listed()}
    assert stale == {"Pipeline con Kafka": True, "Modelo con dbt": False}


def test_descartar_una_terminada_y_un_id_que_no_existe() -> None:
    save(idea())
    (only,) = listed()
    status(only.id, "in_progress")
    status(only.id, "done")
    with session_scope() as session:
        back = project_ideas.set_status(session, only.id, "dismissed")
    assert back.status == "dismissed"
    with pytest.raises(project_ideas.ProjectIdeaNotFoundError):
        status(999, "proposed")
