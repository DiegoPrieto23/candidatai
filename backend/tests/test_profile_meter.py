"""Medidor del perfil (fase 57.7): pesos por sector, «No aplica» y qué mejorar primero."""

from typing import Any

from fastapi.testclient import TestClient

from app.api.main import create_app
from app.core import migrations
from app.core.db import session_scope
from app.schemas.profile import CandidateProfile
from app.services import profile, profile_meter
from tests.matching_support import demo_profile


def checks(meter: profile_meter.ProfileMeter) -> dict[str, profile_meter.MeterCheck]:
    return {check.id: check for check in meter.checks}


def changed(base: CandidateProfile, **fields: Any) -> CandidateProfile:
    data = base.model_dump(mode="json")
    data.update(fields)
    return CandidateProfile.model_validate(data)


def test_demo_profile_has_a_score_and_a_short_list() -> None:
    meter = profile_meter.measure(demo_profile())
    assert 0 < meter.score <= 100
    assert len(meter.top) <= profile_meter.TOP
    by_id = checks(meter)
    assert all(by_id[check].status == "todo" for check in meter.top)
    gains = [by_id[check].gain for check in meter.top]
    assert gains == sorted(gains, reverse=True)


def test_weights_depend_on_the_sector() -> None:
    tech = checks(profile_meter.measure(demo_profile(sector="technology")))
    health = checks(profile_meter.measure(demo_profile(sector="health")))
    hospitality = checks(profile_meter.measure(demo_profile(sector="hospitality")))
    assert "credential" not in tech and "credential" in health  # la colegiación, donde se pide
    assert tech["public_link"].weight > health["public_link"].weight
    assert "project_links" not in hospitality


def test_figures_stories_and_summary() -> None:
    base = demo_profile(sector="technology", languages_for_work=["es", "en"])
    data = base.model_dump(mode="json")
    data["summary"] = {"es": "Data Engineer con cinco años en pipelines.", "en": None}
    data["stories"] = []
    exp = data["experience"][0]
    exp["achievements"] = [
        {"id": "a1", "text": "Bajé un 35 % la carga nocturna", "skills": []},
        {"id": "a2", "text": "Mejoré la documentación del equipo", "skills": []},
    ]
    data["experience"] = [exp]
    meter = profile_meter.measure(CandidateProfile.model_validate(data))
    by_id = checks(meter)
    figures = by_id["achievement_figures"]
    assert (figures.done, figures.total, figures.status) == (1, 2, "todo")
    assert by_id["summary"].missing == ["en"] and by_id["summary"].action == "translate-summary"
    assert by_id["stories"].done == 0 and by_id["stories"].action == "propose-stories"


def test_not_applicable_stops_counting_and_raises_the_score() -> None:
    base = demo_profile(sector="technology")
    meter = profile_meter.measure(base)
    pending = meter.top[0]
    skipped = profile_meter.measure(base, {pending})
    assert checks(skipped)[pending].status == "not_applicable"
    assert checks(skipped)[pending].gain == 0 and pending not in skipped.top
    assert skipped.score > meter.score and skipped.not_applicable == 1


def test_everything_not_applicable_counts_nothing() -> None:
    meter = profile_meter.measure(demo_profile(sector="health"), set(profile_meter.BLOCKS))
    assert meter.score == 100 and meter.top == [] and meter.counted == 0


def test_without_experience_or_sector() -> None:
    data = demo_profile().model_dump(mode="json")
    data["experience"], data["stories"] = [], []
    data["preferences"].pop("sector", None)
    meter = profile_meter.measure(CandidateProfile.model_validate(data))
    by_id = checks(meter)
    assert meter.sector is None and "credential" not in by_id
    assert "experience_achievements" not in by_id and "achievement_figures" not in by_id
    assert by_id["stories"].action is None  # sin experiencia no hay de dónde sacarlas


def test_summary_when_working_in_other_languages() -> None:
    base = demo_profile(languages_for_work=["fr"])
    data = base.model_dump(mode="json")
    data["summary"] = {"es": "Data Engineer con cinco años en pipelines.", "en": None}
    summary = checks(profile_meter.measure(CandidateProfile.model_validate(data)))["summary"]
    assert summary.status == "ok"  # el perfil siempre lleva resumen en uno de los dos


def test_the_agent_can_only_read_it() -> None:
    from app.agent_interface.tools import TOOLS

    names = {tool.name for tool in TOOLS if "meter" in tool.name}
    assert names == {"get_profile_meter"}


def test_api_reads_and_marks_not_applicable() -> None:
    migrations.upgrade()
    with TestClient(create_app()) as client:
        assert client.get("/profile/meter").status_code == 404  # sin perfil
        with session_scope() as session:
            profile.import_profile(session, profile.EXAMPLE_PATH)
        meter = client.get("/profile/meter").json()
        first = meter["top"][0]
        url = f"/profile/meter/{first}/not-applicable"
        foreign = {"Origin": "https://evil.example", "Content-Type": "application/json"}
        assert client.post(url, json={"not_applicable": True}, headers=foreign).status_code == 403
        marked = client.post(url, json={"not_applicable": True}).json()
        assert marked["not_applicable"] == 1 and first not in marked["top"]
        back = client.post(url, json={"not_applicable": False}).json()
        assert back["not_applicable"] == 0
        unknown = client.post("/profile/meter/nope/not-applicable", json={"not_applicable": True})
        assert unknown.status_code == 422
