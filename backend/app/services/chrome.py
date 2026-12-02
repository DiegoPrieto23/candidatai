"""Google Chrome en este equipo: si está instalado y cómo abrir la app con él.

La búsqueda de ofertas con el navegador del agente y el botón «Enviar a CandidatAI» funcionan en
Chrome y en otros navegadores basados en Chromium (Edge, Brave, Opera…), no en Safari ni en Firefox.
Por eso `cai start` abre el portal con Chrome si está instalado (`CAI_OPEN_WITH=default` vuelve al
navegador por defecto del sistema) e Inicio recomienda instalarlo si no lo está.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import webbrowser
from collections.abc import Callable, Mapping
from pathlib import Path

from app.core.config import Settings
from app.services import container

DOWNLOAD_URL = "https://www.google.com/chrome/"

_WINDOWS_ROOTS = ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")
_WINDOWS_EXE = Path("Google") / "Chrome" / "Application" / "chrome.exe"
_MAC_APP = "Google Chrome.app"
_LINUX_COMMANDS = ("google-chrome", "google-chrome-stable")
# Los de `subprocess` solo existen en Windows; con su valor, se puede probar en cualquier sistema.
_DETACHED_PROCESS = 0x00000008
_CREATE_NEW_PROCESS_GROUP = 0x00000200


def find_chrome(
    *,
    platform: str | None = None,
    env: Mapping[str, str] | None = None,
    home: Path | None = None,
    which: Callable[[str], str | None] | None = None,
) -> Path | None:
    """Dónde está Chrome (el `.exe`, la `.app` o el ejecutable de Linux), o `None` si no está."""
    # Lo que no se pasa se lee al llamar, no al importar (los tests cambian `sys.platform`).
    platform = sys.platform if platform is None else platform
    env = os.environ if env is None else env
    which = shutil.which if which is None else which
    if platform == "win32":
        for root in _WINDOWS_ROOTS:
            if base := env.get(root):
                exe = Path(base) / _WINDOWS_EXE
                if exe.is_file():
                    return exe
        return None
    if platform == "darwin":
        home = Path.home() if home is None else home
        for apps in (Path("/Applications"), home / "Applications"):
            if (apps / _MAC_APP).is_dir():
                return apps / _MAC_APP
        return None
    for command in _LINUX_COMMANDS:
        if found := which(command):
            return Path(found)
    return None


def installed() -> bool | None:
    """¿Está Chrome instalado? En Docker no se sabe (el navegador está fuera), así que `None`."""
    if container.in_docker():
        return None
    return find_chrome() is not None


def _command(chrome: Path, url: str, platform: str) -> list[str]:
    if platform == "darwin":
        return ["open", "-a", str(chrome), url]
    return [str(chrome), url]


def opener(
    settings: Settings,
    *,
    platform: str | None = None,
    find: Callable[[], Path | None] = find_chrome,
    popen: Callable[..., object] = subprocess.Popen,
    fallback: Callable[[str], object] = webbrowser.open,
) -> Callable[[str], object]:
    """Con qué abre `cai start` el portal: Chrome si está instalado y `CAI_OPEN_WITH` no es
    `default`; si no (o si Chrome no arranca), el navegador por defecto del sistema."""
    platform = sys.platform if platform is None else platform
    chrome = find() if settings.open_with == "chrome" else None
    if chrome is None:
        return fallback

    def open_in_chrome(url: str) -> object:
        # Chrome sigue abierto al cerrar la terminal de `cai start`: va en su propio grupo.
        detach: dict[str, object] = (
            {"creationflags": _DETACHED_PROCESS | _CREATE_NEW_PROCESS_GROUP}
            if platform == "win32"
            else {"start_new_session": True}
        )
        try:
            popen(
                _command(chrome, url, platform),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                **detach,
            )
        except OSError:
            return fallback(url)
        return True

    return open_in_chrome
