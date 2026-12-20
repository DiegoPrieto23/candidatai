"""El sector elegido antes de tener perfil (fase 55.3).

En Primeros pasos, el sector se elige antes de crear el perfil, así que aún no hay
`preferences.sector` donde guardarlo. Se guarda como una preferencia más (`agent_preferences`,
`scope = "setting"`, `key = "sector"` y `key = "sector_other"`, el valor en `model`) y, al crear el
perfil (a mano o con la propuesta del agente), pasa a `preferences.sector` y se borra. Con perfil,
el sector vive solo en el perfil.

Fase 56.3: el país donde se busca, igual (`search_country`, `search_country_other`,
`search_region` y `remote_international`).
"""

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AgentPreference
from app.schemas.profile import SECTORS, Sector
from app.services.profile import MinimalProfile

SCOPE = "setting"
KEY = "sector"
KEY_OTHER = "sector_other"
MAX_OTHER = 80
COUNTRY_KEYS = ("search_country", "search_country_other", "search_region", "remote_international")
MAX_REGION = 100


class PendingSector(BaseModel):
    """El sector elegido sin perfil. `None`: aún no se ha elegido."""

    sector: Sector | None = None
    sector_other: str | None = Field(default=None, min_length=1, max_length=MAX_OTHER)


def _row(session: Session, key: str) -> AgentPreference | None:
    return session.scalars(
        select(AgentPreference).where(AgentPreference.scope == SCOPE, AgentPreference.key == key)
    ).first()


def pending(session: Session) -> PendingSector:
    row, other = _row(session, KEY), _row(session, KEY_OTHER)
    sector = row.model if row and row.model in SECTORS else None
    text = other.model if sector == "other" and other and other.model else None
    return PendingSector(sector=sector, sector_other=text)  # type: ignore[arg-type]


def _put(session: Session, key: str, value: str | None) -> None:
    row = _row(session, key)
    if value is None:
        if row is not None:
            session.delete(row)
    elif row is None:
        session.add(AgentPreference(scope=SCOPE, key=key, model=value))
    else:
        row.model = value


def save_pending(session: Session, choice: PendingSector) -> PendingSector:
    """Guarda (o, con `sector: None`, borra) el sector elegido sin perfil."""
    text = " ".join((choice.sector_other or "").split()) or None
    if choice.sector != "other":
        text = None
    _put(session, KEY, choice.sector)
    _put(session, KEY_OTHER, text)
    session.flush()
    return pending(session)


class PendingCountry(BaseModel):
    """El país donde se busca, elegido sin perfil. `search_country: None`: aún no se ha elegido
    (se busca en España, como antes)."""

    search_country: str | None = Field(default=None, pattern=r"^(other|[A-Z]{2})$")
    search_country_other: str | None = Field(default=None, min_length=1, max_length=MAX_OTHER)
    search_region: str | None = Field(default=None, min_length=1, max_length=MAX_REGION)
    remote_international: bool = False


def pending_country(session: Session) -> PendingCountry:
    values = {key: row.model if (row := _row(session, key)) else None for key in COUNTRY_KEYS}
    country = values["search_country"]
    return PendingCountry(
        search_country=country,
        search_country_other=values["search_country_other"] if country == "other" else None,
        search_region=values["search_region"],
        remote_international=values["remote_international"] == "1",
    )


def save_pending_country(session: Session, choice: PendingCountry) -> PendingCountry:
    """Guarda (o, con `search_country: None`, borra) el país elegido sin perfil."""
    country = choice.search_country
    other = " ".join((choice.search_country_other or "").split()) or None
    region = " ".join((choice.search_region or "").split()) or None
    _put(session, "search_country", country)
    _put(session, "search_country_other", other if country == "other" else None)
    _put(session, "search_region", region if country else None)
    _put(session, "remote_international", "1" if country and choice.remote_international else None)
    session.flush()
    return pending_country(session)


def clear_pending(session: Session) -> None:
    save_pending(session, PendingSector())
    save_pending_country(session, PendingCountry())


def with_pending(session: Session, minimal: MinimalProfile) -> MinimalProfile:
    """El perfil mínimo con el sector elegido sin perfil, si lo hay: esa elección manda sobre la
    que traiga `minimal` (la del agente al leer el CV)."""
    country = pending_country(session)
    if country.search_country is not None:
        minimal = minimal.model_copy(update=country.model_dump())
    chosen = pending(session)
    if chosen.sector is None:
        return minimal
    text = chosen.sector_other
    if chosen.sector == "other" and text is None and minimal.sector == "other":
        text = minimal.sector_other  # «otro» sin decir cuál: vale el texto del agente
    return minimal.model_copy(update={"sector": chosen.sector, "sector_other": text})


def overrides(session: Session, minimal: MinimalProfile) -> bool:
    """Si el sector elegido sin perfil cambia el que trae `minimal`."""
    chosen = pending(session).sector
    return chosen is not None and minimal.sector is not None and chosen != minimal.sector
