"""La migración crea exactamente el esquema de los modelos y se deshace limpia."""

import json
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, inspect, make_url
from sqlalchemy.exc import IntegrityError

from app.core import migrations
from app.models import Base


@pytest.fixture
def db_url(isolated_env: Path) -> str:
    isolated_env.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{(isolated_env / 'migrated.db').as_posix()}"


def _tables(url: str) -> set[str]:
    engine = create_engine(url)
    try:
        return set(inspect(engine).get_table_names())
    finally:
        engine.dispose()


def test_upgrade_at_head_skips_alembic(db_url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    """`cai start` migra en cada arranque: ya al día, no carga el entorno de Alembic."""
    from alembic import command

    migrations.upgrade(db_url)
    monkeypatch.setattr(command, "upgrade", lambda *_a: pytest.fail("no debía migrar"))
    migrations.upgrade(db_url)
    assert migrations.current_revision(db_url) == migrations.head_revision()


def _set_revision(url: str, revision: str) -> None:
    with closing(sqlite3.connect(make_url(url).database or "")) as con, con:
        con.execute("UPDATE alembic_version SET version_num = ?", (revision,))


def test_data_from_a_newer_version_is_left_untouched(db_url: str) -> None:
    """Una app anterior con datos que dejó una posterior: no arranca y no cambia ni un byte."""
    migrations.upgrade(db_url)
    _set_revision(db_url, "9999")
    database = Path(make_url(db_url).database or "")
    before = database.read_bytes()

    with pytest.raises(migrations.DatabaseTooNewError, match="más nueva") as exc:
        migrations.upgrade(db_url)
    assert exc.value.revision == "9999"
    # Lo mismo donde solo se comprueba (la API, la CLI, el MCP): es un `DatabaseNotReadyError`.
    with pytest.raises(migrations.DatabaseNotReadyError, match="más nueva"):
        migrations.ensure_current(db_url)
    assert database.read_bytes() == before
    assert not (database.parent / "backups").exists()


def test_upgrade_with_pending_migrations_backs_up_the_data_first(db_url: str) -> None:
    migrations.upgrade(db_url, "0049")
    migrations.upgrade(db_url)
    database = Path(make_url(db_url).database or "")
    (copy,) = (database.parent / "backups").glob(f"{migrations.BACKUP_PREFIX}*.db")
    with closing(sqlite3.connect(copy)) as con:
        assert con.execute("SELECT version_num FROM alembic_version").fetchone() == ("0049",)
    assert migrations.current_revision(db_url) == migrations.head_revision()


def test_a_new_database_needs_no_backup(db_url: str) -> None:
    migrations.upgrade(db_url)
    assert not (Path(make_url(db_url).database or "").parent / "backups").exists()


def test_only_the_latest_backups_before_migrating_are_kept(db_url: str) -> None:
    migrations.upgrade(db_url)
    start = datetime(2026, 1, 1, tzinfo=UTC)
    for minute in range(migrations.BACKUPS_KEPT + 2):
        migrations.backup_before_migrating(db_url, now=start + timedelta(minutes=minute))
    folder = Path(make_url(db_url).database or "").parent / "backups"
    assert len(list(folder.glob(f"{migrations.BACKUP_PREFIX}*.db"))) == migrations.BACKUPS_KEPT


def test_upgrade_creates_all_tables_and_downgrade_empties(db_url: str) -> None:
    migrations.upgrade(db_url)
    assert _tables(db_url) == set(Base.metadata.tables) | {"alembic_version"}
    assert migrations.current_revision(db_url) == migrations.head_revision()

    migrations.downgrade(db_url)
    assert _tables(db_url) == {"alembic_version"}
    assert migrations.current_revision(db_url) is None


def test_migrations_match_models(db_url: str) -> None:
    migrations.upgrade(db_url)
    engine = create_engine(db_url)
    try:
        with engine.connect() as conn:
            context = MigrationContext.configure(conn, opts={"compare_type": True})
            assert compare_metadata(context, Base.metadata) == []
    finally:
        engine.dispose()


def test_default_url_comes_from_settings(isolated_env: Path) -> None:
    migrations.upgrade()
    assert (isolated_env / "candidatai.db").exists()
    migrations.ensure_current()


def test_ensure_current_on_missing_db_creates_nothing(db_url: str, isolated_env: Path) -> None:
    with pytest.raises(migrations.DatabaseNotReadyError, match="cai db upgrade"):
        migrations.ensure_current(db_url)
    assert not (isolated_env / "migrated.db").exists()


def test_url_with_percent_is_escaped(isolated_env: Path) -> None:
    folder = isolated_env / "con%20espacio"
    folder.mkdir(parents=True)
    url = f"sqlite:///{(folder / 'x.db').as_posix()}"
    assert migrations.alembic_config(url).get_main_option("sqlalchemy.url") == url


def _seed_0004(db_url: str) -> None:
    """Una oferta con dos CVs y su candidatura, en el esquema de la 0004."""
    engine = create_engine(db_url)
    now = "2026-09-01 09:00:00"
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'manual_text', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            conn.exec_driver_sql(
                "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, risk_flags, "
                f"fingerprint, first_seen_at) VALUES (1, 1, 1, '', 'T', 'x', '[]', 'f', '{now}')"
            )
            conn.exec_driver_sql(
                "INSERT INTO profile_versions (id, data, content_hash, created_at) "
                f"VALUES (1, '{{}}', 'h', '{now}')"
            )
            conn.exec_driver_sql(
                "INSERT INTO documents (id, job_id, profile_version_id, kind, language, content, "
                "docx_path, pdf_path, pages, created_at) VALUES "
                f"(1, 1, 1, 'cv', 'es', '{{}}', 'cvs/1.docx', 'cvs/1.pdf', 1, '{now}'), "
                f"(2, 1, 1, 'cv', 'es', '{{}}', NULL, NULL, NULL, '{now}')"
            )
            conn.exec_driver_sql(
                "INSERT INTO applications (job_id, stage, document_id, last_event_at) "
                f"VALUES (1, 'applied', 1, '{now}')"
            )
    finally:
        engine.dispose()


def test_upgrade_with_data_keeps_every_row_and_reference(db_url: str) -> None:
    """Una base con datos de una versión vieja llega a la última sin perder nada. Las migraciones
    que rehacen una tabla referenciada (`documents` en la 0034) solo funcionan con las claves
    foráneas desactivadas mientras migran: con la base vacía no se notaría."""
    migrations.upgrade(db_url, "0004")
    _seed_0004(db_url)
    migrations.upgrade(db_url)
    engine = create_engine(db_url)
    try:
        with engine.connect() as conn:
            assert conn.exec_driver_sql("SELECT count(*) FROM jobs").scalar() == 1
            assert conn.exec_driver_sql("SELECT count(*) FROM documents").scalar() == 2
            assert conn.exec_driver_sql("SELECT job_id FROM applications").scalar() == 1
            assert conn.exec_driver_sql("PRAGMA foreign_key_check").all() == []
    finally:
        engine.dispose()


def test_0005_moves_document_files_to_a_render_and_back(db_url: str) -> None:
    migrations.upgrade(db_url, "0004")
    _seed_0004(db_url)
    engine = create_engine(db_url)
    try:
        migrations.upgrade(db_url, "0005")
        with engine.connect() as conn:
            renders = conn.exec_driver_sql(
                "SELECT id, document_id, template_id, docx_path, pdf_path, pages, selected "
                "FROM document_renders"
            ).all()
            assert [tuple(r) for r in renders] == [
                (1, 1, "legacy", "cvs/1.docx", "cvs/1.pdf", 1, 1)
            ]
            assert conn.exec_driver_sql("SELECT render_id FROM applications").scalar() == 1
        engine.dispose()

        migrations.downgrade(db_url, "0004")
        with engine.connect() as conn:
            docs = conn.exec_driver_sql(
                "SELECT id, docx_path, pdf_path, pages FROM documents ORDER BY id"
            ).all()
            assert [tuple(d) for d in docs] == [
                (1, "cvs/1.docx", "cvs/1.pdf", 1),
                (2, None, None, None),
            ]
            assert conn.exec_driver_sql("SELECT document_id FROM applications").scalar() == 1
    finally:
        engine.dispose()


def test_0007_keeps_jobs_full_and_platform_id_is_unique(db_url: str) -> None:
    migrations.upgrade(db_url, "0006")
    engine = create_engine(db_url)
    now = "2026-09-01 09:00:00"
    insert = (
        "INSERT INTO jobs (id, source_id, company_id, external_id, url, title, raw_text, "
        "risk_flags, fingerprint, first_seen_at) VALUES ({id}, 1, 1, '42', '', 'T', 'x', '[]', "
        "'f{id}', '{now}')"
    )
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'greenhouse', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            conn.exec_driver_sql(insert.format(id=1, now=now))
        engine.dispose()

        migrations.upgrade(db_url, "0007")
        with engine.begin() as conn:
            row = conn.exec_driver_sql("SELECT platform, detail_level FROM jobs").one()
            assert tuple(row) == (None, "full")
            # Sin plataforma, el mismo id externo puede repetirse (fuentes distintas).
            conn.exec_driver_sql(insert.format(id=2, now=now))
            conn.exec_driver_sql("UPDATE jobs SET platform = 'linkedin' WHERE id = 1")
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.exec_driver_sql("UPDATE jobs SET platform = 'linkedin' WHERE id = 2")
    finally:
        engine.dispose()


def test_0015_backfills_one_sighting_per_job_with_identity(db_url: str) -> None:
    migrations.upgrade(db_url, "0014")
    engine = create_engine(db_url)
    insert = (
        "INSERT INTO jobs (id, source_id, company_id, external_id, platform, url, title, "
        "raw_text, risk_flags, fingerprint, first_seen_at) VALUES ({id}, 1, 1, {ext}, {plat}, "
        "'{url}', 'T', 'x', '[]', 'f{id}', '2026-09-01 09:00:00')"
    )
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'manual_text', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            url = "https://www.infojobs.net/madrid/data/of-i0123456789abcdef0123456789abcd"
            conn.exec_driver_sql(
                insert.format(
                    id=1, ext="'0123456789abcdef0123456789abcd'", plat="'infojobs'", url=url
                )
            )
            conn.exec_driver_sql(
                insert.format(id=2, ext="NULL", plat="NULL", url="https://acme.com/jobs/9?utm=x")
            )
            conn.exec_driver_sql(insert.format(id=3, ext="NULL", plat="NULL", url=""))
        engine.dispose()

        migrations.upgrade(db_url, "0015")
        with engine.begin() as conn:
            rows = conn.exec_driver_sql(
                "SELECT job_id, channel, ref, seen_at FROM job_sightings ORDER BY job_id"
            ).all()
            assert [tuple(r[:3]) for r in rows] == [
                (1, "infojobs", "0123456789abcdef0123456789abcd"),
                (2, "acme.com", "acme.com/jobs/9"),
            ]
            assert str(rows[0][3]).startswith("2026-09-01 09:00:00")
            assert conn.exec_driver_sql("SELECT signals FROM jobs WHERE id = 3").scalar() == "{}"
        migrations.downgrade(db_url, "0014")
    finally:
        engine.dispose()


def test_0021_translates_skill_names_in_queued_work_and_back(db_url: str) -> None:
    """Fase 23.2: un encargo o una ejecución guardados con los nombres en español siguen
    funcionando con los skills renombrados; el `downgrade` los devuelve."""
    migrations.upgrade(db_url, "0020")
    engine = create_engine(db_url)
    now = "2026-10-12 09:00:00"
    prompt = (
        "Usa el skill procesar-ofertas y delega en el rol `redactor`; no toques data-revisor "
        "ni data/documentos/plan-formacion.md."
    )
    command = '["claude", "-p", "x", "--allowedTools", "Skill(generar-cv),Agent(verificador)"]'
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO agent_requests (id, action, prompt, status, created_at) "
                f"VALUES (1, 'procesar-ofertas', '{prompt}', 'pending', '{now}'), "
                f"(2, 'dudas-oferta', 'x', 'pending', '{now}')"
            )
            conn.exec_driver_sql(
                "INSERT INTO agent_runs (id, action, agent, status, prompt, command, unset_env, "
                "output_format, progress, questions, cancel_requested, created_at) VALUES "
                f"(1, 'generar-cv', 'claude-code', 'queued', '{prompt}', '{command}', '[]', "
                f"'stream-json', '[]', '[]', 0, '{now}')"
            )
        engine.dispose()

        migrations.upgrade(db_url, "0021")
        with engine.begin() as conn:
            req, other = conn.exec_driver_sql(
                "SELECT action, prompt FROM agent_requests ORDER BY id"
            ).all()
            run = conn.exec_driver_sql("SELECT action, prompt, command FROM agent_runs").one()
        assert req[0] == "process-jobs" and run[0] == "generate-cv"
        assert other[0] == "offer-questions"
        assert req[1] == (
            "Usa el skill process-jobs y delega en el rol `writer`; no toques data-revisor "
            "ni data/documentos/plan-formacion.md."
        )
        assert "Skill(generate-cv)" in run[2] and "Agent(verifier)" in run[2]
        engine.dispose()

        migrations.downgrade(db_url, "0020")
        with engine.begin() as conn:
            req, other = conn.exec_driver_sql(
                "SELECT action, prompt FROM agent_requests ORDER BY id"
            ).all()
            run = conn.exec_driver_sql("SELECT command FROM agent_runs").one()
        assert tuple(req) == ("procesar-ofertas", prompt) and other[0] == "dudas-oferta"
        assert "Skill(generar-cv)" in run[0] and "Agent(verificador)" in run[0]
    finally:
        engine.dispose()


