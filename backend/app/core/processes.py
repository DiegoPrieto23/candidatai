"""Parar un proceso con todo lo que haya lanzado. Solo biblioteca estándar: lo usa el supervisor
de `cai start`, que no debe cargar el resto de la app."""

import logging
import os
import signal
import subprocess
import sys
from collections.abc import Callable

logger = logging.getLogger(__name__)


def kill_pid_tree(pid: int) -> None:
    if sys.platform == "win32":
        subprocess.run(  # noqa: S603
            ["taskkill", "/PID", str(pid), "/T", "/F"],  # noqa: S607
            capture_output=True,
            check=False,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    else:
        os.killpg(pid, signal.SIGKILL)


def kill_tree(proc: "subprocess.Popen[str]", kill: Callable[[int], None] = kill_pid_tree) -> None:
    """Para el proceso y sus descendientes (en Windows, `taskkill /T`; fuera, su grupo)."""
    if proc.poll() is not None:
        return
    try:
        kill(proc.pid)
    except OSError:
        logger.warning("No se pudo parar el árbol de procesos %s", proc.pid, exc_info=True)
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


_job: int | None = None  # el Job Object de este proceso; Windows lo cierra cuando el proceso muere


def _own_job() -> int:
    """El Job Object de Windows con «matar al cerrar» de este proceso, creado la primera vez."""
    global _job  # noqa: PLW0603 - uno por proceso, abierto hasta el final
    if _job is not None:
        return _job
    import ctypes
    from ctypes import wintypes

    class Basic(ctypes.Structure):  # JOBOBJECT_BASIC_LIMIT_INFORMATION
        _fields_ = [  # noqa: RUF012
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", wintypes.DWORD),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", wintypes.DWORD),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", wintypes.DWORD),
            ("SchedulingClass", wintypes.DWORD),
        ]

    class Extended(ctypes.Structure):  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        _fields_ = [  # noqa: RUF012
            ("BasicLimitInformation", Basic),
            ("IoInfo", ctypes.c_uint64 * 6),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateJobObjectW.restype = wintypes.HANDLE
    kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel32.SetInformationJobObject.argtypes = [
        wintypes.HANDLE,
        ctypes.c_int,
        ctypes.c_void_p,
        wintypes.DWORD,
    ]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel32.CreateJobObjectW(None, None)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    info = Extended()
    info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if not kernel32.SetInformationJobObject(handle, 9, ctypes.byref(info), ctypes.sizeof(info)):
        error = ctypes.WinError(ctypes.get_last_error())
        kernel32.CloseHandle(handle)
        raise error
    _job = int(handle)
    return _job


def die_with_me(proc: "subprocess.Popen[str]") -> None:
    """En Windows, ata el proceso (y lo que lance) a la vida de este: si este muere de golpe, como
    al cerrar su ventana, Windows los para también. Fuera de Windows no hace falta: `cai start`
    recibe la señal de la terminal y los para. Si no se puede, queda anotado y se sigue."""
    if sys.platform != "win32":
        return
    import ctypes
    from ctypes import wintypes

    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        process_handle = int(proc._handle)  # type: ignore[attr-defined]  # noqa: SLF001
        if not kernel32.AssignProcessToJobObject(_own_job(), process_handle):
            if proc.poll() is not None:
                return  # ya había salido
            raise ctypes.WinError(ctypes.get_last_error())
    except OSError:
        logger.warning("El proceso %s no se parará al cerrar la app", proc.pid, exc_info=True)
