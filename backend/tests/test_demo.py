"""Modo demo (fase 12.1): `cai demo seed` y la marca de demo."""

import json
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import yaml
from sqlalchemy import select
from sqlalchemy.orm import Session
from typer.testing import CliRunner

from app import cli
from app.core import migrations
from app.core.config import DEMO_MARKER, REPO_ROOT, get_settings
from app.core.db import session_scope
from app.models import (
    AgentRequest,
    CompanyResearch,
    Document,
    Event,
    Job,
    Match,
    MessageDraft,
    Milestone,
    ProjectIdea,
    ReceivedOffer,
    Reply,
    SkillGapMark,
    Source,
    Task,
)
from app.services import analytics, demo, events, mail_sources, network, status
from app.services.documents import pdf
from app.services.documents import service as cv_service
from app.services.pipeline import Stage
from tests.cv_support import fake_converter

runner = CliRunner()
NOW = datetime(2026, 10, 5, 9, 30, tzinfo=UTC)


@pytest.fixture
def fake_pdf(monkeypatch: pytest.MonkeyPatch) -> None:
    """PDF sin LibreOffice: los CVs de la demo se renderizan con el conversor falso."""
    monkeypatch.setattr(pdf, "converter_name", lambda: "Conversor de prueba")
    monkeypatch.setattr(pdf, "get_converter", lambda: fake_converter())


def _snapshot(target: Path) -> list[tuple[object, ...]]:
    """Lo que debe repetirse entre ejecuciones: oferta, fuente, etapa, score y eventos (con el
    motivo de descarte y el canal, que usa la analítica)."""
    with demo.use_data_dir(target), session_scope() as session:
        rows: list[tuple[object, ...]] = []
        for job in session.scalars(select(Job).order_by(Job.id)):
            source = session.get(Source, job.source_id)
            history = [
                (e.type, e.payload.get("reason"), e.payload.get("channel"))
                for e in session.scalars(
                    select(Event).where(Event.job_id == job.id).order_by(Event.id)
                )
            ]
            score = session.scalars(
                select(Match.score).where(Match.job_id == job.id).order_by(Match.id.desc())
            ).first()
            stage = events.current_stage(session, job.id)
            rows.append(
                (job.title, job.location_raw, source and source.kind, str(stage), score, history)
            )
        return rows