def test_0026_numbers_platform_priorities_without_ties(db_url: str) -> None:
    """Fase 27.3: las plataformas con prioridades repetidas (todas entraban con 5) quedan
    numeradas 1…N por `(prioridad, nombre)`; otras fuentes no se tocan y repetir no cambia nada."""
    migrations.upgrade(db_url, "0025")
    engine = create_engine(db_url)
    rows = [
        (1, "agent_browse", "Tecnoempleo", '{"priority": 5, "platform": "tecnoempleo"}'),
        (2, "agent_browse", "indeed", '{"priority": 5, "platform": "indeed"}'),
        (3, "agent_browse", "LinkedIn", '{"priority": 2, "platform": "linkedin"}'),
        (4, "agent_browse", "Sin prioridad", '{"platform": "otra"}'),
        (5, "greenhouse", "Acme", '{"slug": "acme"}'),
    ] + [
        (10 + i, "agent_browse", f"Portal {i:02d}", '{"priority": 9, "platform": "p"}')
        for i in range(9)
    ]
    try:
        with engine.begin() as conn:
            for row in rows:
                conn.exec_driver_sql(
                    "INSERT INTO sources (id, kind, name, config, active) VALUES (?, ?, ?, ?, 1)",
                    row,
                )
        engine.dispose()

        def priorities() -> dict[str, object]:
            with engine.begin() as conn:
                found = conn.exec_driver_sql("SELECT name, config FROM sources").all()
            return {name: json.loads(config).get("priority") for name, config in found}

        migrations.upgrade(db_url, "0026")
        after = priorities()
        expected = ["LinkedIn", "indeed", "Tecnoempleo"] + [f"Portal {i:02d}" for i in range(9)]
        assert [after[name] for name in [*expected, "Sin prioridad"]] == list(range(1, 14))
        assert after["Acme"] is None

        migrations.downgrade(db_url, "0025")
        migrations.upgrade(db_url, "0026")
        assert priorities() == after  # idempotente
        migrations.downgrade(db_url, "0025")
        assert max(p for p in priorities().values() if isinstance(p, int)) == 10
    finally:
        engine.dispose()


