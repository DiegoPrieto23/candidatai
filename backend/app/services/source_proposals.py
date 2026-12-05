"""Los portales de búsqueda sin ventana (fase 54.7): el agente **propone**; la app guarda con el
clic del usuario.

«Configurar con el agente» lee páginas web (contenido no confiable) para comprobar los portales,
así que esa sesión no tiene `save_source`: una página podría colarle una búsqueda que después
recorrería el navegador del usuario. En su lugar, `propose_source` deja un aviso `source_change`
que se contesta en el panel de la ejecución: «Guardar», «Pedir cambios» (con un texto para el
agente) o «Descartar». La app valida la propuesta al crearla con las mismas reglas que
`save_source` (dominio de cada búsqueda, LinkedIn nunca activada) y, al guardar, la guarda con
el mismo servicio: lo que se guarda es exactamente lo que el usuario vio en la tarjeta.
"""

from datetime import timedelta
from typing import Any, Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import UserPrompt
from app.models.base import utcnow
from app.schemas.sources import AgentBrowseSource
from app.services.ingestion import browse

KIND = "source_change"
DECISIONS: tuple[str, ...] = ("save", "changes", "discard")
SourceOutcome = Literal["saved", "changes", "discarded", "invalid"]
MAX_REASON = 600
MAX_COMMENT = 2000
PROPOSAL_TIMEOUT_SECONDS = 900


class SourceProposalView(BaseModel):
    """El portal que propone el agente y, contestado, qué decidió el usuario."""

    source: AgentBrowseSource
    reason: str
    # Ya hay uno con ese nombre: guardar lo actualiza.
    existing: bool
    # El sitio de sus búsquedas y si la app lo conoce (InfoJobs, Tecnoempleo…). Uno desconocido
    # se recorrerá igual con el navegador del usuario: la tarjeta lo dice.
    host: str | None = None
    known_site: bool = True
    outcome: SourceOutcome | None = None
    comment: str | None = None  # «Pedir cambios» o, si no se pudo guardar, el motivo
    source_id: int | None = None


def propose(
    session: Session,
    data: AgentBrowseSource,
    reason: str,
    run_id: int | None,
    timeout_seconds: int = PROPOSAL_TIMEOUT_SECONDS,
) -> UserPrompt:
    """Comprueba el portal con las reglas de `save_source`, sin guardar nada, y deja la tarjeta.
    Sin `priority`: el orden de los portales lo cambia el usuario en «Dónde buscar», y así lo que
    se guarda es lo que enseña la tarjeta. Una propuesta pendiente por ejecución: la siguiente,
    cuando se decida esa."""
    if run_id is not None and session.scalar(
        select(UserPrompt.id).where(
            UserPrompt.run_id == run_id,
            UserPrompt.kind == KIND,
            UserPrompt.status == "pending",
            UserPrompt.expires_at > utcnow(),
        )
    ):
        raise ValueError(
            "Ya hay un portal propuesto sin decidir: espera su respuesta con `wait_user_action` "
            "antes de proponer otro."
        )
    clean = browse.check_source(session, data.model_copy(update={"priority": None}))
    clean_reason = " ".join(reason.split())[:MAX_REASON]
    existing = browse.find_by_name(session, clean.name) is not None
    now = utcnow()
    prompt = UserPrompt(
        kind=KIND,
        message=f"{clean.name}: {clean_reason}",
        items={
            "source": clean.model_dump(mode="json"),
            "reason": clean_reason,
            "existing": existing,
        },
        run_id=run_id,
        status="pending",
        created_at=now,
        expires_at=now + timedelta(seconds=timeout_seconds),
    )
    session.add(prompt)
    session.flush()
    return prompt


def view(prompt: UserPrompt) -> SourceProposalView | None:
    items = prompt.items or {}
    if prompt.kind != KIND or "source" not in items:
        return None
    answers = prompt.answers or {}
    source = AgentBrowseSource.model_validate(items["source"])
    host = browse.bare_host(source.search_urls[0]) if source.search_urls else None
    return SourceProposalView(
        source=source,
        reason=items.get("reason") or "",
        existing=bool(items.get("existing")),
        host=host,
        known_site=browse.known_platform(source.platform),
        outcome=answers.get("outcome"),
        comment=answers.get("comment"),
        source_id=answers.get("source_id"),
    )


def decide(session: Session, prompt: UserPrompt, decision: str, comment: str | None) -> None:
    """«Guardar», «Pedir cambios» o «Descartar». Al guardar, lo hace `save_source` con lo que se
    enseñó; si ya no se puede (otro portal ocupa ese nombre como LinkedIn…), queda `invalid` con el
    motivo, para que el agente no se quede esperando."""
    if decision not in DECISIONS:
        raise ValueError(f"Una propuesta se contesta con: {', '.join(DECISIONS)}.")
    clean = " ".join((comment or "").split())[:MAX_COMMENT] or None
    answers: dict[str, Any] = {"outcome": None, "comment": clean}
    if decision == "discard":
        answers["outcome"] = "discarded"
    elif decision == "changes":
        if not clean:
            raise ValueError("Falta decir qué hay que cambiar.")
        answers["outcome"] = "changes"
    else:
        items = prompt.items or {}
        data = AgentBrowseSource.model_validate(items["source"])
        now_existing = browse.find_by_name(session, data.name) is not None
        if now_existing != bool(items.get("existing")):
            # La tarjeta decía «nuevo» (o «cambiar») y ya no es así: no se guarda otra cosa.
            answers.update(
                outcome="invalid",
                comment=f"«{data.name}» ha cambiado en «Dónde buscar» desde la propuesta: hay "
                "que proponerlo de nuevo.",
            )
        else:
            try:
                with session.begin_nested():
                    result = browse.save_source(session, data)
                answers.update(outcome="saved", source_id=result.source_id)
            except ValueError as exc:  # BrowsingNotAllowedError, dominio, nombre de LinkedIn…
                answers.update(outcome="invalid", comment=str(exc)[:MAX_COMMENT])
            except Exception:  # noqa: BLE001 - el agente no se queda esperando una propuesta rota
                answers.update(outcome="invalid", comment="No se ha podido guardar el portal.")
    prompt.answers = answers
    prompt.answer = answers["outcome"]
