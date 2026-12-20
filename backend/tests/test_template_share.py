"""Duplicar, exportar e importar plantillas (fase 57.9a)."""

import io
import json
import re
import zipfile
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.config import get_settings
from app.core.db import session_scope
from app.services import profile as profile_service
from app.services.documents import pdf, preview, template_share, templates

UI = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}


@pytest.fixture
def client() -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app()) as client:
        yield client


@pytest.fixture(autouse=True)
def fake_preview(monkeypatch: pytest.MonkeyPatch) -> None:
    """Sin LibreOffice ni Chromium en los tests: la preview es un PNG cualquiera de una página."""

    def render(template, profile, output_pdf: Path, photo_source=None, output_png=None):  # noqa: ANN001, ANN202
        output_pdf.write_bytes(b"%PDF-1.4")
        if output_png is not None:
            output_png.write_bytes(b"\x89PNG\r\n\x1a\n")
        return output_pdf

    monkeypatch.setattr(preview, "render_preview", render)
    monkeypatch.setattr(pdf, "read_pdf", lambda path: SimpleNamespace(pages=1, fonts=[]))
    monkeypatch.setattr(pdf, "missing_fonts", lambda wanted, found: [])


def seed_profile() -> None:
    with session_scope() as session:
        profile_service.import_profile(session, profile_service.EXAMPLE_PATH)


def exported(client: TestClient, template_id: str) -> zipfile.ZipFile:
    response = client.get(f"/templates/{template_id}/export")
    assert response.status_code == 200, response.text
    assert f'filename="{template_id}.cai-template"' in response.headers["content-disposition"]
    return zipfile.ZipFile(io.BytesIO(response.content))


def package(files: dict[str, bytes], manifest: dict | None = None) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        if manifest is not False:
            data = manifest or {"format": 1, "id": "x", "name": "x", "engine": "docx"}
            archive.writestr("cai-template.json", json.dumps(data))
        for name, data in files.items():
            archive.writestr(name, data)
    return out.getvalue()


def stage(client: TestClient, data: bytes, name: str = "t.cai-template"):  # noqa: ANN201
    return client.post(
        "/templates/import",
        files={"file": (name, data, "application/zip")},
        headers={"Origin": UI_ORIGIN},
    )


def test_duplicating_a_builtin_makes_an_own_copy(client: TestClient) -> None:
    response = client.post("/templates/moderna-2col/duplicate", json={}, headers=UI)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "template_id": "moderna-2col-copia",
        "name": "Moderna a dos columnas (copia)",
    }
    copy = templates.validate("moderna-2col-copia")
    assert copy.meta.origin == "user" and copy.path.parent == get_settings().user_templates_dir
    # Otra copia no pisa la primera; y con nombre propio.
    again = client.post(
        "/templates/moderna-2col/duplicate", json={"name": "  Mi  versión "}, headers=UI
    )
    assert again.json() == {"template_id": "moderna-2col-copia-2", "name": "Mi versión"}
    assert templates.get("moderna-2col").meta.origin == "builtin"  # la original sigue igual


def test_duplicating_an_own_template_leaves_the_original_cv_behind(client: TestClient) -> None:
    folder = get_settings().user_templates_dir / "mi-diseno"
    folder.mkdir(parents=True)
    for item in templates.get("ats-simple").path.iterdir():
        if item.is_file():
            (folder / item.name).write_bytes(item.read_bytes())
    meta = (folder / "template.yaml").read_text(encoding="utf-8")
    meta = meta.replace("id: ats-simple", "id: mi-diseno", 1).replace(
        "origin: builtin", "origin: user"
    )
    (folder / "template.yaml").write_text(meta + "\nsource_file: source.docx\n", encoding="utf-8")
    (folder / "source.docx").write_bytes(b"PK original")
    result = template_share.duplicate("mi-diseno")
    copy = templates.validate(result.template_id)
    assert not (copy.path / "source.docx").exists() and copy.meta.source_file is None


