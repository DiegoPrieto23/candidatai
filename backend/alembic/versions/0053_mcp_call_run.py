"""La ejecución en segundo plano de cada llamada a la interfaz para agentes

`mcp_calls.run_id`: la ejecución (`agent_runs`) desde la que llegó la llamada, si llegó de una (el
servidor MCP y la CLI heredan su id). Con él, la app sabe qué ofertas tocó cada ejecución aunque
haya otras en marcha a la vez; por ejemplo, para el resumen de una valoración. Las llamadas que ya
había se quedan sin ejecución.

Revision ID: 0053
Revises: 0052
Create Date: 2026-12-04 12:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0053"
down_revision: str | Sequence[str] | None = "0052"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("mcp_calls") as batch:
        batch.add_column(sa.Column("run_id", sa.Integer(), nullable=True))
        batch.create_index("ix_mcp_calls_run_id", ["run_id"])


def downgrade() -> None:
    with op.batch_alter_table("mcp_calls") as batch:
        batch.drop_index("ix_mcp_calls_run_id")
        batch.drop_column("run_id")
