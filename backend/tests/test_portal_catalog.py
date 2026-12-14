"""Portales sugeridos según el sector y los países del perfil (fase 55.6)."""

import json
from pathlib import Path
from urllib.parse import quote_plus

import yaml
from sqlalchemy.orm import Session

from app.core.config import REPO_ROOT
from app.models import Source
from app.schemas.profile import SECTORS
from app.services import job_sites, portal_catalog, profile, sectors
from app.services.portal_catalog import build_searches, get_catalog


def _portal(key: str) -> portal_catalog.Portal:
    return get_catalog().portals[key]


def test_every_sector_has_two_portals_the_agent_can_browse_in_spain() -> None:
    portals = get_catalog().portals.values()
    for sector in [s for s in SECTORS if s != "other"]:
        usable = [
            p
            for p in portals
            if p.agent
            and (p.sectors == "all" or sector in p.sectors)
            and (p.countries == "all" or "ES" in p.countries)
        ]
        assert len(usable) >= 2, sector


def test_portals_without_agent_say_how_to_use_them() -> None:
    for key, portal in get_catalog().portals.items():
        if not portal.agent:
            assert portal.use, key
            assert portal.search is None and portal.listing is None, key


def test_without_profile_only_general_portals_in_spain(session: Session) -> None:
    result = portal_catalog.suggest(session)
    assert result.sector is None
    assert result.countries == ["ES"]
    assert all(s.general for s in result.suggestions)
    ids = [s.id for s in result.suggestions]
    assert "infoempleo" in ids and "infojobs" in ids
    assert "tecnoempleo" not in ids  # solo de tecnología
    # Primero los que recorre el agente; sin puestos, sin búsquedas.
    agent = [s.agent for s in result.suggestions]
    assert agent == sorted(agent, reverse=True)
    assert all(not s.search_urls for s in result.suggestions if s.agent and s.id != "manfred")


def test_pending_sector_puts_its_portals_first(session: Session) -> None:
    sectors.save_pending(session, sectors.PendingSector(sector="health"))
    result = portal_catalog.suggest(session)
    assert result.sector == "health"
    assert result.suggestions[0].id == "portalesmedicos"
    assert result.suggestions[0].search_urls == [
        "https://www.portalesmedicos.com/empleo_formacion_medicina_salud/adverts.php"
    ]


def test_without_agent_no_searches_and_how_to_use(session: Session) -> None:
    sectors.save_pending(session, sectors.PendingSector(sector="creative"))
    result = {s.id: s for s in portal_catalog.suggest(session).suggestions}
    assert result["domestika"].agent is False
    assert result["domestika"].search_urls == []
    assert result["domestika"].use == ["capture"]
    assert "colejobs" not in result


def test_profile_roles_and_places_make_the_searches(session: Session) -> None:
    profile.import_profile(session, profile.EXAMPLE_PATH)
    prefs = profile.current(session).profile.preferences
    result = {s.id: s for s in portal_catalog.suggest(session).suggestions}
    role = prefs.roles[0]
    urls = result["infoempleo"].search_urls
    assert urls and all(u.startswith("https://www.infoempleo.com/trabajo/") for u in urls)
    assert quote_plus(role) in urls[0]
    assert len(urls) <= portal_catalog.MAX_SEARCHES


def test_searches_use_the_site_of_each_country() -> None:
    urls = build_searches(_portal("talent"), ["Enfermera"], ["Lisboa", "Madrid"], ["ES", "PT"])
    assert urls == [
        "https://pt.talent.com/jobs?k=Enfermera&l=Lisboa",
        "https://es.talent.com/jobs?k=Enfermera&l=Madrid",
    ]
    turijobs = build_searches(_portal("turijobs"), ["Cocinero"], ["Oporto"], ["ES", "PT"])
    assert turijobs == ["https://www.turijobs.com/pt-pt/anuncios-emprego/cocinero/oporto"]