def test_duplicating_an_unknown_template_is_404(client: TestClient) -> None:
    assert client.post("/templates/no-existe/duplicate", json={}, headers=UI).status_code == 404


def test_export_has_the_format_and_no_original_or_previews(client: TestClient) -> None:
    seed_profile()
    archive = exported(client, "ats-simple")
    names = set(archive.namelist())
    assert {"cai-template.json", "template.yaml", "template.docx", "letter.docx"} <= names
    assert not any(n.startswith(("preview.", "source.")) for n in names)
    manifest = json.loads(archive.read("cai-template.json"))
    assert manifest["format"] == 1 and manifest["id"] == "ats-simple"


def test_export_is_blocked_with_personal_data_and_says_where(client: TestClient) -> None:
    seed_profile()
    with session_scope() as session:
        stored = profile_service.current(session).profile
    copy = template_share.duplicate("moderna-2col").template_id
    html = templates.get(copy).path / "template.html"
    html.write_text(
        html.read_text(encoding="utf-8")
        + f"\n<!-- {stored.personal.name} · persona@correo-real.es · 612 345 678 -->\n",
        encoding="utf-8",
    )
    check = client.get(f"/templates/{copy}/export/check").json()
    assert check["ok"] is False
    assert {(f["file"], f["what"]) for f in check["personal_data"]} == {
        ("template.html", "name"),
        ("template.html", "email"),
        ("template.html", "phone"),
    }
    response = client.get(f"/templates/{copy}/export")
    assert response.status_code == 422 and "template.html" in response.json()["error"]["message"]


def test_the_profile_photo_is_personal_data(client: TestClient) -> None:
    seed_profile()
    with session_scope() as session:
        stored = profile_service.current(session).profile
    photo_file = get_settings().data_dir / stored.preferences.cv.photo_file
    photo_file.parent.mkdir(parents=True, exist_ok=True)
    photo_file.write_bytes(preview.DEMO_PHOTO.read_bytes())
    copy = template_share.duplicate("moderna-2col").template_id
    (templates.get(copy).path / "logo.png").write_bytes(preview.DEMO_PHOTO.read_bytes())
    check = template_share.check_export(None, copy)
    assert check.ok and "logo.png" in check.images  # sin perfil no sabe cuál es la foto
    with session_scope() as session:
        check = template_share.check_export(session, copy)
    assert not check.ok and check.personal_data[0].what == "photo"


def test_example_contact_data_is_not_personal(client: TestClient) -> None:
    copy = template_share.duplicate("moderna-2col").template_id
    html = templates.get(copy).path / "template.html"
    html.write_text(
        html.read_text(encoding="utf-8")
        + "\n<!-- lucia@example.com · +34 600 000 000 · 2024-2026 -->\n",
        encoding="utf-8",
    )
    assert template_share.check_export(None, copy).ok


def test_export_empties_the_word_author(client: TestClient) -> None:
    copy = template_share.duplicate("ats-simple").template_id
    docx = templates.get(copy).path / "template.docx"
    source = zipfile.ZipFile(io.BytesIO(docx.read_bytes()))
    out = io.BytesIO()
    with source, zipfile.ZipFile(out, "w") as target:
        for info in source.infolist():
            data = source.read(info)
            if info.filename == "docProps/core.xml":
                data = data.replace(b"<dc:creator>", b"<dc:creator>Autora Real").replace(
                    b"<dc:creator/>", b"<dc:creator>Autora Real</dc:creator>"
                )
            target.writestr(info, data)
    docx.write_bytes(out.getvalue())
    archive = exported(client, copy)
    inner = zipfile.ZipFile(io.BytesIO(archive.read("template.docx")))
    assert b"Autora Real" not in inner.read("docProps/core.xml")


