"""La UI compilada servida por la propia API (fase 23.4): `cai start` deja la app entera en
`http://127.0.0.1:8000` sin Node ni un segundo servidor.

Solo si existe la UI construida (`Settings.ui_dir`, por defecto `frontend/dist`). Una navegación del
navegador (`Accept: text/html`) a una ruta de la UI recibe `index.html` y el enrutado lo hace el
cliente. Todo lo demás sigue siendo la API: `/jobs/7` es la ficha si la pide el navegador y el JSON
de la oferta si la pide la UI con `fetch`; y un PDF abierto en una pestaña (`/renders/…/pdf`) no es
una ruta de la UI, así que llega a la API aunque el navegador acepte HTML. Si una navegación acaba
en un 404 de la API (`/test`), recibe la UI con ese 404, que enseña su página de «no encontrada».
"""

import mimetypes
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

# Rutas de la UI (`frontend/src/App.tsx`). Un test comprueba que no falta ninguna.
UI_ROUTES = re.compile(
    r"^/(|como-funciona|bandeja(/[a-z-]+)?|jobs/\d+|nueva|buscar(/[a-z-]+)?|por-revisar|triaje"
    r"|procesos(/[a-z-]+)?|calendario|respuestas|resultados|embudo|skills|alertas|plantillas|perfil(/[a-z-]+)?"
    r"|fuentes(/[a-z-]+)?|empresas|plataformas|agente)/?$"
)
# `index.html` no se guarda en caché: tras actualizar, la UI nueva carga a la primera.
_NO_CACHE = {"Cache-Control": "no-cache"}
# Lo que la API contesta a una navegación del navegador a una dirección donde no hay página.
_NOT_A_PAGE = {404, 405, 422}
# Lo de `/assets` lleva un hash en el nombre (lo pone Vite): un fichero nunca cambia y el navegador
# lo guarda para siempre, sin volver a preguntar. Una UI nueva trae nombres nuevos en `index.html`.
IMMUTABLE = "public, max-age=31536000, immutable"

# En Windows, `mimetypes` toma los tipos del registro, y en algunos equipos `.js` sale como
# `text/plain`: el navegador se niega entonces a ejecutar los módulos y la UI queda en blanco. Los
# de lo que sirve la UI, fijos (`install_ui`).
UI_TYPES = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
}


class _HashedAssets(StaticFiles):
    """`/assets`, cacheado para siempre y, a quien admite gzip, con el `.gz` que deja el build al
    lado de cada fichero de texto: ya comprimido, sin gastar CPU en cada petición."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        if "gzip" in Headers(scope=scope).get("accept-encoding", ""):
            try:
                # El tipo sale del nombre sin `.gz` (`app.js.gz` → JavaScript).
                response = await super().get_response(f"{path}.gz", scope)
            except HTTPException:
                pass  # sin `.gz` (una imagen, una fuente): el fichero tal cual
            else:
                response.headers["Content-Encoding"] = "gzip"
                response.headers.add_vary_header("Accept-Encoding")
                return response
        # El resto pasa por el middleware de gzip, que ya marca el `Vary`.
        return await super().get_response(path, scope)

    def file_response(self, *args: Any, **kwargs: Any) -> Response:
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = IMMUTABLE
        return response


def is_ui_navigation(request: Request) -> bool:
    return (
        request.method == "GET"
        and "text/html" in request.headers.get("accept", "")
        and UI_ROUTES.match(request.url.path) is not None
    )


class _SpaMiddleware:
    """Una navegación a una ruta de la UI recibe `index.html`; lo demás pasa tal cual a la API.

    ASGI puro y no `@app.middleware("http")`: ese pasa todas las respuestas de la API por trozos
    (y el gzip de fuera no veía su tamaño). Este solo mira la petición."""

    def __init__(self, app: ASGIApp, index: Path) -> None:
        self.app = app
        self.index = index

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "GET":
            await self.app(scope, receive, send)
            return
        # Solo se mira la petición entera si puede ser una navegación (un GET a una ruta de la UI).
        if UI_ROUTES.match(scope["path"]) and is_ui_navigation(Request(scope)):
            await FileResponse(self.index, headers=_NO_CACHE)(scope, receive, send)
            return
        if "text/html" not in Headers(scope=scope).get("accept", ""):
            await self.app(scope, receive, send)
            return
        await self._navigate_elsewhere(scope, receive, send)

    async def _navigate_elsewhere(self, scope: Scope, receive: Receive, send: Send) -> None:
        """El navegador abre una dirección que no es de la UI (`/test`, `/jobs/abc`, un PDF que ya
        no existe). Si la API no tiene nada ahí (404, o 405/422: la ruta existe pero no así), en vez
        de su JSON va la UI con un 404 y enseña su página de «no encontrada». Lo demás pasa tal
        cual."""
        not_found = False

        async def watch(message: Message) -> None:
            nonlocal not_found
            if message["type"] == "http.response.start" and message["status"] in _NOT_A_PAGE:
                not_found = True
            if not not_found:
                await send(message)

        await self.app(scope, receive, watch)
        if not_found:
            response = FileResponse(self.index, status_code=404, headers=_NO_CACHE)
            await response(scope, receive, send)


def _file_endpoint(path: Path) -> Callable[[], FileResponse]:
    """Una ruta sin parámetros por fichero: la ruta del fichero no puede venir de la petición."""

    def endpoint() -> FileResponse:
        return FileResponse(path)

    return endpoint


def install_ui(app: FastAPI, ui_dir: Path) -> bool:
    """Sirve la UI de `ui_dir` si está construida. Devuelve si la ha montado."""
    index = ui_dir / "index.html"
    for extension, media_type in UI_TYPES.items():
        mimetypes.add_type(media_type, extension)
    if not index.is_file():
        return False
    if (ui_dir / "assets").is_dir():
        app.mount("/assets", _HashedAssets(directory=ui_dir / "assets"), name="ui-assets")

    # Ficheros sueltos de la raíz (favicon, iconos): solo los que hay, cada uno con su ruta.
    for path in sorted(ui_dir.iterdir()):
        if path.is_file() and path.name != "index.html":
            app.add_api_route(
                f"/{path.name}", _file_endpoint(path), methods=["GET"], include_in_schema=False
            )

    app.add_middleware(_SpaMiddleware, index=index)
    return True