@pytest.mark.usefixtures("fake_pdf")
def test_seed_fills_a_demo_folder(tmp_path: Path, isolated_env: Path) -> None:
    target = tmp_path / "data-demo"
    summary = demo.seed(target, now=NOW)

    assert summary.jobs == 65  # 60 de la historia y 5 de las alertas por correo
    assert summary.cvs == 2
    assert summary.warnings == []
    assert (target / DEMO_MARKER).is_file()
    assert (target / "profile.yaml").is_file()
    assert summary.by_stage[Stage.CV_READY] == 2
    assert summary.by_stage[Stage.PENDING_EXTRACTION] == 3
    assert summary.by_stage[Stage.CLOSED] > 0
    # Nada fuera de la carpeta: la configuración vuelve a la de antes.
    assert get_settings().data_dir == isolated_env.resolve()
    assert not (isolated_env / "candidatai.db").exists()

    with demo.use_data_dir(target), session_scope() as session:
        assert get_settings().demo_mode
        assert status.get_status(session).demo_mode
        # «Alertas» con dos buzones de carpeta y sus ofertas como resumen (fase 28.3b).
        boxes = mail_sources.list_mail_sources(session).sources
        assert [(box.label, box.kind) for box in boxes] == [
            ("Alertas de LinkedIn", "folder"),
            ("Alertas de InfoJobs", "folder"),
        ]
        summaries = session.scalars(select(Job).where(Job.detail_level == "summary")).all()
        assert len(summaries) == 5
        # Historial dentro de las 8 semanas; solo los CVs (hechos al sembrar) llevan la hora real.
        oldest = NOW - timedelta(weeks=demo.WEEKS)
        story = session.scalars(select(Event.occurred_at).where(Event.type.not_like("cv_%"))).all()
        assert oldest <= min(story)
        assert max(story) <= NOW

        stats = analytics.get_funnel_stats(session)
        counts = {step.step: step.count for step in stats.steps}
        for step in ("found", "triaged", "approved", "applied", "replied", "interview", "offer"):
            assert counts[step] > 0, step
        assert len([w for w in stats.by_week if w.found]) >= demo.WEEKS
        assert {r.reason for r in stats.discard_reasons} >= {"skills", "other"}
        assert stats.hard_filter_failures

        # Red de LinkedIn ficticia (fase 18): importada y cruzada con alguna oferta de la demo.
        all_jobs = session.scalars(select(Job.id)).all()
        assert sum(network.known_counts(session, list(all_jobs)).values()) > 0

        # Las fuentes de ATS quedan en pausa (el worker no descarga tableros inventados) y la cola
        # de score, vacía (ya está calculado).
        ats = session.scalars(select(Source).where(Source.kind.in_(["greenhouse", "lever"])))
        assert [s.active for s in ats] == [False, False]
        assert not session.scalars(select(Task).where(Task.status == "queued")).all()

        ready = session.scalars(select(Job).where(Job.title.in_(["Data Engineer"]))).all()
        with_cv = [j for j in ready if cv_service.latest_document(session, j.id) is not None]
        assert len(with_cv) == 1
        assert events.current_stage(session, with_cv[0].id) == Stage.CV_READY

        # La oferta con la instrucción oculta llega marcada.
        assert [j.title for j in session.scalars(select(Job)) if j.risk_flags] == [
            "Analytics Engineer"
        ]

        # Fase 26.5: lo que el agente y la candidata dejarían en las fichas.
        _assert_extras(session, target)

    # Misma semilla, mismo contenido.
    first = _snapshot(target)
    demo.seed(target, force=True, now=NOW)
    assert _snapshot(target) == first


def test_status_is_not_demo_by_default(session) -> None:  # noqa: ANN001
    assert not get_settings().demo_mode
    assert status.get_status(session).demo_mode is False


def test_seed_refuses_a_folder_that_is_not_a_demo(tmp_path: Path) -> None:
    target = tmp_path / "mis-datos"
    target.mkdir()
    (target / "candidatai.db").write_text("no tocar", encoding="utf-8")
    with pytest.raises(demo.DemoSeedError, match="no es una demo"):
        demo.seed(target)
    assert (target / "candidatai.db").read_text(encoding="utf-8") == "no tocar"


@pytest.mark.parametrize("where", ["data", "data/demo", ".", ".."])
def test_seed_refuses_the_real_data_folder_and_its_parents(where: str) -> None:
    with pytest.raises(demo.DemoSeedError, match="data/"):
        demo.prepare_dir(demo.REPO_ROOT / where, force=True)


