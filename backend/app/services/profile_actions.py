"""Acciones del perfil (fase 52.5): a qué acción pertenece cada versión nueva.

Una acción es lo que una persona reconoce como «un cambio» en el historial: una importación desde
un CV (todas las secciones que el agente propone en esa ejecución), una ejecución del agente, unos
guardados seguidos en «Mi perfil», una restauración, deshacer o la demo. Sus versiones se quedan
separadas (los CVs y los matches citan cada una); la acción solo las agrupa.

Una versión se suma a la acción de la versión anterior solo si es la última del historial y es del
mismo tipo:

- con una ejecución del agente en el portal, la misma ejecución;
- con el agente sin ejecución (desde su ventana), a menos de `AGENT_WINDOW` de la anterior;
- guardando en la app, a menos de `MANUAL_WINDOW`;
- restaurar, deshacer y la demo, nunca: cada una es la suya.

Que sea la última importa: «Deshacer» guarda una copia del fichero antes del primer guardado de
cada acción (`Pending.needs_backup`, y `backed_up` cuando la versión se crea), así que deshacer
vuelve a como estaba antes de la acción entera. Una acción que empieza sin escribir el fichero
(crear el perfil, importarlo) guarda la copia en su primer guardado: deshacer vuelve a ese punto.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AgentRun, ProfileAction, ProfileVersion
from app.models.base import utcnow
from app.services import profile as profiles

# `skill_check` (fase 54.3): lo contestado en la tanda de antes del CV, que guarda la app.
ActionKind = Literal[
    "cv_import", "agent", "skill_check", "manual", "restore", "undo", "demo", "unknown"
]

MANUAL_WINDOW = timedelta(minutes=5)
AGENT_WINDOW = timedelta(minutes=10)
# Las ejecuciones que traen un CV al perfil: «Crear el perfil desde un CV» e «Importar información
# desde un CV» en «Mi perfil».
CV_IMPORT_RUNS = frozenset({"create-profile", "import-profile-from-cv"})

_BY_ORIGIN: dict[str, ActionKind] = {
    "ui": "manual",
    "agent": "agent",
    "undo": "undo",
    "restore": "restore",
    "demo": "demo",
}


def _window(kind: str) -> timedelta | None:
    """El margen entre una versión y la siguiente de la misma acción; `None`: no se agrupa."""
    agent = {"agent", "cv_import", "skill_check"}
    return MANUAL_WINDOW if kind == "manual" else AGENT_WINDOW if kind in agent else None


@dataclass(frozen=True)
class Pending:
    """La acción a la que irá la próxima versión: `existing` si se suma a una, `None` si empieza
    una nueva (`kind` y `run_id`)."""

    kind: ActionKind
    run_id: int | None
    existing: ProfileAction | None

    @property
    def joins(self) -> bool:
        return self.existing is not None

    @property
    def needs_backup(self) -> bool:
        """Si hay que guardar copia antes de escribir: al empezar una acción, o en una que empezó
        sin escribir el fichero (crear el perfil, importarlo, `cai profile import`, la demo)."""
        return self.existing is None or not self.existing.backed_up


def kind_of(session: Session, origin: str | None, run_id: int | None) -> ActionKind:
    if run_id is not None and origin == "agent":
        run = session.get(AgentRun, run_id)
        return "cv_import" if run is not None and run.action in CV_IMPORT_RUNS else "agent"
    return _BY_ORIGIN.get(origin or "", "unknown")


def _last_version(session: Session) -> ProfileVersion | None:
    return session.scalars(
        select(ProfileVersion).order_by(ProfileVersion.id.desc()).limit(1)
    ).first()


def _joinable(action: ProfileAction, kind: ActionKind, run_id: int | None, now: datetime) -> bool:
    window = _window(kind)
    if action.kind != kind or window is None:
        return False
    if run_id is not None or action.run_id is not None:
        return action.run_id == run_id  # la misma ejecución, aunque tarde en contestar
    return now - action.updated_at <= window


def begin(
    session: Session,
    origin: str | None,
    run_id: int | None = None,
    now: datetime | None = None,
    kind: ActionKind | None = None,
) -> Pending:
    """Decide, antes de escribir nada, si la próxima versión se suma a la última acción. `kind`:
    el tipo, si no es el que sale de `origin` (p. ej. `skill_check`)."""
    kind = kind or kind_of(session, origin, run_id)
    run = run_id if kind in ("agent", "cv_import", "skill_check") else None
    last = _last_version(session)
    erased = profiles.erased_after(session)
    if last is None or last.action_id is None or (erased is not None and last.id <= erased):
        return Pending(kind, run, None)
    action = session.get(ProfileAction, last.action_id)
    if action is None or not _joinable(action, kind, run, now or utcnow()):
        return Pending(kind, run, None)
    return Pending(kind, run, action)


def mark_backed_up(session: Session, version_id: int) -> None:
    """La acción de esa versión ya tiene su copia para «Deshacer»."""
    version = session.get(ProfileVersion, version_id)
    action = (
        session.get(ProfileAction, version.action_id) if version and version.action_id else None
    )
    if action is not None:
        action.backed_up = True
        session.flush()


def attach(session: Session, version: ProfileVersion, pending: Pending) -> ProfileAction:
    """Apunta la versión (ya en la sesión) a su acción, creándola si empieza una."""
    at = version.created_at or utcnow()
    action = pending.existing
    if action is None:
        action = ProfileAction(
            kind=pending.kind, run_id=pending.run_id, created_at=at, updated_at=at
        )
        session.add(action)
        session.flush()
    else:
        action.updated_at = at
    version.action_id = action.id
    session.flush()
    return action
