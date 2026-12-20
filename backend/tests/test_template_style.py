"""Editor de ajustes de una plantilla propia (fase 57.9b)."""

from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest
from docx import Document
from fastapi.testclient import TestClient

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.schemas.cv import CvRenderOptions, TemplateStyle
from app.services.documents import options, pdf, preview, template_share, template_style, templates
from app.services.documents.engines.docx import render_docx
from app.services.documents.options import OfferContext
from tests.matching_support import demo_profile

UI = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


@pytest.fixture
def client() -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app()) as client:
        yield client


@pytest.fixture(autouse=True)
def fake_render(monkeypatch: pytest.MonkeyPatch) -> list[templates.Template]:
    """Sin LibreOffice ni Chromium: apunta la plantilla con la que se renderizó."""
    rendered: list[templates.Template] = []

    def render(template, profile, output_pdf: Path, photo_source=None, output_png=None):  # noqa: ANN001, ANN202
        rendered.append(template)
        output_pdf.write_bytes(b"%PDF-1.4")
        if output_png is not None:
            output_png.write_bytes(b"\x89PNG\r\n\x1a\n")
        return output_pdf

    monkeypatch.setattr(preview, "render_preview", render)
    monkeypatch.setattr(pdf, "read_pdf", lambda path: SimpleNamespace(pages=1, fonts=[]))
    monkeypatch.setattr(pdf, "missing_fonts", lambda wanted, found: [])
    return rendered


def test_what_each_template_can_adjust(client: TestClient) -> None:
    moderna = client.get("/templates/moderna-2col/style").json()
    assert moderna["editable"] is False and moderna["engine"] == "html"
    assert moderna["scalable"] is False and moderna["photo_slot"] is True
    assert moderna["accent_choices"][0] == "#1F4E79" and "Lato" in moderna["fonts"]
    ats = client.get("/templates/ats-simple/style").json()
    assert ats["scalable"] is True and ats["photo_slot"] is False and ats["accent_choices"] is None


def test_builtins_are_duplicated_before_adjusting(client: TestClient) -> None:
    response = client.put("/templates/moderna-2col/style", json={"font": "Georgia"}, headers=UI)
    assert response.status_code == 422 and "duplicarla" in response.json()["error"]["message"]


def test_saving_writes_the_yaml_and_the_gallery_preview(
    client: TestClient, fake_render: list[templates.Template]
) -> None:
    copy = template_share.duplicate("clasica-foto").template_id
    body = {
        "accent_color": "#123456",
        "font": "Georgia",
        "font_scale": 1.1,
        "margins_mm": 15,
        "hidden_sections": ["projects"],
        "photo": False,
        "photo_shape": "square",
    }
    response = client.put(f"/templates/{copy}/style", json=body, headers=UI)
    assert response.status_code == 200, response.text
    meta = templates.validate(copy).meta
    assert meta.style == TemplateStyle(
        font="Georgia",
        font_scale=1.1,
        margins_mm=15,
        hidden_sections=["projects"],
        photo_off=True,
        photo_shape="square",
    )
    assert meta.options.accent_color is not None
    assert meta.options.accent_color.default == "#123456"
    assert meta.photo.supported is False and meta.photo.shape == "square"
    assert fake_render[-1].meta.style.font == "Georgia"  # la preview, con los ajustes nuevos
    # La foto se puede volver a poner: el editor recuerda que había hueco.
    view = client.get(f"/templates/{copy}/style").json()
    assert view["photo_slot"] is True and view["current"]["photo"] is False
    client.put(f"/templates/{copy}/style", json={**body, "photo": True}, headers=UI)
    meta = templates.validate(copy).meta
    assert meta.photo.supported is True and meta.style.photo_off is False


def test_html_templates_ignore_size_and_margins(client: TestClient) -> None:
    copy = template_share.duplicate("moderna-2col").template_id
    body = {"font": "Lato", "font_scale": 1.1, "margins_mm": 20}
    assert client.put(f"/templates/{copy}/style", json=body, headers=UI).status_code == 200
    style = templates.validate(copy).meta.style
    assert style.font == "Lato" and style.font_scale is None and style.margins_mm is None


def test_resetting_removes_the_style_block(client: TestClient) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    client.put(f"/templates/{copy}/style", json={"font": "Arial"}, headers=UI)
    client.put(f"/templates/{copy}/style", json={}, headers=UI)
    text = (templates.get(copy).path / "template.yaml").read_text(encoding="utf-8")
    assert "style:" not in text


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"font": "Comic Sans"}, "lista"),
        ({"accent_color": "#123456"}, "color de acento"),
        ({"hidden_sections": ["publications"]}, ""),
    ],
)
def test_invalid_adjustments(client: TestClient, body: dict, message: str) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    response = client.put(f"/templates/{copy}/style", json=body, headers=UI)
    assert response.status_code == 422 and message in response.text


def test_at_least_one_section_stays_visible(client: TestClient) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    every = list(templates.get(copy).meta.sections)
    response = client.put(f"/templates/{copy}/style", json={"hidden_sections": every}, headers=UI)
    assert response.status_code == 422 and "al menos una" in response.json()["error"]["message"]


