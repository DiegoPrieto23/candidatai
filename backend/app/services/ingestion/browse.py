"""Plataformas para la búsqueda con el navegador del agente (fase 09b).

Una plataforma es una fuente `agent_browse`: búsquedas ya filtradas que el agente recorre con el
navegador del usuario (skill `search-jobs`). La app no navega: guarda la configuración, recibe
las ofertas por `add_job_from_text` y anota cada recorrido en `source_runs`.

LinkedIn es especial: el agente nunca puede activar su navegación. Solo el usuario, desde la UI y
confirmando el riesgo para su cuenta. Estas reglas viven aquí y no en el skill.

La prioridad es un puesto único en el orden de recorrido, 1…N sin huecos ni empates (fase 27.3).
Todo cambio de prioridad pasa por `place`; `models.sources` rechaza un empate que llegue por otro
camino.
"""

import sys
from typing import Any
from urllib.parse import urlsplit

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import SearchRun, Source, SourceRun
from app.models.base import utcnow
from app.models.sources import PriorityConflictError
from app.schemas.sources import (
    AgentBrowseSource,
    BrowseAccess,
    Issue,
    SourceRunSummary,
    SourceView,
)
from app.services import platforms, portal_catalog
from app.services.ingestion import max_offers as offers_limit
from app.services.ingestion.service import SourceNotFoundError, get_source

KIND = "agent_browse"
LINKEDIN = "linkedin"
# Margen para relojes algo desincronizados al anotar un recorrido.
_FUTURE_TOLERANCE_SECONDS = 300


class BrowsingNotAllowedError(ValueError):
    """La plataforma no tiene activada la búsqueda con navegador (o es LinkedIn y la pide el
    agente)."""


class SaveSourceResult(BaseModel):
    source_id: int
    created: bool
    allow_agent_browsing: bool  # el valor que ha quedado guardado
    priority: int  # el puesto que ha quedado guardado
    message: str


class RecordRunResult(BaseModel):
    ok: bool
    run_id: int


def is_linkedin(data: AgentBrowseSource | dict[str, Any]) -> bool:
    """LinkedIn por su id o por cualquiera de sus búsquedas: no vale `platform: "otra"` con URLs
    de linkedin.com."""
    if isinstance(data, AgentBrowseSource):
        platform, urls = data.platform, data.search_urls
    else:
        platform, urls = str(data.get("platform") or ""), list(data.get("search_urls") or [])
    if platform == LINKEDIN:
        return True
    return any(platforms.platform_of_host(_host(url)) == LINKEDIN for url in urls)


def _host(url: str) -> str | None:
    try:
        return urlsplit(url).hostname
    except ValueError:
        return None


def _normalized(name: str) -> str:
    return " ".join(name.split()).casefold()


def find_by_name(session: Session, name: str) -> Source | None:
    target = _normalized(name)
    for source in session.scalars(select(Source).where(Source.kind == KIND)):
        if _normalized(source.name) == target:
            return source
    return None


def _priority(source: Source) -> int | None:
    value = (source.config or {}).get("priority")
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _order_key(source: Source) -> tuple[int, str, int]:
    # Sin prioridad válida, al final; los empates (datos de antes de la 27.3), por nombre.
    priority = _priority(source)
    return (sys.maxsize if priority is None else priority, _normalized(source.name), source.id or 0)


def platforms_in_order(session: Session) -> list[Source]:
    """Las plataformas en su orden de recorrido."""
    with session.no_autoflush:  # sin escribir a medias lo que se está colocando
        stored = session.scalars(select(Source).where(Source.kind == KIND)).all()
    return sorted(stored, key=_order_key)


def place(session: Session, source: Source, wanted: int | None, *, new: bool) -> Source | None:
    """Pone `source` en el puesto `wanted` y deja el resto numerado 1…N, sin huecos ni empates.

    Si es nueva (aún sin añadir a la sesión), se inserta y las siguientes bajan uno; sin `wanted`,
    va al final. Si ya existe, se intercambia con la que tenía ese puesto; sin `wanted`, conserva
    el suyo. Devuelve la plataforma intercambiada, si la hay."""
    order = platforms_in_order(session)
    if new:
        order = [s for s in order if s is not source]
        size = len(order) + 1
        target = size if wanted is None else wanted
    else:
        size = len(order)
        current = order.index(source) + 1
        target = current if wanted is None else wanted
    if not 1 <= target <= size:
        plural = "plataforma" if size == 1 else "plataformas"
        raise ValueError(
            f"Prioridad {target} fuera de rango: con {size} {plural} tiene que estar entre 1 y "
            f"{size}."
        )
    swapped = None
    if new:
        order.insert(target - 1, source)
    elif target != current:
        swapped = order[target - 1]
        order[current - 1], order[target - 1] = swapped, source
    for position, platform in enumerate(order, start=1):
        if _priority(platform) != position:
            platform.config = {**(platform.config or {}), "priority": position}
    return swapped


