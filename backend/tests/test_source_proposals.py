"""«Configurar con el agente» sin ventana (fase 54.7): el agente propone cada portal y la app lo
guarda con el clic del usuario."""

from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Source
from app.schemas.sources import AgentBrowseSource
from app.services import prompts, source_proposals
from app.services.ingestion import browse
from tests.test_browse_service import LINKEDIN, TECNO


def _propose(session: Session, **changes: Any) -> int:
    data = AgentBrowseSource.model_validate({**TECNO, **changes})
    return source_proposals.propose(session, data, "Mucho empleo de datos en Madrid.", None).id


def _sources(session: Session) -> list[str]:
    return [s.name for s in session.scalars(select(Source).where(Source.kind == browse.KIND))]


def test_nothing_is_saved_until_the_user_says_so(session: Session) -> None:
    prompt_id = _propose(session)
    view = prompts.get(session, prompt_id)
    assert view.kind == "source_change"
    assert view.source_proposal is not None
    assert view.source_proposal.source.name == "Tecnoempleo"
    assert view.source_proposal.existing is False
    assert _sources(session) == []

    done = prompts.answer(session, prompt_id, "done", "save")
    assert done.source_proposal is not None and done.source_proposal.outcome == "saved"
    assert done.source_proposal.source_id is not None
    assert _sources(session) == ["Tecnoempleo"]


def test_discard_and_ask_for_changes_save_nothing(session: Session) -> None:
    first = _propose(session)
    skipped = prompts.answer(session, first, "skipped")
    assert skipped.source_proposal is not None
    assert skipped.source_proposal.outcome == "discarded"
    second = _propose(session)
    with pytest.raises(ValueError, match="cambiar"):
        prompts.answer(session, second, "done", "changes")
    asked = prompts.answer(session, second, "done", "changes", comment="Solo remoto, por favor.")
    assert asked.source_proposal is not None
    assert (asked.source_proposal.outcome, asked.source_proposal.comment) == (
        "changes",
        "Solo remoto, por favor.",
    )
    assert _sources(session) == []


def test_the_same_rules_as_save_source_apply_when_proposing(session: Session) -> None:
    # Una búsqueda de otro sitio (p. ej. sugerida por una página) no llega ni a la tarjeta.
    with pytest.raises(ValueError, match="no es de"):
        _propose(session, search_urls=["https://evil.example.com/ofertas"])
    with pytest.raises(browse.BrowsingNotAllowedError):
        source_proposals.propose(
            session,
            AgentBrowseSource.model_validate({**LINKEDIN, "allow_agent_browsing": True}),
            "x",
            None,
        )


def test_an_existing_platform_is_updated(session: Session) -> None:
    browse.save_source(session, AgentBrowseSource.model_validate(TECNO))
    url = "https://www.tecnoempleo.com/ofertas-trabajo/?te=analytics+engineer"
    prompt_id = _propose(session, search_urls=[url])
    view = prompts.get(session, prompt_id)
    assert view.source_proposal is not None and view.source_proposal.existing is True
    prompts.answer(session, prompt_id, "done", "save")
    source = session.scalars(select(Source).where(Source.kind == browse.KIND)).one()
    assert source.config["search_urls"] == [url]


def test_saving_what_can_no_longer_be_saved_does_not_leave_the_agent_waiting(
    session: Session,
) -> None:
    # Válido al proponerlo; entre medias, «LinkedIn» pasa a ser la plataforma LinkedIn.
    prompt_id = _propose(session, name="LinkedIn")
    browse.save_source(session, AgentBrowseSource.model_validate({**LINKEDIN, "name": "Linked In"}))
    session.scalars(select(Source)).one().name = "LinkedIn"
    done = prompts.answer(session, prompt_id, "done", "save")
    assert done.status == "done"
    assert done.source_proposal is not None and done.source_proposal.outcome == "invalid"
    assert "LinkedIn" in (done.source_proposal.comment or "")
    assert _sources(session) == ["LinkedIn"]


def test_what_is_saved_is_what_the_card_shows(session: Session) -> None:
    """Sin `priority` (el orden no se ve en la tarjeta); un sitio desconocido se marca."""
    prompt_id = _propose(session, priority=1)
    view = prompts.get(session, prompt_id).source_proposal
    assert view is not None
    assert view.source.priority is None
    assert (view.host, view.known_site) == ("tecnoempleo.com", True)
    other = source_proposals.propose(
        session,
        AgentBrowseSource.model_validate(
            {"name": "Empleo Raro", "platform": "raro", "search_urls": ["https://raro.example/x"]}
        ),
        "x",
        None,
    )
    shown = prompts.get(session, other.id).source_proposal
    assert shown is not None and shown.known_site is False


def test_if_the_platform_changed_meanwhile_it_is_not_saved(session: Session) -> None:
    prompt_id = _propose(session)  # «Portal nuevo»…
    browse.save_source(session, AgentBrowseSource.model_validate(TECNO))  # …y alguien lo crea
    done = prompts.answer(session, prompt_id, "done", "save")
    assert done.source_proposal is not None and done.source_proposal.outcome == "invalid"


def test_one_pending_proposal_per_run(session: Session) -> None:
    from tests.test_agent_tasks import _run, job

    run = _run(session, job(session))
    data = AgentBrowseSource.model_validate(TECNO)
    source_proposals.propose(session, data, "x", run.id)
    with pytest.raises(ValueError, match="sin decidir"):
        source_proposals.propose(session, data, "x", run.id)