def test_0028_backfills_closed_at_from_the_closing_event(db_url: str) -> None:
    """Fase 27.6: una oferta cerrada toma la fecha y el tipo de su último cierre (no la nota
    posterior); una reabierta y una abierta quedan sin fecha. Repetir no cambia nada."""
    migrations.upgrade(db_url, "0027")
    engine = create_engine(db_url)
    events = [
        # 1: descartada y con una nota después.
        (1, "found", "2026-10-01 09:00:00"),
        (1, "discarded", "2026-10-02 09:00:00"),
        (1, "note", "2026-10-05 09:00:00"),
        # 2: rechazada, reabierta y abierta ahora.
        (2, "found", "2026-10-01 09:00:00"),
        (2, "expired", "2026-10-02 09:00:00"),
        (2, "reopened", "2026-10-03 09:00:00"),
        # 3: descartada, reabierta y vuelta a cerrar como duplicada.
        (3, "found", "2026-10-01 09:00:00"),
        (3, "discarded", "2026-10-02 09:00:00"),
        (3, "reopened", "2026-10-03 09:00:00"),
        (3, "duplicate_detected", "2026-10-04 09:00:00"),
    ]
    stages = {
        1: ("closed", "2026-10-05 09:00:00"),
        2: ("pending_extraction", "2026-10-03 09:00:00"),
        3: ("closed", "2026-10-04 09:00:00"),
    }
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'manual_text', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            for job_id in stages:
                conn.exec_driver_sql(
                    "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, "
                    "risk_flags, fingerprint, first_seen_at) VALUES "
                    f"({job_id}, 1, 1, '', 'T', 'x', '[]', 'f{job_id}', '2026-10-01 09:00:00')"
                )
            for job_id, type_, at in events:
                conn.exec_driver_sql(
                    "INSERT INTO events (job_id, type, actor, payload, occurred_at, recorded_at)"
                    " VALUES (?, ?, 'user', '{}', ?, ?)",
                    (job_id, type_, at, at),
                )
            for job_id, (stage, last) in stages.items():
                conn.exec_driver_sql(
                    "INSERT INTO applications (job_id, stage, last_event_at) VALUES (?, ?, ?)",
                    (job_id, stage, last),
                )
        engine.dispose()

        def closed() -> dict[int, tuple[object, object]]:
            with engine.begin() as conn:
                rows = conn.exec_driver_sql(
                    "SELECT job_id, closed_at, closed_by FROM applications ORDER BY job_id"
                ).all()
            return {job_id: (str(at)[:19] if at else None, by) for job_id, at, by in rows}

        migrations.upgrade(db_url, "0028")
        after = closed()
        assert after == {
            1: ("2026-10-02 09:00:00", "discarded"),
            2: (None, None),
            3: ("2026-10-04 09:00:00", "duplicate_detected"),
        }
        migrations.downgrade(db_url, "0027")
        migrations.upgrade(db_url, "0028")
        assert closed() == after  # idempotente
    finally:
        engine.dispose()


