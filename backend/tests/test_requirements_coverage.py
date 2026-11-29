"""Cruce de los requisitos de una oferta con el perfil (fase 49), puro y en la BD."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from typer.testing import CliRunner

from app import cli
from app.core import migrations
from app.core.db import session_scope
from app.schemas.llm_io import Requirement
from app.services import events, profile, skill_gaps
from app.services.extractions import ExtractionNotFoundError
from app.services.matching.requirements import cover_requirements, get_requirements_coverage
from app.services.pipeline import Actor, EventType, Stage
from tests.matching_support import demo_profile
from tests.test_matching_service import add_job, extract, import_demo_profile

ALIASES = {"Apache Spark": ["PySpark", "Spark"], "Amazon Web Services": ["AWS"]}


def req(*keywords: str, kind: str = "basic") -> Requirement:
    return Requirement(text=" y ".join(keywords), kind=kind, keywords=list(keywords))  # type: ignore[arg-type]


def cover(*reqs: Requirement, marks: dict[str, str] | None = None):  # type: ignore[no-untyped-def]
    return cover_requirements(list(reqs), demo_profile(), marks, ALIASES)


def test_skill_of_an_achievement_supports_the_requirement() -> None:
    (item,) = cover(req("LangChain"))
    assert item.status == "supported"
    refs = {(e.kind, e.ref, e.via) for e in item.evidence}
    assert ("achievement", "exp-norteconsulting/a3", "skill") in refs
    assert ("skill", "LangChain", "skill") in refs


def test_text_of_an_achievement_counts_as_whole_words() -> None:
    (item,) = cover(req("pipeline"))  # «pipelines» en el texto: singular y plural casan
    assert {e.ref for e in item.evidence} >= {"exp-norteconsulting/a1", "exp-datagal/a2"}
    assert all(e.via == "text" for e in item.evidence)
    (none,) = cover(req("pipe"))  # una parte de palabra no cuenta
    assert none.status == "gap"


def test_alias_matches_skills_and_text() -> None:
    (item,) = cover(req("Amazon Web Services"))  # el perfil dice «AWS»
    assert ("skill", "AWS") in {(e.kind, e.ref) for e in item.evidence}


def test_role_education_certification_and_language() -> None:
    role, cert, lang = cover(req("Data Engineer"), req("Cloud Practitioner"), req("Inglés"))
    assert ("experience", "exp-norteconsulting") in {(e.kind, e.ref) for e in role.evidence}
    assert ("certification", "cert-aws-ccp") in {(e.kind, e.ref) for e in cert.evidence}
    assert ("language", "Inglés (B2)") in {(e.kind, e.ref) for e in lang.evidence}


def test_project_and_basic_skill() -> None:
    project, basic = cover(req("scikit-learn"), req("Docker", kind="preferred"))
    assert ("project", "prj-tfg") in {(e.kind, e.ref) for e in project.evidence}
    assert basic.status == "supported"
    assert [(e.kind, e.ref) for e in basic.evidence] == [("skill", "Docker")]


def test_partial_and_gap() -> None:
    partial, gap = cover(req("Python", "Kafka"), req("multi-agent", "orchestration"))
    assert (partial.status, partial.missing_keywords) == ("partial", ["Kafka"])
    assert (gap.status, gap.missing_keywords) == ("gap", ["multi-agent", "orchestration"])
    assert gap.evidence == []


def test_marks_are_reported_by_canonical_key() -> None:
    (item,) = cover(req("Kafka", "PySpark"), marks={"kafka": "gap", "apache spark": "have"})
    assert [(m.keyword, m.mark) for m in item.marks] == [("Kafka", "gap"), ("PySpark", "have")]


# En la BD -----------------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def db(isolated_env: Path) -> Iterator[None]:
    migrations.upgrade()
    yield


def test_demo_job_requirements_are_crossed_with_the_profile() -> None:
    import_demo_profile()
    job_id = add_job()
    extract(job_id)
    with session_scope() as session:
        skill_gaps.set_mark(session, "Docker", "gap")
        view = get_requirements_coverage(session, job_id)
    assert view.needs_reextraction is False
    assert view.requirements is not None
    status = {r.text: r.status for r in view.requirements}
    assert status["Python y SQL avanzados"] == "supported"
    assert status["Experiencia en retail"] == "supported"  # por el `context` de la experiencia
    assert (view.basic.supported, view.basic.gap) == (4, 0)
    docker = next(r for r in view.requirements if r.text == "Docker")
    assert [(m.keyword, m.mark) for m in docker.marks] == [("Docker", "gap")]


def test_old_extraction_needs_reextraction() -> None:
    import_demo_profile()
    job_id = add_job()
    extract(job_id, "02-analytics-engineer")  # sin `requirements`, como las anteriores a la 49
    with session_scope() as session:
        view = get_requirements_coverage(session, job_id)
    assert (view.needs_reextraction, view.requirements) == (True, None)
    assert view.basic.supported == view.preferred.gap == 0


def test_without_extraction_or_profile() -> None:
    job_id = add_job()
    with session_scope() as session, pytest.raises(ExtractionNotFoundError):
        get_requirements_coverage(session, job_id)
    extract(job_id)
    with session_scope() as session, pytest.raises(profile.ProfileNotFoundError):
        get_requirements_coverage(session, job_id)


def test_extracting_an_approved_job_again_keeps_its_stage() -> None:
    import_demo_profile()
    job_id = add_job()
    extract(job_id, "02-analytics-engineer")
    with session_scope() as session:
        events.record(session, job_id, EventType.APPROVED, Actor.USER)
    result = extract(job_id)
    assert result.stage == Stage.APPROVED
    with session_scope() as session:
        assert get_requirements_coverage(session, job_id).needs_reextraction is False


def test_cli_prints_requirements_and_the_reread_hint() -> None:
    import_demo_profile()
    old, new = add_job(), add_job("Analytics Engineer", "Lonxa Retail Tech")
    extract(old, "02-analytics-engineer")
    extract(new)
    runner = CliRunner()
    out = runner.invoke(cli.app, ["match", "requirements", str(new)])
    assert out.exit_code == 0, out.output
    assert "Básicos: 4 respaldados, 0 en parte, 0 sin respaldo" in out.output
    assert "✓ Python y SQL avanzados" in out.output
    hint = runner.invoke(cli.app, ["match", "requirements", str(old)])
    assert hint.exit_code == 0 and "Volver a leer la oferta" in hint.output


def test_short_keywords_only_match_by_skill() -> None:
    # «C» o «Go» como palabra suelta de un texto no prueban nada; como skill del perfil, sí.
    profile = demo_profile()
    profile.experience[0].achievements[0].text += " Go to market en C."
    (item,) = cover_requirements([req("Go")], profile, None, ALIASES)
    assert item.status == "gap"
    (python,) = cover_requirements([req("R", "Python")], profile, None, ALIASES)
    assert python.missing_keywords == ["R"]


def test_evidence_is_capped_per_keyword_with_skills_first() -> None:
    assert cover(req("Python"))[0].evidence_truncated is False  # tres logros, proyecto y skill
    profile = demo_profile()
    profile.experience[0].achievements[1].skills.append("Python")
    profile.experience[1].achievements[0].text += " Con Python."  # por texto: va al final
    (item,) = cover_requirements([req("Python")], profile, None, ALIASES)
    assert item.evidence_truncated is True
    assert len(item.evidence) == 5
    assert all(e.via == "skill" for e in item.evidence)
    assert cover(req("LangChain"))[0].evidence_truncated is False
