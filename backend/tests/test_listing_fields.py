"""Fase 56.2: portal de origen, método y fecha de publicación de las ofertas en la Bandeja."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.agent_interface.tools import AddJobFromTextInput
from app.core import migrations
from app.models import Job, Source
from app.models.base import utcnow
from app.services import ingest, jobs, listing_fields
from app.services.listing_fields import Posted, parse_posted, portal_of, relative_posted
from tests.agent_support import POSTING_TEXT

T0 = datetime(2026, 12, 18, 10, 0, tzinfo=UTC)


# --- Portal y método ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "kind", "name", "expected"),
    [
        ("https://www.linkedin.com/jobs/view/1234567890", "email_alerts", None, "LinkedIn"),
        (
            "https://www.infojobs.net/madrid/x/of-i0123456789abcdef0123",
            "manual_url",
            None,
            "InfoJobs",
        ),
        ("https://es.indeed.com/viewjob?jk=0123456789abcdef", "agent_browse", "Indeed", "Indeed"),
        ("https://boards.greenhouse.io/acme/jobs/1", "greenhouse", None, "company"),
        ("https://jobs.lever.co/acme/abc", "agent_browse", "Lever", "company"),
        ("https://careers.acme.com/jobs/1", "greenhouse", None, "company"),
        ("https://careers.acme.com/jobs/1", "manual_url", None, "careers.acme.com"),
        ("", "agent_browse", "Domestika", "Domestika"),
        ("", "infojobs", None, "InfoJobs"),
        ("", "linkedin_public", None, "LinkedIn"),
        ("", "manual_text", "Alta manual por texto", None),
    ],
)
def test_portal_of(url: str, kind: str, name: str | None, expected: str | None) -> None:
    assert portal_of(url, kind, name) == expected


def test_every_source_kind_has_a_method() -> None:
    assert listing_fields.method_of("agent_browse") == "agent"
    assert listing_fields.method_of("email_alerts") == "email"
    assert listing_fields.method_of("browser_capture") == "manual"
    assert listing_fields.method_of("lever") == "company"
    assert listing_fields.method_of("adzuna") == "connector"
    assert listing_fields.method_of("unknown") is None
    assert set(listing_fields.KINDS_BY_METHOD) == set(listing_fields.METHODS)


# --- Fecha relativa en el texto -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "days"),
    [
        ("Data Engineer\nAcme\nMadrid, España · hace 2 semanas · Más de 100 solicitudes", 14),
        ("Data Engineer\nPublicada hace 3 días\nDescripción", 3),
        ("Data Engineer\nPublicado hace más de 30 días", 30),
        ("Senior Engineer\nLondon · Reposted 1 week ago · 40 applicants", 7),
        ("Posted 30+ days ago\nAbout the job", 30),
        ("Data Engineer\nhace 1 mes", 30),
        ("Analyst\nPosted: 5 hours ago", 0),
        ("Analyst\nPublicada ayer", 1),
        ("Analyst\nPosted 2 years ago", 730),
    ],
)
def test_relative_posted_reads_the_portal_date(text: str, days: int) -> None:
    posted = relative_posted(text, T0)
    assert posted is not None and posted.approx
    assert (T0 - posted.at).days == days


@pytest.mark.parametrize(
    "text",
    [
        "Somos una empresa fundada hace 5 años en Madrid.",
        "Lideramos el sector desde hace 10 años · equipo de 40 personas",
        "Hoy buscamos a una persona con ganas.",
        "Acme\nHace 5 años\nNuestra historia",
        "Analyst\nActualizada hace 2 días",
        "Analyst · Active 3 days ago",
        "Sin fechas en este texto.",
        "",
        "x\n" * 2000 + "Publicada hace 3 días",  # muy abajo: no es la del portal
    ],
)
def test_relative_posted_ignores_other_mentions(text: str) -> None:
    assert relative_posted(text, T0) is None


def test_parse_posted_from_an_agent() -> None:
    assert parse_posted("2026-12-15", T0) == Posted(datetime(2026, 12, 15, 12, tzinfo=UTC), False)
    assert parse_posted("2026-12-15T08:00:00+01:00", T0).at == datetime(2026, 12, 15, 7, tzinfo=UTC)
    approx = parse_posted("hace 3 días", T0)
    assert approx.approx and approx.at == T0 - timedelta(days=3)
    assert parse_posted("3 days ago", T0).at == T0 - timedelta(days=3)
    with pytest.raises(listing_fields.PostedParseError, match="No se entiende"):
        parse_posted("Promocionada", T0)
    with pytest.raises(listing_fields.PostedParseError, match="futura"):
        parse_posted("2027-03-01", T0)


# --- Alta de ofertas ------------------------------------------------------------------------------


def test_text_job_keeps_the_posted_date_and_portal(session: Session) -> None:
    result = ingest.add_from_text(
        session,
        "Data Engineer",
        "Northwind",
        POSTING_TEXT,
        url="https://www.linkedin.com/jobs/view/1234567890",
        posted="hace 3 días",
    )
    job = session.get(Job, result.job_id)
    assert job is not None and job.portal == "LinkedIn"
    assert job.posted_approx and job.posted_at is not None
    assert abs((utcnow() - timedelta(days=3)) - job.posted_at) < timedelta(minutes=1)


def test_text_job_rejects_an_unreadable_date(session: Session) -> None:
    with pytest.raises(ingest.IngestError, match="fecha de publicación"):
        ingest.add_from_text(session, "Data Engineer", "Northwind", POSTING_TEXT, posted="??")


def test_text_job_without_date_reads_it_from_the_text(session: Session) -> None:
    text = "Data Engineer\nMadrid · hace 1 semana · 20 solicitudes\n\n" + POSTING_TEXT
    result = ingest.add_from_text(session, "Data Engineer", "Lumen", text)
    job = session.get(Job, result.job_id)
    assert job is not None and job.posted_approx and job.portal is None
    assert job.posted_at is not None and (utcnow() - job.posted_at).days == 7


def test_page_json_ld_date_is_exact(session: Session) -> None:
    html = (
        '<html><script type="application/ld+json">{"@type": "JobPosting", '
        '"datePosted": "2026-12-01"}</script></html>'
    )
    posted = ingest.posted_from("hace 2 días", html, T0)
    assert posted == Posted(datetime(2026, 12, 1, 12, tzinfo=UTC), False)


def test_agent_tool_input_takes_posted() -> None:
    args = AddJobFromTextInput(title="T", company="C", text="x", posted="hace 3 días")
    assert args.posted == "hace 3 días"


# --- Bandeja --------------------------------------------------------------------------------------


@pytest.fixture
def listed(session: Session, make_job: Callable[..., Job]) -> dict[str, Job]:
    def make(name: str, kind: str, portal: str | None, days_posted: int | None, days_seen: int):
        job = make_job(name)
        source = session.get(Source, job.source_id)
        assert source is not None
        source.kind = kind
        job.portal = portal
        job.first_seen_at = utcnow() - timedelta(days=days_seen)
        if days_posted is not None:
            job.posted_at = utcnow() - timedelta(days=days_posted)
            job.posted_approx = True
        return job

    found = {
        "new_linkedin": make("A", "agent_browse", "LinkedIn", 3, 1),
        "old_linkedin": make("B", "email_alerts", "LinkedIn", 45, 2),
        "company": make("C", "greenhouse", "company", None, 10),
        "manual_old": make("D", "manual_text", None, None, 60),
    }
    session.flush()
    return found


def _ids(page: jobs.JobPage) -> list[int]:
    return [row.id for row in page.items]


def test_rows_carry_origin_and_dates(session: Session, listed: dict[str, Job]) -> None:
    rows = {row.id: row for row in jobs.search_jobs(session).items}
    row = rows[listed["new_linkedin"].id]
    assert row.portal == "LinkedIn" and row.method == "agent" and row.posted_approx
    assert row.posted_at is not None
    company = rows[listed["company"].id]
    assert company.method == "company" and company.posted_at is None


def test_filters_by_portal_method_and_age(session: Session, listed: dict[str, Job]) -> None:
    by_portal = jobs.search_jobs(session, portals=["LinkedIn"])
    assert set(_ids(by_portal)) == {listed["new_linkedin"].id, listed["old_linkedin"].id}
    by_method = jobs.search_jobs(session, methods=["company", "manual"])
    assert set(_ids(by_method)) == {listed["company"].id, listed["manual_old"].id}
    # Publicada hace 45 días, aunque se viera hace 2: fuera. Sin fecha, cuenta cuándo se vio.
    recent = jobs.search_jobs(session, max_age_days=30)
    assert set(_ids(recent)) == {listed["new_linkedin"].id, listed["company"].id}
    assert recent.hidden_by_age == 2
    assert jobs.search_jobs(session).hidden_by_age == 0
    with pytest.raises(jobs.InvalidQueryError, match="Método desconocido"):
        jobs.search_jobs(session, methods=["robot"])


def test_sort_by_publication_falls_back_to_first_seen(
    session: Session, listed: dict[str, Job]
) -> None:
    page = jobs.search_jobs(session, sort="posted", direction="desc")
    order = ["new_linkedin", "company", "old_linkedin", "manual_old"]
    assert _ids(page) == [listed[name].id for name in order]


def test_bulk_selection_uses_the_same_filters(session: Session, listed: dict[str, Job]) -> None:
    found = jobs.matching_ids(session, portals=["LinkedIn"], max_age_days=30)
    assert found == [listed["new_linkedin"].id]


def test_origins_count_portals_and_methods(session: Session, listed: dict[str, Job]) -> None:
    origins = jobs.job_origins(session)
    assert [(p.portal, p.count) for p in origins.portals] == [("LinkedIn", 2), ("company", 1)]
    assert [(m.method, m.count) for m in origins.methods] == [
        ("agent", 1),
        ("email", 1),
        ("manual", 1),
        ("company", 1),
    ]
    assert origins.without_portal == 1


# --- Migración ------------------------------------------------------------------------------------


@pytest.fixture
def db_url(isolated_env) -> str:  # type: ignore[no-untyped-def]
    isolated_env.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{(isolated_env / 'migrated.db').as_posix()}"


def test_0055_fills_saved_jobs_without_ai_and_back(db_url: str) -> None:
    migrations.upgrade(db_url, "0054")
    engine = create_engine(db_url)
    insert = (
        "INSERT INTO jobs (id, source_id, company_id, url, title, raw_text, risk_flags, "
        "fingerprint, first_seen_at, posted_at) VALUES (?, ?, 1, ?, 'T', ?, '[]', ?, "
        "'2026-12-10 09:00:00', ?)"
    )
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "INSERT INTO sources (id, kind, name, config, active) VALUES "
                "(1, 'email_alerts', 'Correo', '{}', 1), (2, 'agent_browse', 'Domestika', '{}', 1)"
            )
            conn.exec_driver_sql(
                "INSERT INTO companies (id, name, normalized_name, watchlist) "
                "VALUES (1, 'Acme', 'acme', 0)"
            )
            rows = [
                (
                    1,
                    1,
                    "https://www.linkedin.com/jobs/view/1234567890",
                    "Madrid · hace 2 días",
                    "f1",
                    None,
                ),
                (2, 2, "", "Sin fecha", "f2", None),
                (
                    3,
                    1,
                    "https://boards.greenhouse.io/a/jobs/1",
                    "hace 3 días",
                    "f3",
                    "2026-12-01 00:00:00",
                ),
            ]
            for row in rows:
                conn.exec_driver_sql(insert, row)
        engine.dispose()

        migrations.upgrade(db_url, "0055")
        with engine.connect() as conn:
            got = conn.exec_driver_sql(
                "SELECT id, portal, posted_at, posted_approx FROM jobs ORDER BY id"
            ).all()
        assert [tuple(r) for r in got] == [
            (1, "LinkedIn", "2026-12-08 09:00:00.000000", 1),
            (2, "Domestika", None, 0),
            (3, "company", "2026-12-01 00:00:00", 0),  # la que ya tenía no se toca
        ]
        engine.dispose()

        migrations.downgrade(db_url, "0054")
        with engine.connect() as conn:
            columns = [r[1] for r in conn.exec_driver_sql("PRAGMA table_info(jobs)").all()]
        assert "portal" not in columns and "posted_approx" not in columns
    finally:
        engine.dispose()