def test_import_round_trip_with_preview_and_new_id(client: TestClient) -> None:
    data = exported(client, "moderna-2col")
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w") as archive:
        for name in data.namelist():
            archive.writestr(name, data.read(name))
    response = stage(client, raw.getvalue())
    assert response.status_code == 200, response.text
    staged = response.json()
    # Ya hay una «moderna-2col» (la de la app): se añade con otro id.
    assert staged["valid"] and staged["renamed"] and staged["template_id"] == "moderna-2col-2"
    assert staged["engine"] == "html" and staged["columns"] == 2 and staged["has_preview"]
    token = staged["token"]
    assert client.get(f"/templates/import/{token}/preview.png").status_code == 200
    assert "moderna-2col-2" not in {t.id for t in templates.list_templates()[0]}  # aún no

    accepted = client.post(
        f"/templates/import/{token}/accept", json={"name": "Moderna importada"}, headers=UI
    )
    assert accepted.status_code == 200, accepted.text
    template = templates.validate("moderna-2col-2")
    assert template.meta.name == "Moderna importada" and template.meta.origin == "user"
    assert (template.path / "preview.png").is_file()
    # El token ya no sirve.
    assert client.post(f"/templates/import/{token}/accept", json={}, headers=UI).status_code == 404


def test_cancel_removes_the_staged_files(client: TestClient) -> None:
    raw = exported(client, "ats-simple")
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        for name in raw.namelist():
            archive.writestr(name, raw.read(name))
    token = stage(client, data.getvalue()).json()["token"]
    assert client.delete(f"/templates/import/{token}").status_code == 204
    assert not (get_settings().tmp_dir / "template-import" / token).exists()


@pytest.mark.parametrize(
    ("files", "manifest", "message"),
    [
        ({"template.yaml": b"id: x"}, False, "no es una plantilla"),
        ({"template.yaml": b"id: x"}, {"format": 99}, "otra versión"),
        ({"template.yaml": b"id: x", "../evil.css": b"x"}, None, "ruta no válida"),
        ({"template.yaml": b"id: x", "run.exe": b"MZ"}, None, "tipo de fichero"),
        ({"template.yaml": b"id: x", "icon.svg": b"<svg/>"}, None, "tipo de fichero"),
    ],
)
def test_a_bad_file_is_rejected(
    client: TestClient, files: dict[str, bytes], manifest: dict | bool | None, message: str
) -> None:
    response = stage(client, package(files, manifest))  # type: ignore[arg-type]
    assert response.status_code == 422 and message in response.json()["error"]["message"]
    root = get_settings().tmp_dir / "template-import"
    assert not root.exists() or not any(root.iterdir())  # no deja nada a medias


def test_not_a_zip_is_rejected(client: TestClient) -> None:
    response = stage(client, b"hola")
    assert response.status_code == 422


def test_a_word_with_remote_resources_is_rejected(client: TestClient) -> None:
    docx = templates.get("ats-simple").path / "template.docx"
    source = zipfile.ZipFile(io.BytesIO(docx.read_bytes()))
    out = io.BytesIO()
    with source, zipfile.ZipFile(out, "w") as target:
        for info in source.infolist():
            data = source.read(info)
            if info.filename == "word/_rels/document.xml.rels":
                data = data.replace(
                    b"</Relationships>",
                    b'<Relationship Id="rX" Type="http://schemas.openxmlformats.org/officeDocument/'
                    b'2006/relationships/image" Target="https://tracker.example/x.png" '
                    b'TargetMode="External"/></Relationships>',
                )
            target.writestr(info, data)
    meta = (templates.get("ats-simple").path / "template.yaml").read_bytes()
    response = stage(client, package({"template.yaml": meta, "template.docx": out.getvalue()}))
    assert (
        response.status_code == 422
        and "recursos de internet" in response.json()["error"]["message"]
    )


def test_an_invalid_template_is_shown_but_cannot_be_added(client: TestClient) -> None:
    meta = (templates.get("moderna-2col").path / "template.yaml").read_bytes()
    folder = templates.get("moderna-2col").path
    files = {
        "template.yaml": meta,
        "template.html": b"<p>{{ secreto }}</p>",
        "style.css": (folder / "style.css").read_bytes(),
        "letter.html": (folder / "letter.html").read_bytes(),
    }
    staged = stage(client, package(files)).json()
    assert staged["valid"] is False
    assert any("secreto" in issue["reason"] for issue in staged["issues"])
    accepted = client.post(f"/templates/import/{staged['token']}/accept", json={}, headers=UI)
    assert accepted.status_code == 422


