"""El sector elegido antes de tener perfil (fase 55.3): se guarda aparte y, al crear el perfil (a
mano o con la propuesta del agente), pasa a `preferences.sector`."""

from pathlib import Path
from typing import get_args

import yaml
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.schemas.profile import SECTORS, Sector
from app.services import profile as profiles
from app.services import profile_editor, profile_proposals, prompts, sectors
from app.services.sectors import PendingSector

JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}
LOCAL = "http://127.0.0.1:8000"


def _minimal(**extra: object) -> profiles.MinimalProfile:
    return profiles.MinimalProfile(
        name="Demo Persona", headline="Psicóloga", role="Psicóloga sanitaria", **extra
    )


def _saved_prefs() -> dict:
    return yaml.safe_load(profiles.default_path().read_text(encoding="utf-8"))["preferences"]


def test_sector_list_matches_the_schema() -> None:
    assert set(SECTORS) == set(get_args(Sector))
    assert len(SECTORS) == 10 and SECTORS[-1] == "other"


def test_pending_sector_round_trip(isolated_env: Path, session: Session) -> None:
    assert sectors.pending(session) == PendingSector()
    sectors.save_pending(session, PendingSector(sector="health"))
    assert sectors.pending(session).sector == "health"
    # El texto de «otro» solo se guarda con `other`, y con los espacios recogidos.
    sectors.save_pending(session, PendingSector(sector="health", sector_other="Nada"))
    assert sectors.pending(session).sector_other is None
    sectors.save_pending(
        session, PendingSector(sector="other", sector_other="  Investigación   agraria ")
    )
    assert sectors.pending(session) == PendingSector(
        sector="other", sector_other="Investigación agraria"
    )
    sectors.clear_pending(session)
    assert sectors.pending(session) == PendingSector()


def test_minimal_profile_takes_the_pending_sector(isolated_env: Path, session: Session) -> None:
    sectors.save_pending(session, PendingSector(sector="health"))
    profile_editor.create_profile(session, _minimal())
    prefs = _saved_prefs()
    assert prefs["sector"] == "health"
    # Sin niveles: no se filtra por nivel.
    assert prefs["seniority_target"] == []
    assert sectors.pending(session) == PendingSector()  # ya vive en el perfil


def test_minimal_profile_without_sector_has_none(isolated_env: Path, session: Session) -> None:
    profile_editor.create_profile(session, _minimal(seniority=["junior"]))
    prefs = _saved_prefs()
    assert "sector" not in prefs and "sector_other" not in prefs


def test_user_choice_wins_over_the_agent_proposal(isolated_env: Path, session: Session) -> None:
    sectors.save_pending(session, PendingSector(sector="other", sector_other="Investigación"))
    prompt = profile_proposals.propose_create(session, _minimal(sector="health"), "Del CV.")
    view = prompts.get(session, prompt.id)
    assert view.proposal is not None and "+  sector: other" in view.proposal.diff
    assert "+  sector_other: Investigación" in view.proposal.diff
    assert view.proposal.reason.endswith("(Sector: el elegido en Primeros pasos.)")


def test_pending_other_without_text_keeps_the_agent_text(
    isolated_env: Path, session: Session
) -> None:
    sectors.save_pending(session, PendingSector(sector="other"))
    minimal = sectors.with_pending(session, _minimal(sector="other", sector_other="Arqueología"))
    assert (minimal.sector, minimal.sector_other) == ("other", "Arqueología")
    assert not sectors.overrides(session, _minimal(sector="other"))


def test_agent_proposal_keeps_its_sector_without_a_choice(
    isolated_env: Path, session: Session
) -> None:
    prompt = profile_proposals.propose_create(session, _minimal(sector="health"), "Del CV.")
    view = prompts.get(session, prompt.id)
    assert view.proposal is not None and "+  sector: health" in view.proposal.diff


def test_pending_sector_api(isolated_env: Path) -> None:
    migrations.upgrade()
    with TestClient(create_app(), base_url=LOCAL) as client:
        assert client.get("/profile/pending-sector").json() == {
            "sector": None,
            "sector_other": None,
        }
        saved = client.put("/profile/pending-sector", json={"sector": "creative"}, headers=JSON)
        assert saved.status_code == 200 and saved.json()["sector"] == "creative"
        assert client.get("/profile/pending-sector").json()["sector"] == "creative"
        bad = client.put("/profile/pending-sector", json={"sector": "astrology"}, headers=JSON)
        assert bad.status_code == 422
        # Desde otra web no se escribe.
        other = {**JSON, "Origin": "https://example.com"}
        assert (
            client.put(
                "/profile/pending-sector", json={"sector": "health"}, headers=other
            ).status_code
            == 403
        )
