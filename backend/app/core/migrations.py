"""Migraciones de Alembic invocables desde código (`cai db upgrade`, tests).

Alembic se importa dentro de cada función: cargarlo cuesta ~0,3 s y este módulo lo importan el
servidor MCP y la CLI al arrancar, aunque la comprobación solo se hace al llamar a una herramienta.
"""

import sqlite3
from contextlib import closing
from datetime import datetime
from functools import cache
from pathlib import Path
from typing import TYPE_CHECKING

from sqlalchemy import create_engine, make_url

from app.core.config import get_settings

if TYPE_CHECKING:
    from alembic.config import Config

# backend/app/core/migrations.py -> parents[2] es backend/
ALEMBIC_INI = Path(__file__).resolve().parents[2] / "alembic.ini"


def alembic_config(url: str | None = None) -> "Config":
    from alembic.config import Config

    config = Config(ALEMBIC_INI)
    # `configparser` interpreta `%`: hay que escaparlo (p. ej. rutas con `%20`).
    db_url = url or get_settings().db_url or ""
    config.set_main_option("sqlalchemy.url", db_url.replace("%", "%%"))
    # Desde la app no queremos que Alembic reconfigure el logging global.
    config.attributes["configure_logger"] = False
    return config


class DatabaseNotReadyError(RuntimeError):
    pass


class DatabaseTooNewError(DatabaseNotReadyError):
    """La base de datos es de una versión de la app más nueva que esta: no se toca."""

    def __init__(self, revision: str) -> None:
        self.revision = revision
        super().__init__(
            f"Los datos son de una versión de CandidatAI más nueva que esta (base de datos en la "
            f"versión {revision}, que esta app no conoce; la última que conoce es la "
            f"{head_revision()}). No se ha cambiado nada: hay que instalar la versión más reciente "
            "de CandidatAI."
        )


def known_revisions() -> frozenset[str]:
    """Todas las versiones de la base de datos que trae esta app."""
    from alembic.script import ScriptDirectory

    script = ScriptDirectory.from_config(alembic_config())
    return frozenset(rev.revision for rev in script.walk_revisions())


def check_not_newer(url: str | None = None) -> str | None:
    """La versión de la base de datos; `DatabaseTooNewError` si esta app no la conoce (la dejó así
    una versión más nueva). Una app anterior no sabe deshacer lo que hizo otra posterior, y seguir
    con esos datos los estropearía: mejor no arrancar."""
    current = current_revision(url)
    if current is not None and current != head_revision() and current not in known_revisions():
        raise DatabaseTooNewError(current)
    return current


BACKUPS_KEPT = 5
BACKUP_PREFIX = "antes-de-migrar-"


def backup_before_migrating(url: str | None = None, now: datetime | None = None) -> Path | None:
    """Copia coherente de la base de datos SQLite antes de aplicarle migraciones, en `backups/`
    junto a ella. Guarda las `BACKUPS_KEPT` más recientes. Sin fichero (o sin SQLite), nada."""
    db_url = make_url(url or get_settings().db_url or "")
    database = db_url.database
    if db_url.get_backend_name() != "sqlite" or not database or database == ":memory:":
        return None
    source = Path(database)
    if not source.is_file():
        return None
    folder = source.parent / "backups"
    folder.mkdir(parents=True, exist_ok=True)
    stamp = (now or datetime.now()).strftime("%Y%m%d-%H%M%S-%f")
    target = folder / f"{BACKUP_PREFIX}{stamp}.db"
    with closing(sqlite3.connect(source)) as src, closing(sqlite3.connect(target)) as dst:
        src.backup(dst)
    for old in sorted(folder.glob(f"{BACKUP_PREFIX}*.db"))[:-BACKUPS_KEPT]:
        old.unlink(missing_ok=True)
    return target


def upgrade(url: str | None = None, revision: str = "head") -> None:
    # Ya al día (lo normal al arrancar): sin cargar el entorno de Alembic, que cuesta en cada
    # `cai start` y es lo que tarda en un equipo lento.
    current = current_revision(url)
    if revision == "head" and current == head_revision():
        return
    check_not_newer(url)
    from alembic import command

    if current is not None:  # con datos: si una migración falla a medias, queda la copia
        backup_before_migrating(url)
    command.upgrade(alembic_config(url), revision)


def downgrade(url: str | None = None, revision: str = "base") -> None:
    from alembic import command

    command.downgrade(alembic_config(url), revision)


def current_revision(url: str | None = None) -> str | None:
    from alembic.runtime.migration import MigrationContext

    db_url = make_url(url or get_settings().db_url or "")
    # Conectar a un SQLite inexistente crearía un fichero vacío solo por comprobar la versión.
    database = db_url.database
    is_sqlite_file = db_url.get_backend_name() == "sqlite" and database not in ("", ":memory:")
    if is_sqlite_file and database and not Path(database).exists():
        return None
    engine = create_engine(db_url)
    try:
        with engine.connect() as conn:
            return MigrationContext.configure(conn).get_current_revision()
    finally:
        engine.dispose()


@cache  # las migraciones no cambian con el proceso en marcha; leerlas cuesta en cada llamada
def head_revision() -> str | None:
    from alembic.script import ScriptDirectory

    return ScriptDirectory.from_config(alembic_config()).get_current_head()


def ensure_current(url: str | None = None) -> None:
    """Falla con un mensaje claro si la BD no existe o le faltan migraciones."""
    current, head = check_not_newer(url), head_revision()
    if current != head:
        raise DatabaseNotReadyError(
            f"La base de datos no está al día (versión {current or 'vacía'}, última {head}). "
            "Hay que ejecutar `cai db upgrade`."
        )