def check_priority(source: Source, expected: int | None) -> None:
    """La UI manda el puesto que ve: si otra pestaña lo ha cambiado, mejor recargar que mover a
    ciegas."""
    current = _priority(source)
    if expected is not None and current is not None and current != expected:
        raise PriorityConflictError(
            f"El orden ha cambiado desde que lo cargaste: «{source.name}» está ahora en el puesto "
            f"{current}. Hay que recargar y volver a elegir."
        )


def browse_source(session: Session, source_id: int) -> Source:
    """Fuente `agent_browse` con ese id, o error `not_found` / `invalid_request`."""
    source = session.get(Source, source_id)
    if source is None:
        raise SourceNotFoundError(f"No existe la fuente {source_id}.")
    if source.kind != KIND:
        raise ValueError(
            f"La fuente {source_id} no es una plataforma de búsqueda con navegador "
            f'(es de tipo `{source.kind}`). Usa una de `list_sources(kind="agent_browse")`.'
        )
    return source


def require_browsing(source: Source) -> None:
    """Rechaza lo que llega de un recorrido por una plataforma que no lo tiene activado."""
    if not (source.config or {}).get("allow_agent_browsing"):
        where = "LinkedIn" if is_linkedin(source.config or {}) else f"«{source.name}»"
        raise BrowsingNotAllowedError(
            f"La búsqueda con navegador no está activada en {where}. Solo el usuario puede "
            "activarla, en «Dónde buscar → Portales de empleo»."
        )


def source_for_job(
    session: Session, source_id: int, url: str | None, platform: str | None = None
) -> Source:
    """La plataforma por la que entra una oferta encontrada navegando. Tiene que tener la
    navegación activada, y una oferta de LinkedIn (por su URL, también `lnkd.in`, o por
    `platform`) solo entra por la plataforma LinkedIn."""
    source = browse_source(session, source_id)
    require_browsing(source)
    linkedin_job = platform == LINKEDIN or (
        bool(url) and platforms.platform_of_host(_host((url or "").strip())) == LINKEDIN
    )
    if linkedin_job and not is_linkedin(source.config or {}):
        raise BrowsingNotAllowedError(
            f"Esa oferta es de LinkedIn y la plataforma «{source.name}» no lo es. Las ofertas de "
            "LinkedIn solo entran por la plataforma LinkedIn, si el usuario la ha activado."
        )
    return source


def known_platform(platform: str) -> bool:
    """Si la app conoce la plataforma (y comprueba el dominio de cada búsqueda)."""
    return platform in platforms.PLATFORM_LABELS


def bare_host(url: str) -> str:
    host = (_host(url) or "").lower().rstrip(".")
    return host.removeprefix("www.")


def _check_domains(data: AgentBrowseSource) -> None:
    """Las búsquedas son de la plataforma: de su dominio si la app la conoce y, si no, todas del
    mismo sitio. Así una URL sugerida por el contenido de una página no se cuela como búsqueda."""
    known = data.platform in platforms.PLATFORM_LABELS
    for url in data.search_urls:
        of_url = platforms.platform_of_host(_host(url))
        if known and of_url != data.platform:
            label = platforms.PLATFORM_LABELS[data.platform]
            raise ValueError(f"La búsqueda «{url}» no es de {label}: guárdala en su plataforma.")
        if not known and of_url is not None:
            raise ValueError(
                f"La búsqueda «{url}» es de {platforms.PLATFORM_LABELS[of_url]}: usa "
                f"`platform: {of_url}`."
            )
    if not known and len({bare_host(url) for url in data.search_urls}) > 1:
        raise ValueError(
            "Las búsquedas de una plataforma deben ser todas del mismo sitio: guarda cada sitio "
            "como una plataforma distinta."
        )


def add_platform(session: Session, data: AgentBrowseSource) -> SaveSourceResult:
    """Alta desde la UI («Añadir plataforma»). A diferencia de `save_source`, no actualiza una
    existente con el mismo nombre. LinkedIn queda siempre desactivada: se activa después en la
    misma pantalla, aceptando el riesgo para la cuenta."""
    from app.services.ingestion.service import SourceExistsError

    if (existing := find_by_name(session, data.name)) is not None:
        raise SourceExistsError(
            f"Ya hay una plataforma «{existing.name}»: hace falta otro nombre o editar la "
            f"existente."
        )
    if is_linkedin(data):
        data = data.model_copy(update={"allow_agent_browsing": False})
    return save_source(session, data)


