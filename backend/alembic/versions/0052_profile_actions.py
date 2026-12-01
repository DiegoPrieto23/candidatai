"""Historial del perfil agrupado por acción

`profile_actions`: lo que hizo una acción (importar desde un CV, una ejecución del agente, unos
guardados seguidos en la app, una restauración…), y `profile_versions.action_id`, a cuál pertenece
cada versión. Las versiones no se fusionan: los CVs y los matches citan cada una. `backed_up`: si la
acción ya tiene su copia para «Deshacer» (las agrupadas aquí, no: sus copias eran por guardado).

Las versiones que ya había se agrupan por su origen y su cercanía en el tiempo, con los mismos
umbrales que usa la app: las de la app, seguidas y a menos de 5 minutos; las del agente, a menos de
10. Restaurar, deshacer y la demo, cada una la suya.

Revision ID: 0052
Revises: 0051
Create Date: 2026-12-01 12:00:00

"""

from collections.abc import Sequence
from datetime import datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "0052"
down_revision: str | Sequence[str] | None = "0051"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# El origen de una versión y el tipo de acción que le corresponde.
_KINDS = {"ui": "manual", "agent": "agent", "undo": "undo", "restore": "restore", "demo": "demo"}
# Lo que se agrupa, y con cuánto margen entre una versión y la siguiente.
_WINDOWS = {
    "manual": timedelta(minutes=5),
    "agent": timedelta(minutes=10),
    "unknown": timedelta(minutes=5),
}


def _as_datetime(value: object) -> datetime:
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value))


def _stored(value: datetime) -> str:
    """Como guarda SQLAlchemy las fechas en SQLite (sin el adaptador obsoleto de `sqlite3`)."""
    return value.strftime("%Y-%m-%d %H:%M:%S.%f")


def upgrade() -> None:
    op.create_table(
        "profile_actions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("run_id", sa.Integer(), nullable=True),
        sa.Column("backed_up", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["run_id"], ["agent_runs.id"], name=op.f("fk_profile_actions_run_id_agent_runs")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_profile_actions")),
    )
    with op.batch_alter_table("profile_versions") as batch_op:
        batch_op.add_column(sa.Column("action_id", sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f("ix_profile_versions_action_id"), ["action_id"])
        batch_op.create_foreign_key(
            batch_op.f("fk_profile_versions_action_id_profile_actions"),
            "profile_actions",
            ["action_id"],
            ["id"],
        )

    conn = op.get_bind()
    rows = conn.execute(
        sa.text("SELECT id, origin, created_at FROM profile_versions ORDER BY id")
    ).fetchall()
    action_id: int | None = None
    last_kind: str | None = None
    last_at: datetime | None = None
    for version_id, origin, created_at in rows:
        kind = _KINDS.get(origin, "unknown") if origin else "unknown"
        at = _as_datetime(created_at)
        window = _WINDOWS.get(kind)
        joins = (
            action_id is not None
            and kind == last_kind
            and window is not None
            and last_at is not None
            and at - last_at <= window
        )
        if joins:
            conn.execute(
                sa.text("UPDATE profile_actions SET updated_at = :at WHERE id = :id"),
                {"at": _stored(at), "id": action_id},
            )
        else:
            result = conn.execute(
                sa.text(
                    "INSERT INTO profile_actions (kind, run_id, created_at, updated_at) "
                    "VALUES (:kind, NULL, :at, :at)"
                ),
                {"kind": kind, "at": _stored(at)},
            )
            action_id = result.lastrowid
        conn.execute(
            sa.text("UPDATE profile_versions SET action_id = :action WHERE id = :id"),
            {"action": action_id, "id": version_id},
        )
        last_kind, last_at = kind, at


def downgrade() -> None:
    with op.batch_alter_table("profile_versions") as batch_op:
        batch_op.drop_constraint(
            batch_op.f("fk_profile_versions_action_id_profile_actions"), type_="foreignkey"
        )
        batch_op.drop_index(batch_op.f("ix_profile_versions_action_id"))
        batch_op.drop_column("action_id")
    op.drop_table("profile_actions")
