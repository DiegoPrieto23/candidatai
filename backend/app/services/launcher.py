"""`cai start` (fase 23.4): la app entera con un solo comando.

Abre enseguida en el navegador la página «Arrancando CandidatAI…» (`starting.html` de la UI
compilada), que pasa sola a la app cuando responde: así se ve algo desde el primer momento. Luego
arranca la API (que sirve también la UI compilada y aplica las migraciones al arrancar) y, cuando
ya responde, el worker, como dos procesos hijos: el worker no hace falta para abrir la app y en un
equipo con pocos núcleos le quitaría CPU a la API mientras arranca. Ctrl+C (o cerrar la ventana)
para los dos. Si uno de los dos se cae, se para el otro: mejor nada que media app.

La salida de cada hijo va a `data/logs/start-<nombre>.log`; en la consola solo se ven unas líneas
de estado. Por qué se cerró la app queda en `data/logs/start-app.log`: cerrar su ventana mata a los
tres procesos sin que digan nada. `--dev` arranca además Vite (`pnpm dev`) para desarrollar con
recarga en caliente.

Este proceso solo arranca y vigila: no importa nada de la app salvo la configuración (ni httpx, ni
SQLAlchemy, ni Alembic). Las migraciones las aplica la API, que ya los carga; así no se pagan dos
veces, y el worker, que arranca cuando la API responde, encuentra la base al día.

En macOS y Linux (fase 26.1) cada hijo va en su propio grupo de procesos, para pararlo con todo lo
que lance, y `SIGTERM` o `SIGHUP` (cerrar la terminal) paran todo como Ctrl+C.

Si el 8000 lo usa otro programa, arranca en el siguiente libre de `AUTO_PORTS` y lo recuerda en
`data/launcher.json` para el próximo arranque: el portal guarda sus preferencias por dirección y la
extensión apunta a la última, así que conviene no cambiar de puerto sin motivo. Con `--port`
explícito no busca otro.
"""

import contextlib
import http.client
import json
import locale
import os
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from types import FrameType
from typing import IO, Any, Literal

from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.processes import kill_tree as _kill_tree
from app.services import chrome

HOST = "127.0.0.1"
DEFAULT_PORT = 8000
# Los que prueba `cai start` sin `--port`, en orden, y por los que pregunta `starting.html`.
AUTO_PORTS = range(DEFAULT_PORT, DEFAULT_PORT + 10)
PORT_FILE = "launcher.json"  # en la carpeta de datos: el puerto del último arranque
DEV_UI_URL = "http://127.0.0.1:5173"
READY_TIMEOUT = 60.0  # la primera vez la API puede tardar (importa mucho)

PortState = Literal["free", "candidatai", "other"]

# La API y el worker saben así que los vigila `cai start` (y cuál es: el actualizador espera a que
# se cierre). La API sale con `EXIT_FOR_UPDATE` al pulsar «Actualizar ahora» (`services/updates`):
# entonces se cierra el resto y `cai start` termina sin error, para que su ventana se cierre.
SUPERVISOR_PID_ENV = "CAI_SUPERVISOR_PID"
EXIT_FOR_UPDATE = 75
# La API sale con este código si los datos son de una versión de la app más nueva (no los toca).
EXIT_DATA_TOO_NEW = 76