def test_0030_adds_indexes_on_a_db_with_data_and_back(db_url: str) -> None:
    """Fase 29.3: solo índices. Arriba y abajo sobre una base con ofertas, sin tocar un dato."""
    migrations.upgrade(db_url, "0029")
    engine = create_engine(db_url)

    def snapshot() -> dict[str, list[tuple[object, ...]]]:
        with engine.connect() as conn:
            return {
                table: conn.exec_driver_sql(f"SELECT * FROM {table} ORDER BY 1").all()
                for table in ("jobs", "events", "applications")
            }

    def indexes(table: str) -> set[str]:
        return {i["name"] for i in inspect(engine).get_indexes(table)}

    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'manual_text', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            for job_id in (1, 2, 3):
                at = f"2026-10-0{job_id} 09:00:00"
                conn.exec_driver_sql(
                    "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, "
                    "risk_flags, fingerprint, first_seen_at) "
                    "VALUES (?, 1, 1, '', 'T', 'x', '[]', ?, ?)",
                    (job_id, f"f{job_id}", at),
                )
                conn.exec_driver_sql(
                    "INSERT INTO events (job_id, type, actor, payload, occurred_at, recorded_at)"
                    " VALUES (?, 'found', 'system', '{}', ?, ?)",
                    (job_id, at, at),
                )
                conn.exec_driver_sql(
                    "INSERT INTO applications (job_id, stage, last_event_at) "
                    "VALUES (?, 'pending_extraction', ?)",
                    (job_id, at),
                )
        before = snapshot()
        engine.dispose()

        migrations.upgrade(db_url, "0030")
        assert {"ix_jobs_company_id_first_seen_at", "ix_jobs_first_seen_at"} <= indexes("jobs")
        assert "ix_jobs_company_id" not in indexes("jobs")
        assert "ix_events_type_job_id_occurred_at" in indexes("events")
        assert snapshot() == before
        engine.dispose()

        migrations.downgrade(db_url, "0029")
        assert "ix_jobs_company_id" in indexes("jobs")
        assert not {"ix_jobs_company_id_first_seen_at", "ix_jobs_first_seen_at"} & indexes("jobs")
        assert "ix_events_type_job_id_occurred_at" not in indexes("events")
        assert snapshot() == before
    finally:
        engine.dispose()


