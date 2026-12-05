"""Fase 48.1a: el botón principal lanza sin ventana y se sigue en el portal, salvo que se elija
«Abrir en una ventana»."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.main import create_app
from app.core.db import session_scope
from app.services import launch_window
from tests.test_agent_runs import JSON, db, fake  # noqa: F401 - fixtures


@pytest.fixture
def client(db: None) -> Iterator[TestClient]:  # noqa: F811
    with TestClient(create_app()) as test_client:
        yield test_client


def actions(client: TestClient) -> dict[str, dict[str, object]]:
    body = client.get("/agent").json()
    return {a["id"]: a for a in body["actions"]}


def test_portal_by_default_only_where_background_is_possible(
    client: TestClient,
    fake: Path,  # noqa: F811
) -> None:
    listed = actions(client)
    assert client.get("/agent").json()["open_in_window"] is False
    assert listed["generate-cv"]["portal"] is True
    assert listed["mock-interview"]["portal"] is True  # fase 51.3: pregunta en el portal
    assert listed["search-jobs"]["portal"] is False


def test_open_in_window_turns_the_portal_off(client: TestClient, fake: Path) -> None:  # noqa: F811
    saved = client.put("/agent/window-preference", json={"open_in_window": True}, headers=JSON)
    assert saved.status_code == 200 and saved.json()["open_in_window"] is True
    assert client.get("/agent").json()["open_in_window"] is True
    assert actions(client)["generate-cv"]["portal"] is False
    client.put("/agent/window-preference", json={"open_in_window": False}, headers=JSON)
    assert actions(client)["generate-cv"]["portal"] is True


def test_only_the_ui_saves_it(client: TestClient) -> None:
    headers = {"Origin": "https://example.com", "Content-Type": "application/json"}
    sent = client.put(
        "/agent/window-preference", content='{"open_in_window": true}', headers=headers
    )
    assert sent.status_code == 403
    with session_scope() as session:
        assert launch_window.get(session).open_in_window is False


def test_agent_preferences_do_not_touch_it(client: TestClient, fake: Path) -> None:  # noqa: F811
    client.put("/agent/window-preference", json={"open_in_window": True}, headers=JSON)
    prefs = client.get("/agent/agents").json()["preferences"]
    assert client.put("/agent/preferences", json=prefs, headers=JSON).status_code == 200
    assert client.get("/agent").json()["open_in_window"] is True


def test_window_only_actions_open_in_front(
    db: None,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Fase 54.7: lo que solo va en una ventana espera que se escriba en ella: se abre delante y
    con el foco. Quien eligió «Abrir en una ventana» para todo conserva su forma de abrirla."""
    monkeypatch.setattr(launch_window.sys, "platform", "win32")
    monkeypatch.setattr(launch_window, "has_windows_terminal", lambda: False)
    with session_scope() as session:
        assert launch_window.style_for(session, window_only=True) == "front"
        assert launch_window.style_for(session, window_only=False) == "minimized"
        launch_window.save(
            session,
            launch_window.WindowPreference(open_in_window=True, window_style="behind"),
        )
        assert launch_window.style_for(session, window_only=True) == "behind"


def test_front_is_shown_with_focus(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services import agent_launch

    if not hasattr(agent_launch.subprocess, "STARTUPINFO"):
        pytest.skip("Solo en Windows")
    _argv, kwargs = agent_launch.background_console("CandidatAI", "echo", "front")
    assert kwargs["startupinfo"].wShowWindow == agent_launch.SW_SHOWNORMAL  # type: ignore[attr-defined]
    _argv, kwargs = agent_launch.background_console("CandidatAI", "echo", "minimized")
    assert kwargs["startupinfo"].wShowWindow == agent_launch.SW_SHOWMINNOACTIVE  # type: ignore[attr-defined]