def check_source(session: Session, data: AgentBrowseSource) -> AgentBrowseSource:
    """Las reglas de `save_source`, sin guardar nada: LinkedIn nunca activada por el agente, cada
    búsqueda de su plataforma y LinkedIn no pasa a ser otra. Devuelve el portal como se guardaría
    (LinkedIn, con su `platform`). También la usa `propose_source` (fase 54.7)."""
    linkedin = is_linkedin(data)
    if linkedin and data.allow_agent_browsing:
        raise BrowsingNotAllowedError(
            "El agente no puede activar la búsqueda con navegador en LinkedIn: guárdala con "
            "`allow_agent_browsing: false`. Solo el usuario puede activarla, en «Dónde buscar → "
            "Portales de empleo», asumiendo el riesgo para su cuenta."
        )
    if linkedin and data.platform != LINKEDIN:
        data = data.model_copy(update={"platform": LINKEDIN})
    _check_domains(data)
    existing = find_by_name(session, data.name)
    if existing is not None and is_linkedin(existing.config or {}) and not linkedin:
        raise ValueError(
            f"«{existing.name}» es la plataforma LinkedIn y no puede pasar a ser otra: guarda la "
            "nueva con otro nombre."
        )
    return data


def save_source(session: Session, data: AgentBrowseSource) -> SaveSourceResult:
    """Crea o actualiza (por `name`) una plataforma. Nunca activa la navegación en LinkedIn; si el
    usuario ya la activó, se conserva."""
    data = check_source(session, data)
    linkedin = is_linkedin(data)
    existing = find_by_name(session, data.name)
    allow = not linkedin if data.allow_agent_browsing is None else data.allow_agent_browsing
    kept = False
    if existing is not None and linkedin and (existing.config or {}).get("allow_agent_browsing"):
        allow, kept = True, True  # lo activó el usuario: el agente no lo desactiva

    config = data.model_dump(exclude={"name"})
    config["allow_agent_browsing"] = allow
    config["priority"] = _priority(existing) if existing is not None else None
    if config["max_offers"] is None:  # sin valor, se conserva el que ya tenía (p. ej. de la UI)
        kept_max = (existing.config or {}).get("max_offers") if existing is not None else None
        config["max_offers"] = kept_max or offers_limit.default_max_offers(session)
    name = " ".join(data.name.split())

    if existing is None:
        if not platforms_in_order(session):
            portal_catalog.note_first_platform(session)
        source = Source(kind=KIND, name=name, config=config, active=True)
        place(session, source, data.priority, new=True)
        session.add(source)
        session.flush()
        message = f"Plataforma «{name}» guardada (id {source.id}), prioridad {_priority(source)}."
        if _priority(source) != len(platforms_in_order(session)):
            message += " Las siguientes bajan un puesto."
    else:
        source = existing
        source.name = name
        source.config = config
        swapped = place(session, source, data.priority, new=False)
        session.flush()
        message = (
            f"Plataforma «{name}» actualizada (id {source.id}), prioridad {_priority(source)}."
        )
        if swapped is not None:
            message += f" «{swapped.name}» pasa al puesto {_priority(swapped)}."
    if kept:
        message += " La búsqueda con navegador sigue activada: la activó el usuario."
    elif linkedin:
        message += (
            " La búsqueda con navegador queda desactivada: solo el usuario puede activarla en "
            "«Dónde buscar → Portales de empleo»."
        )
    return SaveSourceResult(
        source_id=source.id,
        created=existing is None,
        allow_agent_browsing=allow,
        priority=_priority(source) or 0,
        message=message,
    )


def _open_search_run(session: Session, source_id: int) -> int | None:
    """La búsqueda de «Buscar ahora» abierta que recorre este portal, si hay alguna."""
    runs = session.scalars(
        select(SearchRun)
        .where(SearchRun.dismissed_at.is_(None), SearchRun.outcome.is_(None))
        .order_by(SearchRun.id.desc())
    )
    for run in runs:
        if source_id in (run.source_ids or []):
            return run.id
    return None


def record_run(session: Session, source_id: int, summary: SourceRunSummary) -> RecordRunResult:
    """Anota un recorrido del agente (actor `agent`) y avanza `last_run_at`. La marca de agua de
    cada búsqueda queda en el recorrido; `list_sources` enseña la última de cada una."""
    source = browse_source(session, source_id)
    require_browsing(source)
    now = utcnow()
    finished = summary.finished_at or now
    started = summary.started_at or finished
    for value in (started, finished):
        if (value - now).total_seconds() > _FUTURE_TOLERANCE_SECONDS:
            raise ValueError("Las fechas del recorrido no pueden estar en el futuro.")
    run = SourceRun(
        source_id=source.id,
        actor="agent",
        search_run_id=_open_search_run(session, source.id),
        started_at=started,
        finished_at=finished,
        found=summary.found,
        # Pasan tus filtros: las abiertas, las que ya tenías y las que quedaron por el límite.
        after_filters=(
            summary.created + summary.existing + summary.skipped_known + summary.left_by_limit
        ),
        created=summary.created,
        existing=summary.existing,
        skipped_known=summary.skipped_known,
        filtered_out=summary.filtered_out,
        left_by_limit=summary.left_by_limit,
        reopened=summary.reopened,
        stop_reason=summary.stop_reason,
        watermarks=[w.model_dump(mode="json") for w in summary.watermarks] or None,
        errors=[
            Issue(code=i.code, message=i.message).model_dump(exclude_none=True)
            for i in summary.incidents
        ],
    )
    session.add(run)
    if source.last_run_at is None or source.last_run_at < finished:
        source.last_run_at = finished
    session.flush()
    return RecordRunResult(ok=True, run_id=run.id)


