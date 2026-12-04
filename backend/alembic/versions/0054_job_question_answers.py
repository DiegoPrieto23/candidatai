"""Las respuestas a las «Preguntas pendientes» de la valoración de una oferta

`job_question_answers`: lo que el usuario contesta a una pregunta de la valoración desde la ficha
de la oferta. La atiende el Asistente (`assistant_request_id`); una pregunta contestada no se vuelve
a enseñar ni a hacer.

Revision ID: 0054
Revises: 0053
Create Date: 2026-12-04 18:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0054"
down_revision: str | Sequence[str] | None = "0053"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "job_question_answers",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("job_id", sa.Integer(), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("assistant_request_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["job_id"], ["jobs.id"], name=op.f("fk_job_question_answers_job_id_jobs")
        ),
        sa.ForeignKeyConstraint(
            ["assistant_request_id"],
            ["assistant_requests.id"],
            name=op.f("fk_job_question_answers_assistant_request_id_assistant_requests"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_job_question_answers")),
    )
    with op.batch_alter_table("job_question_answers") as batch_op:
        batch_op.create_index(
            batch_op.f("ix_job_question_answers_job_id"), ["job_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_job_question_answers_assistant_request_id"),
            ["assistant_request_id"],
            unique=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("job_question_answers") as batch_op:
        batch_op.drop_index(batch_op.f("ix_job_question_answers_assistant_request_id"))
        batch_op.drop_index(batch_op.f("ix_job_question_answers_job_id"))
    op.drop_table("job_question_answers")
