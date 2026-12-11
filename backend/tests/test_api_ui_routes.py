"""Las acciones que solo puede pedir la UI (`require_ui`) exigen un cuerpo JSON: cada una tiene que
declararlo, o la UI no tiene cómo mandarlo y la acción falla siempre («La petición tiene que ser
JSON y venir de la UI»). Pasó al borrar una conversación del Asistente y un «permitir siempre»."""

import importlib
import pkgutil

from fastapi import APIRouter
from fastapi.routing import APIRoute

import app.api.routes as routes_pkg
from app.api.deps import require_ui


def _routes() -> list[APIRoute]:
    found: list[APIRoute] = []
    for info in pkgutil.iter_modules(routes_pkg.__path__):
        module = importlib.import_module(f"{routes_pkg.__name__}.{info.name}")
        for value in vars(module).values():
            if isinstance(value, APIRouter):
                found += [r for r in value.routes if isinstance(r, APIRoute)]
    return found


def test_every_ui_only_route_declares_a_json_body() -> None:
    routes = _routes()
    ui_only = [r for r in routes if any(d.call is require_ui for d in r.dependant.dependencies)]
    assert len(ui_only) > 10  # se encuentran de verdad
    missing = sorted(f"{sorted(r.methods)[0]} {r.path}" for r in ui_only if r.body_field is None)
    assert missing == []
