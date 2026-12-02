"""Chrome en este equipo: dónde está y cómo abre `cai start` el portal con él."""

from pathlib import Path
from typing import Any

import pytest

from app.core.config import get_settings
from app.services import chrome, container, launcher


def test_find_chrome_on_windows_looks_in_program_files_and_local_appdata(tmp_path: Path) -> None:
    env = {"PROGRAMFILES": str(tmp_path / "pf"), "LOCALAPPDATA": str(tmp_path / "local")}
    assert chrome.find_chrome(platform="win32", env=env) is None
    exe = tmp_path / "local" / "Google" / "Chrome" / "Application" / "chrome.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"")
    assert chrome.find_chrome(platform="win32", env=env) == exe


def test_find_chrome_on_mac_looks_in_the_users_applications_too(tmp_path: Path) -> None:
    app = tmp_path / "Applications" / "Google Chrome.app"
    # Sin Chrome en /Applications de este equipo de pruebas, solo cuenta el del usuario.
    if Path("/Applications/Google Chrome.app").is_dir():
        pytest.skip("este equipo tiene Chrome en /Applications")
    assert chrome.find_chrome(platform="darwin", home=tmp_path) is None
    app.mkdir(parents=True)
    assert chrome.find_chrome(platform="darwin", home=tmp_path) == app


def test_find_chrome_on_linux_uses_the_path() -> None:
    found = {"google-chrome-stable": "/usr/bin/google-chrome-stable"}
    assert chrome.find_chrome(platform="linux", which=found.get) == Path(
        "/usr/bin/google-chrome-stable"
    )
    assert chrome.find_chrome(platform="linux", which=lambda _name: None) is None


def test_find_chrome_reads_the_platform_when_called(monkeypatch: pytest.MonkeyPatch) -> None:
    """Otros tests simulan Windows cambiando `sys.platform`: en Linux o macOS, `find_chrome` no
    debe usar con eso el `shutil.which` real, que entonces busca APIs que solo hay en Windows."""
    monkeypatch.setattr(chrome.sys, "platform", "win32")
    assert chrome.find_chrome(env={}) is None


def test_installed_is_unknown_in_docker(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(container, "in_docker", lambda: True)
    assert chrome.installed() is None


class Recorder:
    def __init__(self, fail: bool = False) -> None:
        self.calls: list[tuple[list[str], dict[str, Any]]] = []
        self.fail = fail

    def __call__(self, args: list[str], **kwargs: Any) -> object:
        if self.fail:
            raise OSError("no arranca")
        self.calls.append((args, kwargs))
        return object()


def test_opener_uses_chrome_when_installed() -> None:
    popen, fallback = Recorder(), Recorder()
    exe = Path("C:/Chrome/chrome.exe")
    open_url = chrome.opener(
        get_settings(), platform="win32", find=lambda: exe, popen=popen, fallback=fallback
    )
    assert open_url("http://127.0.0.1:8000") is True
    assert popen.calls[0][0] == [str(exe), "http://127.0.0.1:8000"]
    assert fallback.calls == []


def test_opener_on_mac_opens_the_app_bundle() -> None:
    popen = Recorder()
    app = Path("/Applications/Google Chrome.app")
    open_url = chrome.opener(get_settings(), platform="darwin", find=lambda: app, popen=popen)
    open_url("http://127.0.0.1:8000")
    assert popen.calls[0][0] == ["open", "-a", str(app), "http://127.0.0.1:8000"]
    assert popen.calls[0][1]["start_new_session"] is True


def test_opener_falls_back_to_the_default_browser() -> None:
    opened: list[str] = []
    no_chrome = chrome.opener(get_settings(), find=lambda: None, fallback=opened.append)
    no_chrome("http://a")
    broken = chrome.opener(
        get_settings(),
        platform="linux",
        find=lambda: Path("/usr/bin/google-chrome"),
        popen=Recorder(fail=True),
        fallback=opened.append,
    )
    broken("http://b")
    assert opened == ["http://a", "http://b"]


def test_cai_open_with_default_skips_chrome(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CAI_OPEN_WITH", "default")
    get_settings.cache_clear()
    opened: list[str] = []
    open_url = chrome.opener(
        get_settings(), find=lambda: Path("/chrome"), popen=Recorder(), fallback=opened.append
    )
    open_url("http://a")
    assert opened == ["http://a"]


def test_cai_start_opens_with_chrome_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    opened: list[str] = []
    monkeypatch.setattr(launcher, "probe", lambda _port: "candidatai")
    monkeypatch.setattr(chrome, "opener", lambda _settings: opened.append)
    launcher.start(get_settings(), 8000, say=lambda _line: None)
    assert opened == ["http://127.0.0.1:8000"]