# Lo que se ve en la terminal: cada mensaje en los dos idiomas, primero en el del portal
# (`console_language`). Quien la mire puede no haber elegido aún el idioma.
Lang = Literal["es", "en"]
MESSAGES: dict[str, dict[Lang, str]] = {
    "already_running": {
        "es": "CandidatAI ya está en marcha en {url}: se abre el navegador.",
        "en": "CandidatAI is already running at {url}: opening the browser.",
    },
    "port_busy": {
        "es": "El puerto {port} lo usa otro programa. Hay que cerrarlo o usar `cai start --port "
        "<otro>`.",
        "en": "Port {port} is used by another program. Close it or use `cai start --port <other>`.",
    },
    "port_moved": {
        "es": "El puerto {busy} está ocupado: CandidatAI arranca en el {port}.",
        "en": "Port {busy} is in use: CandidatAI starts on port {port}.",
    },
    "no_free_port": {
        "es": "Los puertos del {first} al {last} los usan otros programas. Hay que cerrar alguno "
        "o usar `cai start --port <otro>`.",
        "en": "Ports {first} to {last} are used by other programs. Close one of them or use "
        "`cai start --port <other>`.",
    },
    "starting": {"es": "Arrancando CandidatAI…", "en": "Starting CandidatAI…"},
    "running": {"es": "CandidatAI en marcha: {url}", "en": "CandidatAI is running: {url}"},
    "keep_open": {
        "es": "Esta ventana debe quedarse abierta mientras se usa la app. "
        "Para cerrar: Ctrl+C o cerrar la ventana.",
        "en": "Keep this window open while you use it. To quit: Ctrl+C or close the window.",
    },
    "window_title": {
        "es": "CandidatAI · dejar abierta (al cerrarla se para la app)",
        "en": "CandidatAI · keep open (closing it stops the app)",
    },
    "child_ended": {
        "es": "«{name}» se ha cerrado: se para el resto. Detalles en data/logs/start-{name}.log.",
        "en": "“{name}” has stopped: stopping the rest. Details in data/logs/start-{name}.log.",
    },
    "closing": {"es": "Cerrando CandidatAI…", "en": "Closing CandidatAI…"},
    "updating": {
        "es": "Cerrando CandidatAI para actualizarla: sigue en la ventana del actualizador.",
        "en": "Closing CandidatAI to update it: follow the updater window.",
    },
    "no_browser": {
        "es": "No se ha podido abrir el navegador: hay que abrir {url} a mano.",
        "en": "Could not open the browser: open {url} in yours.",
    },
    "no_ui": {
        "es": "No está la UI compilada en {ui_dir}. Con el repositorio clonado, hay que "
        "compilarla una "
        "vez: `cd frontend; pnpm install; pnpm build` (o usa `cai start --dev`). Con el "
        "instalador ya viene compilada.",
        "en": "The built UI is not in {ui_dir}. If you cloned the repository, build it once: "
        "`cd frontend; pnpm install; pnpm build` (or use `cai start --dev`). The installer "
        "already includes it.",
    },
    "no_pnpm": {
        "es": "`--dev` necesita pnpm (y Node) para arrancar Vite.",
        "en": "`--dev` needs pnpm (and Node) to run Vite.",
    },
    "child_died": {
        "es": "«{name}» se ha cerrado al arrancar (código {code}). "
        "Detalles en data/logs/start-{name}.log.",
        "en": "“{name}” stopped while starting (code {code}). See data/logs/start-{name}.log.",
    },
    "data_too_new": {
        "es": "Los datos de {data_dir} son de una versión de CandidatAI más nueva que la "
        "instalada, así que esta no puede abrirlos. No se ha cambiado nada en ellos. Hay que "
        "instalar la versión más reciente con la orden de la guía de instalación.",
        "en": "The data in {data_dir} comes from a newer version of CandidatAI than the one "
        "installed, so this one cannot open it. Nothing in it has been changed. Install the "
        "latest version with the command in the installation guide.",
    },
    "timeout": {
        "es": "La API no respondió en {seconds:g} s. Detalles en data/logs/start-api.log.",
        "en": "The API did not answer within {seconds:g} s. See data/logs/start-api.log.",
    },
}


def console_language() -> Lang:
    """El idioma del portal guardado (ver `ui_language`); si no hay (o no se puede leer), `CAI_LANG`
    si está y, si no, español con el sistema en español e inglés con cualquier otro."""
    return _saved_language() or _system_language()