def test_write_routes_need_the_ui(client: TestClient) -> None:
    other = {"Origin": "https://evil.example", "Content-Type": "application/json"}
    assert client.post("/templates/ats-simple/duplicate", json={}, headers=other).status_code == 403
    assert stage(client, b"x").status_code == 422  # la UI sí llega (sin Origin ajeno)
    response = client.post(
        "/templates/import",
        files={"file": ("t.cai-template", b"x", "application/zip")},
        headers={"Origin": "https://evil.example"},
    )
    assert response.status_code == 403


def docx_with(extra: dict[str, bytes] | None = None, rels_extra: bytes = b"") -> bytes:
    """El Word de `ats-simple` con partes añadidas o una relación más."""
    docx = templates.get("ats-simple").path / "template.docx"
    source = zipfile.ZipFile(io.BytesIO(docx.read_bytes()))
    out = io.BytesIO()
    with source, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            data = source.read(info)
            if rels_extra and info.filename == "word/_rels/document.xml.rels":
                data = data.replace(b"</Relationships>", rels_extra + b"</Relationships>")
            target.writestr(info, data)
        for name, data in (extra or {}).items():
            target.writestr(name, data)
    return out.getvalue()


def stage_docx(client: TestClient, docx: bytes):  # noqa: ANN201
    meta = (templates.get("ats-simple").path / "template.yaml").read_bytes()
    return stage(client, package({"template.yaml": meta, "template.docx": docx}))


def test_a_word_bomb_inside_is_rejected(client: TestClient) -> None:
    bomb = docx_with({"word/_rels/huge.xml.rels": b"\0" * (12 * 1_048_576)})
    response = stage_docx(client, bomb)
    assert response.status_code == 422
    assert "demasiado" in response.json()["error"]["message"]


def test_remote_resources_with_single_quotes_or_objects_are_rejected(client: TestClient) -> None:
    rel = (
        b"<Relationship Target='https://tracker.example/x.png' TargetMode='External' Id='rX' "
        b"Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'/>"
    )
    response = stage_docx(client, docx_with(rels_extra=rel))
    assert response.status_code == 422
    assert "recursos de internet" in response.json()["error"]["message"]
    embedded = stage_docx(client, docx_with({"word/embeddings/oleObject1.bin": b"x"}))
    assert embedded.status_code == 422 and "incrustados" in embedded.json()["error"]["message"]


def test_a_damaged_zip_is_a_clear_error_not_a_crash(client: TestClient) -> None:
    good = package({"template.yaml": b"id: x\nname: x\n"})
    # Se corrompe el contenido comprimido de un miembro: falla el CRC al leerlo.
    damaged = bytearray(good)
    start = damaged.find(b"id: x")
    damaged[start] = ord("X")
    response = stage(client, bytes(damaged))
    assert response.status_code == 422


def test_meta_without_name_or_with_yaml_aliases(client: TestClient) -> None:
    folder = templates.get("ats-simple").path
    meta = (folder / "template.yaml").read_text(encoding="utf-8")
    without_name = "\n".join(line for line in meta.splitlines() if not line.startswith("name:"))
    files = {
        "template.yaml": without_name.encode(),
        "template.docx": (folder / "template.docx").read_bytes(),
    }
    staged = stage(client, package(files))
    assert staged.status_code == 200, staged.text
    assert staged.json()["valid"] is False  # la validación dice que falta el nombre, sin 500
    aliases = b"a: &x [1, 2]\nb: *x\n"
    response = stage(client, package({"template.yaml": aliases}))
    assert response.status_code == 422 and "alias" in response.json()["error"]["message"]


