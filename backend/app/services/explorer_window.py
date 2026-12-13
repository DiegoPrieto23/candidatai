"""Traer delante la ventana del Explorador que se acaba de abrir (solo Windows).

Windows no deja que un programa en segundo plano, como la API, ponga una ventana delante: la carpeta
se abre detrás del navegador y solo parpadea en la barra de tareas. Aquí se busca esa ventana y se
pasa delante uniéndose un momento a la entrada de la ventana activa, que es lo que Windows pide.

Va en un hilo aparte: la ventana tarda en salir y quien pulsa el botón no tiene que esperarla. Si no
se consigue, la carpeta queda abierta igual.
"""

import sys
import threading
import time
from pathlib import PureWindowsPath

WAIT_NEW = 1.5  # segundos hasta dar por hecho que Windows reutilizó una ventana ya abierta
TRIES = 5


def pick(before: set[int], now: dict[int, str], name: str, *, reuse: bool) -> int | None:
    """La ventana de la carpeta: una que antes no estaba o, con `reuse`, una ya abierta en ella."""
    for hwnd in now:
        if hwnd not in before:
            return hwnd
    if reuse:
        for hwnd, title in now.items():
            # «extension» o «extension - Explorador de archivos», según la versión de Windows.
            if title == name or title.startswith(f"{name} - "):
                return hwnd
    return None


if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _user32 = ctypes.WinDLL("user32", use_last_error=True)

    _SW_RESTORE = 9
    _EXPLORER_CLASS = "CabinetWClass"
    _EnumProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    _kernel32.GetCurrentThreadId.restype = wintypes.DWORD
    _user32.EnumWindows.argtypes = [_EnumProc, wintypes.LPARAM]
    _user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    _user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    _user32.IsWindowVisible.argtypes = [wintypes.HWND]
    _user32.IsIconic.argtypes = [wintypes.HWND]
    _user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    _user32.BringWindowToTop.argtypes = [wintypes.HWND]
    _user32.SetForegroundWindow.argtypes = [wintypes.HWND]
    _user32.GetForegroundWindow.restype = wintypes.HWND
    _user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    _user32.GetWindowThreadProcessId.restype = wintypes.DWORD
    _user32.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]

    def windows() -> dict[int, str]:
        """Las ventanas del Explorador abiertas y su título."""
        found: dict[int, str] = {}

        def check(hwnd: int | None, _: int) -> bool:
            if not hwnd:
                return True
            name = ctypes.create_unicode_buffer(64)
            _user32.GetClassNameW(hwnd, name, 64)
            if name.value == _EXPLORER_CLASS and _user32.IsWindowVisible(hwnd):
                title = ctypes.create_unicode_buffer(512)
                _user32.GetWindowTextW(hwnd, title, 512)
                found[hwnd] = title.value
            return True

        _user32.EnumWindows(_EnumProc(check), 0)
        return found

    def _raise(hwnd: int) -> bool:
        if _user32.IsIconic(hwnd):
            _user32.ShowWindow(hwnd, _SW_RESTORE)
        active = _user32.GetForegroundWindow()
        if active == hwnd:
            return True
        me = _kernel32.GetCurrentThreadId()
        other = _user32.GetWindowThreadProcessId(active, None) if active else 0
        attached = bool(other and other != me and _user32.AttachThreadInput(me, other, True))
        try:
            _user32.BringWindowToTop(hwnd)
            _user32.SetForegroundWindow(hwnd)
        finally:
            if attached:
                _user32.AttachThreadInput(me, other, False)
        return bool(_user32.GetForegroundWindow() == hwnd)

    def _follow(before: set[int], name: str) -> None:
        start = time.monotonic()
        hwnd = None
        while hwnd is None:
            waited = time.monotonic() - start
            hwnd = pick(before, windows(), name, reuse=waited >= WAIT_NEW)
            if hwnd is None:
                if waited >= 2 * WAIT_NEW:
                    return
                time.sleep(0.1)
        for _ in range(TRIES):
            if _raise(hwnd):
                return
            time.sleep(0.15)

    def bring_to_front(before: set[int], path: str) -> None:
        """Pasa delante la ventana de `path`, sin esperar. `before`: las que ya estaban."""
        name = PureWindowsPath(path).name
        threading.Thread(target=_follow, args=(before, name), daemon=True).start()

else:

    def windows() -> dict[int, str]:
        return {}

    def bring_to_front(before: set[int], path: str) -> None:
        """macOS y Linux ya abren la carpeta delante."""
