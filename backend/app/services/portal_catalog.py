"""Portales de empleo sugeridos según el sector y los países del perfil (fase 55.6).

El catálogo vive en `config/job_portals.yaml`. Cada portal dice si el agente puede recorrerlo con
el navegador del usuario (su robots.txt y sus condiciones de uso lo permiten) o, si no, cómo se usa
sin agente: alertas por correo, el botón «Enviar a CandidatAI» o su conector con clave. Las
sugerencias son los del sector más los generalistas, en el país de búsqueda del perfil (fase 56.3;
sin él, España) y en los países de sus ubicaciones, más los de remoto internacional si lo pide, con
las búsquedas ya hechas a partir de sus puestos y sus ubicaciones.
"""

from dataclasses import dataclass, field
from datetime import date
from functools import lru_cache
from typing import Literal
from urllib.parse import quote_plus, urlsplit

import yaml
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.policies import CONFIG_DIR
from app.models import AgentPreference, Source
from app.schemas.profile import SECTORS, Sector
from app.services import country_info, sectors
from app.services import profile as profile_service
from app.services.documents.options import detect_countries
from app.services.normalize import fold

CATALOG_PATH = CONFIG_DIR / "job_portals.yaml"
DEFAULT_COUNTRY = "ES"  # sin país en el perfil: la app nació para buscar en España
OTHER_COUNTRY = "other"  # un país sin catálogo: solo los generalistas y los que añada el usuario
REMOTE = "remote"  # en `countries` de un portal: ofertas en remoto de cualquier país
ACK_KEY = "portals_country"  # el país para el que ya se vieron las sugerencias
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
    country: str = Field(
        description="El país de búsqueda (ISO de 2 letras; `ES` si no hay) u `other`."
    )
    country_other: str | None = Field(description="Con `other`, cuál (sin catálogo).")
    remote_international: bool = Field(description="También portales de remoto internacional.")
    search_language: str | None = Field(
        description=(
            "Idioma de las ofertas del país (ISO 639-1): los puestos se buscan con sus términos "
            "(traducidos, o con la palabra de esa variante del español). `null`: país sin catálogo."
        )
    )
    currency: str | None = Field(
        description="Moneda de los sueldos del país (ISO 4217); `null` sin catálogo."
    )
    countries: list[str] = Field(
        description="El país de búsqueda y los de las ubicaciones del perfil."
    )
    local: int = Field(
        description="Cuántas sugerencias son propias de esos países (sin los internacionales)."
    )
    country_changed: bool = Field(
        description=(
            "El país ha cambiado desde que se configuraron las plataformas: conviene revisar las "
            "sugerencias (las guardadas no se tocan)."
        )
    )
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


def _offered(portal: Portal, context: "SearchContext") -> bool:
    """Si el portal sirve para la búsqueda: en uno de sus países, en todos o, si se pide, en
    remoto internacional."""
    if portal.countries == "all":
        return True
    if context.remote and REMOTE in portal.countries:
        return True
    return any(c in portal.countries for c in context.countries)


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


def home_of(portal: Portal, countries: list[str]) -> str:
    """Su página de inicio: la del sitio del primer país de la búsqueda donde sirve (Computrabajo
    México y no el de Colombia) o, sin sitios por país, la de su primer dominio."""
    if not portal.sites:
        return f"https://{portal.domains[0]}"
    country = next((c for c in countries if c in portal.sites), "default")
    site = portal.sites.get(country) or portal.sites.get("default") or portal.domains[0]
    return f"https://{site}"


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


@dataclass
class SearchContext:
    """Lo que decide las sugerencias: sector, puestos, lugares, país y países."""

    sector: Sector | None
    country: str = DEFAULT_COUNTRY
    country_other: str | None = None
    remote: bool = False
    roles: list[str] = field(default_factory=list)
    places: list[str] = field(default_factory=list)
    countries: list[str] = field(default_factory=list)


def _countries(country: str, places: list[str]) -> list[str]:
    """El país de búsqueda (si tiene catálogo) y los de las ubicaciones."""
    found = [] if country == OTHER_COUNTRY else [country]
    for code in detect_countries(places):
        if code not in found:
            found.append(code)
    return found


