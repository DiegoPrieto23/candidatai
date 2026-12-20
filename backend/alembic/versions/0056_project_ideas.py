"""Ideas de proyectos para las skills que faltan

`project_ideas`: lo que propone el agente para demostrar las skills marcadas «No la tengo» (qué
hacer, qué skills, horas, entregable y cómo ponerlo en el perfil) y en qué punto está cada una.

Revision ID: 0056
Revises: 0055
Create Date: 2026-12-19 18:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0056"
down_revision: str | Sequence[str] | None = "0055"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "project_ideas",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("what", sa.Text(), nullable=False),
        sa.Column("skills", sa.JSON(), nullable=False),
        sa.Column("hours", sa.Integer(), nullable=False),
        sa.Column("deliverable", sa.String(length=200), nullable=False),
        sa.Column("profile_hint", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=12), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_project_ideas")),
    )
    with op.batch_alter_table("project_ideas") as batch_op:
        batch_op.create_index(batch_op.f("ix_project_ideas_status"), ["status"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("project_ideas") as batch_op:
        batch_op.drop_index(batch_op.f("ix_project_ideas_status"))
    op.drop_table("project_ideas")
