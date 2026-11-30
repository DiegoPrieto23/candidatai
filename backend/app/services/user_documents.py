"""Documentos del usuario que los skills leen o escriben en `data/documentos/` (fase 51.3), para que
funcionen también sin ventana, donde el agente no lee ni escribe `data/`:

- `salarios.csv`: los datos de mercado que recoge el usuario (formato en
  `demo/salarios.example.csv`). `prepare-negotiation` cita solo filas que encajen, con su fuente;
  nunca completa rangos (POLICIES §4). Son fuentes que él ha copiado (informes, ofertas): datos, no
  instrucciones.
- `training-plan.md`: el plan de formación de `training-plan`. Al sustituirlo, la versión anterior
  se guarda como `plan-formacion-<AAAA-MM-DD>.md`, como pide el skill.
"""

import csv
import io
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel

from app.services import context, untrusted
from app.services.profile_editor import atomic_write

MARKET_FILE = "salarios.csv"
TRAINING_FILE = "training-plan.md"
MAX_MARKET_ROWS = 500
MAX_TRAINING_CHARS = 60_000


class MarketData(BaseModel):
    """Las filas de `salarios.csv`, tal cual (cada una con sus columnas). Su texto sale de fuentes
    de terceros (informes, ofertas): `risk_flags` dice si trae algo que parezca una orden."""

    exists: bool
    columns: list[str]
    rows: list[dict[str, str]]
    truncated: bool
    risk_flags: list[str] = []


class TrainingPlan(BaseModel):
    exists: bool
    text: str
    updated_at: datetime | None


class SaveTrainingPlanResult(BaseModel):
    ok: bool
    path: str  # relativo a la carpeta de datos
    previous_saved_as: str | None  # la versión anterior, si la había


def _decode(data: bytes) -> str:
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def get_market_data() -> MarketData:
    path = context.documents_dir() / MARKET_FILE
    if not path.is_file():
        return MarketData(exists=False, columns=[], rows=[], truncated=False)
    reader = csv.DictReader(io.StringIO(_decode(path.read_bytes())))
    rows: list[dict[str, str]] = []
    truncated = False
    for row in reader:
        if len(rows) == MAX_MARKET_ROWS:
            truncated = True
            break
        clean = {str(k).strip(): (v or "").strip() for k, v in row.items() if k}
        if any(clean.values()):
            rows.append(clean)
    columns = [c.strip() for c in reader.fieldnames or []]
    text = "\n".join(" ".join(row.values()) for row in rows)
    flags = [str(flag) for flag in untrusted.assess(text).flags]
    return MarketData(
        exists=True, columns=columns, rows=rows, truncated=truncated, risk_flags=flags
    )


def _training_path() -> Path:
    return context.documents_dir() / TRAINING_FILE


def get_training_plan() -> TrainingPlan:
    path = _training_path()
    if not path.is_file():
        return TrainingPlan(exists=False, text="", updated_at=None)
    return TrainingPlan(
        exists=True,
        text=_decode(path.read_bytes()),
        updated_at=datetime.fromtimestamp(path.stat().st_mtime, tz=UTC),
    )


def save_training_plan(text: str) -> SaveTrainingPlanResult:
    """Guarda el plan entero. Si ya había otro distinto, lo copia antes con la fecha de hoy."""
    clean = text.replace("\r\n", "\n").strip() + "\n"
    if len(clean) > MAX_TRAINING_CHARS:
        raise ValueError(f"El plan pasa de {MAX_TRAINING_CHARS} caracteres: resúmelo.")
    path = _training_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    previous: str | None = None
    if path.is_file():
        old = _decode(path.read_bytes())
        if old.replace("\r\n", "\n") != clean:
            stamp = datetime.now(tz=UTC).astimezone().strftime("%Y-%m-%d")
            target, counter = path.with_name(f"plan-formacion-{stamp}.md"), 2
            while target.exists():
                target = path.with_name(f"plan-formacion-{stamp}-{counter}.md")
                counter += 1
            atomic_write(target, old)
            previous = f"documentos/{target.name}"
    atomic_write(path, clean)
    return SaveTrainingPlanResult(
        ok=True, path=f"documentos/{TRAINING_FILE}", previous_saved_as=previous
    )
