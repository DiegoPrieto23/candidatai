"""API de «Mi perfil» (fase 13): estado del contexto y abrir carpetas, solo desde la UI.

Ningún test abre el explorador de verdad: `os.startfile` se sustituye.
"""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.config import get_settings
from app.services import application_archive, context, explorer_window, folders

JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}


@pytest.fixture
def client() -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app()) as client:
        yield client


@pytest.fixture
def opened(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Windows; registra las carpetas que se abrirían."""
    calls: list[str] = []
    monkeypatch.setattr(folders.sys, "platform", "win32")
    monkeypatch.setattr(folders.os, "startfile", calls.append, raising=False)
    # Sin buscar ni mover las ventanas del Explorador de quien pasa los tests.
    monkeypatch.setattr(folders.explorer_window, "windows", dict)
    monkeypatch.setattr(folders.explorer_window, "bring_to_front", lambda before, path: None)
    return calls


def test_status_without_files(client: TestClient) -> None:
    body = client.get("/context").json()
    assert [f["section"] for f in body["files"]] == list(context.SECTIONS)
    assert all(not f["exists"] for f in body["files"])
    assert "text" not in body["files"][0]
    assert {f["name"] for f in body["folders"]} == set(context.DOCUMENT_FOLDERS)
    assert body["context_dir"].endswith("contexto")


def test_status_with_content(client: TestClient) -> None:
    context.init()
    (context.context_dir() / "criterios.md").write_text("# Criterios\n\nSin guardias.\n", "utf-8")
    files = {f["section"]: f for f in client.get("/context").json()["files"]}
    assert files["criterios"]["exists"] and not files["criterios"]["empty"]
    assert files["narrativa"]["exists"] and files["narrativa"]["empty"]


def test_open_context_folder_creates_files(client: TestClient, opened: list[str]) -> None:
    response = client.post("/folders/open", json={"folder": "contexto"}, headers=JSON)
    assert response.status_code == 200, response.text
    assert response.json() == {"path": str(context.context_dir()), "opened": True}
    assert opened == [str(context.context_dir())]
    assert (context.context_dir() / "criterios.md").is_file()
    assert (context.documents_dir() / "candidaturas").is_dir()


def test_open_documents_folder(client: TestClient, opened: list[str]) -> None:
    response = client.post("/folders/open", json={"folder": "documentos"}, headers=JSON)
    assert response.json()["path"] == str(context.documents_dir())
    assert opened == [str(context.documents_dir())]


def test_open_interviews_folder_creates_it(client: TestClient, opened: list[str]) -> None:
    """Fase 17: los dosieres de `prepare-interview`."""
    response = client.post("/folders/open", json={"folder": "entrevistas"}, headers=JSON)
    path = get_settings().data_dir / "entrevistas"
    assert response.json() == {"path": str(path), "opened": True}
    assert opened == [str(path)] and path.is_dir()


def test_open_extension_folder(client: TestClient, opened: list[str]) -> None:
    """La carpeta de la extensión, para cargarla en el navegador: la que trae la app."""
    from app.services import capture

    response = client.post("/folders/open", json={"folder": "extension"}, headers=JSON)
    assert response.json() == {"path": str(capture.EXTENSION_DIR), "opened": True}
    assert opened == [str(capture.EXTENSION_DIR)]
    assert (capture.EXTENSION_DIR / "manifest.json").is_file()


def test_open_application_folder(client: TestClient, opened: list[str]) -> None:
    body = {"folder": "candidatura", "job_id": 4}
    missing = client.post("/folders/open", json=body, headers=JSON)
    assert missing.status_code == 404
    assert opened == []

    folder = application_archive.archive_root() / "Acme_Data-Engineer_4"
    folder.mkdir(parents=True)
    response = client.post("/folders/open", json=body, headers=JSON)
    assert response.json() == {"path": str(folder), "opened": True}
    assert opened == [str(folder)]


def test_application_folder_needs_job(client: TestClient, opened: list[str]) -> None:
    response = client.post("/folders/open", json={"folder": "candidatura"}, headers=JSON)
    assert response.status_code == 422
    assert opened == []


def test_only_known_folders(client: TestClient, opened: list[str]) -> None:
    for body in ({"folder": "C:/Windows"}, {"folder": "contexto", "path": "C:/"}):
        response = client.post("/folders/open", json=body, headers=JSON)
        assert response.status_code == 422
    assert opened == []


def test_only_the_ui_can_open(client: TestClient, opened: list[str]) -> None:
    evil = client.post(
        "/folders/open",
        json={"folder": "contexto"},
        headers={"Origin": "https://evil.example.com", "Content-Type": "application/json"},
    )
    assert evil.status_code == 403
    form = client.post(
        "/folders/open",
        content='{"folder": "contexto"}',
        headers={"Origin": UI_ORIGIN, "Content-Type": "text/plain"},
    )
    assert form.status_code == 403
    assert opened == []


def test_other_systems_get_the_path(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(folders.sys, "platform", "linux")
    monkeypatch.setattr(folders.shutil, "which", lambda name: None)  # sin xdg-open
    response = client.post("/folders/open", json={"folder": "documentos"}, headers=JSON)
    assert response.json() == {"path": str(context.documents_dir()), "opened": False}


@pytest.mark.parametrize(("platform", "opener"), [("linux", "xdg-open"), ("darwin", "open")])
def test_macos_and_linux_open_the_folder(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, platform: str, opener: str
) -> None:
    """Fase 26.1: `open` en macOS y `xdg-open` en Linux."""
    calls: list[list[str]] = []
    monkeypatch.setattr(folders.sys, "platform", platform)
    monkeypatch.setattr(folders.shutil, "which", lambda name: f"/usr/bin/{name}")
    monkeypatch.setattr(folders.subprocess, "Popen", lambda args, **_: calls.append(args))
    monkeypatch.setattr(folders.terminals, "reap", lambda proc: None)
    response = client.post("/folders/open", json={"folder": "documentos"}, headers=JSON)
    assert response.json() == {"path": str(context.documents_dir()), "opened": True}
    assert calls == [[f"/usr/bin/{opener}", str(context.documents_dir())]]


def test_windows_brings_the_folder_to_the_front(
    client: TestClient, opened: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    raised: list[tuple[set[int], str]] = []
    monkeypatch.setattr(folders.explorer_window, "windows", lambda: {7: "otra"})
    monkeypatch.setattr(
        folders.explorer_window, "bring_to_front", lambda *args: raised.append(args)
    )
    client.post("/folders/open", json={"folder": "extension"}, headers=JSON)
    assert raised == [({7}, opened[0])]


def test_pick_explorer_window() -> None:
    pick = explorer_window.pick
    # La nueva, aunque su título aún no sea el de la carpeta.
    assert pick({1}, {1: "extension", 2: "Inicio"}, "extension", reuse=False) == 2
    # Ninguna nueva: se espera antes de dar por buena una que ya estaba.
    now = {1: "extension-vieja", 3: "extension - Explorador de archivos"}
    assert pick({1, 3}, now, "extension", reuse=False) is None
    assert pick({1, 3}, now, "extension", reuse=True) == 3
    assert pick({1}, {1: "Descargas"}, "extension", reuse=True) is None


def test_startfile_failure_returns_path(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(_path: str) -> None:
        raise OSError("sin explorador")

    monkeypatch.setattr(folders.sys, "platform", "win32")
    monkeypatch.setattr(folders.os, "startfile", fail, raising=False)
    response = client.post("/folders/open", json={"folder": "contexto"}, headers=JSON)
    assert response.json()["opened"] is False
    assert Path(response.json()["path"]) == context.context_dir()