def test_0031_undoes_interviews_marked_done_before_their_day(db_url: str) -> None:
    """Una entrevista futura marcada como hecha vuelve a programada; una pasada no se toca."""
    migrations.upgrade(db_url, "0030")
    engine = create_engine(db_url)
    future = (datetime.now(UTC) + timedelta(days=10)).strftime("%Y-%m-%d 10:00:00")
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'manual_text', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            for job_id, starts_at in ((1, future), (2, "2026-01-10 10:00:00")):
                conn.exec_driver_sql(
                    "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, "
                    "risk_flags, fingerprint, first_seen_at) "
                    "VALUES (?, 1, 1, '', 'T', 'x', '[]', ?, '2026-01-01 09:00:00')",
                    (job_id, f"f{job_id}"),
                )
                for event_id, kind, at in (
                    (job_id * 10, "found", "2026-01-01 09:00:00"),
                    (job_id * 10 + 1, "applied_manually", "2026-01-02 09:00:00"),
                    (job_id * 10 + 2, "interview_scheduled", "2026-01-03 09:00:00"),
                    (job_id * 10 + 3, "interview_done", "2026-01-04 09:00:00"),
                ):
                    payload = json.dumps({"milestone_id": job_id}) if "interview" in kind else "{}"
                    conn.exec_driver_sql(
                        "INSERT INTO events (id, job_id, type, actor, payload, occurred_at, "
                        "recorded_at) VALUES (?, ?, ?, 'user', ?, ?, ?)",
                        (event_id, job_id, kind, payload, at, at),
                    )
                conn.exec_driver_sql(
                    "INSERT INTO milestones (id, job_id, kind, title, starts_at, all_day, "
                    "status, event_id, sequence, created_at, updated_at) VALUES "
                    "(?, ?, 'interview', 'Entrevista', ?, 0, 'done', ?, 1, "
                    "'2026-01-03 09:00:00', '2026-01-04 09:00:00')",
                    (job_id, job_id, starts_at, job_id * 10 + 2),
                )
                conn.exec_driver_sql(
                    "INSERT INTO applications (job_id, stage, last_event_at) "
                    "VALUES (?, 'in_process', '2026-01-04 09:00:00')",
                    (job_id,),
                )
        engine.dispose()

        migrations.upgrade(db_url)
        with engine.connect() as conn:
            milestones = conn.exec_driver_sql(
                "SELECT id, status, sequence FROM milestones ORDER BY id"
            ).all()
            done = conn.exec_driver_sql(
                "SELECT job_id FROM events WHERE type = 'interview_done' ORDER BY job_id"
            ).all()
            last = conn.exec_driver_sql(
                "SELECT job_id, stage, last_event_at FROM applications ORDER BY job_id"
            ).all()
        assert milestones == [(1, "scheduled", 2), (2, "done", 1)]
        assert done == [(2,)]
        assert [tuple(row[:2]) for row in last] == [(1, "in_process"), (2, "in_process")]
        assert str(last[0][2]).startswith("2026-01-03 09:00:00")
        assert str(last[1][2]).startswith("2026-01-04 09:00:00")
    finally:
        engine.dispose()


