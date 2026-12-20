"""Fase 56.3a: el país donde se busca, en el perfil y en Primeros pasos, y lo que cambia con él."""

from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.models import Source
from app.schemas.profile import Preferences
from app.schemas.sources import AgentBrowseSource
from app.services import (
    portal_catalog,
    profile,
    profile_editor,
    profile_proposals,
    prompts,
    sectors,
)
from app.services.ingestion import browse
from app.services.ingestion import service as sources_service
from app.services.profile import MinimalProfile


def _with_prefs(session: Session, tmp_path: Path, **prefs: object) -> None:
    data = yaml.safe_load(profile.EXAMPLE_PATH.read_text(encoding="utf-8"))
    data["preferences"].update(prefs)
    path = tmp_path / "perfil.yaml"
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    profile.import_profile(session, path)


def test_profiles_without_country_search_in_spain(session: Session) -> None:
    profile.import_profile(session, profile.EXAMPLE_PATH)
    result = portal_catalog.suggest(session)
    assert result.country == "ES" and result.countries[0] == "ES"
    assert result.remote_international is False
    # No se escribe nada en el perfil: el que no lo tiene sigue igual (mismo hash).
    current = profile.current(session).profile
    assert "search_country" not in current.preferences.model_dump(mode="json")
    explicit = current.model_copy(
        update={
            "preferences": current.preferences.model_copy(
                update={
                    "search_country": None,
                    "search_region": None,
                    "remote_international": False,
                }
            )
        }
    )
    assert profile.content_hash(explicit) == profile.content_hash(current)


def test_country_field_accepts_iso_codes_and_other() -> None:
    base = yaml.safe_load(profile.EXAMPLE_PATH.read_text(encoding="utf-8"))["preferences"]
    assert Preferences.model_validate({**base, "search_country": "MX"}).search_country == "MX"
    assert Preferences.model_validate({**base, "search_country": "other"}).search_country == "other"
    with pytest.raises(ValidationError):
        Preferences.model_validate({**base, "search_country": "mexico"})
    dumped = Preferences.model_validate(base).model_dump(mode="json")
    assert not {"search_country", "search_region", "remote_international"} & set(dumped)


def test_profile_country_replaces_spain(session: Session, tmp_path: Path) -> None:
    _with_prefs(
        session,
        tmp_path,
        search_country="MX",
        search_region="Monterrey",
        locations={"preferred": ["Guadalajara"]},
    )
    context = portal_catalog.search_context(session)
    assert context.countries == ["MX"]
    assert context.places == ["Monterrey", "Guadalajara"]
    ids = [s.id for s in portal_catalog.suggest(session).suggestions]
    assert "infojobs" not in ids  # solo de España
    assert "linkedin" in ids  # en todos los países


def test_other_country_keeps_only_international_portals(session: Session, tmp_path: Path) -> None:
    _with_prefs(
        session,
        tmp_path,
        search_country="other",
        search_country_other="Bolivia",
        locations={"preferred": ["La Paz"]},
    )
    result = portal_catalog.suggest(session)
    assert result.country == "other" and result.country_other == "Bolivia"
    assert result.local == 0
    assert result.suggestions and all(
        portal_catalog.get_catalog().portals[s.id].countries == "all" for s in result.suggestions
    )


