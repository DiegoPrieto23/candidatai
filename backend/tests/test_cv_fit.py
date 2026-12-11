"""Un CV que no cabe no se publica: se mide antes y, al corregir, la app no lo deja pasar."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agent_interface.tools import TOOLS_BY_NAME
from app.api.main import create_app
from app.core import migrations
from app.core.db import session_scope
from app.models import Document, DocumentRender
from app.services import events, extractions, profile
from app.services.documents import corrections, layout, pdf, service
from app.services.documents.options import RenderWarning
from tests.agent_support import POSTING_TEXT
from tests.cv_support import demo_content, fake_converter
from tests.matching_support import demo_extraction


@pytest.fixture
def pages(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[int]]:
    """Cuántas páginas devuelve la conversión: la lista se puede cambiar dentro del test."""
    count = [1]
    monkeypatch.setattr(pdf, "get_converter", lambda: fake_converter())
    real = service.prepare_files

    def measured(*args: object, **kwargs: object) -> object:
        files = real(*args, **kwargs)  # type: ignore[arg-type]
        files.pages = count[0]
        return files

    monkeypatch.setattr(service, "prepare_files", measured)
    migrations.upgrade()
    yield count


@pytest.fixture
def job_id(pages: list[int]) -> int:
    body = {"title": "Data Engineer", "company": "Acme Analytics", "text": POSTING_TEXT}
    with TestClient(create_app()) as client:
        created = client.post("/jobs/text", json=body).json()["job_id"]
    with session_scope() as session:
        profile.import_profile(session, profile.EXAMPLE_PATH)
        extractions.save_extraction(session, created, demo_extraction())
        events.record(session, created, "approved", "user")
        service.save_content(session, created, demo_content())
    return created


def _correction(session: Session, job_id: int, text: str) -> int:
    row = corrections.request_correction(
        session, job_id, corrections.CorrectionInput(instruction=text)
    )
    corrections.get_pending(session, job_id)
    return row.id


def _versions(session: Session, job_id: int) -> int:
    stmt = select(func.count()).select_from(Document).where(Document.job_id == job_id)
    return session.scalar(stmt) or 0


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Quiero que lo acortes para que ocupe solo 1 página", 1),
        ("de un CV de 2 hojas pásalo a 1 página", 1),
        ("déjalo en una sola página", 1),
        ("que quepa en una hoja", 1),
        ("máximo dos páginas", 2),
        ("make it a one-page CV", 1),
        ("I want a one pager", 1),
        ("2 pages at most", 2),
        ("quita el proyecto de la página 2", None),
        ("el resumen más corto", None),
        ("una página web en proyectos", 1),
    ],
)
def test_requested_pages(text: str, expected: int | None) -> None:
    assert corrections.requested_pages(text) == expected


def test_checking_writes_nothing(job_id: int, pages: list[int]) -> None:
    pages[0] = 2
    with session_scope() as session:
        before = _versions(session, job_id)
        renders = session.scalar(select(func.count()).select_from(DocumentRender))
        result = service.check_fit(session, job_id, demo_content())
        assert result.pages == 2
        assert _versions(session, job_id) == before
        assert session.scalar(select(func.count()).select_from(DocumentRender)) == renders


def test_too_long_correction_creates_no_version_and_stays_pending(
    job_id: int, pages: list[int]
) -> None:
    pages[0] = 2
    with session_scope() as session:
        correction = _correction(session, job_id, "que ocupe solo 1 página")
        before = _versions(session, job_id)
        current = service.latest_document(session, job_id)
        with pytest.raises(service.CvTooLongError) as error:
            corrections.save_corrected(session, job_id, correction, demo_content())
        assert (error.value.pages, error.value.max_pages) == (2, 1)

        assert _versions(session, job_id) == before
        assert service.latest_document(session, job_id) == current
        pending = corrections.get_pending(session, job_id)
        assert pending.correction is not None
        assert pending.correction.status == "pending"


def test_pages_the_user_asked_for_win_over_what_the_agent_passes(
    job_id: int, pages: list[int]
) -> None:
    pages[0] = 2
    options = service.CvRenderOptions(max_pages=3)
    with session_scope() as session:
        correction = _correction(session, job_id, "que ocupe 1 página")
        with pytest.raises(service.CvTooLongError):
            corrections.save_corrected(
                session, job_id, correction, demo_content(), render_options=options
            )
        check = corrections.check_fit(session, job_id, correction, demo_content(), options)
        assert (check.fits, check.max_pages) == (False, 1)


def test_once_it_fits_it_is_saved_selected_and_closes_the_correction(
    job_id: int, pages: list[int]
) -> None:
    pages[0] = 2
    with session_scope() as session:
        correction = _correction(session, job_id, "que ocupe solo 1 página")
        with pytest.raises(service.CvTooLongError):
            corrections.save_corrected(session, job_id, correction, demo_content())

        pages[0] = 1
        check = corrections.check_fit(session, job_id, correction, demo_content())
        assert (check.fits, check.pages, check.max_pages) == (True, 1, 1)
        result = corrections.save_corrected(session, job_id, correction, demo_content())

        assert result.render.selected is True
        assert (result.render.pages, result.render.max_pages) == (1, 1)
        assert corrections.get_pending(session, job_id).correction is None


def test_the_next_correction_knows_the_length(job_id: int) -> None:
    with session_scope() as session:
        _correction(session, job_id, "que ocupe solo 1 página")
        pending = corrections.get_pending(session, job_id)
        assert pending.max_pages == 1
        assert pending.current_pages == 1


def test_generating_without_a_correction_still_saves(job_id: int, pages: list[int]) -> None:
    """Al generar, el aviso `too_long` lo devuelve al redactor: se queda sin elegir para enviar."""
    pages[0] = 9
    with session_scope() as session:
        result = service.save_content(session, job_id, demo_content())
        assert result.render.selected is False
        assert any(warning.code == "too_long" for warning in result.render.warnings)


def test_the_command_keeps_its_input_file_so_it_can_be_adjusted() -> None:
    spec = TOOLS_BY_NAME["check_cv_fit"]
    assert spec.cli.keep_file is True
    assert TOOLS_BY_NAME["save_cv_content"].cli.keep_file is False


# --- Fase 49.4: aprovechar la hoja ---------------------------------------------------------------


@pytest.fixture
def filled(monkeypatch: pytest.MonkeyPatch, pages: list[int]) -> list[layout.PageFill | None]:
    """La ocupación de la última página que «mide» la conversión falsa."""
    value: list[layout.PageFill | None] = [None]
    measured = service.prepare_files

    def with_fill(*args: object, **kwargs: object) -> object:
        files = measured(*args, **kwargs)  # type: ignore[arg-type]
        files.fill = value[0]
        return files

    monkeypatch.setattr(service, "prepare_files", with_fill)
    return value


def test_check_fit_says_how_full_the_last_page_is(
    job_id: int, filled: list[layout.PageFill | None]
) -> None:
    filled[0] = layout.PageFill(last_page_fill_pct=62, free_lines=18)
    with session_scope() as session:
        result = service.check_fit(session, job_id, demo_content())
    assert (result.last_page_fill_pct, result.free_lines) == (62, 18)
    underfilled = [w for w in result.warnings if w.code == "underfilled"]
    assert len(underfilled) == 1 and underfilled[0].fix == "content"


def test_a_full_page_has_no_underfilled(job_id: int, filled: list[layout.PageFill | None]) -> None:
    filled[0] = layout.PageFill(last_page_fill_pct=94, free_lines=2)
    with session_scope() as session:
        result = service.check_fit(session, job_id, demo_content())
    assert result.fits and not [w for w in result.warnings if w.code == "underfilled"]


def test_without_a_measure_the_fill_is_none(job_id: int) -> None:
    with session_scope() as session:
        result = service.check_fit(session, job_id, demo_content())
    assert (result.last_page_fill_pct, result.free_lines) == (None, None)
    assert not [w for w in result.warnings if w.code == "underfilled"]


def test_too_long_is_never_underfilled(
    job_id: int, pages: list[int], filled: list[layout.PageFill | None]
) -> None:
    """Si no cabe, hay que recortar: pedir que amplíe la última página contradiría `too_long`."""
    pages[0] = 2
    filled[0] = layout.PageFill(last_page_fill_pct=40, free_lines=30)
    with session_scope() as session:
        result = service.check_fit(session, job_id, demo_content())
    codes = {w.code for w in result.warnings}
    assert "too_long" in codes and "underfilled" not in codes


@pytest.mark.parametrize("code", ["nearly_empty_last_page", "orphan_heading"])
def test_fill_warnings_yield_to_a_warning_that_asks_to_trim(code: str) -> None:
    trim = RenderWarning(code=code, message="…", page=1, fix="content")
    gap = RenderWarning(code="large_gap", message="…", page=1, fix="template")
    low = layout.PageFill(last_page_fill_pct=10, free_lines=60)
    assert service.fill_warnings([trim], low) == []
    assert [w.code for w in service.fill_warnings([gap], low)] == ["underfilled"]
    assert [w.code for w in service.fill_warnings([], low)] == ["underfilled"]


def test_the_saved_render_keeps_underfilled(
    job_id: int, filled: list[layout.PageFill | None]
) -> None:
    """La ficha lo enseña: el aviso queda en el render guardado, no solo en la medida."""
    filled[0] = layout.PageFill(last_page_fill_pct=55, free_lines=25)
    with session_scope() as session:
        saved = service.save_content(session, job_id, demo_content())
    assert "underfilled" in {w.code for w in saved.render.warnings}


def test_fit_check_flags_backed_requirements_left_as_gap(job_id: int) -> None:
    """Un requisito que el perfil respalda y la matriz da como hueco sale en `coverage_hints`,
    para que el redactor lo resuelva antes de guardar y no llegue como aviso al verificador."""
    requirement = "Python y SQL avanzados"
    gap = {"requirement": requirement, "kind": "basic", "status": "gap"}
    covered = {
        "requirement": requirement,
        "kind": "basic",
        "status": "covered",
        "evidence": ["exp-norteconsulting/a1"],
        "where": ["experience"],
    }
    with session_scope() as session:
        flagged = service.check_fit(session, job_id, demo_content(coverage=[gap]))
        hint = next(h for h in flagged.coverage_hints if h.requirement == requirement)
        assert hint.evidence and "`gap`" in hint.message
        fixed = service.check_fit(session, job_id, demo_content(coverage=[covered]))
        assert requirement not in [h.requirement for h in fixed.coverage_hints]