def test_places_outside_the_portal_countries_fall_back_to_its_country() -> None:
    urls = build_searches(_portal("hosteleo"), ["Jefe de cocina"], ["París"], ["ES", "FR"])
    assert urls == ["https://hosteleo.com/es/jefe-de-cocina"]
    assert build_searches(_portal("colejobs"), ["Maestra"], ["A Coruña"], ["ES"]) == [
        "https://www.colejobs.es/ofertas-de-empleo/a-coruna/"
    ]


def test_country_of_the_profile_brings_its_portals(session: Session) -> None:
    sectors.save_pending(session, sectors.PendingSector(sector="hospitality"))
    ids = [s.id for s in portal_catalog.suggest(session).suggestions]
    assert "turijobs" in ids and "hosteleo" in ids


def test_saved_platforms_are_marked(session: Session) -> None:
    session.add(
        Source(
            kind="agent_browse",
            name="Mi Infoempleo",
            config={
                "platform": "portal-x",
                "search_urls": ["https://www.infoempleo.com/trabajo/x/"],
            },
        )
    )
    session.flush()
    result = {s.id: s for s in portal_catalog.suggest(session).suggestions}
    assert result["infoempleo"].added is True
    assert result["trabajos"].added is False


def test_catalog_domains_are_recognized_as_portals() -> None:
    site = job_sites.site_of("https://www.colejobs.es/ofertas-de-empleo/madrid/x-123")
    assert site is not None and site.kind == "portal" and site.name == "Colejobs"


def test_every_portal_has_its_reason_in_the_ui(isolated_env: Path) -> None:
    keys = set(get_catalog().portals)
    for language in ("es", "en"):
        path = REPO_ROOT / "frontend" / "src" / "locales" / language / "platforms.json"
        reasons = json.loads(path.read_text(encoding="utf-8"))["suggest"]["why"]
        assert set(reasons) == keys, language


def test_remote_is_not_a_place_to_search() -> None:
    urls = build_searches(_portal("infoempleo"), ["Contable"], ["Remoto", "Sevilla"], ["ES"])
    assert urls == ["https://www.infoempleo.com/trabajo/?search=Contable&region=Sevilla"]
    assert build_searches(_portal("infoempleo"), ["Contable"], ["Remoto"], ["ES"]) == [
        "https://www.infoempleo.com/trabajo/?search=Contable"
    ]


def test_profile_without_sector_only_general(session: Session, tmp_path: Path) -> None:
    data = yaml.safe_load(profile.EXAMPLE_PATH.read_text(encoding="utf-8"))
    data["preferences"].pop("sector", None)
    path = tmp_path / "sin-sector.yaml"
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    profile.import_profile(session, path)
    assert profile.current(session).profile.preferences.sector is None
    result = portal_catalog.suggest(session)
    assert result.suggestions and all(s.general for s in result.suggestions)


def test_technology_profile_brings_its_portals(session: Session) -> None:
    profile.import_profile(session, profile.EXAMPLE_PATH)
    result = portal_catalog.suggest(session)
    assert result.sector == "technology"
    assert result.suggestions[0].id == "manfred"
    assert "tecnoempleo" in [s.id for s in result.suggestions if not s.agent]


def test_portals_outside_the_profile_countries_are_left_out(session: Session) -> None:
    sectors.save_pending(session, sectors.PendingSector(sector="industry"))
    ids = [s.id for s in portal_catalog.suggest(session).suggestions]
    assert "tdrjobs" in ids
    # JOB TODAY sirve en España y Reino Unido; Dribbble en todos; ninguno de Portugal solo.
    assert all(
        get_catalog().portals[i].countries == "all" or "ES" in get_catalog().portals[i].countries
        for i in ids
    )


def test_a_broken_catalog_does_not_break_site_recognition(monkeypatch) -> None:
    monkeypatch.setattr(portal_catalog, "CATALOG_PATH", Path("no-existe.yaml"))
    site = job_sites.site_of("https://www.colejobs.es/x")
    assert site is not None and site.kind == "web"