def test_0033_copies_the_title_of_each_extraction_and_back(db_url: str) -> None:
    """El título normalizado pasa a su columna; lo que no es texto se queda en `NULL`."""
    migrations.upgrade(db_url, "0032")
    engine = create_engine(db_url)
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'manual_text', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            conn.exec_driver_sql(
                "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, risk_flags, "
                "fingerprint, first_seen_at) "
                "VALUES (1, 1, 1, '', 'T', 'x', '[]', 'f1', '2026-10-01 09:00:00')"
            )
            for extraction_id, data in (
                (1, {"title_normalized": "data engineer", "skills": []}),
                (2, {"title_normalized": 7}),
                (3, {"skills": []}),
            ):
                conn.exec_driver_sql(
                    "INSERT INTO job_extractions (id, job_id, schema_version, data, created_at) "
                    "VALUES (?, 1, 1, ?, '2026-10-01 09:00:00')",
                    (extraction_id, json.dumps(data)),
                )
        engine.dispose()

        migrations.upgrade(db_url)
        with engine.connect() as conn:
            titles = conn.exec_driver_sql(
                "SELECT id, title_normalized FROM job_extractions ORDER BY id"
            ).all()
        assert titles == [(1, "data engineer"), (2, None), (3, None)]
        engine.dispose()

        migrations.downgrade(db_url, "0032")
        columns = {c["name"] for c in inspect(engine).get_columns("job_extractions")}
        assert "title_normalized" not in columns
    finally:
        engine.dispose()


def test_0039_puts_each_assistant_request_in_its_own_conversation_and_back(db_url: str) -> None:
    """Las peticiones de antes de las conversaciones quedan cada una en la suya, con su pregunta
    como título (cortada con «…» si es larga)."""
    migrations.upgrade(db_url, "0038")
    engine = create_engine(db_url)
    long = "Resúmeme cómo va mi búsqueda este mes y dime qué ofertas debería revisar primero hoy"
    try:
        with engine.begin() as conn:
            for request_id, text, answered in (
                (1, "¿Qué tengo\n pendiente?", "2026-11-14 10:05:00"),
                (2, long, None),
            ):
                conn.exec_driver_sql(
                    "INSERT INTO assistant_requests "
                    "(id, text, mode, links, created_at, answered_at) "
                    "VALUES (?, ?, 'session', '[]', '2026-11-14 10:00:00', ?)",
                    (request_id, text, answered),
                )
        engine.dispose()

        migrations.upgrade(db_url)
        with engine.connect() as conn:
            rows = conn.exec_driver_sql(
                "SELECT r.id, c.title, c.created_at, c.updated_at FROM assistant_requests r "
                "JOIN assistant_conversations c ON c.id = r.conversation_id ORDER BY r.id"
            ).all()
        assert [(r[0], r[1]) for r in rows] == [
            (1, "¿Qué tengo pendiente?"),
            (2, "Resúmeme cómo va mi búsqueda este mes y dime qué ofertas…"),
        ]
        assert str(rows[0][3]).startswith("2026-11-14 10:05")  # la última actividad
        assert str(rows[1][3]).startswith("2026-11-14 10:00")
        engine.dispose()

        migrations.downgrade(db_url, "0038")
        assert "assistant_conversations" not in _tables(db_url)
        columns = {c["name"] for c in inspect(engine).get_columns("assistant_requests")}
        assert "conversation_id" not in columns
        with engine.connect() as conn:
            assert conn.exec_driver_sql("SELECT count(*) FROM assistant_requests").scalar() == 2
    finally:
        engine.dispose()


def test_0040_adds_the_origin_of_each_profile_version_and_back(db_url: str) -> None:
    """Las versiones de antes quedan sin origen; al bajar, la columna se va y las versiones no."""
    migrations.upgrade(db_url, "0039")
    engine = create_engine(db_url)
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO profile_versions (id, data, content_hash, created_at) "
                "VALUES (1, '{}', 'abc', '2026-11-18 10:00:00')"
            )
        engine.dispose()

        migrations.upgrade(db_url)
        with engine.connect() as conn:
            rows = conn.exec_driver_sql("SELECT id, origin FROM profile_versions").all()
        assert [tuple(r) for r in rows] == [(1, None)]
        engine.dispose()

        migrations.downgrade(db_url, "0039")
        columns = {c["name"] for c in inspect(engine).get_columns("profile_versions")}
        assert "origin" not in columns
        with engine.connect() as conn:
            assert conn.exec_driver_sql("SELECT count(*) FROM profile_versions").scalar() == 1
    finally:
        engine.dispose()