def test_preview_draft_does_not_save(client: TestClient) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    before = (templates.get(copy).path / "template.yaml").read_text(encoding="utf-8")
    response = client.post(f"/templates/{copy}/style/preview", json={"font": "Georgia"}, headers=UI)
    assert response.status_code == 200, response.text
    version = response.json()["version"]
    assert client.get(f"/templates/{copy}/style/preview/{version}.png").status_code == 200
    assert client.get(f"/templates/{copy}/style/preview/../x.png").status_code == 404
    assert (templates.get(copy).path / "template.yaml").read_text(encoding="utf-8") == before
    # Otro borrador, otro fichero: dos peticiones seguidas no se pisan la imagen.
    other = client.post(f"/templates/{copy}/style/preview", json={"font": "Arial"}, headers=UI)
    assert other.json()["version"] != version
    assert client.get(f"/templates/{copy}/style/preview/{version}.png").status_code == 200


def test_a_failed_render_leaves_the_template_untouched(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    path = templates.get(copy).path / "template.yaml"
    before = path.read_text(encoding="utf-8")

    def broken(*args, **kwargs):  # noqa: ANN002, ANN003, ANN202
        raise RuntimeError("no se pudo renderizar")

    monkeypatch.setattr(preview, "render_preview", broken)
    with pytest.raises(RuntimeError):
        template_style.save(copy, template_style.StyleInput(font="Georgia"))
    assert path.read_text(encoding="utf-8") == before


def test_saving_replaces_the_whole_style_block(client: TestClient) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    template_style.save(copy, template_style.StyleInput(font="Georgia", margins_mm=12))
    template_style.save(copy, template_style.StyleInput(font="Georgia"))
    style = templates.validate(copy).meta.style
    assert style.font == "Georgia" and style.margins_mm is None


def test_a_new_accent_colour_joins_the_choices(client: TestClient) -> None:
    copy = template_share.duplicate("moderna-2col").template_id
    template_style.save(copy, template_style.StyleInput(accent_color="#ABCDEF"))
    accent = templates.validate(copy).meta.options.accent_color
    assert accent is not None and accent.default == "#ABCDEF" and "#ABCDEF" in accent.choices


def test_keeping_the_original_shape_records_nothing(client: TestClient) -> None:
    copy = template_share.duplicate("moderna-2col").template_id
    shape = templates.get(copy).meta.photo.shape
    template_style.save(copy, template_style.StyleInput(photo=True, photo_shape=shape))
    assert templates.validate(copy).meta.style.photo_shape is None


def test_the_word_gets_the_font_size_and_margins(tmp_path: Path) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    template_style.save(
        copy, template_style.StyleInput(font="Georgia", font_scale=1.2, margins_mm=12)
    )
    template = templates.get(copy)
    plain = render_docx(
        templates.get("ats-simple"), preview.demo_context(), tmp_path / "a.docx", "A4"
    )
    styled = render_docx(template, preview.demo_context(), tmp_path / "b.docx", "A4")

    def sizes(path: Path) -> list[int]:
        body = Document(str(path)).element
        return [int(s.get(f"{W}val")) for s in body.iter(f"{W}sz")]

    document = Document(str(styled))
    fonts = {f.get(f"{W}ascii") for f in document.element.iter(f"{W}rFonts")}
    assert fonts <= {"Georgia"}
    assert document.styles.element.find(f"{W}docDefaults") is not None
    assert all(abs(section.left_margin.mm - 12) < 0.1 for section in document.sections)
    before, after = sizes(plain), sizes(styled)
    assert after and all(
        b2 == max(2, round(b1 * 1.2)) for b1, b2 in zip(before, after, strict=True)
    )


def test_the_html_gets_the_font_and_nothing_else() -> None:
    html = "<html><head><title>x</title></head><body>y</body></html>"
    styled = template_style.with_style(html, TemplateStyle(font="Georgia", font_scale=1.2))
    assert 'font-family: "Georgia", serif !important' in styled
    assert styled.index("<style>") < styled.index("</head>")
    assert template_style.with_style(html, TemplateStyle()) == html
    assert ":not(code)" in styled  # el código conserva su fuente
    bare = template_style.with_style("<p>y</p>", TemplateStyle(font="Arial"))
    assert bare.startswith("<style>") and "sans-serif" in bare


def test_the_html_photo_takes_the_chosen_shape(client: TestClient) -> None:
    copy = template_share.duplicate("moderna-2col").template_id
    body = {"photo": True, "photo_shape": "square"}
    assert client.put(f"/templates/{copy}/style", json=body, headers=UI).status_code == 200
    meta = templates.validate(copy).meta
    assert meta.photo.shape == "square" and meta.style.photo_shape == "square"
    css = template_style.style_css(meta.style)
    assert 'img[src="cai-photo.png"] { border-radius: 0 !important; }' in css


def test_hidden_sections_by_default_unless_the_offer_asks(client: TestClient) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    template_style.save(copy, template_style.StyleInput(hidden_sections=["projects"]))
    context = OfferContext.model_validate(
        {"ats": None, "countries": ["ES"], "domain": None, "language": "es"}
    )
    resolved = options.resolve(demo_profile(), CvRenderOptions(template_id=copy), context, False)
    assert resolved.hidden_sections == ["projects"]
    asked = CvRenderOptions(template_id=copy, hidden_sections=["languages"])
    assert options.resolve(demo_profile(), asked, context, False).hidden_sections == ["languages"]


def test_style_routes_need_the_ui(client: TestClient) -> None:
    other = {"Origin": "https://evil.example", "Content-Type": "application/json"}
    copy = template_share.duplicate("ats-simple").template_id
    assert client.put(f"/templates/{copy}/style", json={}, headers=other).status_code == 403
