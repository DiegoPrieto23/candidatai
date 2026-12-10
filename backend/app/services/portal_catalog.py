"""Portales de empleo sugeridos según el sector y los países del perfil (fase 55.6).

El catálogo vive en `config/job_portals.yaml`. Cada portal dice si el agente puede recorrerlo con
el navegador del usuario (su robots.txt y sus condiciones de uso lo permiten) o, si no, cómo se usa
sin agente: alertas por correo, el botón «Enviar a CandidatAI» o su conector con clave. Las
sugerencias son los del sector más los generalistas, en España y en los países de las ubicaciones
del perfil, con las búsquedas ya hechas a partir de sus puestos y sus ubicaciones.
"""

from datetime import date
from functools import lru_cache
from typing import Literal
from urllib.parse import quote_plus, urlsplit

import yaml
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.policies import CONFIG_DIR
from app.models import Source
from app.schemas.profile import SECTORS, Sector
from app.services import profile as profile_service
from app.services import sectors
from app.services.documents.options import detect_countries
from app.services.normalize import fold

CATALOG_PATH = CONFIG_DIR / "job_portals.yaml"
HOME_COUNTRY = "ES"  # siempre: la app nació para buscar en España
MAX_SEARCHES = 10  # el máximo de búsquedas de una plataforma
MAX_ROLES = 3
MAX_PLACES = 2
_NOT_PLACES = frozenset({"remoto", "remote", "teletrabajo", "hibrido", "hybrid", "en remoto"})

Use = Literal["alerts", "capture", "api"]


