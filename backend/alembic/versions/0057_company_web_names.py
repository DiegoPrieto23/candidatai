"""Empresas que firman con su web: «Idealista.com» es «Idealista»

El nombre normalizado pasa a quitar el dominio final, para que la misma vacante publicada con y sin
él se reconozca como repetida. Aquí se ajustan las empresas y los contactos de LinkedIn ya
guardados; si la empresa sin dominio ya existía, sus ofertas y su dosier pasan a ella.

Si las dos tienen dosier, no se toca ninguna: unirlas borraría uno. Las huellas guardadas no se
recalculan: dentro de la misma empresa, el parecido del título ya encuentra la repetida.

Revision ID: 0057
Revises: 0056
Create Date: 2026-12-21 23:45:00

"""

import re
import unicodedata
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0057"
down_revision: str | Sequence[str] | None = "0056"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Copia de la regla de `services/normalize.py` en esta versión: una migración no depende del código.
_WEB_NAME = re.compile(r"^(?:www\.)?([\w-]+)\.(?:com|es|net|org|eu|com\.es|co\.uk)$", re.IGNORECASE)


def _fold(value: str) -> str:
    value = unicodedata.normalize("NFKD", unicodedata.normalize("NFKC", value))
    value = "".join(ch for ch in value if not unicodedata.combining(ch)).lower()
    return " ".join("".join(ch if ch.isalnum() else " " for ch in value).split())


def _without_domain(name: str, key: str) -> str:
    """La clave guardada (`key`) con cada «idealistacom» de `name` como «idealista»."""
    for raw in name.split():
        word = raw.strip(",;()")
        match = _WEB_NAME.match(word)
        if match and (label := _fold(match.group(1))):
            old = _fold(word.replace(".", ""))
            key = f" {key} ".replace(f" {old} ", f" {label} ", 1).strip()
    return key


def upgrade() -> None:
    bind = op.get_bind()
    contacts = bind.execute(
        sa.text("SELECT id, company, company_key FROM network_contacts WHERE company LIKE '%.%'")
    ).all()
    for contact_id, company, key in contacts:
        if key and (new := _without_domain(company, key)) != key:
            bind.execute(
                sa.text("UPDATE network_contacts SET company_key = :key WHERE id = :id"),
                {"key": new, "id": contact_id},
            )

    companies = bind.execute(
        sa.text("SELECT id, name, normalized_name FROM companies WHERE name LIKE '%.%' ORDER BY id")
    ).all()
    for company_id, name, key in companies:
        new = _without_domain(name, key)
        if new == key:
            continue
        target = bind.execute(
            sa.text("SELECT id FROM companies WHERE normalized_name = :key"), {"key": new}
        ).scalar()
        if target is None:
            bind.execute(
                sa.text("UPDATE companies SET normalized_name = :key WHERE id = :id"),
                {"key": new, "id": company_id},
            )
            continue
        ids = {"old": company_id, "new": target}
        researched = bind.execute(
            sa.text("SELECT COUNT(*) FROM company_research WHERE company_id IN (:old, :new)"), ids
        ).scalar()
        if researched == 2:
            continue
        bind.execute(sa.text("UPDATE jobs SET company_id = :new WHERE company_id = :old"), ids)
        bind.execute(
            sa.text("UPDATE company_research SET company_id = :new WHERE company_id = :old"), ids
        )
        # Lo que la otra supiera de su portal de empleo o si se seguía, sin pisar lo que ya hay.
        bind.execute(
            sa.text(
                "UPDATE companies SET "
                "ats_slug = CASE WHEN ats_kind IS NULL THEN "
                "(SELECT o.ats_slug FROM companies o WHERE o.id = :old) ELSE ats_slug END, "
                "ats_kind = COALESCE(ats_kind, "
                "(SELECT o.ats_kind FROM companies o WHERE o.id = :old)), "
                "watchlist = MAX(watchlist, "
                "(SELECT o.watchlist FROM companies o WHERE o.id = :old)) "
                "WHERE id = :new"
            ),
            ids,
        )
        bind.execute(sa.text("DELETE FROM companies WHERE id = :old"), ids)


def downgrade() -> None:
    """Nada que deshacer: el esquema no cambia y las empresas unidas no se pueden separar."""
