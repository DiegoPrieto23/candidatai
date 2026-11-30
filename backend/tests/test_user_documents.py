"""Lo que los skills leían o escribían en `data/documentos/`, por la app (fase 51.3)."""

from pathlib import Path

import pytest

from app.core.config import REPO_ROOT
from app.services import context, user_documents


def test_market_data_rows_as_they_are(isolated_env: Path) -> None:
    assert user_documents.get_market_data().exists is False
    target = context.documents_dir() / "salarios.csv"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes((REPO_ROOT / "demo" / "salarios.example.csv").read_bytes())
    data = user_documents.get_market_data()
    assert data.exists and not data.truncated
    assert data.columns[:3] == ["puesto", "empresa", "ubicacion"]
    assert data.rows[0]["puesto"] == "Data Engineer" and data.rows[0]["min"] == "38000"


def test_saving_the_training_plan_keeps_the_previous_one(isolated_env: Path) -> None:
    assert user_documents.get_training_plan().exists is False
    first = user_documents.save_training_plan("# Plan\r\n\r\n- dbt")
    assert first.previous_saved_as is None
    assert user_documents.get_training_plan().text == "# Plan\n\n- dbt\n"
    # Lo mismo otra vez: no hace copia.
    assert user_documents.save_training_plan("# Plan\n\n- dbt\n").previous_saved_as is None
    second = user_documents.save_training_plan("# Plan\n\n- Kafka")
    assert second.previous_saved_as is not None
    saved = context.documents_dir() / Path(second.previous_saved_as).name
    assert saved.name.startswith("plan-formacion-") and "dbt" in saved.read_text(encoding="utf-8")
    third = user_documents.save_training_plan("# Plan\n\n- Spark")
    assert third.previous_saved_as != second.previous_saved_as  # el mismo día, otro nombre
    with pytest.raises(ValueError, match="pasa de"):
        user_documents.save_training_plan("x" * (user_documents.MAX_TRAINING_CHARS + 1))
