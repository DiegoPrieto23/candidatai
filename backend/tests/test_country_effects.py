"""Fase 56.3c: lo que cambia con el país de búsqueda (idioma de búsqueda y moneda del mínimo),
y el flujo entero con un perfil de México y otro de Estados Unidos."""

import json
import shutil
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.cli_commands import app as cli_app
from app.core import migrations
from app.core.config import REPO_ROOT
from app.core.db import session_scope
from app.schemas.profile import CandidateProfile
from app.services import country_info, portal_catalog, profile
from app.services.matching.hard_filters import salary_floor_currency, salary_gap
from tests.matching_support import _demo_profile_data, demo_extraction

JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}
LOCAL = "http://127.0.0.1:8000"


def _profile(**private: Any) -> CandidateProfile:
    data = json.loads(json.dumps(_demo_profile_data()))
    data["private"] = private
    return CandidateProfile.model_validate(data)


def test_country_info_covers_the_catalog_countries() -> None:
    for key, portal in portal_catalog.get_catalog().portals.items():
        if portal.countries != "all":
            for country in portal.countries:
                assert country == "remote" or country in country_info.COUNTRIES, (key, country)
    assert country_info.language_of("US") == "en" and country_info.currency_of("MX") == "MXN"
    assert country_info.language_of("other") is None


def test_floor_without_currency_is_in_euros() -> None:
    assert salary_floor_currency(_profile(salary_floor_eur=30000)) == "EUR"
    assert salary_floor_currency(
        _profile(salary_floor_eur=500000, salary_floor_currency="MXN")
    ) == ("MXN")


def test_floor_currency_must_be_an_iso_code() -> None:
    with pytest.raises(ValueError, match="código de 3 letras"):
        _profile(salary_floor_eur=500000, salary_floor_currency="pesos")


def test_gap_only_in_the_floor_currency() -> None:
    mxn = demo_extraction(salary={"min": 20000, "max": 30000, "currency": "MXN", "period": "month"})
    # 30 000 al mes son 360 000 al año: por debajo de 500 000 MXN.
    assert salary_gap(mxn, 500000, "MXN") == 140000
    # Sin conversión: un mínimo en euros no se compara con pesos.
    assert salary_gap(mxn, 30000, "EUR") is None


@pytest.fixture
def client(isolated_env: Path) -> Iterator[TestClient]:
    migrations.upgrade()
    shutil.copyfile(REPO_ROOT / "demo" / "profile.example.yaml", isolated_env / "profile.yaml")
    with session_scope() as session:
        profile.import_profile(session, isolated_env / "profile.yaml")
    with TestClient(create_app(), base_url=LOCAL) as client:
        yield client


def _set_country(isolated_env: Path, country: str, **prefs: Any) -> None:
    path = isolated_env / "profile.yaml"
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    data["preferences"].update(search_country=country, locations={"preferred": []}, **prefs)
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    with session_scope() as session:
        profile.import_profile(session, path)


def _suggestions() -> dict[str, Any]:
    result = CliRunner().invoke(cli_app, ["sources", "suggest", "--json"])
    assert result.exit_code == 0, result.output
    return json.loads(result.output)


def test_floor_currency_is_saved_and_kept(client: TestClient, isolated_env: Path) -> None:
    floor = client.get("/profile/salary-floor").json()
    assert floor["salary_floor_currency"] == "EUR"
    body = {
        "file_hash": floor["file_hash"],
        "salary_floor_eur": 600000,
        "salary_floor_currency": "MXN",
    }
    assert client.put("/profile/salary-floor", json=body, headers=JSON).status_code == 200
    text = (isolated_env / "profile.yaml").read_text(encoding="utf-8")
    assert "salary_floor_currency: MXN" in text
    again = client.get("/profile/salary-floor").json()
    assert (again["salary_floor_eur"], again["salary_floor_currency"]) == (600000, "MXN")
    # Sin moneda, se conserva; en euros, la clave se quita.
    keep = {"file_hash": again["file_hash"], "salary_floor_eur": 650000}
    assert client.put("/profile/salary-floor", json=keep, headers=JSON).status_code == 200
    assert client.get("/profile/salary-floor").json()["salary_floor_currency"] == "MXN"
    euros = {
        "file_hash": client.get("/profile/salary-floor").json()["file_hash"],
        "salary_floor_eur": 30000,
        "salary_floor_currency": "EUR",
    }
    assert client.put("/profile/salary-floor", json=euros, headers=JSON).status_code == 200
    saved = yaml.safe_load((isolated_env / "profile.yaml").read_text("utf-8"))
    assert "salary_floor_currency" not in saved["private"]
    bad = {**euros, "file_hash": None, "salary_floor_currency": "pesos"}
    assert client.put("/profile/salary-floor", json=bad, headers=JSON).status_code == 422


def test_mexico_flow(client: TestClient, isolated_env: Path) -> None:
    _set_country(isolated_env, "MX", search_region="Monterrey")
    result = _suggestions()
    assert (result["country"], result["search_language"], result["currency"]) == ("MX", "es", "MXN")
    ids = {s["id"]: s for s in result["suggestions"]}
    assert ids["computrabajo"]["home"] == "https://mx.computrabajo.com"
    assert "infojobs" not in ids
    # Las búsquedas de Talent.com van al sitio mexicano y a la ciudad elegida.
    assert all(u.startswith("https://mx.talent.com/") for u in ids["talent"]["search_urls"])
    assert any("Monterrey" in u for u in ids["talent"]["search_urls"])


def test_united_states_flow(client: TestClient, isolated_env: Path) -> None:
    _set_country(isolated_env, "US", remote_international=True)
    result = _suggestions()
    assert (result["country"], result["search_language"], result["currency"]) == ("US", "en", "USD")
    ids = {s["id"] for s in result["suggestions"]}
    assert {"usajobs", "dice", "weworkremotely", "linkedin"} <= ids
    assert "computrabajo" not in ids and "infojobs" not in ids