def test_an_installed_app_seeds_next_to_data_and_never_in_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Fase 28.1: instalada, la demo va junto a `data/` (fuera de `app/`, que se sustituye al
    actualizar) y nunca dentro de los datos de la instalación."""
    monkeypatch.setattr(demo, "data_root", lambda: tmp_path)
    for where in ("data", "data/demo"):
        with pytest.raises(demo.DemoSeedError, match="data/"):
            demo.prepare_dir(tmp_path / where, force=True)
    # Una ruta relativa se resuelve desde la carpeta de instalación (aquí, una que no es demo).
    (tmp_path / "otra").mkdir()
    (tmp_path / "otra" / "candidatai.db").write_text("no tocar", encoding="utf-8")
    with pytest.raises(demo.DemoSeedError, match="no es una demo"):
        demo.seed(Path("otra"))
    demo.prepare_dir(tmp_path / "data-demo", force=False)
    assert demo.is_demo_dir(tmp_path / "data-demo")


def test_use_data_dir_restores_the_environment_after_an_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, isolated_env: Path
) -> None:
    monkeypatch.delenv("CAI_DB_URL", raising=False)
    with pytest.raises(RuntimeError), demo.use_data_dir(tmp_path / "demo", embeddings=False):
        assert get_settings().data_dir == (tmp_path / "demo").resolve()
        assert get_settings().embeddings == "off"
        raise RuntimeError("falla dentro")
    assert "CAI_DB_URL" not in os.environ
    assert os.environ["CAI_DATA_DIR"] == str(isolated_env)
    assert get_settings().data_dir == isolated_env.resolve()


def test_seed_needs_force_to_replace_a_demo(tmp_path: Path) -> None:
    target = tmp_path / "data-demo"
    target.mkdir()
    (target / DEMO_MARKER).write_text("", encoding="utf-8")
    (target / "candidatai.db").write_text("", encoding="utf-8")
    with pytest.raises(demo.DemoSeedError, match="--force"):
        demo.prepare_dir(target, force=False)
    demo.prepare_dir(target, force=True)
    assert sorted(p.name for p in target.iterdir()) == [DEMO_MARKER]


def test_seed_without_pdf_engine_skips_the_cvs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(demo, "_pdf_engine", lambda: (None, None))
    summary = demo.seed(tmp_path / "data-demo", now=NOW)
    assert summary.cvs == 0
    assert summary.by_stage[Stage.APPROVED] == 5  # las dos del CV se quedan aprobadas
    assert len(summary.warnings) == 2
    assert "LibreOffice" in summary.warnings[0]


def test_cli_demo_seed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(demo, "_pdf_engine", lambda: (None, None))
    target = tmp_path / "data-demo"
    result = runner.invoke(cli.app, ["demo", "seed", "--dir", str(target)])
    assert result.exit_code == 0, result.output
    assert "65 ofertas" in result.stdout
    assert "CAI_DATA_DIR" in result.stdout

    again = runner.invoke(cli.app, ["demo", "seed", "--dir", str(target), "--json"])
    assert again.exit_code == 1
    error = json.loads(again.stdout)["error"]
    assert error["type"] == "validation_error"
    assert "--force" in error["message"]


def _assert_extras(session: Session, target: Path) -> None:
    """Cada pantalla del portal tiene algo que enseñar (fase 26.5)."""
    inbox = session.scalars(select(Reply).order_by(Reply.id)).all()
    assert [r.status for r in inbox] == ["proposed", "proposed", "new"]
    assert inbox[2].risk_flags == ["hidden_text", "injection_phrase"]
    # Cada correo, de una empresa con un solo proceso abierto: su única candidata es la suya.
    assert all(len(r.candidates) == 1 for r in inbox)
    assert all(r.proposal is None or r.job_id == r.candidates[0]["job_id"] for r in inbox)
    assert sorted(d.kind for d in session.scalars(select(MessageDraft))) == ["followup", "linkedin"]
    dossiers = session.scalars(select(CompanyResearch)).all()
    assert len(dossiers) == 2
    assert sum(len(d.content["red_flags"]) for d in dossiers) == 1
    assert session.scalars(select(ReceivedOffer)).one().amounts_private
    assert len(session.scalars(select(SkillGapMark)).all()) == 2
    ideas = session.scalars(select(ProjectIdea).order_by(ProjectIdea.id)).all()
    assert [i.status for i in ideas] == ["proposed", "in_progress"]
    assert [r.status for r in session.scalars(select(AgentRequest))] == ["pending"]
    milestones = session.scalars(select(Milestone)).all()
    assert len([m for m in milestones if m.prep_plan]) == 1
    assert len([m for m in milestones if m.debrief_notes]) == 2
    kinds = sorted(d.kind for d in session.scalars(select(Document)))
    assert kinds == ["answers", "cover_letter", "cv", "cv"]
    assert {p.name for p in (target / "contexto").glob("*.md")} == {
        "criterios.md",
        "estilo-redaccion.md",
        "narrativa.md",
        "perfil-conductual.md",
    }
    assert (target / "documentos" / "salarios.csv").is_file()
    assert len(list((target / "documentos" / "estilo").glob("*.txt"))) == 1


@pytest.mark.usefixtures("fake_pdf")
def test_seed_in_english(tmp_path: Path, isolated_env: Path) -> None:
    """La demo en inglés (fase 23.5b): misma búsqueda, con la candidata y las ofertas en inglés."""
    target = tmp_path / "data-demo-en"
    summary = demo.seed(target, now=NOW, lang="en")

    assert summary.jobs == 65  # 60 de la historia y 5 de las alertas por correo
    assert summary.cvs == 2
    assert summary.warnings == []
    assert "Olivia Smith" in (target / "profile.yaml").read_text(encoding="utf-8")
    with demo.use_data_dir(target), session_scope() as session:
        jobs = session.scalars(select(Job)).all()
        # Salvo las fijas y las de las alertas, que solo traen título, empresa y ubicación.
        full = [job for job in jobs[3:] if job.detail_level == "full"]
        assert all("fictitious company" in job.raw_text for job in full)
        names = {s.kind: s.name for s in session.scalars(select(Source))}
        assert names["manual_url"] == "Added by URL"
        assert names["email_alerts"] == "Email alerts"
        notes = [
            e.payload.get("note") for e in session.scalars(select(Event)) if e.payload.get("note")
        ]
        assert notes and not any(
            n.startswith(("La ", "Correo", "Respuesta", "Siguen")) for n in notes
        )
        assert [j.title for j in jobs if j.risk_flags] == ["Analytics Engineer"]
        assert sum(network.known_counts(session, [j.id for j in jobs]).values()) > 0
        _assert_extras(session, target)
    criteria = (target / "contexto" / "criterios.md").read_text(encoding="utf-8")
    assert criteria.startswith("# Criteria")


def test_seed_rejects_an_unknown_language(tmp_path: Path) -> None:
    with pytest.raises(demo.DemoSeedError, match="Idioma"):
        demo.seed(tmp_path / "data-demo", lang="fr")


def test_demo_never_uses_the_real_mailbox(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """En una demo, el IMAP de `.env` no se usa: el worker no lee tu buzón real (fase 23.5b)."""
    from app.services import doctor, worker

    for key, value in {
        "CAI_IMAP_HOST": "imap.example.com",
        "CAI_IMAP_USER": "yo@example.com",
        "CAI_IMAP_PASSWORD": "secreto",
    }.items():
        monkeypatch.setenv(key, value)
    target = tmp_path / "data-demo"
    demo.prepare_dir(target, force=False)
    with demo.use_data_dir(target):
        settings = get_settings()
        assert settings.demo_mode
        assert not settings.imap_configured
        migrations.upgrade()
        with session_scope() as session:
            # Ni se lee ni aparece como buzón «Principal» (fase 27.4).
            assert not worker.email_alerts_enabled(session)
            assert mail_sources.list_mail_sources(session).sources == []
        for check in (doctor.check_email_alerts(settings), doctor.check_email_replies(settings)):
            assert check.detail.startswith("demo: el IMAP de `.env` no se usa")
    get_settings.cache_clear()
    assert get_settings().imap_configured  # fuera de la demo, sí


@pytest.mark.parametrize("folder", ["", "en"])
def test_the_demo_summary_dates_snowflake_from_when_the_experience_shows_it(folder: str) -> None:
    """El perfil de ejemplo enseña la veracidad: su resumen no puede dar a Snowflake los años de
    toda la experiencia (decía «tres años… sobre Snowflake» y solo sale desde 2024)."""
    data = yaml.safe_load((REPO_ROOT / "demo" / folder / "profile.example.yaml").read_text("utf-8"))
    starts = [
        str(exp["start"])[:4]
        for exp in data["experience"]
        if any("Snowflake" in a.get("skills", []) for a in exp["achievements"])
    ]
    first = min(starts)
    for text in data["summary"].values():
        if "Snowflake" in text:
            assert first in text, text