def search_context(session: Session) -> SearchContext:
    """Del perfil o, sin él, de lo elegido en Primeros pasos. La ciudad o región de búsqueda va
    delante de las ubicaciones preferidas (o, si no hay, las admitidas)."""
    try:
        prefs = profile_service.current(session).profile.preferences
    except profile_service.ProfileNotFoundError:
        chosen = sectors.pending_country(session)
        country = chosen.search_country or DEFAULT_COUNTRY
        places = [chosen.search_region] if chosen.search_region else []
        return SearchContext(
            sector=sectors.pending(session).sector,
            country=country,
            country_other=chosen.search_country_other,
            remote=chosen.remote_international,
            places=places,
            countries=_countries(country, places),
        )
    country = prefs.search_country or DEFAULT_COUNTRY
    places = list(prefs.locations.preferred or prefs.locations.allowed)
    if prefs.search_region and prefs.search_region not in places:
        places.insert(0, prefs.search_region)
    return SearchContext(
        sector=prefs.sector,
        country=country,
        country_other=prefs.search_country_other,
        remote=prefs.remote_international,
        roles=[r.strip() for r in prefs.roles if r.strip()],
        places=places,
        countries=_countries(country, places),
    )


def _has_platforms(session: Session) -> bool:
    """Alguna plataforma que recorre el agente, sea o no del catálogo."""
    return (
        session.scalars(select(Source.id).where(Source.kind == "agent_browse")).first() is not None
    )


def _acknowledged(session: Session) -> str:
    row = _ack_row(session)
    # Sin anotar: las plataformas son de antes de elegir país, cuando se buscaba en España.
    return row.model if row is not None and row.model else DEFAULT_COUNTRY


def _ack_row(session: Session) -> AgentPreference | None:
    return session.scalars(
        select(AgentPreference).where(
            AgentPreference.scope == sectors.SCOPE, AgentPreference.key == ACK_KEY
        )
    ).first()


def _set_ack(session: Session, country: str) -> None:
    row = _ack_row(session)
    if row is None:
        session.add(AgentPreference(scope=sectors.SCOPE, key=ACK_KEY, model=country))
    else:
        row.model = country
    session.flush()


def acknowledge_country(session: Session) -> PortalSuggestions:
    """«Ver los portales» o «Ahora no» tras cambiar de país: ya no se avisa hasta otro cambio."""
    _set_ack(session, search_context(session).country)
    return suggest(session)


def note_first_platform(session: Session) -> None:
    """Al guardar la primera plataforma, se anota el país de ahora: el aviso de cambio de país
    compara con él (y no con España, que es lo que se supone de las plataformas de antes)."""
    if _ack_row(session) is None:
        _set_ack(session, search_context(session).country)


def is_tested(platform: str | None, search_urls: list[str]) -> bool:
    """Una plataforma del usuario está «probada» si es un portal del catálogo (por su id o por el
    dominio de sus búsquedas); si no, el agente la recorre de forma genérica."""
    portals = get_catalog().portals
    if platform and platform in portals:
        return True
    return any(_host_in(url, p.domains) for url in search_urls for p in portals.values())


def suggest(session: Session) -> PortalSuggestions:
    """Los portales del sector del perfil y los generalistas, en sus países: primero los que el
    agente puede recorrer (los del sector delante) y después los que se usan sin agente."""
    context = search_context(session)
    sector, roles, places, countries = (
        context.sector,
        context.roles,
        context.places,
        context.countries,
    )
    effective = sector if sector not in (None, "other") else None
    ids, saved_urls = _added(session)
    found: list[PortalSuggestion] = []
    local = 0
    for key, portal in get_catalog().portals.items():
        general = portal.sectors == "all"
        if not general and (effective is None or effective not in portal.sectors):
            continue
        if not _offered(portal, context):
            continue
        if portal.countries != "all" and any(c in portal.countries for c in countries):
            local += 1
        found.append(
            PortalSuggestion(
                id=key,
                name=portal.name,
                home=home_of(portal, countries),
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
    return PortalSuggestions(
        sector=sector,
        country=context.country,
        country_other=context.country_other if context.country == OTHER_COUNTRY else None,
        remote_international=context.remote,
        search_language=country_info.language_of(context.country),
        currency=country_info.currency_of(context.country),
        countries=countries,
        local=local,
        country_changed=_has_platforms(session) and _acknowledged(session) != context.country,
        suggestions=found,
    )