def _saved_language() -> Lang | None:
    """La preferencia `ui_lang`, leída en solo lectura con `sqlite3`: `cai start` arranca ligero y
    no debe crear una base de datos vacía si aún no existe. La misma consulta que `ui_language`."""
    url = get_settings().db_url or ""
    if not url.startswith("sqlite:///"):
        return None
    path = Path(url.removeprefix("sqlite:///")).resolve()
    if not path.is_file():
        return None
    try:
        with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)) as con:
            row = con.execute(
                "SELECT model FROM agent_preferences WHERE scope = 'setting' AND key = 'ui_lang'"
            ).fetchone()
    except (sqlite3.Error, ValueError, OSError):  # sin migrar o bloqueada: el idioma de siempre
        return None
    value = row[0] if row else None
    return value if value in ("es", "en") else None


def _system_language() -> Lang:
    chosen = get_settings().lang
    if chosen is not None:
        return chosen
    system = (locale.getlocale()[0] or "").lower()
    return "es" if system.startswith(("es", "spanish")) else "en"


def message(key: str, **values: Any) -> str:
    """El mensaje en los dos idiomas, una línea (o párrafo) cada uno, el del portal delante."""
    first = console_language()
    second: Lang = "en" if first == "es" else "es"
    texts = MESSAGES[key]
    return "\n".join(texts[lang].format(**values) for lang in (first, second))


class LaunchError(RuntimeError):
    """No se puede arrancar; el mensaje dice qué hacer. `reason` es uno de `STATUS_CODES`: lo que
    cuenta la página de carga."""

    def __init__(self, text: str, reason: str = "failed") -> None:
        super().__init__(text)
        self.reason = reason


# Lo que lee `starting.html`, que se abre desde el disco y solo carga imágenes: una SVG junto a
# ella con el estado en el ancho y el idioma del portal en el alto (1 español, 2 inglés). Así, si
# tarda, dice qué pasa sin cargar nada que se ejecute.
STATUS_FILE = "starting-status.svg"
STATUS_CODES = {
    "starting": 1,  # arrancando la API
    "child_died": 2,  # la API se ha cerrado al arrancar
    "data_too_new": 3,
    "timeout": 4,
    "no_free_port": 5,
    "failed": 6,  # cualquier otro motivo: la terminal dice cuál
}


def write_status(settings: Settings, reason: str) -> None:
    """Deja el estado para la página de carga, si está. Sin poder escribirlo, la página solo dice
    que tarda."""
    if not (settings.ui_dir / "starting.html").is_file():
        return
    code = STATUS_CODES.get(reason, STATUS_CODES["failed"])
    height = 1 if console_language() == "es" else 2
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{code}" height="{height}"/>'
    with contextlib.suppress(OSError):
        (settings.ui_dir / STATUS_FILE).write_text(svg, encoding="utf-8")


def clear_status(settings: Settings) -> None:
    with contextlib.suppress(OSError):
        (settings.ui_dir / STATUS_FILE).unlink(missing_ok=True)


@dataclass
class Child:
    name: str
    command: list[str]
    cwd: Path
    process: "subprocess.Popen[str] | None" = None
    log: "IO[str] | None" = None


@dataclass
class Launch:
    url: str
    children: list[Child] = field(default_factory=list)


def ui_built(settings: Settings) -> bool:
    return (settings.ui_dir / "index.html").is_file()


def port_free(port: int) -> bool:
    """Si se puede escuchar en el puerto. Más fiable que conectar: en Windows, una conexión a un
    puerto cerrado tarda unos 2 s en fallar y parecería un programa que no responde."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((HOST, port))
        except OSError:
            return False
    # Windows deja escuchar en 127.0.0.1 aunque otro escuche en 0.0.0.0: además, que nadie conteste.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex((HOST, port)) != 0


def nobody_listens(port: int) -> bool:
    """Si se puede escuchar en `127.0.0.1:port`, sin más: al instante. CandidatAI escucha justo ahí,
    así que si se puede, ahí no está (aunque en Windows pueda haber otro programa en `0.0.0.0`)."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((HOST, port))
        except OSError:
            return False
    return True


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args: Any, **_kwargs: Any) -> None:
        return None  # el 3xx llega como respuesta: un programa ajeno no nos manda a otra web


