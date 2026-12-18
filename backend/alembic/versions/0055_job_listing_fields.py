"""Origen y fecha de publicación de las ofertas para la Bandeja

`jobs.portal`: dónde está publicada («LinkedIn», `company` si es la web o el ATS de la empresa, o el
dominio). `jobs.posted_approx`: la fecha de publicación sale de un «hace 3 días».

Rellena las ofertas ya guardadas con lo que ya se tiene (URL, fuente y principio del texto), sin
IA: lo que no se puede saber queda vacío. Usa las funciones puras de `services/listing_fields.py`
(las mismas del alta de ofertas): si cambian, una base que migre desde antes rellenará con las
nuevas, lo que es lo que se quiere.

Revision ID: 0055
Revises: 0054
Create Date: 2026-12-18 18:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.models.base import UTCDateTime
from app.services import listing_fields

revision: str = "0055"
down_revision: str | Sequence[str] | None = "0054"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_BATCH = 500


def upgrade() -> None:
    with op.batch_alter_table("jobs") as batch:
        batch.add_column(
            sa.Column("posted_approx", sa.Boolean(), server_default="0", nullable=False)
        )
        batch.add_column(sa.Column("portal", sa.String(length=64), nullable=True))
        batch.create_index("ix_jobs_portal", ["portal"], unique=False)
    _backfill(op.get_bind())


def _backfill(bind: sa.Connection) -> None:
    jobs = sa.table(
        "jobs",
        sa.column("id", sa.Integer),
        sa.column("source_id", sa.Integer),
        sa.column("url", sa.String),
        sa.column("raw_text", sa.Text),
        sa.column("posted_at", UTCDateTime),
        sa.column("posted_approx", sa.Boolean),
        sa.column("first_seen_at", UTCDateTime),
        sa.column("portal", sa.String),
    )
    sources = sa.table(
        "sources",
        sa.column("id", sa.Integer),
        sa.column("kind", sa.String),
        sa.column("name", sa.String),
    )
    last_id = 0
    while True:
        rows = bind.execute(
            sa.select(
                jobs.c.id,
                jobs.c.url,
                sa.func.substr(jobs.c.raw_text, 1, 3000),
                jobs.c.posted_at,
                jobs.c.first_seen_at,
                sources.c.kind,
                sources.c.name,
            )
            .join(sources, sources.c.id == jobs.c.source_id)
            .where(jobs.c.id > last_id)
            .order_by(jobs.c.id)
            .limit(_BATCH)
        ).all()
        if not rows:
            return
        for job_id, url, head, posted_at, first_seen_at, kind, name in rows:
            values: dict[str, object] = {"portal": listing_fields.portal_of(url, kind, name)}
            if posted_at is None and first_seen_at is not None:
                posted = listing_fields.relative_posted(head, first_seen_at)
                if posted is not None:
                    values.update(posted_at=posted.at, posted_approx=True)
            bind.execute(sa.update(jobs).where(jobs.c.id == job_id).values(**values))
        last_id = rows[-1][0]


def downgrade() -> None:
    with op.batch_alter_table("jobs") as batch:
        batch.drop_index("ix_jobs_portal")
        batch.drop_column("portal")
        batch.drop_column("posted_approx")
