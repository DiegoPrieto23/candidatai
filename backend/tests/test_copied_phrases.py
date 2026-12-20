"""Frases copiadas tal cual de la oferta en el CV y la carta (aviso `copied_from_offer`)."""

from collections.abc import Callable

import pytest
from sqlalchemy.orm import Session

from app.models import Job
from app.schemas.cover_letter import CoverLetterContent
from app.schemas.cv import CvBullet, CvContent, CvProject
from app.services import events, extractions
from app.services import profile as profile_service
from app.services.documents import copied, pdf, service
from app.services.documents import cover_letter as letter
from app.services.documents.options import CopiedLocation
from tests.cv_support import LETTER, demo_content, fake_converter
from tests.matching_support import demo_extraction

OFFER = (
    "Buscamos Data Engineer para nuestro equipo de datos. Tu misión será diseñar y mantener "
    "pipelines de datos escalables y fiables para todo el negocio. Valoramos AWS Certified Cloud "
    "Practitioner y experiencia con Python, SQL, Snowflake, Power BI y DAX en entornos cloud."
)
PROFILE = profile_service.load_from_yaml(profile_service.EXAMPLE_PATH)


def _cv(summary: str, bullet: str = "Automaticé la carga diaria de ventas.") -> CvContent:
    return CvContent.model_validate(
        {
            "language": "es",
            "subtitle": "Data Engineer",
            "summary": summary,
            "experience": [
                {
                    "experience_id": "exp-norteconsulting",
                    "bullets": [
                        {
                            "text": "Modelé el almacén de datos.",
                            "evidence": ["exp-norteconsulting/a1"],
                        },
                        {"text": bullet, "evidence": ["exp-norteconsulting/a2"]},
                    ],
                }
            ],
        }
    )


def _warnings(content: CvContent, offer: str = OFFER) -> list:
    return copied.cv_warnings(content, PROFILE, "Data Engineer", offer, None)


def test_long_copied_phrase_is_flagged_with_offer_text_and_place() -> None:
    content = _cv(
        "Data Engineer que sabe DISEÑAR y mantener pipelines de datos, escalables y fiables para "
        "todo el negocio desde hace años."
    )
    [warning] = _warnings(content)
    assert warning.code == "copied_from_offer"
    assert (
        warning.quote
        == "diseñar y mantener pipelines de datos escalables y fiables para todo el negocio"
    )
    assert warning.location == CopiedLocation(section="summary")
    assert "el resumen" in warning.message


def test_short_overlap_is_not_flagged() -> None:
    # 7 palabras seguidas: por debajo del mínimo.
    assert _warnings(_cv("Me gusta diseñar y mantener pipelines de datos escalables, sí.")) == []


def test_skills_and_title_do_not_count_towards_the_minimum() -> None:
    # 10 palabras iguales, pero 6 son skills (Python, SQL, Snowflake, Power BI, DAX): quedan 4.
    content = _cv("Trabajo con Python, SQL, Snowflake, Power BI y DAX en entornos cloud.")
    assert _warnings(content) == []
    # Una certificación del perfil tampoco cuenta.
    assert (
        _warnings(_cv("Tengo la AWS Certified Cloud Practitioner y experiencia con Python.")) == []
    )


def test_bullet_location_names_the_company_and_the_achievement() -> None:
    bullet = "Diseñar y mantener pipelines de datos escalables y fiables para todo el negocio."
    [warning] = _warnings(_cv("Perfil de datos.", bullet))
    assert warning.location == CopiedLocation(
        section="experience", name="Norte Consulting (ficticia)", item=2
    )
    assert "Norte Consulting (ficticia), logro 2" in warning.message


def test_letter_paragraphs_are_checked() -> None:
    letter = CoverLetterContent.model_validate(
        {
            "language": "es",
            "greeting": "Estimado equipo:",
            "paragraphs": [
                {"text": "Me presento a la vacante.", "evidence": ["user"]},
                {
                    "text": "Mi misión será diseñar y mantener pipelines de datos escalables y "
                    "fiables para todo el negocio.",
                    "evidence": ["exp-norteconsulting/a1"],
                },
            ],
            "sign_off": "Un saludo,",
        }
    )
    [warning] = copied.letter_warnings(letter, PROFILE, "Data Engineer", OFFER, None)
    assert warning.location == CopiedLocation(section="paragraph", item=2)


def test_runs_do_not_cross_pieces_and_warnings_are_capped() -> None:
    sentence = "diseñar y mantener pipelines de datos escalables y fiables para todo el negocio"
    content = _cv(f"{sentence}. Además, {sentence}.")
    assert len(_warnings(content)) == 2
    many = copied.warnings([copied.CopiedPhrase(CopiedLocation(section="summary"), "x")] * 20)
    assert len(many) == copied.MAX_WARNINGS


def test_location_fields_are_left_out_when_empty() -> None:
    [warning] = _warnings(
        _cv(
            "Saber diseñar y mantener pipelines de datos escalables y fiables para todo el negocio."
        )
    )
    dumped = warning.model_dump()
    assert dumped["location"] == {"section": "summary"}