def update_settings(
    session: Session,
    source_id: int,
    *,
    allow_agent_browsing: bool | None = None,
    priority: int | None = None,
    access: BrowseAccess | None = None,
    max_offers: int | None = None,
    confirm_risk: bool = False,
    expected_priority: int | None = None,
) -> SourceView:
    """Cambios del usuario desde la UI. Activar LinkedIn exige `confirm_risk`. Una prioridad
    ocupada se intercambia (`place`); `expected_priority` es la que la UI cree que tiene."""
    source = browse_source(session, source_id)
    check_priority(source, expected_priority)
    config = dict(source.config or {})
    enabling = allow_agent_browsing and not config.get("allow_agent_browsing")
    if enabling and is_linkedin(config) and not confirm_risk:
        raise BrowsingNotAllowedError(
            "Activar la búsqueda con navegador en LinkedIn requiere confirmar el riesgo "
            "para la cuenta (`confirm_risk: true`)."
        )
    if allow_agent_browsing is not None:
        config["allow_agent_browsing"] = allow_agent_browsing
    if access is not None:
        config["access"] = access
    if max_offers is not None:
        config["max_offers"] = max_offers
    # Valida el resultado con el mismo esquema que `save_source`.
    AgentBrowseSource.model_validate({"name": source.name, **config})
    source.config = config
    if priority is not None:
        place(session, source, priority, new=False)
    session.flush()
    return get_source(session, source.id)


class MaxOffersResult(BaseModel):
    sources: list[SourceView]  # las plataformas cambiadas, ya con su número nuevo
    default_max_offers: int  # el de las plataformas nuevas, que pasa a ser este


def set_max_offers(session: Session, source_ids: list[int], max_offers: int) -> MaxOffersResult:
    """«Hasta N ofertas por portal» del panel de «Buscar ofertas»: el mismo número para varias
    plataformas en una operación (todas o ninguna) y, desde ahora, para las nuevas."""
    if not source_ids:
        raise ValueError("Hace falta al menos una plataforma.")
    if not offers_limit.MIN <= max_offers <= offers_limit.MAX:
        raise ValueError(
            f"El número de ofertas tiene que estar entre {offers_limit.MIN} y {offers_limit.MAX}."
        )
    ids = list(dict.fromkeys(source_ids))
    stored = [browse_source(session, source_id) for source_id in ids]
    for source in stored:
        source.config = {**(source.config or {}), "max_offers": max_offers}
    offers_limit.remember(session, max_offers)
    session.flush()
    return MaxOffersResult(
        sources=[get_source(session, source.id) for source in stored],
        default_max_offers=max_offers,
    )


def edit_platform(
    session: Session, source_id: int, *, name: str, search_urls: list[str]
) -> SourceView:
    """«Editar» desde la UI: el nombre y las búsquedas. El portal (`platform`) no cambia, porque
    las búsquedas tienen que ser de su sitio; para otro portal, se añade otra plataforma. Lo demás
    (prioridad, acceso, si el agente la recorre) se cambia con sus propios controles."""
    from app.services.ingestion.service import SourceExistsError

    source = browse_source(session, source_id)
    clash = find_by_name(session, name)
    if clash is not None and clash.id != source.id:
        raise SourceExistsError(f"Ya hay una plataforma «{clash.name}»: hace falta otro nombre.")
    config = dict(source.config or {})
    data = AgentBrowseSource.model_validate({**config, "name": name, "search_urls": search_urls})
    _check_domains(data)
    # Un portal que la app no conoce se reconoce por su sitio: sigue siendo el mismo.
    before = {bare_host(url) for url in config.get("search_urls") or []}
    after = {bare_host(url) for url in data.search_urls}
    if data.platform not in platforms.PLATFORM_LABELS and before and after != before:
        raise ValueError(
            f"Las búsquedas tienen que seguir siendo de {', '.join(sorted(before))}: para otro "
            "sitio, se añade otra plataforma."
        )
    config["search_urls"] = data.search_urls
    source.name = " ".join(data.name.split())
    source.config = config
    session.flush()
    return get_source(session, source.id)
