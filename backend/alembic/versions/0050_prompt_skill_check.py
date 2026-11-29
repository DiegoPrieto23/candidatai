"""Tanda de skills antes de redactar el CV

`user_prompts.items` y `user_prompts.answers` (JSON): las skills y dudas que se preguntan en un aviso
`skill_check` y lo contestado a cada una.

Revision ID: 0050
Revises: 0049
Create Date: 2026-11-29 18:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0050"
down_revision: str | Sequence[str] | None = "0049"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("user_prompts") as batch_op:
        batch_op.add_column(sa.Column("items", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("answers", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("user_prompts") as batch_op:
        batch_op.drop_column("answers")
        batch_op.drop_column("items")