SENTENCE = "diseñar y mantener pipelines de datos escalables y fiables para todo el negocio"


def test_one_long_copy_is_one_warning_with_the_whole_phrase() -> None:
    offer = "Requisitos:\n  diseñar y mantener\n pipelines de datos escalables y fiables para " + (
        "todo el negocio"
    )
    [warning] = _warnings(_cv(f"Sé {SENTENCE}."), offer)
    assert warning.quote == SENTENCE  # los saltos de línea de la oferta, colapsados


def test_empty_or_short_offer_gives_nothing() -> None:
    content = _cv(f"Sé {SENTENCE}.")
    assert _warnings(content, "") == []
    assert _warnings(content, "Diseñar y mantener pipelines.") == []


def test_the_job_title_does_not_count() -> None:
    offer = "Se busca Senior Analytics Engineer de plataforma con base en Vigo y equipo propio"
    content = _cv("Senior Analytics Engineer de plataforma con base en Vigo y equipo.")
    # 11 palabras iguales; sin las 4 del título (de hasta 4 palabras) quedan 7.
    title = "Analytics Engineer de plataforma"
    assert copied.cv_warnings(content, PROFILE, title, offer, None) == []
    assert copied.cv_warnings(content, PROFILE, "Otro puesto", offer, None) != []


def test_long_extraction_skills_are_not_excluded() -> None:
    long_skill = "diseñar y mantener pipelines de datos escalables y fiables"
    extraction = demo_extraction().model_copy(update={"must_have_skills": [long_skill]})
    content = _cv(f"Sé {SENTENCE}.")
    assert copied.cv_warnings(content, PROFILE, "Data Engineer", OFFER, extraction) != []


def test_project_bullets_and_unknown_names() -> None:
    bullet = CvBullet(text=f"{SENTENCE}.", evidence=["prj-tfg"])
    content = _cv("Perfil de datos.").model_copy(
        update={"projects": [CvProject(project_id="prj-tfg", bullets=[bullet])]}
    )
    [warning] = _warnings(content)
    assert warning.location is not None and warning.location.section == "projects"
    assert warning.location.item == 1 and warning.location.name
    phrase = copied.CopiedPhrase(CopiedLocation(section="experience", item=3), "x")
    [nameless] = copied.warnings([phrase])
    assert "una experiencia, logro 3" in nameless.message and "None" not in nameless.message


# --- En el render ----------------------------------------------------------------------------


@pytest.fixture
def approved_job(
    session: Session, make_job: Callable[..., Job], monkeypatch: pytest.MonkeyPatch
) -> Job:
    monkeypatch.setattr(pdf, "get_converter", lambda: fake_converter())
    profile_service.import_profile(session, profile_service.EXAMPLE_PATH)
    job = make_job("Data Engineer")
    events.record(session, job.id, "found", "system")
    extractions.save_extraction(session, job.id, demo_extraction())
    events.record(session, job.id, "approved", "user")
    session.flush()
    return job


def test_cv_render_and_fit_check_carry_the_warning(session: Session, approved_job: Job) -> None:
    content = demo_content()
    clean = service.save_content(session, approved_job.id, content)
    assert "copied_from_offer" not in {w.code for w in clean.render.warnings}
    approved_job.raw_text = f"Sobre el puesto. {content.summary} Más detalles."
    session.flush()
    saved = service.save_content(session, approved_job.id, content)
    found = [w for w in saved.render.warnings if w.code == "copied_from_offer"]
    assert found and found[0].location == CopiedLocation(section="summary")
    check = service.check_fit(session, approved_job.id, content)
    assert "copied_from_offer" in {w.code for w in check.warnings}


def test_letter_render_carries_the_warning(session: Session, approved_job: Job) -> None:
    letter_content = CoverLetterContent.model_validate(LETTER)
    approved_job.raw_text = letter_content.paragraphs[0].text
    session.flush()
    result = letter.save_cover_letter(session, approved_job.id, letter_content)
    found = [w for w in result.render.warnings if w.code == "copied_from_offer"]
    assert found and found[0].location == CopiedLocation(section="paragraph", item=1)


@pytest.mark.parametrize("lang", ["es", "en"])
def test_the_demo_cv_shows_the_copied_warning(lang: str) -> None:
    """La demo siembra a propósito una frase de la oferta en el resumen del primer CV."""
    from app.core.config import REPO_ROOT
    from app.schemas.llm_io import JobExtraction as Extraction
    from app.services import demo

    plan = demo.load_cv_jobs(lang)[0]
    job = plan["job"]
    folder = demo.demo_dir(lang)
    profile = profile_service.load_from_yaml(folder / "profile.example.yaml")
    text = (REPO_ROOT / job["text_file"]).read_text(encoding="utf-8")
    extraction = Extraction.model_validate_json(
        (REPO_ROOT / job["extraction_file"]).read_text(encoding="utf-8")
    )
    content = CvContent.model_validate(plan["content"])
    found = copied.cv_warnings(content, profile, job["title"], text, extraction)
    assert [w.code for w in found] == ["copied_from_offer"]