def test_0042_lets_reopenings_share_the_fingerprint_and_back(db_url: str) -> None:
    """Fase 45: la huella deja de ser única (una reapertura la comparte) y `reopening_of`."""
    migrations.upgrade(db_url, "0041")
    engine = create_engine(db_url)
    insert = (
        "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, risk_flags, "
        "fingerprint, first_seen_at) VALUES (?, 1, 1, '', 'T', 'x', '[]', 'f1', "
        "'2026-10-01 09:00:00')"
    )
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) "
                "VALUES (1, 'manual_text', 'x', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            conn.exec_driver_sql(insert, (1,))
        engine.dispose()

        migrations.upgrade(db_url, "0042")
        with engine.begin() as conn:
            conn.exec_driver_sql(insert, (2,))
            conn.exec_driver_sql("UPDATE jobs SET reopening_of = 1 WHERE id = 2")
        engine.dispose()

        with pytest.raises(RuntimeError, match="reabiertas"):
            migrations.downgrade(db_url, "0041")
        engine.dispose()
        with engine.begin() as conn:
            conn.exec_driver_sql("DELETE FROM jobs WHERE id = 2")
        engine.dispose()
        migrations.downgrade(db_url, "0041")
        with engine.begin() as conn, pytest.raises(IntegrityError):
            conn.exec_driver_sql(insert, (3,))
    finally:
        engine.dispose()


def test_0049_turns_each_replies_folder_into_a_list_and_back(db_url: str) -> None:
    """Fase 48.3: cada buzón conserva su carpeta de respuestas, ya como lista."""
    migrations.upgrade(db_url, "0048")
    engine = create_engine(db_url)
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO mail_sources (id, label, kind, security, folder, replies_folder, "
                "enabled, read_replies, from_env, allow_private, created_at) VALUES (1, 'B', "
                "'imap', 'ssl', 'Alertas', 'Procesos', 1, 1, 0, 0, '2026-11-28 10:00:00')"
            )
        engine.dispose()
        migrations.upgrade(db_url, "0049")
        with engine.begin() as conn:
            row = conn.exec_driver_sql(
                "SELECT replies_folders, replies_folders_set FROM mail_sources"
            ).one()
            assert (json.loads(row[0]), row[1]) == (["Procesos"], 0)
        engine.dispose()
        migrations.downgrade(db_url, "0048")
        with engine.begin() as conn:
            folder = conn.exec_driver_sql("SELECT replies_folder FROM mail_sources").scalar()
            assert folder == "Procesos"
    finally:
        engine.dispose()


def test_0052_groups_existing_profile_versions_by_origin_and_time(db_url: str) -> None:
    """Fase 52.5: los guardados seguidos (como una importación desde CV de antes, sección a
    sección) quedan en una sola acción; restaurar va aparte; el hueco largo corta."""
    migrations.upgrade(db_url, "0051")
    engine = create_engine(db_url)
    rows = [
        (1, "demo", "2026-11-30 18:00:00"),
        (2, "ui", "2026-11-30 18:46:00"),
        (3, "ui", "2026-11-30 18:47:00"),
        (4, "ui", "2026-11-30 18:48:30"),
        (5, "restore", "2026-11-30 18:49:00"),
        (6, "ui", "2026-11-30 18:50:00"),
        (7, "ui", "2026-11-30 19:30:00"),
        (8, None, "2026-11-30 19:31:00"),
        (9, "agent", "2026-11-30 19:32:00"),
        (10, "agent", "2026-11-30 19:41:00"),
    ]
    try:
        with engine.begin() as conn:
            for version_id, origin, at in rows:
                conn.exec_driver_sql(
                    "INSERT INTO profile_versions (id, data, content_hash, origin, created_at) "
                    "VALUES (?, '{}', ?, ?, ?)",
                    (version_id, f"h{version_id}", origin, at),
                )
        engine.dispose()
        migrations.upgrade(db_url, "0052")
        with engine.begin() as conn:
            got = conn.exec_driver_sql(
                "SELECT v.id, a.id, a.kind, a.created_at, a.updated_at FROM profile_versions v "
                "JOIN profile_actions a ON a.id = v.action_id ORDER BY v.id"
            ).all()
        groups: dict[int, list[int]] = {}
        for version_id, action_id, *_ in got:
            groups.setdefault(action_id, []).append(version_id)
        assert list(groups.values()) == [[1], [2, 3, 4], [5], [6], [7], [8], [9, 10]]
        kinds = {row[0]: row[2] for row in got}
        assert (kinds[2], kinds[5], kinds[8], kinds[9]) == ("manual", "restore", "unknown", "agent")
        import_action = next(row for row in got if row[0] == 4)
        assert str(import_action[3]).startswith("2026-11-30 18:46:00")
        assert str(import_action[4]).startswith("2026-11-30 18:48:30")
        engine.dispose()
        migrations.downgrade(db_url, "0051")
        assert "profile_actions" not in _tables(db_url)
    finally:
        engine.dispose()