class Portal(BaseModel):
    """Un portal del catálogo, tal como está en `config/job_portals.yaml`."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1)
    domains: list[str] = Field(min_length=1)
    countries: list[str] | Literal["all"]
    sectors: list[Sector] | Literal["all"]
    agent: bool
    use: list[Use] = []
    why: str = Field(min_length=1)
    sites: dict[str, str] = {}
    search: str | None = None
    search_place: str | None = None
    listing: str | None = None
    listing_place: str | None = None
    checked: date

    @model_validator(mode="after")
    def _consistent(self) -> "Portal":
        if self.agent and not (self.search or self.listing):
            raise ValueError("un portal para el agente necesita `search` o `listing`.")
        if self.listing_place and not self.listing:
            raise ValueError("`listing_place` necesita `listing`.")
        if not self.agent and not self.use:
            raise ValueError("un portal sin agente necesita `use` (alerts, capture o api).")
        if "{site}" in " ".join(filter(None, [self.search, self.search_place])) and (
            "default" not in self.sites
        ):
            raise ValueError("`{site}` en las búsquedas necesita `sites.default`.")
        return self


class Catalog(BaseModel):
    model_config = ConfigDict(extra="forbid")

    portals: dict[str, Portal]


class PortalSuggestion(BaseModel):
    id: str = Field(description="Id corto, el de `platform` al guardarlo con `save_source`.")
    name: str
    home: str = Field(description="Su página de inicio.")
    why: str = Field(description="Para quién es, en una línea.")
    general: bool = Field(description="Generalista (`true`) o del sector (`false`).")
    agent: bool = Field(
        description=(
            "`true`: el agente puede recorrerlo (guárdalo con `save_source`). `false`: sus "
            "condiciones o su robots.txt no lo permiten; se usa como dice `use`."
        )
    )
    use: list[Use] = Field(
        description=(
            "Sin agente: `alerts` (alertas por correo), `capture` (botón de captura) o `api`."
        )
    )
    search_urls: list[str] = Field(
        description=(
            "Con `agent`, las búsquedas sacadas de los puestos y las ubicaciones del perfil (o la "
            "página con todas sus ofertas); vacía sin agente."
        )
    )
    added: bool = Field(description="Ya está entre las plataformas del usuario.")
    checked: date = Field(description="Cuándo se comprobó por última vez.")


class PortalSuggestions(BaseModel):
    sector: Sector | None = Field(description="El del perfil (o el elegido sin perfil).")
    countries: list[str] = Field(description="España y los países de las ubicaciones del perfil.")
    suggestions: list[PortalSuggestion]


@lru_cache
def _load(path: str, mtime_ns: int) -> Catalog:
    with open(path, encoding="utf-8") as fh:
        data = yaml.safe_load(fh) or {}
    catalog = Catalog.model_validate(data)
    for key, portal in catalog.portals.items():
        if portal.sectors != "all" and not set(portal.sectors) <= set(SECTORS):
            raise ValueError(f"config/job_portals.yaml › {key}: sector desconocido.")
    return catalog


def get_catalog() -> Catalog:
    """El catálogo; la caché depende de la fecha del fichero, así que un cambio se ve sin
    reiniciar."""
    return _load(str(CATALOG_PATH), CATALOG_PATH.stat().st_mtime_ns)


@lru_cache
def _names(path: str, mtime_ns: int) -> dict[str, str]:
    return {d: p.name for p in _load(path, mtime_ns).portals.values() for d in p.domains}


def names_by_domain() -> dict[str, str]:
    """Dominio -> nombre del portal. Vacío si el catálogo no se lee: quien reconoce webs sigue
    funcionando sin él."""
    try:
        return _names(str(CATALOG_PATH), CATALOG_PATH.stat().st_mtime_ns)
    except (OSError, ValueError):
        return {}


def _slug(text: str) -> str:
    return "-".join(fold(text).split())


def _site(portal: Portal, country: str | None) -> str:
    return portal.sites.get(country or "", portal.sites.get("default", ""))


def _fill(
    template: str, portal: Portal, role: str | None, place: str | None, country: str | None
) -> str:
    return template.format(
        site=_site(portal, country),
        role=quote_plus(role or ""),
        role_slug=_slug(role or ""),
        place=quote_plus(place or ""),
        place_slug=_slug(place or ""),
    )


def _serves(portal: Portal, country: str) -> bool:
    return portal.countries == "all" or country in portal.countries


def _country_of(place: str) -> str | None:
    found = detect_countries([place])
    return found[0] if found else None


def build_searches(
    portal: Portal, roles: list[str], places: list[str], countries: list[str]
) -> list[str]:
    """Las búsquedas del portal: cada puesto (los primeros) en cada ubicación preferida que sea
    de un país donde sirve y, sin ninguna, en su país; o su página de todas las ofertas."""
    if not portal.agent:
        return []
    home = next((c for c in countries if _serves(portal, c)), None)
    # «Remoto» o «Híbrido» no son un lugar donde buscar. Una ubicación sin país conocido (una
    # comarca) se toma como del primer país.
    places = [p for p in places if fold(p) not in _NOT_PLACES]
    usable = [(p, _country_of(p) or home) for p in places]
    usable = [(p, c) for p, c in usable if c is not None and _serves(portal, c)][:MAX_PLACES]
    urls: list[str] = []

    def add(url: str) -> None:
        if url not in urls:
            urls.append(url)

    if portal.search is None:
        if portal.listing_place and usable:
            for place, country in usable:
                add(_fill(portal.listing_place, portal, None, place, country))
        elif portal.listing:
            add(_fill(portal.listing, portal, None, None, home))
        return urls[:MAX_SEARCHES]
    for role in roles[:MAX_ROLES]:
        if portal.search_place and usable:
            for place, country in usable:
                add(_fill(portal.search_place, portal, role, place, country))
        else:
            add(_fill(portal.search, portal, role, None, home))
    return urls[:MAX_SEARCHES]


def _host_in(url: str, domains: list[str]) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return any(host == d or host.endswith("." + d) for d in domains)


def _added(session: Session) -> tuple[set[str], list[str]]:
    """Ids y búsquedas de las plataformas ya guardadas."""
    ids: set[str] = set()
    urls: list[str] = []
    for source in session.scalars(select(Source).where(Source.kind == "agent_browse")):
        config = source.config or {}
        ids.add(str(config.get("platform") or ""))
        urls.extend(str(u) for u in config.get("search_urls") or [])
    return ids, urls


def _profile_context(session: Session) -> tuple[Sector | None, list[str], list[str], list[str]]:
    """Sector, puestos, ubicaciones preferidas (o, si no hay, las admitidas) y países."""
    try:
        prefs = profile_service.current(session).profile.preferences
    except profile_service.ProfileNotFoundError:
        return sectors.pending(session).sector, [], [], [HOME_COUNTRY]
    places = list(prefs.locations.preferred or prefs.locations.allowed)
    countries = [HOME_COUNTRY]
    for code in detect_countries(places):
        if code not in countries:
            countries.append(code)
    roles = [r.strip() for r in prefs.roles if r.strip()]
    return prefs.sector, roles, places, countries


def suggest(session: Session) -> PortalSuggestions:
    """Los portales del sector del perfil y los generalistas, en sus países: primero los que el
    agente puede recorrer (los del sector delante) y después los que se usan sin agente."""
    sector, roles, places, countries = _profile_context(session)
    effective = sector if sector not in (None, "other") else None
    ids, saved_urls = _added(session)
    found: list[PortalSuggestion] = []
    for key, portal in get_catalog().portals.items():
        general = portal.sectors == "all"
        if not general and (effective is None or effective not in portal.sectors):
            continue
        if not any(_serves(portal, c) for c in countries):
            continue
        found.append(
            PortalSuggestion(
                id=key,
                name=portal.name,
                home=f"https://{portal.domains[0]}",
                why=portal.why,
                general=general,
                agent=portal.agent,
                use=[] if portal.agent else portal.use,
                search_urls=build_searches(portal, roles, places, countries),
                added=key in ids or any(_host_in(u, portal.domains) for u in saved_urls),
                checked=portal.checked,
            )
        )
    found.sort(key=lambda s: (not s.agent, s.general))  # estable: el orden del catálogo
    return PortalSuggestions(sector=sector, countries=countries, suggestions=found)
