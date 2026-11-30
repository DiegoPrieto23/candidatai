"""Encargos atendidos sin ventana

`agent_runs.request_id`: el encargo («Dejar para la próxima sesión») que atiende la ejecución. Al
terminar bien, la app lo cierra con el resultado.

Revision ID: 0051
Revises: 0050
Create Date: 2026-11-30 20:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0051"
down_revision: str | Sequence[str] | None = "0050"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("agent_runs") as batch_op:
        batch_op.add_column(sa.Column("request_id", sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            batch_op.f("fk_agent_runs_request_id_agent_requests"),
            "agent_requests",
            ["request_id"],
            ["id"],
        )


def downgrade() -> None:
    with op.batch_alter_table("agent_runs") as batch_op:
        batch_op.drop_constraint(
            batch_op.f("fk_agent_runs_request_id_agent_requests"), type_="foreignkey"
        )
        batch_op.drop_column("request_id")
