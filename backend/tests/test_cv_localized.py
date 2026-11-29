"""Educación y certificaciones en el idioma del CV (fase 49.5): el título va en un idioma (`str`) o
por idioma (`{es, en}`), el CV usa el suyo y, si falta, sale el otro con el aviso `untranslated`.
El render nunca traduce."""

from collections.abc import Callable
from typing import Any

import pytest
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.models import Job
from app.schemas.cv import CvLanguage
from app.schemas.profile import (
    CandidateProfile,
    Certification,
    Education,
    LocalizedTitle,
    localized,
    localized_label,
    localized_texts,
)
from app.services import events, extractions, profile
from app.services.documents import checks, context, pdf, service
from app.services.matching import requirements
from tests.cv_support import demo_content, fake_converter
from tests.matching_support import demo_extraction, demo_profile


def _profile(title: Any, cert: Any = "AWS Certified Cloud Practitioner") -> CandidateProfile:
    data = demo_profile().model_dump(mode="json", exclude_none=True)
    data["education"][0]["title"] = title
    data["certifications"][0]["name"] = cert
    return CandidateProfile.model_validate(data)


# --- Esquema ----------------------------------------------------------------------------------


def test_a_plain_title_still_works() -> None:
    edu = Education(id="edu-x", title="Grado en Matemáticas", center="Universidad X")
    assert edu.title == "Grado en Matemáticas"


def test_a_title_by_language() -> None:
    edu = Education.model_validate(
        {"id": "edu-x", "title": {"es": "Grado", "en": "BSc"}, "center": "Universidad X"}
    )
    assert isinstance(edu.title, LocalizedTitle) and edu.title.en == "BSc"
    cert = Certification.model_validate({"id": "cert-x", "name": {"en": "AWS CCP"}})
    assert isinstance(cert.name, LocalizedTitle) and cert.name.es is None


@pytest.mark.parametrize(
    "title", ["", {}, {"es": "", "en": ""}, {"es": "  ", "en": None}, {"de": "Abschluss"}]
)
def test_an_empty_or_unknown_title_is_rejected(title: Any) -> None:
    with pytest.raises(ValidationError):
        Education.model_validate({"id": "edu-x", "title": title, "center": "Universidad X"})


def test_localized_helpers() -> None:
    both = LocalizedTitle(es="Grado", en="BSc")
    only_es = LocalizedTitle(es="Grado")
    assert localized(both, "en") == ("BSc", True)
    assert localized(only_es, "en") == ("Grado", False)
    assert localized("Grado", "en") == ("Grado", True)  # sin idioma: se da por bueno
    assert localized_texts(both) == ["Grado", "BSc"] and localized_texts("X") == ["X"]
    assert localized_label(both) == "Grado / BSc"
    assert localized_label(LocalizedTitle(es="AWS", en="AWS")) == "AWS"
    # Un idioma con solo espacios cuenta como vacío.
    assert localized(LocalizedTitle(es="Grado", en="  "), "en") == ("Grado", False)
    assert localized_texts(LocalizedTitle(es="Grado", en=" ")) == ["Grado"]


# --- Render -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("language", "expected"),
    [
        ("es", "Grado en Ciencia e Ingeniería de Datos"),
        ("en", "BSc in Data Science and Engineering"),
    ],
)
def test_the_cv_uses_the_title_in_its_language(language: CvLanguage, expected: str) -> None:
    content = demo_content(language=language)
    ctx = context.build_context(content, demo_profile(), [])
    assert ctx["education"][0]["title"] == expected
    assert checks.untranslated_warnings(content, demo_profile()) == []


def test_without_its_language_it_goes_as_it_is_and_warns() -> None:
    prof = _profile({"es": "Grado en Ciencia e Ingeniería de Datos"}, {"es": "Certificado AWS"})
    content = demo_content(language="en")
    ctx = context.build_context(content, prof, [])
    assert ctx["education"][0]["title"] == "Grado en Ciencia e Ingeniería de Datos"  # sin traducir
    assert ctx["certifications"][0]["name"] == "Certificado AWS"
    [warning] = checks.untranslated_warnings(content, prof)
    assert warning.code == "untranslated" and warning.fix is None
    assert "inglés" in warning.message
    assert "la formación «Grado en Ciencia e Ingeniería de Datos»" in warning.message
    assert "la certificación «Certificado AWS»" in warning.message


