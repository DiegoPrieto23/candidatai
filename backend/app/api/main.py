"""Aplicación FastAPI. Escucha solo en 127.0.0.1 (`cai serve`; en Docker, el compose la publica solo
ahí: ver `services/container.py`) y solo admite CORS de la UI local."""

import json

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.routing import APIRoute
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

from app import VERSION
from app.api.cross_site import CrossSiteGuard
from app.api.deps import UI_ORIGIN
from app.api.errors import ERROR_RESPONSES, install_error_handlers
from app.api.routes import (
    agent,
    alerts,
    applications,
    apply,
    capture,
    companies,
    context,
    cv,
    drafts,
    jobs,
    letters,
    mail_sources,
    matching,
    network,
    process,
    profile,
    prompts,
    received_offers,
    replies,
    search,
    secrets,
    skills,
    sources,
    stats,
    status,
    triage,
    updates,
)
from app.api.ui import install_ui
from app.core.config import get_settings

HOST = "127.0.0.1"
# Ya van comprimidos por dentro: volver a comprimirlos gasta CPU y no ahorra nada.
COMPRESSED_DOCUMENTS = (
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "image/*",
)
__all__ = ["HOST", "UI_ORIGIN", "create_app", "openapi_json"]


def _operation_id(route: APIRoute) -> str:
    return route.name


def create_app() -> FastAPI:
    app = FastAPI(
        title="CandidatAI",
        version=VERSION,
        description="API local de CandidatAI para la UI.",
        generate_unique_id_function=_operation_id,
        responses=ERROR_RESPONSES,
    )
    # Solo la UI. La extensión de captura (fase 09b) no necesita CORS: sus `host_permissions` sobre
    # `http://127.0.0.1/*` (cualquier puerto) la eximen. Añadir su origen le dejaría leer toda la
    # API sin token.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[UI_ORIGIN],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )
    install_error_handlers(app)
    app.include_router(status.router)
    app.include_router(jobs.router)
    app.include_router(triage.router)
    app.include_router(matching.router)
    app.include_router(cv.router)
    app.include_router(sources.router)
    app.include_router(alerts.router)
    app.include_router(mail_sources.router)
    app.include_router(capture.router)
    app.include_router(process.router)
    app.include_router(stats.router)
    app.include_router(applications.router)
    app.include_router(letters.router)
    app.include_router(apply.router)
    app.include_router(prompts.router)
    app.include_router(agent.router)
    app.include_router(search.router)
    app.include_router(context.router)
    app.include_router(profile.router)
    app.include_router(skills.router)
    app.include_router(replies.router)
    app.include_router(drafts.router)
    app.include_router(network.router)
    app.include_router(companies.router)
    app.include_router(received_offers.router)
    app.include_router(secrets.router)
    app.include_router(updates.router)
    # Las respuestas de más de 1 kB van comprimidas si el navegador lo admite: el JavaScript de la
    # UI y los JSON grandes (la bandeja con miles de ofertas). En el momento y no precomprimiendo
    # `dist/`, porque así también se comprime la API. Nada de lo que ya va comprimido: PDF, DOCX,
    # imágenes y fuentes (las de Starlette más las nuestras); tampoco los streams de eventos. Va
    # por dentro del de la UI: el `index.html` que devuelve ese, de medio kB, sale sin comprimir.
    app.add_middleware(
        GZipMiddleware,
        minimum_size=1024,
        compresslevel=6,
        exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, *COMPRESSED_DOCUMENTS),
    )
    # Al final: la UI compilada (si está) no puede tapar ninguna ruta de la API.
    install_ui(app, get_settings().ui_dir)
    # Ninguna otra web abierta en el navegador puede pedir un cambio (CSRF), en ninguna ruta.
    app.add_middleware(CrossSiteGuard)
    # Contra DNS rebinding también en las lecturas: una web que apunte su dominio a 127.0.0.1 llega
    # con su propio `Host` y se rechaza. Se añade el último para ser el middleware más externo y
    # cubrir también la UI. `testserver` es el host del `TestClient` de los tests.
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"]
    )
    return app


def openapi_json(api: FastAPI) -> str:
    """Esquema OpenAPI serializado de forma estable (el que se versiona en el frontend)."""
    return json.dumps(api.openapi(), ensure_ascii=False, indent=2) + "\n"


app = create_app()
