"""Un perfil para cualquier profesión (fase 55.4): enlaces genéricos y colegiación o carnés, que
caben sin forzar campos y salen en el CV. El caso: una arquitecta colegiada, con portfolio y
AutoCAD/Revit (ficticia, sobre el perfil de `demo/`)."""

import copy
from pathlib import Path
from typing import Any

import pytest
from docx import Document as Docx
from pydantic import ValidationError

from app.schemas.profile import CandidateProfile
from app.services import profile as profiles
from app.services.documents import context, templates
from app.services.documents.engines import html as html_engine
from app.services.documents.engines.docx import render_docx
from tests.cv_support import demo_content
from tests.matching_support import _demo_profile_data

PORTFOLIO = "https://www.behance.net/arquitecta-demo/"
COLEGIO = "https://www.coag.es/colegiados/demo"


def architect_data() -> dict[str, Any]:
    data = copy.deepcopy(_demo_profile_data())  # el de demo se comparte entre tests
    data["headline"] = "Arquitecta · AutoCAD · Revit"
    data["personal"]["github"] = None
    data["personal"]["links"] = [
        {"kind": "behance", "url": PORTFOLIO},
        {"kind": "professional_body", "url": COLEGIO, "hide_in_cv": True},
    ]
    data["certifications"] = [
        *data["certifications"],
        {
            "id": "cert-coag",
            "name": {"es": "Colegiada en el COAG", "en": "Registered architect (COAG)"},
            "issuer": "COAG",
            "kind": "registration",
            "number": "4567",
            "country": "ES",
            "date": "2021-09",
        },
        {"id": "cert-carne-b", "name": "Carné de conducir B", "kind": "license"},
    ]
    data["skills"] = [
        *data["skills"],
        {"name": "AutoCAD", "level": "F"},
        {"name": "Revit", "level": "C+"},
    ]
    data["preferences"]["sector"] = "engineering"
    return data


def architect() -> CandidateProfile:
    return CandidateProfile.model_validate(architect_data())


def test_the_architect_profile_fits_without_forcing_fields() -> None:
    profile = architect()
    coag = next(c for c in profile.certifications if c.id == "cert-coag")
    assert (coag.kind, coag.number, coag.country) == ("registration", "4567", "ES")
    assert [link.kind for link in profile.personal.links] == ["behance", "professional_body"]
    assert not profile.personal.links[0].hide_in_cv and profile.personal.links[1].hide_in_cv


def test_new_fields_are_not_dumped_when_empty() -> None:
    # Un perfil sin enlaces ni colegiaciones se vuelca igual que antes (mismo hash).
    dumped = CandidateProfile.model_validate(_demo_profile_data()).model_dump(mode="json")
    assert "links" not in dumped["personal"]
    assert all({"kind", "number", "country"}.isdisjoint(c) for c in dumped["certifications"])


@pytest.mark.parametrize(
    "change",
    [
        {"kind": "blog", "url": PORTFOLIO},
        {"kind": "portfolio", "url": "behance.net/x"},
        {"kind": "portfolio", "url": PORTFOLIO, "extra": 1},
        {"kind": "other", "url": PORTFOLIO, "label": "x" * 41},
    ],
)
def test_a_link_needs_a_known_kind_and_a_public_url(change: dict[str, Any]) -> None:
    data = architect_data()
    data["personal"]["links"] = [change]
    with pytest.raises(ValidationError):
        CandidateProfile.model_validate(data)


def test_unknown_credential_kind_is_rejected() -> None:
    data = architect_data()
    data["certifications"][-1]["kind"] = "badge"
    with pytest.raises(ValidationError):
        CandidateProfile.model_validate(data)


def _content(language: str = "es") -> Any:
    return demo_content(language=language, certification_ids=["cert-coag", "cert-carne-b"])


@pytest.mark.parametrize(
    ("language", "issuer", "label"),
    [
        ("es", "COAG · nº 4567", "Habilitaciones y certificaciones"),
        ("en", "COAG · No. 4567", "Licences and certifications"),
    ],
)
def test_the_cv_context_carries_links_and_the_registration_number(
    language: str, issuer: str, label: str
) -> None:
    ctx = context.build_context(_content(language), architect(), [])
    assert ctx["certifications"][0]["issuer"] == issuer
    assert ctx["certifications"][1]["issuer"] == ""
    assert ctx["labels"]["certifications"] == label
    # Solo los enlaces marcados para el CV, escritos sin `https://` ni `www.`.
    assert ctx["contact"]["links"] == [
        {"kind": "behance", "text": "behance.net/arquitecta-demo", "url": PORTFOLIO}
    ]
    assert context.links(ctx)["behance.net/arquitecta-demo"] == PORTFOLIO
    assert COLEGIO not in context.links(ctx).values()


def test_only_certifications_keep_their_title() -> None:
    ctx = context.build_context(demo_content(), architect(), [])
    assert ctx["labels"]["certifications"] == "Certificaciones"
    assert ctx["contact"]["links"][0]["text"] == "behance.net/arquitecta-demo"


def _text(doc: Any) -> str:
    paragraphs = list(doc.paragraphs)
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                paragraphs += cell.paragraphs
    return "\n".join(p.text for p in paragraphs)


@pytest.mark.parametrize("template_id", ["ats-simple", "clasica-foto"])
def test_the_architect_cv_renders_with_number_and_portfolio(
    tmp_path: Path, template_id: str
) -> None:
    ctx = context.build_context(_content(), architect(), [])
    out = render_docx(templates.get(template_id), ctx, tmp_path / "cv.docx", "A4")
    doc = Docx(str(out))
    text = _text(doc)
    assert "COAG · nº 4567" in text
    assert "Carné de conducir B" in text
    assert "behance.net/arquitecta-demo" in text
    assert "coag.es" not in text
    targets = {
        rel.target_ref for rel in doc.part.rels.values() if rel.reltype.endswith("/hyperlink")
    }
    assert PORTFOLIO in targets


def test_too_many_links_are_rejected() -> None:
    data = architect_data()
    data["personal"]["links"] = [{"kind": "portfolio", "url": PORTFOLIO}] * 9
    with pytest.raises(ValidationError):
        CandidateProfile.model_validate(data)


def test_the_agent_sees_the_links_and_nothing_breaks_without_them() -> None:
    view = profiles.public_view(architect())
    assert [link["kind"] for link in view["personal"]["links"]] == ["behance", "professional_body"]
    assert {"email", "phone"}.isdisjoint(view["personal"])
    plain = profiles.public_view(CandidateProfile.model_validate(_demo_profile_data()))
    assert "links" not in plain["personal"]


def test_moderna_2col_shows_the_portfolio_and_links_it_from_code() -> None:
    ctx = context.build_context(_content(), architect(), [])
    raw = html_engine.render_string(templates.get("moderna-2col"), ctx, None)
    # La plantilla no pone `href`: lo añade el código con los enlaces del perfil.
    assert f'href="{PORTFOLIO}"' not in raw
    html = html_engine.add_links(raw, context.links(ctx))
    assert f'href="{PORTFOLIO}"' in html
    assert "behance.net/arquitecta-demo" in html
    assert "COAG · nº 4567" in html
    assert "coag.es" not in html
