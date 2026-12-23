"""Fase 23.4: la API sirve la UI compilada, `require_ui` acepta su mismo origen local y `cai start`
arranca y para sus procesos."""

import gzip
import os
import re
import subprocess
import sys
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.api.ui import UI_ROUTES
from app.core import migrations
from app.core.config import REPO_ROOT, get_settings
from app.services import launcher

APP_TSX = REPO_ROOT / "frontend" / "src" / "App.tsx"


@pytest.fixture
def ui_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "dist"
    (folder / "assets").mkdir(parents=True)
    (folder / "index.html").write_text("<!doctype html><title>CandidatAI</title>", encoding="utf-8")
    (folder / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (folder / "favicon.svg").write_text("<svg/>", encoding="utf-8")
    monkeypatch.setenv("CAI_UI_DIR", str(folder))
    get_settings.cache_clear()
    return folder


@pytest.fixture
def client(ui_dir: Path) -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        yield client


HTML = {"Accept": "text/html,application/xhtml+xml"}


# --- La API sirve la UI ------------------------------------------------------------------------


def test_ui_pages_get_index_and_the_api_still_answers(client: TestClient) -> None:
    for path in ("/", "/bandeja", "/jobs/7", "/fuentes/plataformas", "/por-revisar?x=1"):
        page = client.get(path, headers=HTML)
        assert page.status_code == 200 and "<title>CandidatAI" in page.text, path
        assert page.headers["cache-control"] == "no-cache"
    # La misma ruta pedida por la UI con fetch es la API.
    api = client.get("/jobs/7", headers={"Accept": "application/json"})
    assert api.status_code == 404 and api.json()["error"]["type"] == "not_found"
    assert client.get("/status", headers=HTML).json()["total"] == 0
    assert client.get("/assets/app.js").text == "console.log(1)"
    assert client.get("/favicon.svg").text == "<svg/>"
    # Un fichero suelto no admite elegir otro por parámetro.
    assert client.get("/favicon.svg", params={"file": str(Path(__file__))}).text == "<svg/>"


def test_an_unknown_address_opened_in_the_browser_shows_the_ui_not_found_page(
    client: TestClient,
) -> None:
    for path in ("/test", "/jobs/abc", "/renders/999/pdf", "/jobs/7/approve"):
        page = client.get(path, headers=HTML)
        assert page.status_code == 404, path
        assert "<title>CandidatAI" in page.text and page.headers["cache-control"] == "no-cache"
    # Para la UI y los agentes sigue siendo el error de la API.
    api = client.get("/test", headers={"Accept": "application/json"})
    assert api.status_code == 404 and api.json() == {"detail": "Not Found"}
    # Lo que la API sí encuentra pasa tal cual aunque el navegador acepte HTML.
    assert client.get("/status", headers=HTML).json()["total"] == 0


def test_hashed_assets_are_cached_forever_and_index_is_not(client: TestClient) -> None:
    """Fase 29.2: lo de `/assets` (nombre con hash) no se vuelve a pedir; `index.html` sí."""
    asset = client.get("/assets/app.js")
    assert asset.headers["cache-control"] == "public, max-age=31536000, immutable"
    # También la respuesta «sin cambios» a una petición condicional.
    again = client.get("/assets/app.js", headers={"If-None-Match": asset.headers["etag"]})
    assert again.status_code == 304
    assert again.headers["cache-control"] == "public, max-age=31536000, immutable"
    for path in ("/", "/jobs/7"):
        assert client.get(path, headers=HTML).headers["cache-control"] == "no-cache"
    assert client.get("/assets/no-existe.js").status_code == 404


def test_assets_keep_their_type_with_a_wrong_windows_registry(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """En algunos Windows el registro da `.js` como `text/plain` y `mimetypes` lo hereda: el
    navegador no ejecutaría la UI. Se sirve como JavaScript igual, con y sin `.gz`."""
    import mimetypes

    db = mimetypes.MimeTypes()
    db.add_type("text/plain", ".js")
    monkeypatch.setattr(mimetypes, "_db", db)
    source = b"console.log(1);\n" * 100
    (ui_dir / "assets" / "page.js").write_bytes(source)
    (ui_dir / "assets" / "page.js.gz").write_bytes(gzip.compress(source))
    migrations.upgrade()
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        for encoding in ("gzip", "identity"):
            response = client.get("/assets/page.js", headers={"Accept-Encoding": encoding})
            assert response.headers["content-type"].startswith("text/javascript"), encoding


def test_assets_are_served_precompressed_when_the_build_left_a_gz(ui_dir: Path) -> None:
    """Fase 29.2: el `.gz` que deja el build, tal cual y con el tipo del original; sin gzip, o si no
    hay `.gz`, el fichero normal."""
    source = "console.log('precomprimido');\n" * 100
    (ui_dir / "assets" / "page.js").write_bytes(source.encode())
    (ui_dir / "assets" / "page.js.gz").write_bytes(gzip.compress(source.encode()))
    migrations.upgrade()
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        packed = client.get("/assets/page.js", headers={"Accept-Encoding": "gzip, br"})
        assert packed.headers["content-encoding"] == "gzip"
        assert packed.headers["content-type"].startswith("text/javascript")
        assert packed.headers["cache-control"] == "public, max-age=31536000, immutable"
        assert "Accept-Encoding" in packed.headers["vary"]
        assert packed.text == source
        plain = client.get("/assets/page.js", headers={"Accept-Encoding": "identity"})
        assert "content-encoding" not in plain.headers and plain.text == source
        assert "Accept-Encoding" in plain.headers["vary"]
        # Sin `.gz` al lado: el fichero tal cual (pequeño, el middleware tampoco lo comprime).
        assert client.get("/assets/app.js", headers={"Accept-Encoding": "gzip"}).text == (
            "console.log(1)"
        )


def test_large_responses_are_gzipped_and_compressed_files_are_not(ui_dir: Path) -> None:
    """Fase 29.2: JSON y JavaScript grandes, comprimidos si se pide; lo pequeño, los PDF y los
    streams de eventos, tal cual."""
    (ui_dir / "assets" / "big.js").write_text("console.log(1);\n" * 200, encoding="utf-8")
    (ui_dir / "cv.pdf").write_bytes(b"%PDF-1.7\n" + b"0" * 4000)
    migrations.upgrade()
    app = create_app()

    async def events() -> AsyncIterator[str]:
        yield "data: " + "x" * 2000 + "\n\n"

    app.add_api_route(
        "/test-events", lambda: StreamingResponse(events(), media_type="text/event-stream")
    )
    gzip = {"Accept-Encoding": "gzip"}
    with TestClient(app, base_url="http://127.0.0.1:8000") as client:
        spec = client.get("/openapi.json", headers=gzip)
        assert spec.headers["content-encoding"] == "gzip" and spec.json()["info"]["title"]
        script = client.get("/assets/big.js", headers=gzip)
        assert script.headers["content-encoding"] == "gzip"
        assert script.text.startswith("console.log")
        # Sin pedirlo, sin comprimir.
        plain = client.get("/openapi.json", headers={"Accept-Encoding": "identity"})
        assert "content-encoding" not in plain.headers
        # Un JSON de menos de 1 kB: no compensa. (Los ficheros van por trozos y el middleware no
        # sabe su tamaño: uno pequeño de `dist/` sale comprimido igual, sin daño.)
        small = client.get("/prompts/pending", headers=gzip)
        assert small.status_code == 200 and len(small.content) < 1024
        assert "content-encoding" not in small.headers
        pdf = client.get("/cv.pdf", headers=gzip)
        assert pdf.headers["content-type"] == "application/pdf"
        assert "content-encoding" not in pdf.headers
        stream = client.get("/test-events", headers=gzip)
        assert stream.headers["content-type"].startswith("text/event-stream")
        assert "content-encoding" not in stream.headers


def test_without_a_built_ui_nothing_is_served(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CAI_UI_DIR", str(tmp_path / "no-existe"))
    get_settings.cache_clear()
    migrations.upgrade()
    with TestClient(create_app()) as client:
        assert client.get("/", headers=HTML).status_code == 404
        assert client.get("/status").status_code == 200


def test_every_ui_route_is_known_to_the_api() -> None:
    """Las rutas de `App.tsx` llegan a `index.html` al recargar la página."""
    source = APP_TSX.read_text(encoding="utf-8")
    # Las rutas anidadas (las de «Fuentes») cuelgan de su madre; el resto va solo en la raíz:
    # probar cada ruta también bajo `/fuentes` dejaba pasar `/calendario` sin estar en la lista.
    parents = re.findall(
        r'<Route path="([^"]+)"(?: element=\{<\w+ />\})?>(.*?)</Route>', source, flags=re.DOTALL
    )
    assert parents
    urls = []
    for parent, children in parents:
        urls += [f"/{parent}/{child}" for child in re.findall(r'path="([^"]+)"', children)]
        source = source.replace(children, "")
    urls += ["/" + path for path in re.findall(r'path="([^"]+)"', source) if path != "*"]
    assert {"/calendario", "/fuentes/empresas", "/fuentes/plataformas"} <= set(urls)
    for url in urls:
        assert UI_ROUTES.match(url.replace(":id", "7")), url


# --- require_ui: también el mismo origen, solo en local ---------------------------------------


@pytest.mark.parametrize(
    ("base", "origin", "allowed"),
    [
        ("http://127.0.0.1:8000", UI_ORIGIN, True),
        ("http://127.0.0.1:8000", "http://127.0.0.1:8000", True),
        ("http://localhost:8123", "http://localhost:8123", True),
        ("http://127.0.0.1:8000", "http://127.0.0.1:9999", False),
        ("http://127.0.0.1:8000", "https://evil.example", False),
        # DNS rebinding: una web que apunta su dominio a 127.0.0.1 es «su mismo origen».
        ("http://evil.example:8000", "http://evil.example:8000", False),
    ],
)
def test_require_ui_accepts_the_same_local_origin(
    ui_dir: Path, base: str, origin: str, allowed: bool
) -> None:
    migrations.upgrade()
    with TestClient(create_app(), base_url=base) as client:
        response = client.post(
            "/agent/requests/999/cancel",
            json={},
            headers={"Origin": origin, "Content-Type": "application/json"},
        )
    if allowed:
        assert response.status_code not in (400, 403), response.text
    else:
        # 403 por `require_ui`; 400 si ni siquiera es un host local (`TrustedHostMiddleware`).
        assert response.status_code in (400, 403)


def test_reads_from_another_host_are_refused(ui_dir: Path) -> None:
    """DNS rebinding también en las lecturas: con otro `Host`, ni el perfil ni la UI."""
    migrations.upgrade()
    with TestClient(create_app(), base_url="http://evil.example:8000") as client:
        assert client.get("/status").status_code == 400
        assert client.get("/", headers=HTML).status_code == 400
    with TestClient(create_app(), base_url="http://localhost:8000") as client:
        assert client.get("/status").status_code == 200


# --- cai start ---------------------------------------------------------------------------------


def test_probe_tells_ours_from_others() -> None:
    busy = lambda _port: False  # noqa: E731

    def answer(status: int, body: bytes) -> launcher.Fetch:
        return lambda url, _timeout: (status, body) if url.endswith(":8000/status") else (404, b"")

    def unreachable(_url: str, _timeout: float) -> tuple[int, bytes]:
        raise TimeoutError("no responde")

    ours = answer(200, b'{"total": 0, "by_stage": {}}')
    assert launcher.probe(8000, get=ours, is_free=busy) == "candidatai"
    assert launcher.probe(8000, get=answer(200, b"<html>otra cosa</html>"), is_free=busy) == "other"
    assert launcher.probe(8000, get=answer(500, b'{"by_stage": {}}'), is_free=busy) == "other"
    assert launcher.probe(8000, get=unreachable, is_free=busy) == "other"
    assert launcher.probe(8000, get=ours, is_free=lambda _port: True) == "free"


def test_fetch_reads_status_and_body_even_on_errors() -> None:
    """`fetch` (urllib, sin proxies) contra un servidor local de verdad."""
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            code = 200 if self.path == "/status" else 404
            self.send_response(code)
            self.end_headers()
            self.wfile.write(b"ok" if code == 200 else b"no")

        def log_message(self, *_args: object) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        base = f"http://127.0.0.1:{server.server_address[1]}"
        assert launcher.fetch(f"{base}/status", 2.0) == (200, b"ok")
        assert launcher.fetch(f"{base}/otra", 2.0) == (404, b"no")
    finally:
        server.shutdown()
        server.server_close()
    with pytest.raises(OSError):
        launcher.fetch(f"{base}/status", 0.5)  # ya no escucha nadie


def test_probe_says_other_when_the_port_does_not_speak_http() -> None:
    """Otro programa en el puerto que contesta cualquier cosa (o redirige a otra web): «other»,
    sin traza y sin seguir la redirección."""
    import socket
    import threading

    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.bind(("127.0.0.1", 0))
    server.listen()
    port = server.getsockname()[1]
    end = b"\r\n"
    replies = [
        b"esto no es HTTP" + end * 2,
        b"HTTP/1.1 302 Found" + end + b"Location: https://example.com/" + end * 2,
    ]

    def answer() -> None:
        for reply in replies:
            conn, _addr = server.accept()
            with conn:
                conn.recv(1024)
                conn.sendall(reply)

    thread = threading.Thread(target=answer, daemon=True)
    thread.start()
    try:
        busy = lambda _port: False  # noqa: E731
        assert launcher.probe(port, is_free=busy) == "other"
        assert launcher.fetch(f"http://127.0.0.1:{port}/status", 2.0)[0] == 302
    finally:
        thread.join(timeout=5)
        server.close()


def test_port_free_detects_a_listening_socket() -> None:
    import socket

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen()
        port = sock.getsockname()[1]
        assert launcher.port_free(port) is False
    assert launcher.port_free(port) is True


def test_plan_needs_the_built_ui(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CAI_UI_DIR", str(tmp_path / "no-existe"))
    get_settings.cache_clear()
    with pytest.raises(launcher.LaunchError, match="pnpm build"):
        launcher.plan(get_settings(), 8000)


def test_plan_runs_api_and_worker_with_the_same_python(ui_dir: Path) -> None:
    launch = launcher.plan(get_settings(), 8123)
    assert launch.url == "http://127.0.0.1:8123"
    assert [c.name for c in launch.children] == ["api", "worker"]
    api = [sys.executable, "-m", "app", "serve", "--port", "8123", "--migrate"]
    assert launch.children[0].command == api  # la API migra: el supervisor no carga SQLAlchemy
    assert launch.children[1].command == [sys.executable, "-m", "app", "worker"]


def _child(name: str, code: str, tmp_path: Path) -> launcher.Child:
    return launcher.Child(name, [sys.executable, "-c", code], tmp_path)


def test_when_one_child_ends_the_others_are_stopped(tmp_path: Path) -> None:
    launch = launcher.Launch(
        url="http://x",
        children=[
            _child("api", "import time; time.sleep(120)", tmp_path),
            _child("worker", "import sys; sys.exit(3)", tmp_path),
        ],
    )
    for child in launch.children:
        launcher._spawn(child, tmp_path / "logs")
    try:
        assert launcher.supervise(launch, sleep=lambda _s: None) == "worker"
    finally:
        launcher.stop(launch)
    api = launch.children[0].process
    assert api is not None and api.poll() is not None  # parado, sin huérfanos
    assert (tmp_path / "logs" / "start-api.log").exists()


def test_wait_ready_fails_with_the_name_of_the_child_that_died(tmp_path: Path) -> None:
    launch = launcher.Launch(
        url="http://x", children=[_child("api", "import sys; sys.exit(1)", tmp_path)]
    )
    launcher._spawn(launch.children[0], tmp_path / "logs")
    launch.children[0].process.wait()  # type: ignore[union-attr]
    try:
        with pytest.raises(launcher.LaunchError, match="«api» se ha cerrado"):
            launcher.wait_ready("http://127.0.0.1:1", launch, timeout=5, sleep=lambda _s: None)
    finally:
        launcher.stop(launch)


def test_wait_ready_explains_data_from_a_newer_version(tmp_path: Path) -> None:
    """La API sale con `EXIT_DATA_TOO_NEW` si los datos son de una versión más nueva: se dice eso
    (y que no se ha tocado nada), no un «se ha cerrado» que manda a leer el log."""
    code = f"import sys; sys.exit({launcher.EXIT_DATA_TOO_NEW})"
    launch = launcher.Launch(url="http://x", children=[_child("api", code, tmp_path)])
    launcher._spawn(launch.children[0], tmp_path / "logs")
    launch.children[0].process.wait()  # type: ignore[union-attr]
    try:
        with pytest.raises(launcher.LaunchError, match="versión de CandidatAI más nueva") as exc:
            launcher.wait_ready("http://127.0.0.1:1", launch, timeout=5, sleep=lambda _s: None)
    finally:
        launcher.stop(launch)
    assert "No se ha cambiado nada" in str(exc.value) and "newer version" in str(exc.value)


def test_start_when_already_running_just_opens_the_browser(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(launcher, "probe", lambda _port: "candidatai")
    opened: list[str] = []
    lines: list[str] = []
    launcher.start(get_settings(), 8000, say=lines.append, browser=opened.append)
    assert opened == ["http://127.0.0.1:8000"] and "ya está en marcha" in lines[0]


def test_start_speaks_the_system_language_or_cai_lang(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Los mensajes de la terminal salen en los dos idiomas: primero en español con el sistema en
    español y en inglés con cualquier otro; `CAI_LANG` manda sobre el sistema."""
    monkeypatch.setattr(launcher, "probe", lambda _port: "candidatai")

    def first_line() -> str:
        get_settings.cache_clear()
        lines: list[str] = []
        launcher.start(get_settings(), 8000, say=lines.append, browser=lambda _url: None)
        first, second = lines[0].split("\n")
        both = {"ya está en marcha", "is already running"}
        assert {phrase for phrase in both if phrase in first + second} == both
        return first

    monkeypatch.delenv("CAI_LANG")
    for system, expected in (
        (("es_ES", "UTF-8"), "ya está en marcha"),
        (("Spanish_Spain", "1252"), "ya está en marcha"),
        (("en_US", "UTF-8"), "is already running"),
        (("de_DE", "UTF-8"), "is already running"),
        ((None, None), "is already running"),
    ):
        monkeypatch.setattr(launcher.locale, "getlocale", lambda system=system: system)
        assert expected in first_line(), system
    monkeypatch.setenv("CAI_LANG", "en")
    monkeypatch.setattr(launcher.locale, "getlocale", lambda: ("es_ES", "UTF-8"))
    assert "is already running" in first_line()


def _record_start(
    monkeypatch: pytest.MonkeyPatch, port: int = 8000, opened: object = None
) -> list[str]:
    """Arranca con todo simulado y devuelve qué pasó, en orden."""
    steps: list[str] = []
    monkeypatch.setattr(launcher, "probe", lambda _port: "free")
    monkeypatch.setattr(
        launcher, "_spawn", lambda child, _logs: steps.append(f"spawn {child.name}")
    )
    monkeypatch.setattr(launcher, "wait_ready", lambda _url, _launch: steps.append("ready"))
    monkeypatch.setattr(launcher, "supervise", lambda _launch: "api")
    monkeypatch.setattr(launcher, "stop", lambda _launch: None)

    def browser(url: str) -> object:
        steps.append(f"open {url}")
        return opened

    launcher.start(
        get_settings(), port, say=lambda line: steps.append(f"say {line}"), browser=browser
    )
    return steps


def test_start_shows_the_starting_page_at_once_and_the_worker_waits_for_the_api(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """La página «Arrancando…» se abre antes de nada (y solo ella: pasa sola a la app), y el worker
    arranca cuando la API ya responde, para no quitarle CPU mientras carga."""
    (ui_dir / "starting.html").write_text("<!doctype html>", encoding="utf-8")
    steps = [s for s in _record_start(monkeypatch) if not s.startswith("say")]
    assert steps == [
        f"open {(ui_dir / 'starting.html').resolve().as_uri()}",
        "spawn api",
        "ready",
        "spawn worker",
    ]


def test_without_the_starting_page_the_app_opens_when_it_answers(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Con otro puerto (la página pregunta al de siempre) o sin la página, como antes."""
    (ui_dir / "starting.html").write_text("<!doctype html>", encoding="utf-8")
    steps = [s for s in _record_start(monkeypatch, port=8123) if not s.startswith("say")]
    assert steps == ["spawn api", "ready", "spawn worker", "open http://127.0.0.1:8123"]
    (ui_dir / "starting.html").unlink()
    assert "open http://127.0.0.1:8000" in _record_start(monkeypatch)


def test_start_says_where_to_go_when_no_browser_opens(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (ui_dir / "starting.html").write_text("<!doctype html>", encoding="utf-8")
    steps = _record_start(monkeypatch, opened=False)
    assert any("hay que abrir http://127.0.0.1:8000 a mano" in s for s in steps)


def test_the_starting_page_asks_the_app_and_opens_it() -> None:
    """La página que se abre desde el disco: va en la UI compilada, sin nada externo, pregunta a los
    puertos de `cai start` y pasa al que sirve CandidatAI (no a otro programa en el 8000); si no
    responde ninguno, dice dónde mirar."""
    public = REPO_ROOT / "frontend" / "public"
    page = (public / "starting.html").read_text(encoding="utf-8")
    first, last = launcher.AUTO_PORTS[0], launcher.AUTO_PORTS[-1] + 1
    assert f"for (var p = {first}; p < {last}; p++)" in page
    assert "'http://127.0.0.1:' + port + '/candidatai-ready.svg" in page
    assert "naturalWidth === 3 && image.naturalHeight === 7" in page
    assert "location.replace(found)" in page
    ready = (public / "candidatai-ready.svg").read_text(encoding="utf-8")
    assert 'width="3" height="7"' in ready
    # Nada de otro programa se ejecuta en esta página: solo se cargan imágenes.
    assert "createElement('script')" not in page and "<script src" not in page
    assert not re.search(r"""(src|href)=["']https?://(?!127\.0\.0\.1)""", page)
    # Solo el logo con su anillo y el nombre; el botón de reintentar, si no arranca.
    assert "<h1>CandidatAI</h1>" in page and "Reintentar / Try again" in page
    assert "Arrancando" not in page and "Starting" not in page


def test_the_starting_page_warns_what_fails_after_30_seconds() -> None:
    """Si tarda, la página avisa a los 30 s de qué pasa, con lo que deja `cai start` junto a ella
    (una imagen, como la que reconoce la app): los mismos estados y un aviso en cada idioma."""
    page = (REPO_ROOT / "frontend" / "public" / "starting.html").read_text(encoding="utf-8")
    assert "var SLOW = 30" in page
    assert f"image.src = '{launcher.STATUS_FILE}?_=' + Date.now()" in page
    codes = ", ".join(f"{code}: '{name}'" for name, code in launcher.STATUS_CODES.items())
    assert f"var states = {{ {codes} }}" in page
    for lang in ("es", "en"):
        block = page.split(f"        {lang}: {{", 1)[1].split("        },", 1)[0]
        keys = re.findall(r"^\s+(\w+): '", block, re.MULTILINE)
        assert set(keys) == {"slow", "silent"} | (set(launcher.STATUS_CODES) - {"starting"})


def _status(ui_dir: Path) -> tuple[int, int] | None:
    path = ui_dir / launcher.STATUS_FILE
    if not path.exists():
        return None
    found = re.search(r'width="(\d+)" height="(\d+)"', path.read_text(encoding="utf-8"))
    assert found is not None
    return int(found[1]), int(found[2])


def test_start_tells_the_starting_page_it_is_starting_and_clears_it_when_ready(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (ui_dir / "starting.html").write_text("<!doctype html>", encoding="utf-8")
    seen: list[tuple[int, int] | None] = []
    monkeypatch.setattr(launcher, "_open", lambda *_args: seen.append(_status(ui_dir)))
    _record_start(monkeypatch)
    assert seen == [(launcher.STATUS_CODES["starting"], 1)]  # ya está al abrir la página
    assert _status(ui_dir) is None


@pytest.mark.parametrize("reason", ["child_died", "data_too_new", "timeout"])
def test_a_failed_start_leaves_its_reason_for_the_starting_page(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch, reason: str
) -> None:
    """También sin abrir el navegador: el acceso directo abre la página antes de `cai start`."""
    (ui_dir / "starting.html").write_text("<!doctype html>", encoding="utf-8")
    monkeypatch.setenv("CAI_LANG", "en")
    get_settings.cache_clear()
    monkeypatch.setattr(launcher, "probe", lambda _port: "free")
    monkeypatch.setattr(launcher, "_spawn", lambda _child, _logs: None)
    monkeypatch.setattr(launcher, "stop", lambda _launch: None)

    def fail(_url: str, _launch: object) -> None:
        raise launcher.LaunchError("no", reason)

    monkeypatch.setattr(launcher, "wait_ready", fail)
    with pytest.raises(launcher.LaunchError):
        launcher.start(get_settings(), 8000, open_browser=False, say=lambda _line: None)
    assert _status(ui_dir) == (launcher.STATUS_CODES[reason], 2)


def test_ports_taken_and_a_start_already_running_also_reach_the_starting_page(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (ui_dir / "starting.html").write_text("<!doctype html>", encoding="utf-8")
    monkeypatch.setattr(launcher, "probe", lambda _port: "other")
    monkeypatch.setattr(launcher, "nobody_listens", lambda _port: False)
    with pytest.raises(launcher.LaunchError):
        launcher.start(get_settings(), open_browser=False, say=lambda _line: None)
    assert _status(ui_dir) == (launcher.STATUS_CODES["no_free_port"], 1)
    # Un fallo de antes no se queda si esta vez ya está en marcha.
    monkeypatch.setattr(launcher, "probe", lambda _port: "candidatai")
    launcher.start(get_settings(), 8000, open_browser=False, say=lambda _line: None)
    assert _status(ui_dir) is None


def test_without_the_starting_page_no_status_is_written(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _record_start(monkeypatch)
    launcher.write_status(get_settings(), "timeout")
    assert _status(ui_dir) is None


@pytest.mark.parametrize("script", ["install.ps1", "install.sh"])
def test_installers_compile_the_app_so_the_first_start_is_not_slow(script: str) -> None:
    text = (REPO_ROOT / script).read_text(encoding="utf-8-sig")
    assert "sync --directory" in text and "--compile-bytecode" in text
    assert "python -m compileall -q app" in text


def test_the_windows_shortcut_opens_the_starting_page_before_python_loads() -> None:
    windows = (REPO_ROOT / "install.ps1").read_text(encoding="utf-8-sig")
    line = next(x for x in windows.splitlines() if "$shortcut.Arguments" in x)
    assert line.index('start `"`" `"$starting`"') < line.index("cai start --no-browser")
    assert r'Join-Path $AppDir "frontend\dist\starting.html"' in windows


def test_children_know_their_supervisor(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """La API sabe que la vigila `cai start` (y cuál): el actualizador espera a que se cierre."""
    seen: dict[str, Any] = {}

    def popen(command: list[str], **kwargs: Any) -> object:
        seen.update(kwargs)
        return object()

    monkeypatch.setattr(launcher.subprocess, "Popen", popen)
    child = launcher.Child("api", ["python"], tmp_path)
    launcher._spawn(child, tmp_path / "logs")
    assert child.log is not None
    child.log.close()
    assert seen["env"][launcher.SUPERVISOR_PID_ENV] == str(os.getpid())
    assert seen["env"]["PATH"] == os.environ["PATH"]  # el resto, como siempre


def test_start_closes_quietly_when_the_api_leaves_to_update(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """La API sale con `EXIT_FOR_UPDATE`: «Cerrando para actualizar», no «se ha cerrado»."""

    class Ended:
        def __init__(self, code: int) -> None:
            self.code = code

        def poll(self) -> int:
            return self.code

    for code, expected in ((launcher.EXIT_FOR_UPDATE, "actualizarla"), (1, "se ha cerrado")):

        def spawn(child: launcher.Child, _logs: Path, code: int = code) -> None:
            child.process = Ended(code)  # type: ignore[assignment]

        said: list[str] = []
        monkeypatch.setattr(launcher, "probe", lambda _port: "free")
        monkeypatch.setattr(launcher, "_spawn", spawn)
        monkeypatch.setattr(launcher, "wait_ready", lambda _url, _launch: None)
        monkeypatch.setattr(launcher, "supervise", lambda _launch: "api")
        monkeypatch.setattr(launcher, "stop", lambda _launch: None)
        launcher.start(get_settings(), 8000, open_browser=False, say=said.append)
        assert expected in said[-1]


def test_an_explicit_port_used_by_something_else_is_an_error(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(launcher, "probe", lambda _port: "other")
    with pytest.raises(launcher.LaunchError, match="otro programa"):
        launcher.start(get_settings(), 8000, say=lambda _s: None, browser=lambda _u: None)


def _ports(**states: str) -> Any:
    """Un `probe` simulado: `p8000="other"`… y libre lo que no se diga."""
    return lambda port: states.get(f"p{port}", "free")


def _choose(check: Any) -> launcher.PortChoice:
    """`choose_port` con los puertos simulados: nadie escucha en los que `check` da por libres."""
    return launcher.choose_port(get_settings(), check, unused=lambda port: check(port) == "free")


def test_choose_port_takes_the_first_free_one(ui_dir: Path) -> None:
    assert _choose(_ports()) == launcher.PortChoice(8000, "free", [])
    choice = _choose(_ports(p8000="other", p8001="other"))
    assert choice == launcher.PortChoice(8002, "free", [8000, 8001])


def test_choose_port_finds_candidatai_already_running_on_another_port(ui_dir: Path) -> None:
    choice = _choose(_ports(p8000="other", p8001="candidatai"))
    assert choice == launcher.PortChoice(8001, "candidatai")
    # Aunque el del último arranque esté libre: no se arranca otra sobre los mismos datos.
    launcher.remember_port(get_settings(), 8002)
    assert _choose(_ports(p8005="candidatai")) == launcher.PortChoice(8005, "candidatai")


def test_choose_port_only_asks_where_someone_listens(ui_dir: Path) -> None:
    """Cada puerto libre sondeado cuesta tiempo: se pregunta a los ocupados y al primero libre."""
    asked: list[int] = []

    def check(port: int) -> launcher.PortState:
        asked.append(port)
        return "other" if port == 8000 else "free"

    choice = launcher.choose_port(get_settings(), check, unused=lambda port: port != 8000)
    assert choice == launcher.PortChoice(8001, "free", [8000]) and asked == [8000, 8001]


def test_choose_port_tries_the_last_port_first_and_stops_at_the_first_that_works(
    ui_dir: Path,
) -> None:
    """El del último arranque va primero aunque el 8000 esté libre: el portal guarda sus
    preferencias por dirección. Y no se sondea nada más (cada puerto libre cuesta tiempo)."""
    settings = get_settings()
    launcher.remember_port(settings, 8003)
    asked: list[int] = []

    def check(port: int) -> launcher.PortState:
        asked.append(port)
        return "free"

    choice = launcher.choose_port(settings, check, unused=lambda _port: True)
    assert choice.port == 8003 and asked == [8003]
    asked.clear()

    def taken(port: int) -> launcher.PortState:
        return check(port) if port != 8003 else "other"

    launcher.choose_port(settings, taken, unused=lambda port: port != 8003)
    assert asked == [8000]


def test_the_remembered_port_ignores_what_it_cannot_use(ui_dir: Path) -> None:
    settings = get_settings()
    path = settings.data_dir / launcher.PORT_FILE
    for content in ("no es json", '{"port": 9123}', '{"port": "8001"}', "[8001]"):
        path.write_text(content, encoding="utf-8")
        assert launcher.remembered_port(settings) is None, content
    path.unlink()
    assert launcher.remembered_port(settings) is None


def test_choose_port_gives_up_when_every_port_is_taken(ui_dir: Path) -> None:
    with pytest.raises(launcher.LaunchError, match="Los puertos del 8000 al 8009"):
        _choose(lambda _port: "other")


def test_start_moves_to_the_next_port_says_so_and_remembers_it(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Con otro programa en el 8000, arranca en el 8001, lo dice, abre la página «Arrancando…»
    (que pregunta a todos los puertos) y lo recuerda solo cuando la API ya responde."""
    (ui_dir / "starting.html").write_text("<!doctype html>", encoding="utf-8")
    settings = get_settings()
    steps: list[str] = []
    monkeypatch.setattr(launcher, "probe", _ports(p8000="other"))
    monkeypatch.setattr(launcher, "nobody_listens", lambda port: port != 8000)

    def spawn(child: launcher.Child, _logs: Path) -> None:
        steps.append(f"spawn {child.name} {' '.join(child.command[-3:])}")

    def ready(url: str, _launch: launcher.Launch) -> None:
        assert launcher.remembered_port(settings) is None
        steps.append(f"ready {url}")

    monkeypatch.setattr(launcher, "_spawn", spawn)
    monkeypatch.setattr(launcher, "wait_ready", ready)
    monkeypatch.setattr(launcher, "supervise", lambda _launch: "api")
    monkeypatch.setattr(launcher, "stop", lambda _launch: None)
    launcher.start(settings, say=lambda line: steps.append(f"say {line}"), browser=steps.append)
    assert "El puerto 8000 está ocupado: CandidatAI arranca en el 8001." in steps[0]
    assert "Port 8000 is in use: CandidatAI starts on port 8001." in steps[0]
    assert steps[2] == (ui_dir / "starting.html").resolve().as_uri()
    assert "spawn api --port 8001 --migrate" in steps
    assert "ready http://127.0.0.1:8001" in steps
    assert launcher.remembered_port(settings) == 8001


def test_start_opens_candidatai_already_running_on_another_port(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(launcher, "probe", _ports(p8000="other", p8001="candidatai"))
    monkeypatch.setattr(launcher, "nobody_listens", lambda port: port not in (8000, 8001))
    opened: list[str] = []
    lines: list[str] = []
    launcher.start(get_settings(), say=lines.append, browser=opened.append)
    assert opened == ["http://127.0.0.1:8001"]
    assert len(lines) == 1 and "ya está en marcha en http://127.0.0.1:8001" in lines[0]
    assert launcher.remembered_port(get_settings()) == 8001


def test_an_explicit_port_is_neither_moved_nor_remembered(
    ui_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = get_settings()
    _record_start(monkeypatch, port=8005)
    assert launcher.remembered_port(settings) is None


def test_cai_start_without_port_lets_the_launcher_choose(monkeypatch: pytest.MonkeyPatch) -> None:
    from typer.testing import CliRunner

    from app.cli import app as cli_app

    seen: list[int | None] = []
    monkeypatch.setattr(launcher, "start", lambda _settings, port, **_kw: seen.append(port))
    runner = CliRunner()
    assert runner.invoke(cli_app, ["start", "--no-browser"]).exit_code == 0
    assert runner.invoke(cli_app, ["start", "--no-browser", "--port", "8123"]).exit_code == 0
    assert seen == [None, 8123]


# --- Instalador y releases ---------------------------------------------------------------------


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_whatif_changes_nothing(tmp_path: Path) -> None:
    import shutil
    import subprocess
    import zipfile

    powershell = shutil.which("powershell")
    if powershell is None:
        pytest.skip("sin PowerShell")
    release = tmp_path / "candidatai.zip"
    with zipfile.ZipFile(release, "w") as zf:
        zf.writestr("candidatai/backend/pyproject.toml", '[project]\nname = "candidatai"\n')
    target = tmp_path / "instalacion"
    for extra in ([], ["-Uninstall"]):
        result = subprocess.run(  # noqa: S603
            [
                powershell, "-NoProfile", "-ExecutionPolicy", "Bypass",
                "-File", str(REPO_ROOT / "install.ps1"),
                "-WhatIf", "-Source", str(release), "-InstallDir", str(target), *extra,
            ],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
        )  # fmt: skip
        assert result.returncode == 0, result.stdout + result.stderr
    assert not target.exists()  # -WhatIf no crea ni borra nada


def test_release_workflow_builds_the_ui_and_publishes_the_zip() -> None:
    import yaml

    workflow = yaml.safe_load(
        (REPO_ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
    )
    # PyYAML lee la clave `on` como el booleano True.
    trigger = workflow.get("on", workflow.get(True))
    assert trigger["push"] == {"tags": ["v*"]}
    # Fase 25.6: publicar, solo con la etiqueta. Fase 26.4: el disparo manual prueba las notas y
    # el zip, y lo deja como artefacto.
    assert set(trigger) == {"push", "workflow_dispatch"}
    assert workflow["permissions"] == {"contents": "read"}
    notes = " ".join(str(step.get("run", "")) for step in workflow["jobs"]["notes"]["steps"])
    assert "scripts/release_notes.py" in notes and "gh release" not in notes
    # El zip se hace y se comprueba sin permiso de escritura; publicar es otro job, solo con push.
    package = workflow["jobs"]["package"]
    assert package["needs"] == ["notes", "audit"]
    assert "permissions" not in package and "if" not in package
    # Fase 29.1: no se publica con una vulnerabilidad conocida en las librerías del lock.
    assert workflow["jobs"]["audit"] == {"uses": "./.github/workflows/audit.yml"}
    uploads = [str(step.get("uses", "")) for step in package["steps"]]
    assert any(use.startswith("actions/upload-artifact@") for use in uploads)
    release = workflow["jobs"]["release"]
    assert release["needs"] == "package" and release["if"] == "github.event_name == 'push'"
    assert release["permissions"] == {"contents": "write"}
    steps = " ".join(str(step.get("run", "")) for step in [*package["steps"], *release["steps"]])
    assert "pnpm build" in steps and "git archive" in steps
    assert "frontend/dist" in steps and "gh release create" in steps
    assert "--notes-file release-notes.md" in steps and "--generate-notes" not in steps
    # El zip lleva lo que el instalador espera.
    installer = (REPO_ROOT / "install.ps1").read_text(encoding="utf-8-sig")
    assert "releases/latest/download/candidatai.zip" in installer
    assert r"backend\pyproject.toml" in installer
    # Fase 26.2: también install.sh, con los iconos de sus accesos directos.
    assert "candidatai/install.sh" in steps and "candidatai.icns" in steps
    assert 'zipinfo candidatai.zip candidatai/install.sh | grep -q "^-rwx"' in steps
    # Fase 28.1: la suma se publica con el zip y los instaladores la comprueban.
    assert "sha256sum candidatai.zip > candidatai.zip.sha256" in steps
    assert 'gh release create "$GITHUB_REF_NAME" candidatai.zip candidatai.zip.sha256' in steps
    artifact = next(s for s in package["steps"] if "upload-artifact" in str(s.get("uses")))
    assert "candidatai.zip.sha256" in artifact["with"]["path"]
    assert "SHA256]::Create()" in installer and '"$Source.sha256"' in installer
    assert '"$SOURCE.sha256"' in (REPO_ROOT / "install.sh").read_text(encoding="utf-8")
    unix = (REPO_ROOT / "install.sh").read_text(encoding="utf-8")
    assert "releases/latest/download/candidatai.zip" in unix
    assert "backend/pyproject.toml" in unix


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_accepts_a_local_checkout_with_the_built_ui(tmp_path: Path) -> None:
    import shutil
    import subprocess

    powershell = shutil.which("powershell")
    if powershell is None:
        pytest.skip("sin PowerShell")
    checkout = tmp_path / "repo"
    (checkout / "backend").mkdir(parents=True)
    (checkout / "backend" / "pyproject.toml").write_text("[project]\n", encoding="utf-8")

    def run() -> subprocess.CompletedProcess[str]:
        return subprocess.run(  # noqa: S603
            [
                powershell, "-NoProfile", "-ExecutionPolicy", "Bypass",
                "-File", str(REPO_ROOT / "install.ps1"), "-WhatIf",
                "-Source", str(checkout), "-InstallDir", str(tmp_path / "instalacion"),
            ],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
        )  # fmt: skip

    without_ui = run()
    assert without_ui.returncode != 0 and "pnpm build" in without_ui.stdout + without_ui.stderr
    (checkout / "frontend" / "dist").mkdir(parents=True)
    (checkout / "frontend" / "dist" / "index.html").write_text("<html></html>", encoding="utf-8")
    assert run().returncode == 0
    assert not (tmp_path / "instalacion").exists()


def _installer(*args: str) -> subprocess.CompletedProcess[str]:
    import shutil
    import subprocess

    powershell = shutil.which("powershell")
    if powershell is None:
        pytest.skip("sin PowerShell")
    return subprocess.run(  # noqa: S603
        [powershell, "-NoProfile", "-ExecutionPolicy", "Bypass",
         "-File", str(REPO_ROOT / "install.ps1"), "-Lang", "es", *args],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
    )  # fmt: skip


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_refuses_protected_folders() -> None:
    for folder in (str(Path.home()), Path.home().anchor):
        result = _installer("-WhatIf", "-InstallDir", folder)
        assert result.returncode != 0
        assert "puede ser" in result.stdout + result.stderr


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_never_replaces_a_folder_that_is_not_candidatai(tmp_path: Path) -> None:
    import zipfile

    release = tmp_path / "candidatai.zip"
    with zipfile.ZipFile(release, "w") as zf:
        zf.writestr("candidatai/backend/pyproject.toml", '[project]\nname = "candidatai"\n')
    target = tmp_path / "instalacion"
    (target / "app").mkdir(parents=True)
    (target / "app" / "mis-cosas.txt").write_text("no es CandidatAI", encoding="utf-8")
    for args in (("-Source", str(release), "-NoShortcuts"), ("-Uninstall",)):
        result = _installer("-InstallDir", str(target), *args)
        output = result.stdout + result.stderr
        assert result.returncode != 0
        # PowerShell escribe en la página de códigos de la consola: sin tildes en lo que se busca.
        assert "CandidatAI" in output and ("otra carpeta" in output or "no se borra" in output)
    assert (target / "app" / "mis-cosas.txt").exists()


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_never_removes_data_of_a_folder_that_is_not_candidatai(tmp_path: Path) -> None:
    """Fase 26.2: -RemoveData solo borra `data` si la carpeta es de CandidatAI (marca o app)."""
    target = tmp_path / "trabajo"
    (target / "data").mkdir(parents=True)
    (target / "data" / "informe.txt").write_text("mío", encoding="utf-8")
    result = _installer("-InstallDir", str(target), "-Uninstall", "-RemoveData")
    assert result.returncode == 0, result.stdout + result.stderr
    assert (target / "data" / "informe.txt").exists()


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_uninstall_only_removes_its_own_shortcuts(tmp_path: Path) -> None:
    """Desinstalar una carpeta (p. ej. la de un test) no borra los accesos de otra instalación."""
    import shutil
    import subprocess

    powershell = shutil.which("powershell")
    if powershell is None:
        pytest.skip("sin PowerShell")
    target = tmp_path / "instalacion"
    other = tmp_path / "otra"
    # Se carga solo la función, sin ejecutar el instalador: los accesos se crean en tmp_path.
    script = f"""
$ErrorActionPreference = 'Stop'
$installer = '{REPO_ROOT / "install.ps1"}'
$ast = [Management.Automation.Language.Parser]::ParseFile($installer, [ref]$null, [ref]$null)
$fn = $ast.FindAll({{
  param($n)
  $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Test-OwnShortcut'
}}, $true)
Invoke-Expression $fn[0].Extent.Text
$AppDir = '{target / "app"}'
$shell = New-Object -ComObject WScript.Shell
$cases = @(
  @('propio', '{target / "app" / "backend"}\\'),
  @('ajeno', '{other / "app" / "backend"}'),
  @('vacio', '')
)
foreach ($case in $cases) {{
  $lnk = Join-Path '{tmp_path}' "$($case[0]).lnk"
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = Join-Path $env:SystemRoot 'System32\\cmd.exe'
  $s.WorkingDirectory = $case[1]
  $s.Save()
  Write-Output "$($case[0])=$(Test-OwnShortcut $lnk)"
}}
"""
    result = subprocess.run(  # noqa: S603
        [powershell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
    )  # fmt: skip
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.split() == ["propio=True", "ajeno=False", "vacio=False"]
    # Y la desinstalación lo usa antes de borrar cada acceso.
    installer = (REPO_ROOT / "install.ps1").read_text(encoding="utf-8-sig")
    assert "if (-not (Test-OwnShortcut $lnk))" in installer


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_checks_the_zip_against_its_sha256(tmp_path: Path) -> None:
    """Fase 28.1: con un `<zip>.sha256` al lado, una suma que no coincide no instala nada."""
    import hashlib
    import zipfile

    release = tmp_path / "candidatai.zip"
    with zipfile.ZipFile(release, "w") as zf:
        zf.writestr("candidatai/backend/pyproject.toml", '[project]\nname = "candidatai"\n')
    checksum = tmp_path / "candidatai.zip.sha256"
    checksum.write_text(f"{'0' * 64}  candidatai.zip\n", encoding="utf-8")
    target = tmp_path / "instalacion"
    result = _installer("-Source", str(release), "-InstallDir", str(target), "-NoShortcuts")
    assert result.returncode != 0 and "SHA-256" in result.stdout + result.stderr
    assert not target.exists()
    digest = hashlib.sha256(release.read_bytes()).hexdigest()
    checksum.write_text(f"{digest.upper()}  candidatai.zip\r\n", encoding="utf-8")
    result = _installer("-WhatIf", "-Source", str(release), "-InstallDir", str(target))
    assert result.returncode == 0, result.stdout + result.stderr
    assert "SHA-256 comprobada" in result.stdout
    assert not target.exists()


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_downloads_its_sha256_unless_skipped() -> None:
    """Sin red: -WhatIf anuncia la comprobación al descargar, y -SkipChecksum la quita."""
    result = _installer("-WhatIf")
    assert result.returncode == 0, result.stdout + result.stderr
    assert "suma SHA-256" in result.stdout
    result = _installer("-WhatIf", "-SkipChecksum")
    assert result.returncode == 0 and "-SkipChecksum" in result.stdout


@pytest.mark.skipif(sys.platform != "win32", reason="install.ps1 es para Windows")
def test_installer_speaks_the_language_of_the_site() -> None:
    """La web en inglés pasa `-Lang en`: todo el instalador sale en inglés, también los errores."""
    import shutil
    import subprocess

    powershell = shutil.which("powershell")
    if powershell is None:
        pytest.skip("sin PowerShell")

    def run(*args: str) -> str:
        result = subprocess.run(  # noqa: S603
            [powershell, "-NoProfile", "-ExecutionPolicy", "Bypass",
             "-File", str(REPO_ROOT / "install.ps1"), "-Lang", "en", *args],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
        )  # fmt: skip
        return result.stdout + result.stderr

    output = run("-WhatIf")
    # PowerShell escribe en la página de códigos de la consola: sin tildes ni «·» en lo buscado.
    assert "installing in" in output and "uv (Python manager)" in output
    assert "Open CandidatAI" in output  # -WhatIf lo anuncia, sin abrir nada
    assert "instalaci" not in output and "gestor" not in output
    assert "cannot be" in run("-WhatIf", "-InstallDir", str(Path.home()))


def test_installer_texts_exist_in_both_languages() -> None:
    windows = (REPO_ROOT / "install.ps1").read_text(encoding="utf-8-sig")
    blocks = re.findall(r"\n  (es|en) = @\{\n(.*?)\n  \}", windows, re.S)
    keys = {lang: set(re.findall(r"^\s+(\w+) = ", body, re.M)) for lang, body in blocks}
    assert set(keys) == {"es", "en"} and keys["es"] == keys["en"]
    used = set(re.findall(r"\$t\.(\w+)", windows))
    assert used == keys["es"]


def test_installer_opens_the_app_when_it_finishes() -> None:
    """Al terminar abre la app con su acceso directo, salvo con -NoLaunch (el actualizador, que la
    abre él) o -NoShortcuts (los tests)."""
    windows = (REPO_ROOT / "install.ps1").read_text(encoding="utf-8-sig")
    launch = windows.index("Start-Process -FilePath $Shortcuts[0]")
    assert windows.index("$shortcut.Save()") < launch
    guard = windows.rindex("if (", 0, launch)
    assert "-not $NoLaunch -and -not $NoShortcuts" in windows[guard:launch]
    assert "$PSCmdlet.ShouldProcess($Shortcuts[0]" in windows[guard:launch]
    updater = (REPO_ROOT / "backend" / "app" / "services" / "update_windows.ps1").read_text(
        encoding="utf-8-sig"
    )
    assert "& $Installer -InstallDir $InstallDir -Lang $Lang -NoLaunch" in updater


def test_installers_prepare_your_database_even_with_the_demo_open() -> None:
    """Fase 28.1: un `CAI_DATA_DIR` de la terminal (la demo) no desvía `cai db upgrade`, y en
    Windows la variable vuelve a quedar como estaba."""
    windows = (REPO_ROOT / "install.ps1").read_text(encoding="utf-8-sig")
    unix = (REPO_ROOT / "install.sh").read_text(encoding="utf-8")
    names = ("CAI_DATA_DIR", "JH_DATA_DIR", "CAI_DB_URL", "JH_DB_URL")
    clear = windows.index('foreach ($name in "CAI_DATA_DIR"')
    assert all(f'"{name}"' in windows[clear : clear + 120] for name in names)
    assert (
        clear
        < windows.index("cai db upgrade")
        < windows.index("SetEnvironmentVariable($name, $saved")
    )
    assert unix.index("unset " + " ".join(names)) < unix.index("cai db upgrade ||")


def test_audit_workflow_checks_both_lockfiles_every_week() -> None:
    """Fase 29.1: vulnerabilidades de los dos lockfiles, en la CI, en la release y cada semana."""
    import yaml

    workflow = yaml.safe_load(
        (REPO_ROOT / ".github" / "workflows" / "audit.yml").read_text(encoding="utf-8")
    )
    trigger = workflow.get("on", workflow.get(True))
    assert set(trigger) == {"workflow_call", "schedule", "workflow_dispatch"}
    assert len(trigger["schedule"]) == 1
    assert workflow["permissions"] == {"contents": "read"}
    jobs = workflow["jobs"]
    assert set(jobs) == {"python", "frontend"}
    python = " ".join(str(step.get("run", "")) for step in jobs["python"]["steps"])
    # Todo el lock, extras incluidos y sin marcadores, para no saltarse lo de Windows y macOS.
    assert "uv export --frozen" in python and "--all-extras" in python
    assert "sed 's/ *;.*//'" in python
    assert re.search(r"uvx pip-audit==\d+\.\d+\.\d+ ", python)
    assert "--strict --disable-pip --no-deps" in python
    frontend = [str(step.get("run", "")) for step in jobs["frontend"]["steps"]]
    assert frontend[-1] == "pnpm audit --audit-level high"


def test_ci_tests_the_three_systems_the_installer_and_docker() -> None:
    """Fase 26.4: backend en Windows y Linux en cada push, y macOS en `main`, etiquetas y a mano;
    install.sh en Linux (y macOS); la imagen de Docker en Linux."""
    import yaml

    text = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    workflow = yaml.safe_load(text)
    trigger = workflow.get("on", workflow.get(True))
    assert set(trigger) == {"push", "pull_request", "workflow_dispatch"}
    jobs = workflow["jobs"]
    assert set(jobs) == {"backend", "e2e", "installer", "docker", "frontend", "audit", "agents"}
    assert jobs["audit"] == {"uses": "./.github/workflows/audit.yml"}
    full = '["windows-latest", "ubuntu-latest", "macos-latest"]'
    backend = jobs["backend"]["strategy"]["matrix"]["os"]
    assert full in backend and '["windows-latest", "ubuntu-latest"]' in backend
    assert "refs/heads/main" in backend and "workflow_dispatch" in backend
    assert jobs["backend"]["strategy"]["fail-fast"] is False
    runs = " ".join(str(step.get("run", "")) for step in jobs["backend"]["steps"])
    assert "--cov-fail-under=85" in runs and "cai demo seed" in runs
    assert "playwright install --with-deps chromium" in runs
    uses = [step for step in jobs["backend"]["steps"] if "uses" in step]
    caches = [step for step in uses if step["uses"].startswith("actions/cache@")]
    assert caches and "playwright" in caches[0]["with"]["key"]
    installer = " ".join(str(step.get("run", "")) for step in jobs["installer"]["steps"])
    assert "shellcheck install.sh" in installer and "--dry-run" in installer
    assert "--uninstall" in installer and "--no-setup" in installer
    docker = " ".join(str(step.get("run", "")) for step in jobs["docker"]["steps"])
    assert "docker compose up -d" in docker and "/status" in docker and "cai demo seed" in docker


def test_ci_runs_the_smoke_on_every_push_and_every_e2e_on_main() -> None:
    """Fase 30.1: el job `e2e` compila la UI, usa la caché de Chromium del job `backend`, pasa el
    humo en cada push y todas las E2E con la regla de macOS, y sube el diagnóstico si falla."""
    import yaml

    text = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    job = yaml.safe_load(text)["jobs"]["e2e"]
    assert job["runs-on"] == "ubuntu-latest" and job["timeout-minutes"] <= 30
    runs = [str(step.get("run", "")) for step in job["steps"]]
    joined = " ".join(runs)
    assert "pnpm install --frozen-lockfile" in joined and "pnpm build" in joined
    assert "uv sync --locked" in joined and "playwright install --with-deps chromium" in joined
    assert joined.index("pnpm build") < joined.index("uv run pytest -m")
    e2e = next(run for run in runs if "pytest -m" in run)
    assert "refs/heads/main" in e2e and "refs/tags/" in e2e and "workflow_dispatch" in e2e
    assert "'e2e and smoke'" in e2e and "&& 'e2e' ||" in e2e
    caches = [s for s in job["steps"] if str(s.get("uses", "")).startswith("actions/cache@")]
    backend = [
        s
        for s in yaml.safe_load(text)["jobs"]["backend"]["steps"]
        if str(s.get("uses", "")).startswith("actions/cache@")
    ]
    assert caches and caches[0]["with"] == backend[0]["with"]
    upload = next(s for s in job["steps"] if str(s.get("uses", "")).startswith("actions/upload"))
    assert upload["if"] == "failure()" and upload["with"]["path"] == "backend/.e2e-artifacts/"
    assert upload["with"]["include-hidden-files"] is True


def _app_log() -> str:
    return (get_settings().logs_dir / launcher.APP_LOG).read_text(encoding="utf-8")


def test_why_the_app_stopped_is_written_down(ui_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _record_start(monkeypatch)
    lines = _app_log().splitlines()
    assert "Arrancando en http://127.0.0.1:8000" in lines[0]
    assert "«api» ha terminado" in lines[1]


def test_closing_the_window_is_written_down_and_windows_goes_on(ui_dir: Path) -> None:
    assert launcher.on_console_event(get_settings(), 0) is False  # Ctrl+C: lo atiende Python
    assert not (get_settings().logs_dir / launcher.APP_LOG).exists()
    assert launcher.on_console_event(get_settings(), 2) is False
    assert "Se ha cerrado la ventana de la app." in _app_log()