@pytest.mark.parametrize(
    ("title", "language", "warns"),
    [
        ("Grado en Ciencia e Ingeniería de Datos (nota media 8,06)", "en", True),
        ("Grado en Ciencia e Ingeniería de Datos", "es", False),
        ("Ingeniería Informática", "en", False),  # sin palabras del otro idioma: no se sabe
        ("BSc in Science and Engineering of the Data", "es", True),
        ("AWS Certified Cloud Practitioner (916/1000)", "es", False),
    ],
)
def test_a_plain_title_warns_only_if_it_reads_as_the_other_language(
    title: str, language: CvLanguage, warns: bool
) -> None:
    prof = _profile(title)
    content = demo_content(language=language)
    assert bool(checks.untranslated_warnings(content, prof)) is warns


def test_only_what_the_cv_shows_counts() -> None:
    prof = _profile({"es": "Grado en Ciencia e Ingeniería de Datos"})
    content = demo_content(language="en").model_copy(update={"education_ids": []})
    assert checks.untranslated_warnings(content, prof) == []


@pytest.fixture
def approved_job(
    session: Session, make_job: Callable[..., Job], monkeypatch: pytest.MonkeyPatch
) -> Job:
    monkeypatch.setattr(pdf, "get_converter", lambda: fake_converter())
    profile.import_profile(session, profile.EXAMPLE_PATH)
    job = make_job("Data Engineer")
    events.record(session, job.id, "found", "system")
    extractions.save_extraction(session, job.id, demo_extraction())
    events.record(session, job.id, "approved", "user")
    session.flush()
    return job


def test_the_saved_render_and_the_fit_check_carry_the_warning(
    session: Session, approved_job: Job, monkeypatch: pytest.MonkeyPatch
) -> None:
    prof = _profile({"es": "Grado en Ciencia e Ingeniería de Datos"})
    real = profile.current

    def current(s: Session) -> Any:
        return real(s).model_copy(update={"profile": prof})

    monkeypatch.setattr(profile, "current", current)
    content = demo_content(language="en")
    saved = service.save_content(session, approved_job.id, content)
    assert "untranslated" in {w.code for w in saved.render.warnings}
    check = service.check_fit(session, approved_job.id, content)
    assert "untranslated" in {w.code for w in check.warnings}


def test_a_translated_profile_has_no_warning(session: Session, approved_job: Job) -> None:
    saved = service.save_content(session, approved_job.id, demo_content(language="en"))
    assert "untranslated" not in {w.code for w in saved.render.warnings}


# --- Fuera del CV -----------------------------------------------------------------------------


def test_requirements_match_either_version() -> None:
    """El cruce con la oferta busca en las dos versiones del título."""
    prof = _profile({"es": "Grado en Ingeniería", "en": "BSc in Data Science"})
    edu = next(s for s in requirements._sources(prof, {}) if s.ref == "edu-grado")
    assert "data science" in edu.text and "ingenieria" in edu.text


@pytest.mark.parametrize("template_id", ["ats-simple", "clasica-foto", "moderna-2col"])
def test_builtin_templates_do_not_wrap_the_center_twice(tmp_path: Any, template_id: str) -> None:
    """Un centro que ya trae su sigla entre paréntesis no sale con doble paréntesis."""
    from docx import Document as Docx

    from app.services.documents import templates
    from app.services.documents.engines import docx as docx_engine
    from app.services.documents.engines import html as html_engine

    data = demo_profile().model_dump(mode="json", exclude_none=True)
    data["education"][0]["center"] = "Universidad ficticia de Galicia (UFG)"
    prof = CandidateProfile.model_validate(data)
    ctx = context.build_context(demo_content(language="en"), prof, [])
    template = templates.get(template_id)
    if template.meta.engine == "html":
        text = html_engine.render_string(template, ctx, None)
    else:
        out = docx_engine.render_docx(template, ctx, tmp_path / "cv.docx", "A4")
        text = "\n".join(p.text for p in Docx(str(out)).paragraphs)
    assert "BSc in Data Science and Engineering" in text
    assert "Universidad ficticia de Galicia (UFG)" in text
    assert "((" not in text and "))" not in text