def test_0053_mcp_calls_know_their_run(db_url: str) -> None:
    """Fase 54.2: `mcp_calls.run_id` (con índice); las llamadas de antes se quedan sin ejecución."""
    migrations.upgrade(db_url, "0052")
    engine = create_engine(db_url)
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO mcp_calls (channel, tool, ok, called_at) "
                "VALUES ('mcp', 'get_status', 1, '2026-12-04 10:00:00')"
            )
        engine.dispose()
        migrations.upgrade(db_url, "0053")
        inspector = inspect(engine)
        assert "run_id" in {c["name"] for c in inspector.get_columns("mcp_calls")}
        assert "ix_mcp_calls_run_id" in {i["name"] for i in inspector.get_indexes("mcp_calls")}
        with engine.begin() as conn:
            assert conn.exec_driver_sql("SELECT tool, run_id FROM mcp_calls").all() == [
                ("get_status", None)
            ]
        engine.dispose()
        migrations.downgrade(db_url, "0052")
        inspector = inspect(engine)
        assert "run_id" not in {c["name"] for c in inspector.get_columns("mcp_calls")}
        with engine.begin() as conn:
            assert conn.exec_driver_sql("SELECT count(*) FROM mcp_calls").scalar() == 1
    finally:
        engine.dispose()


def test_0054_job_question_answers(db_url: str) -> None:
    """Fase 54.4: la tabla de las respuestas a las «Preguntas pendientes», con sus índices."""
    migrations.upgrade(db_url, "0054")
    engine = create_engine(db_url)
    try:
        inspector = inspect(engine)
        columns = {c["name"] for c in inspector.get_columns("job_question_answers")}
        assert columns == {
            "id",
            "job_id",
            "question",
            "answer",
            "assistant_request_id",
            "created_at",
        }
        indexes = {i["name"] for i in inspector.get_indexes("job_question_answers")}
        assert {
            "ix_job_question_answers_job_id",
            "ix_job_question_answers_assistant_request_id",
        } <= indexes
        engine.dispose()
        migrations.downgrade(db_url, "0053")
        assert "job_question_answers" not in inspect(engine).get_table_names()
    finally:
        engine.dispose()


def test_0057_joins_companies_that_only_differ_in_their_domain(db_url: str) -> None:
    migrations.upgrade(db_url, "0056")
    database = make_url(db_url).database or ""
    with closing(sqlite3.connect(database)) as con, con:
        con.execute(
            "INSERT INTO sources (id, kind, name, config, active) "
            "VALUES (1, 'manual_text', 'x', '{}', 1)"
        )
        con.executemany(
            "INSERT INTO companies (id, name, normalized_name, ats_kind, ats_slug, watchlist) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            [
                (1, "Acme", "acme", None, None, 0),
                (2, "Acme.com", "acmecom", "lever", "acme", 1),
                (3, "Globex.es", "globexes", None, None, 0),
                (4, "Scale.ai", "scaleai", None, None, 0),
                (5, "Hooli", "hooli", None, None, 0),
                (6, "Hooli.com", "hoolicom", None, None, 0),
            ],
        )
        con.executemany(
            "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, risk_flags, "
            "fingerprint, first_seen_at) VALUES (?, 1, ?, '', 'T', 'x', '[]', ?, "
            "'2026-12-01 09:00:00')",
            [(1, 1, "f1"), (2, 2, "f2"), (3, 6, "f3")],
        )
        con.executemany(
            "INSERT INTO company_research (company_id, content, risk_flags, file_name, "
            "created_at, updated_at) VALUES (?, '{}', '[]', 'x.md', '2026-12-01', '2026-12-01')",
            [(2,), (5,), (6,)],
        )
        con.execute(
            "INSERT INTO network_contacts (first_name, last_name, company, company_key, "
            "imported_at) VALUES ('Ana', '', 'Acme.com', 'acmecom', '2026-12-01')"
        )

    migrations.upgrade(db_url, "0057")
    with closing(sqlite3.connect(database)) as con:
        rows = con.execute(
            "SELECT id, normalized_name, ats_kind, ats_slug, watchlist FROM companies ORDER BY id"
        ).fetchall()
        assert rows == [
            (1, "acme", "lever", "acme", 1),
            (3, "globex", None, None, 0),
            (4, "scaleai", None, None, 0),
            (5, "hooli", None, None, 0),  # las dos con dosier: no se unen
            (6, "hoolicom", None, None, 0),
        ]
        assert con.execute("SELECT id, company_id FROM jobs ORDER BY id").fetchall() == [
            (1, 1),
            (2, 1),
            (3, 6),
        ]
        research = con.execute("SELECT company_id FROM company_research ORDER BY company_id")
        assert research.fetchall() == [(1,), (5,), (6,)]
        assert con.execute("SELECT company_key FROM network_contacts").fetchone() == ("acme",)
        assert con.execute("PRAGMA foreign_key_check").fetchall() == []
    migrations.downgrade(db_url, "0056")