def test_originals_and_previews_in_the_file_are_left_out(client: TestClient) -> None:
    raw = exported(client, "moderna-2col")
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        for name in raw.namelist():
            archive.writestr(name, raw.read(name))
        archive.writestr("source.docx", b"PK cv de otra persona")
        archive.writestr("preview.png", b"\x89PNG ajena")
    token = stage(client, data.getvalue()).json()["token"]
    unpacked = get_settings().tmp_dir / "template-import" / token / "unpacked"
    assert not (unpacked / "source.docx").exists()
    assert (get_settings().tmp_dir / "template-import" / token / "preview.png").read_bytes() != (
        b"\x89PNG ajena"
    )


@pytest.mark.parametrize("name", ["a/b:stream.css", "CON.css", "fonts/nul.ttf", "fonts /a.ttf"])
def test_windows_unsafe_names_are_rejected(client: TestClient, name: str) -> None:
    response = stage(client, package({"template.yaml": b"id: x", name: b"x"}))
    assert response.status_code == 422 and "ruta no válida" in response.json()["error"]["message"]


def test_too_many_files_are_rejected(client: TestClient) -> None:
    files = {f"fonts/f{n}.ttf": b"x" for n in range(81)}
    response = stage(client, package({"template.yaml": b"id: x", **files}))
    assert response.status_code == 422 and "más de 80" in response.json()["error"]["message"]


def test_unknown_or_malformed_tokens_are_404(client: TestClient) -> None:
    assert client.get("/templates/import/nope/preview.png").status_code == 404
    assert client.get("/templates/import/aaaaaaaaaaaaaaaaaaaa/preview.png").status_code == 404
    assert client.delete("/templates/import/aaaaaaaaaaaaaaaaaaaa").status_code == 204


def test_stale_imports_are_cleaned(client: TestClient) -> None:
    import os
    import time

    root = get_settings().tmp_dir / "template-import"
    old, recent = root / "old-token-0123456789", root / "new-token-0123456789"
    for folder in (old, recent):
        folder.mkdir(parents=True)
    past = time.time() - 2 * template_share.STAGING_TTL_S
    os.utime(old, (past, past))
    template_share._clean_stale()
    assert not old.exists() and recent.exists()


def test_the_authors_own_word_exports_with_the_profile_loaded(client: TestClient) -> None:
    seed_profile()
    with session_scope() as session:
        name = profile_service.current(session).profile.personal.name
    copy = template_share.duplicate("ats-simple").template_id
    docx = templates.get(copy).path / "template.docx"
    source = zipfile.ZipFile(io.BytesIO(docx.read_bytes()))
    out = io.BytesIO()
    with source, zipfile.ZipFile(out, "w") as target:
        for info in source.infolist():
            data = source.read(info)
            if info.filename == "docProps/core.xml":
                data = re.sub(
                    rb"<dc:creator\s*/>|<dc:creator>[^<]*</dc:creator>",
                    f"<dc:creator>{name}</dc:creator>".encode(),
                    data,
                )
            target.writestr(info, data)
    docx.write_bytes(out.getvalue())
    with session_scope() as session:
        assert template_share.check_export(session, copy).ok  # el autor se vacía al exportar
    archive = exported(client, copy)
    inner = zipfile.ZipFile(io.BytesIO(archive.read("template.docx")))
    assert name.encode() not in inner.read("docProps/core.xml")


def test_the_photo_inside_a_word_is_personal_data(client: TestClient) -> None:
    seed_profile()
    with session_scope() as session:
        stored = profile_service.current(session).profile
    photo_file = get_settings().data_dir / stored.preferences.cv.photo_file
    photo_file.parent.mkdir(parents=True, exist_ok=True)
    photo_file.write_bytes(preview.DEMO_PHOTO.read_bytes())
    copy = template_share.duplicate("ats-simple").template_id
    docx = templates.get(copy).path / "template.docx"
    docx.write_bytes(docx_with({"word/media/image9.png": preview.DEMO_PHOTO.read_bytes()}))
    with session_scope() as session:
        check = template_share.check_export(session, copy)
    assert not check.ok and {f.what for f in check.personal_data} == {"photo"}
    assert client.get(f"/templates/{copy}/export").status_code == 422