# Sin proxies del sistema (son peticiones a esta misma máquina) y sin seguir redirecciones.
_LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
# Lo que puede fallar al preguntar: sin conexión, tiempo agotado o algo que no habla HTTP.
FETCH_ERRORS = (OSError, http.client.HTTPException)

Fetch = Callable[[str, float], tuple[int, bytes]]


def fetch(url: str, timeout: float) -> tuple[int, bytes]:
    """`GET` local: código y cuerpo. Con urllib y no httpx: el supervisor no carga nada que no
    use (cada módulo son megas y décimas de segundo en un proceso que solo vigila)."""
    try:
        with _LOCAL.open(url, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def probe(port: int, get: Fetch = fetch, is_free: Callable[[int], bool] = port_free) -> PortState:
    """Qué hay en el puerto: nada, una CandidatAI (su `/status` responde) u otra cosa."""
    if is_free(port):
        return "free"
    try:
        status, body = get(f"http://{HOST}:{port}/status", 5.0)
    except FETCH_ERRORS:
        return "other"
    try:
        data = json.loads(body)
    except ValueError:
        return "other"
    is_ours = status == 200 and isinstance(data, dict) and "by_stage" in data
    return "candidatai" if is_ours else "other"


def remembered_port(settings: Settings) -> int | None:
    """El puerto del último arranque sin `--port`, si es uno de `AUTO_PORTS` (los que conoce
    `starting.html`). Lo que no se pueda leer cuenta como nada."""
    try:
        data = json.loads((settings.data_dir / PORT_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    port = data.get("port") if isinstance(data, dict) else None
    return port if isinstance(port, int) and port in AUTO_PORTS else None


def remember_port(settings: Settings, port: int) -> None:
    """Sin poder escribirlo no pasa nada: el próximo arranque vuelve a buscar desde el 8000."""
    with contextlib.suppress(OSError):
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        (settings.data_dir / PORT_FILE).write_text(json.dumps({"port": port}), encoding="utf-8")


@dataclass
class PortChoice:
    port: int
    state: PortState  # `free` o `candidatai`
    busy: list[int] = field(default_factory=list)  # los que usaba otro programa antes de este


def choose_port(
    settings: Settings,
    check: Callable[[int], PortState] | None = None,
    unused: Callable[[int], bool] | None = None,
) -> PortChoice:
    """Una CandidatAI ya en marcha en cualquiera de `AUTO_PORTS` (no se arranca otra sobre los
    mismos datos) o, si no hay, el primero libre, empezando por el del último arranque.

    Solo se pregunta (`check`) a los puertos en los que alguien escucha (`unused`, al instante) y
    a los candidatos hasta el primero libre: sondear uno libre cuesta medio segundo en Windows."""
    check = check or probe
    unused = unused or nobody_listens
    last = remembered_port(settings)
    order = [last] if last is not None else []
    order += [port for port in AUTO_PORTS if port != last]
    states: dict[int, PortState] = {}

    def state_of(port: int) -> PortState:
        if port not in states:
            states[port] = check(port)
        return states[port]

    for port in order:
        if not unused(port) and state_of(port) == "candidatai":
            return PortChoice(port, "candidatai")
    busy: list[int] = []
    for port in order:
        if state_of(port) == "free":
            return PortChoice(port, "free", busy)
        busy.append(port)
    raise LaunchError(
        message("no_free_port", first=AUTO_PORTS[0], last=AUTO_PORTS[-1]), "no_free_port"
    )


def _python_command(*args: str) -> list[str]:
    # El mismo intérprete que ejecuta `cai`: el del entorno del backend.
    return [sys.executable, "-m", "app", *args]


def starting_page(settings: Settings, port: int, *, dev: bool = False) -> str | None:
    """La página «Arrancando…» (`file://`), si se puede usar: solo con la UI compilada y uno de
    `AUTO_PORTS`, por los que pregunta (con otro, o con Vite, se abre la app cuando responde)."""
    page = settings.ui_dir / "starting.html"
    if dev or port not in AUTO_PORTS or not page.is_file():
        return None
    return page.resolve().as_uri()


def _open(
    browser: Callable[[str], object], url: str, say: Callable[[str], None], app_url: str
) -> None:
    """Abre `url`; si el sistema no tiene con qué (`webbrowser` devuelve False), dice la dirección
    de la app para abrirla a mano."""
    if browser(url) is False:
        say(message("no_browser", url=app_url))


def plan(settings: Settings, port: int, *, dev: bool = False) -> Launch:
    """Qué se va a arrancar (sin arrancar nada)."""
    backend = REPO_ROOT / "backend"
    if not dev and not ui_built(settings):
        raise LaunchError(message("no_ui", ui_dir=settings.ui_dir))
    children = [
        Child("api", _python_command("serve", "--port", str(port), "--migrate"), backend),
        Child("worker", _python_command("worker"), backend),
    ]
    url = f"http://{HOST}:{port}"
    if dev:
        pnpm = shutil.which("pnpm")
        if pnpm is None:
            raise LaunchError(message("no_pnpm"))
        children.append(Child("ui", [pnpm, "dev"], REPO_ROOT / "frontend"))
        url = DEV_UI_URL
    return Launch(url=url, children=children)


MAX_LOG_BYTES = 5_000_000


def _spawn(child: Child, logs_dir: Path) -> None:
    logs_dir.mkdir(parents=True, exist_ok=True)
    path = logs_dir / f"start-{child.name}.log"
    # Se añade a lo anterior, salvo que pase de unos MB: entonces empieza de cero.
    mode = "w" if path.exists() and path.stat().st_size > MAX_LOG_BYTES else "a"
    child.log = path.open(mode, encoding="utf-8")
    kwargs: dict[str, Any] = {}
    if sys.platform != "win32":
        kwargs["start_new_session"] = True  # `_kill_tree` para el grupo entero (`killpg`)
    child.process = subprocess.Popen(  # noqa: S603
        child.command,
        cwd=child.cwd,
        env={**os.environ, SUPERVISOR_PID_ENV: str(os.getpid())},
        stdout=child.log,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        text=True,
        **kwargs,
    )


APP_LOG = "start-app.log"


def note(settings: Settings, text: str) -> None:
    """Una línea con la hora en `start-app.log`: cuándo arranca y por qué se cierra."""
    with contextlib.suppress(OSError):
        settings.logs_dir.mkdir(parents=True, exist_ok=True)
        with (settings.logs_dir / APP_LOG).open("a", encoding="utf-8") as log:
            log.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {text}\n")


# Lo que manda Windows a los procesos de una consola que se cierra (Ctrl+C no: lo atiende Python).
CONSOLE_EVENTS = {
    2: "Se ha cerrado la ventana de la app.",
    5: "Se ha cerrado la sesión de Windows.",
    6: "Se ha apagado Windows.",
}


def on_console_event(settings: Settings, event: int) -> bool:
    """Lo anota y devuelve `False`: Windows sigue con lo suyo (termina el proceso)."""
    if event in CONSOLE_EVENTS:
        note(settings, CONSOLE_EVENTS[event])
    return False


@contextmanager
def app_window(settings: Settings) -> Iterator[None]:
    """En Windows, la ventana dice en su título qué es (si no, lleva la ruta de un programa y
    parece que sobra) y, si se cierra, queda anotado. Al salir, el título que tuviera."""
    if sys.platform != "win32":
        yield
        return
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    handler_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.DWORD)
    kernel32.SetConsoleCtrlHandler.argtypes = [handler_type, wintypes.BOOL]
    kernel32.GetConsoleTitleW.argtypes = [wintypes.LPWSTR, wintypes.DWORD]
    kernel32.SetConsoleTitleW.argtypes = [wintypes.LPCWSTR]
    handler = handler_type(lambda event: on_console_event(settings, event))
    before = ctypes.create_unicode_buffer(1024)
    kernel32.GetConsoleTitleW(before, len(before))
    kernel32.SetConsoleTitleW(MESSAGES["window_title"][console_language()])
    kernel32.SetConsoleCtrlHandler(handler, True)
    try:
        yield
    finally:
        kernel32.SetConsoleCtrlHandler(handler, False)
        kernel32.SetConsoleTitleW(before.value)


STOP_SIGNALS = ("SIGTERM", "SIGHUP")
SIGKILL = getattr(signal, "SIGKILL", 9)  # no existe en Windows, donde no se usa


def _interrupt(signum: int, frame: FrameType | None) -> None:
    # Solo la primera: cerrar la terminal manda SIGHUP y SIGTERM seguidos, y la segunda cortaría
    # la limpieza (`stop`, `stop_active`) a medias.
    for name in STOP_SIGNALS:
        signal.signal(getattr(signal, name), signal.SIG_IGN)
    raise KeyboardInterrupt


@contextmanager
def stop_on_signals() -> Iterator[None]:
    """Fuera de Windows, `SIGTERM` y `SIGHUP` (cerrar la terminal) paran como Ctrl+C. Con los
    hijos en su propio grupo, la señal de la terminal ya no les llega: los para `stop`."""
    previous: dict[signal.Signals, Any] = {}
    if sys.platform != "win32":
        for name in STOP_SIGNALS:
            sig = getattr(signal, name)
            previous[sig] = signal.signal(sig, _interrupt)
    try:
        yield
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)


STOP_GRACE_SECONDS = 10.0


def _terminate(process: "subprocess.Popen[str]") -> None:
    """Fuera de Windows, `SIGTERM` al grupo del hijo: el worker para antes sus ejecuciones en
    segundo plano, que van en su propio grupo y `killpg` no alcanzaría. En Windows no hace falta:
    `taskkill /T` para todos los descendientes."""
    if sys.platform == "win32" or process.poll() is not None:
        return
    with contextlib.suppress(OSError):
        os.killpg(process.pid, signal.SIGTERM)


def stop(launch: Launch, grace: float = STOP_GRACE_SECONDS) -> None:
    """Para todos los hijos con lo que hayan lanzado (el árbol entero) y cierra sus logs."""
    running = [c.process for c in launch.children if c.process is not None]
    for process in running:
        _terminate(process)
    if sys.platform != "win32":
        deadline = time.monotonic() + grace
        for process in running:
            with contextlib.suppress(subprocess.TimeoutExpired):
                process.wait(timeout=max(0.0, deadline - time.monotonic()))
            # Aunque el hijo ya haya salido, lo que quede de su grupo (Vite bajo pnpm) también.
            with contextlib.suppress(OSError):
                os.killpg(process.pid, SIGKILL)
    for child in launch.children:
        if child.process is not None:
            _kill_tree(child.process)
        if child.log is not None:
            child.log.close()


def wait_ready(
    url: str,
    launch: Launch,
    timeout: float = READY_TIMEOUT,
    sleep: Callable[[float], None] = time.sleep,
) -> None:
    """Espera a que la API responda. Si un hijo muere antes, falla con su nombre (o, si la API
    no arranca porque los datos son de una versión más nueva, lo dice así)."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for child in launch.children:
            if child.process is not None and child.process.poll() is not None:
                code = child.process.returncode
                if child.name == "api" and code == EXIT_DATA_TOO_NEW:
                    raise LaunchError(
                        message("data_too_new", data_dir=get_settings().data_dir), "data_too_new"
                    )
                raise LaunchError(message("child_died", name=child.name, code=code), "child_died")
        try:
            if fetch(f"{url}/status", 2.0)[0] == 200:
                return
        except FETCH_ERRORS:
            pass
        sleep(0.25)
    raise LaunchError(message("timeout", seconds=timeout), "timeout")


def supervise(launch: Launch, sleep: Callable[[float], None] = time.sleep) -> str:
    """Bloquea hasta que un hijo termine (o Ctrl+C). Devuelve el nombre del que terminó."""
    while True:
        for child in launch.children:
            if child.process is not None and child.process.poll() is not None:
                return child.name
        sleep(1.0)


def _exit_code(launch: Launch, name: str) -> int | None:
    child = next((c for c in launch.children if c.name == name), None)
    return child.process.poll() if child is not None and child.process is not None else None


def start(
    settings: Settings,
    port: int | None = None,
    *,
    dev: bool = False,
    open_browser: bool = True,
    say: Callable[[str], None] = print,
    browser: Callable[[str], object] | None = None,
) -> None:
    """Arranca todo y bloquea hasta Ctrl+C o hasta que un hijo se caiga. Sin `port`, elige uno de
    `AUTO_PORTS` (`choose_port`) y lo recuerda; con `port`, ese o nada. Sin `browser`, abre el
    portal con Chrome si está instalado (`chrome.opener`).

    Lo que pasa al arrancar lo deja también para la página de carga (`write_status`): el acceso
    directo la abre antes de llamar a `cai start`, y si este no llega a abrir la app, ella lo
    cuenta."""
    try:
        _start(settings, port, dev=dev, open_browser=open_browser, say=say, browser=browser)
    except LaunchError as exc:
        write_status(settings, exc.reason)
        raise


def _start(
    settings: Settings,
    port: int | None,
    *,
    dev: bool,
    open_browser: bool,
    say: Callable[[str], None],
    browser: Callable[[str], object] | None,
) -> None:
    if browser is None:
        browser = chrome.opener(settings)
    chosen = port is None
    if port is None:
        choice = choose_port(settings)
        port, state = choice.port, choice.state
        if choice.busy and state == "free":
            say(message("port_moved", busy=choice.busy[0], port=port))
    else:
        state = probe(port)
    if state == "candidatai":
        clear_status(settings)
        if chosen:
            remember_port(settings, port)
        say(message("already_running", url=f"http://{HOST}:{port}"))
        if open_browser:
            url = f"http://{HOST}:{port}"
            _open(browser, url, say, url)
        return
    if state == "other":
        raise LaunchError(message("port_busy", port=port))
    launch = plan(settings, port, dev=dev)
    say(message("starting"))
    write_status(settings, "starting")
    waiting_page = starting_page(settings, port, dev=dev) if open_browser else None
    if waiting_page is not None:
        _open(browser, waiting_page, say, launch.url)
    with stop_on_signals(), app_window(settings):
        note(settings, f"Arrancando en {launch.url}.")
        try:
            later = [c for c in launch.children if c.name == "worker"]
            for child in launch.children:
                if child not in later:
                    _spawn(child, settings.logs_dir)
            wait_ready(f"http://{HOST}:{port}", launch)
            clear_status(settings)
            if chosen:
                remember_port(settings, port)
            for child in later:
                _spawn(child, settings.logs_dir)
            say(message("running", url=launch.url))
            say(message("keep_open"))
            if open_browser and waiting_page is None:
                _open(browser, launch.url, say, launch.url)
            ended = supervise(launch)
            code = _exit_code(launch, ended)
            if code == EXIT_FOR_UPDATE and ended == "api":
                note(settings, "Se cierra para actualizarse.")
                say(message("updating"))
            else:
                note(settings, f"«{ended}» ha terminado (código {code}): se para el resto.")
                say(message("child_ended", name=ended))
        except KeyboardInterrupt:
            note(settings, "Cerrada con Ctrl+C.")
            clear_status(settings)
            say(message("closing"))
        finally:
            stop(launch)