def test_remote_international_brings_remote_portals(
    session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    catalog = portal_catalog.get_catalog().model_copy(deep=True)
    catalog.portals["remotisimo"] = portal_catalog.Portal(
        name="Remotísimo",
        domains=["remotisimo.example"],
        countries=["remote"],
        sectors="all",
        agent=True,
        why="Ofertas en remoto.",
        listing="https://remotisimo.example/jobs",
        checked="2026-12-18",
    )
    monkeypatch.setattr(portal_catalog, "get_catalog", lambda: catalog)
    _with_prefs(session, tmp_path, search_country="MX")
    assert "remotisimo" not in [s.id for s in portal_catalog.suggest(session).suggestions]
    _with_prefs(session, tmp_path, search_country="MX", remote_international=True)
    assert "remotisimo" in [s.id for s in portal_catalog.suggest(session).suggestions]


def test_pending_country_goes_into_the_new_profile(session: Session, isolated_env: Path) -> None:
    choice = sectors.PendingCountry(
        search_country="CL", search_region="  Santiago  ", remote_international=True
    )
    saved = sectors.save_pending_country(session, choice)
    assert saved.search_region == "Santiago" and saved.remote_international
    assert portal_catalog.search_context(session).country == "CL"

    profile_editor.create_profile(
        session, MinimalProfile(name="Ana Pérez", headline="Analista", role="Analista de datos")
    )
    prefs = profile.current(session).profile.preferences
    assert (prefs.search_country, prefs.search_region, prefs.remote_international) == (
        "CL",
        "Santiago",
        True,
    )
    assert sectors.pending_country(session).search_country is None  # ya está en el perfil


def test_pending_other_country_keeps_its_name_and_clears(session: Session) -> None:
    sectors.save_pending_country(
        session, sectors.PendingCountry(search_country="other", search_country_other="Bolivia")
    )
    assert sectors.pending_country(session).search_country_other == "Bolivia"
    sectors.save_pending_country(
        session, sectors.PendingCountry(search_country="AR", search_country_other="Bolivia")
    )
    assert sectors.pending_country(session).search_country_other is None
    sectors.save_pending_country(session, sectors.PendingCountry())
    assert sectors.pending_country(session) == sectors.PendingCountry()


def _platform(session: Session, name: str, url: str, platform: str = "otro") -> None:
    browse.save_source(session, AgentBrowseSource(name=name, platform=platform, search_urls=[url]))


def test_country_change_is_noticed_until_acknowledged(session: Session, tmp_path: Path) -> None:
    _with_prefs(session, tmp_path, search_country="MX")
    assert portal_catalog.suggest(session).country_changed is False  # sin plataformas
    _platform(session, "OCC", "https://www.occ.com.mx/empleos/de-analista/")
    # La primera plataforma anota el país de ahora: no hay aviso.
    assert portal_catalog.suggest(session).country_changed is False

    _with_prefs(session, tmp_path, search_country="CO")
    assert portal_catalog.suggest(session).country_changed is True
    after = portal_catalog.acknowledge_country(session)
    assert after.country_changed is False
    # Las plataformas guardadas no se tocan.
    assert [s.name for s in session.query(Source).filter_by(kind="agent_browse")] == ["OCC"]


def test_platforms_from_before_are_taken_as_spain(session: Session, tmp_path: Path) -> None:
    session.add(Source(kind="agent_browse", name="Vieja", config={"platform": "x"}))
    session.flush()
    profile.import_profile(session, profile.EXAMPLE_PATH)
    assert portal_catalog.suggest(session).country_changed is False
    _with_prefs(session, tmp_path, search_country="AR")
    assert portal_catalog.suggest(session).country_changed is True


def test_platforms_say_whether_they_are_tested(session: Session) -> None:
    _platform(session, "Infoempleo", "https://www.infoempleo.com/trabajo/x/")
    _platform(session, "Bolsa local", "https://empleos.bolsa-local.example/buscar?q=x")
    views = {
        s.name: s.browse for s in sources_service.list_sources(session, "agent_browse").sources
    }
    assert views["Infoempleo"] is not None and views["Infoempleo"].tested is True
    assert views["Bolsa local"] is not None and views["Bolsa local"].tested is False


def test_only_own_platforms_also_get_the_country_notice(session: Session, tmp_path: Path) -> None:
    session.add(Source(kind="agent_browse", name="Bolsa local", config={"platform": "bolsa"}))
    session.flush()
    _with_prefs(session, tmp_path, search_country="PE")
    assert portal_catalog.suggest(session).country_changed is True


def test_the_choice_in_first_steps_wins_over_the_agent(
    isolated_env: Path, session: Session
) -> None:
    sectors.save_pending_country(session, sectors.PendingCountry(search_country="AR"))
    minimal = MinimalProfile(
        name="Ana Pérez", headline="Analista", role="Analista", search_country="MX"
    )
    prompt = profile_proposals.propose_create(session, minimal, "Del CV.")
    view = prompts.get(session, prompt.id)
    assert view.proposal is not None and "search_country: AR" in view.proposal.diff


JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}


def test_country_routes_are_for_the_ui(isolated_env: Path) -> None:
    migrations.upgrade()
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        assert client.get("/profile/pending-country").json()["search_country"] is None
        saved = client.put(
            "/profile/pending-country",
            json={"search_country": "US", "search_region": "Austin"},
            headers=JSON,
        )
        assert saved.status_code == 200 and saved.json()["search_region"] == "Austin"
        suggestions = client.get("/sources/platforms/suggestions").json()
        assert suggestions["country"] == "US"
        bad = client.put("/profile/pending-country", json={"search_country": "usa"}, headers=JSON)
        assert bad.status_code == 422
        ack = client.post("/sources/platforms/suggestions/ack-country", json={}, headers=JSON)
        assert ack.status_code == 200 and ack.json()["country_changed"] is False
        other = {**JSON, "Origin": "https://example.com"}
        for method, path in (
            ("PUT", "/profile/pending-country"),
            ("POST", "/sources/platforms/suggestions/ack-country"),
        ):
            assert client.request(method, path, json={}, headers=other).status_code == 403
