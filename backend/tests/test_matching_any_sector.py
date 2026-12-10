"""Leer y valorar ofertas de cualquier sector (fase 55.5): requisitos habilitantes, peso de las
skills según cuántas pide la oferta, palabras de nivel en español, alias por sector y el eval con
perfiles ficticios de otros sectores (`evals/matching/profiles/`)."""

import re
import unicodedata
from pathlib import Path
from typing import Any

import pytest
import yaml

from app.core import policies
from app.core.config import REPO_ROOT
from app.core.policies import alias_sector, get_policies, get_skill_aliases, get_title_aliases
from app.schemas.llm_io import CredentialRequirement, JobExtraction
from app.schemas.profile import CandidateProfile
from app.services import profile as profiles
from app.services.matching import evaluation, hard_filters, scorer
from app.services.matching.credentials import credential_coverage
from app.services.normalize import translate_title
from tests.matching_support import demo_extraction

EVAL_DIR = REPO_ROOT / "evals" / "matching"
SCORING = get_policies().scoring
FILTERS = get_policies().hard_filters


def own_profile(name: str, **preferences: Any) -> CandidateProfile:
    profile = profiles.load_from_yaml(EVAL_DIR / "profiles" / f"{name}.yaml")
    if not preferences:
        return profile
    data = profile.model_dump(mode="json")
    data["preferences"].update(preferences)
    return CandidateProfile.model_validate(data)


def req(kind: str, name: str, mandatory: bool = True) -> CredentialRequirement:
    return CredentialRequirement.model_validate(
        {"kind": kind, "name": name, "mandatory": mandatory}
    )


def offer(title: str, **changes: Any) -> JobExtraction:
    base = demo_extraction().model_dump(mode="json")
    base.update(
        title_normalized=title,
        seniority="unknown",
        years_experience_min=None,
        remote_mode="onsite",
        languages_required=[],
        salary=None,
        must_have_skills=[],
        nice_to_have_skills=[],
        requirements=None,
    )
    base.update(changes)
    return JobExtraction.model_validate(base)


# --- Esquema ----------------------------------------------------------------------------------


def test_old_extractions_are_saved_as_before() -> None:
    dumped = demo_extraction().model_dump(mode="json")
    assert "required_credentials" not in dumped
    with_creds = offer(
        "Arquitecta", required_credentials=[req("registration", "COAG").model_dump()]
    )
    assert with_creds.model_dump(mode="json")["required_credentials"] == [
        {"kind": "registration", "name": "COAG", "mandatory": True}
    ]


def test_unknown_credential_kind_is_rejected() -> None:
    with pytest.raises(ValueError):
        offer(
            "Arquitecta", required_credentials=[{"kind": "badge", "name": "x", "mandatory": True}]
        )


# --- Requisitos habilitantes ------------------------------------------------------------------


def test_credentials_match_education_certifications_and_aliases() -> None:
    architect = own_profile("arquitectura")
    with alias_sector("engineering"):
        result = credential_coverage(
            [
                req("degree", "Máster Universitario en Arquitectura"),  # en `education`
                req("license", "Permiso de conducir B"),  # alias general de «Carné de conducir B»
                req("license", "Carné C"),  # «carné B» no cubre «carné C»
                req("degree", "Grado en Psicología", mandatory=False),
            ],
            architect,
        )
    assert [c.name for c in result.covered] == [
        "Máster Universitario en Arquitectura",
        "Permiso de conducir B",
    ]
    assert [m.name for m in result.missing] == ["Carné C", "Grado en Psicología"]
    assert result.ratio == pytest.approx(2 / 3)  # solo cuentan las imprescindibles


def test_any_registration_covers_a_registration_the_app_cannot_compare() -> None:
    architect = own_profile("arquitectura")
    result = credential_coverage([req("registration", "Colegiado/a en el COAM")], architect)
    assert result.ratio == 1.0
    assert "COAG" in result.covered[0].profile_item
    nobody = own_profile("hosteleria")  # sin colegiación
    assert credential_coverage([req("registration", "Colegiación")], nobody).ratio == 0.0


def test_without_mandatory_credentials_the_component_does_not_count() -> None:
    architect = own_profile("arquitectura")
    assert credential_coverage(None, architect).ratio is None
    assert credential_coverage([req("degree", "Grado", mandatory=False)], architect).ratio is None


def test_the_credential_filter_is_optional_and_only_for_registrations_and_licences() -> None:
    psychologist = own_profile("psicologia")
    creds = [
        req("license", "Carné de conducir C").model_dump(),
        req("degree", "Especialidad en Psicología Clínica (PIR)").model_dump(),
    ]
    ext = offer("Psicóloga sanitaria", locations=["Vigo"], required_credentials=creds)
    result = hard_filters.evaluate("Psicóloga sanitaria", ext, psychologist, FILTERS)
    assert [f.filter for f in result.failures] == ["credential"]
    assert "carné «Carné de conducir C»" in result.failures[0].reason
    assert "PIR" not in result.failures[0].reason  # las titulaciones no descartan
    off = own_profile("psicologia", require_credentials=False)
    assert hard_filters.evaluate("Psicóloga sanitaria", ext, off, FILTERS).passed


def test_require_credentials_is_not_dumped_when_off() -> None:
    off = own_profile("hosteleria")
    assert "require_credentials" not in off.model_dump(mode="json")["preferences"]


# --- Score ------------------------------------------------------------------------------------


def test_few_must_have_skills_give_their_weight_to_the_role() -> None:
    cook = own_profile("hosteleria")
    with alias_sector("hospitality"):
        good = scorer.score(
            "Cocinero/a",
            offer("Cocinero/a", locations=["Santiago de Compostela"], must_have_skills=["APPCC"]),
            cook, SCORING, None,
        )  # fmt: skip
        other_trade = scorer.score(
            "Repartidor/a",
            offer(
                "Repartidor/a",
                locations=["Santiago de Compostela"],
                required_credentials=[req("license", "Carné de conducir B").model_dump()],
            ),
            cook, SCORING, None,
        )  # fmt: skip
    weights = {c.name: c.weight for c in good.breakdown.components}
    assert weights["must_have_coverage"] == pytest.approx(SCORING.weights.must_have_coverage / 2)
    assert weights["role_fit"] == pytest.approx(SCORING.weights.must_have_coverage / 2)
    assert any("menos de 2" in note for note in good.breakdown.notes)
    # Tiene el carné que pide, pero no es su oficio: sin skills, decide el puesto.
    assert other_trade.score < SCORING.triage_threshold < good.score
    role = next(c for c in other_trade.breakdown.components if c.name == "role_fit")
    assert (role.value, role.weight) == (0.0, SCORING.weights.must_have_coverage)


def test_jobs_with_enough_skills_score_as_before() -> None:
    result = scorer.score(
        "Data Engineer", demo_extraction(), own_profile("arquitectura"), SCORING, None
    )
    by_name = {c.name: c for c in result.breakdown.components}
    assert by_name["role_fit"].value is None and by_name["role_fit"].effective_weight == 0
    assert by_name["credentials_coverage"].value is None
    assert by_name["must_have_coverage"].weight == SCORING.weights.must_have_coverage


@pytest.mark.parametrize(
    ("title", "wanted"),
    [
        ("Jefe de obra", "Jefa de obra"),  # «jefe» es nivel, salvo si es parte del puesto
        ("Coordinador BIM", "Coordinadora BIM"),
        ("Arquitecta para despacho", "Arquitecta"),  # palabras de más: cuenta, aunque menos
    ],
)
def test_level_words_stay_when_they_are_part_of_the_wanted_role(title: str, wanted: str) -> None:
    profile = own_profile("arquitectura", roles=[wanted])
    with alias_sector(None):  # sin los alias del sector: solo la comparación de palabras
        fit = scorer.preferences_fit(title, offer(title), profile, 60)
    assert fit.role_match == wanted and fit.role >= 0.75


def test_spanish_level_words_do_not_count_for_the_role() -> None:
    profile = own_profile("hosteleria", roles=["Cocinero"])
    fit = scorer.preferences_fit("Cocinero becario", offer("Cocinero becario"), profile, 60)
    assert fit.role == 1.0


# --- Alias por sector -------------------------------------------------------------------------


def _fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^a-z0-9+#]+", " ", text).split())


def test_without_sector_the_data_aliases_apply_as_before() -> None:
    with alias_sector(None):
        assert "pyspark" in get_skill_aliases()["Apache Spark"]
        assert translate_title("ingeniera de datos") == "data engineer"
    with alias_sector("technology"):
        assert "Apache Spark" in get_skill_aliases()


def test_each_sector_has_its_own_aliases() -> None:
    with alias_sector("health"):
        assert "Apache Spark" not in get_skill_aliases()
        assert "tcc" in get_skill_aliases()["Terapia cognitivo-conductual"]
        assert translate_title("psicologa sanitaria") == "health psychologist"
        assert translate_title("ingeniera de datos") == "ingeniera de datos"
    with alias_sector("other"):  # con «otro», todos
        assert {"Apache Spark", "AutoCAD", "APPCC"} <= set(get_skill_aliases())
    # Los generales, en todos.
    with alias_sector("hospitality"):
        assert "Carné de conducir B" in get_skill_aliases()
        assert "account manager" in get_title_aliases()


def test_every_sector_file_is_valid() -> None:
    sectors = {p.stem for p in policies.SECTORS_DIR.glob("*.yaml")}
    assert sectors == {
        "technology", "health", "engineering", "education", "business", "sales", "creative",
        "industry", "hospitality",
    }  # fmt: skip
    for path in policies.SECTORS_DIR.glob("*.yaml"):
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        assert set(data) == {"titles", "skills"}, path.name
        assert data["titles"] and data["skills"], path.name


@pytest.mark.parametrize("kind", ["titles", "skills"])
def test_no_alias_points_to_two_names_across_files(kind: str) -> None:
    """Con «otro» se suman todos: un sinónimo en dos sitios no puede apuntar a dos nombres."""
    general = policies.TITLE_ALIASES_PATH if kind == "titles" else policies.SKILL_ALIASES_PATH
    sources: list[tuple[str, dict[str, Any]]] = [
        (general.name, yaml.safe_load(general.read_text(encoding="utf-8")) or {})
    ]
    for path in sorted(policies.SECTORS_DIR.glob("*.yaml")):
        sources.append((path.name, yaml.safe_load(path.read_text(encoding="utf-8"))[kind] or {}))
    owner: dict[str, tuple[str, str]] = {}
    clashes = []
    for where, data in sources:
        for name, aliases in data.items():
            for alias in [name, *(aliases or [])]:
                key = _fold(str(alias))
                prev = owner.setdefault(key, (_fold(str(name)), where))
                if prev[0] != _fold(str(name)):
                    clashes.append((alias, prev, where))
    assert clashes == []


def test_the_profile_sector_picks_the_aliases(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.config import get_settings

    profile_path = get_settings().data_dir / "profile.yaml"
    profile_path.parent.mkdir(parents=True, exist_ok=True)
    profile_path.write_text("preferences:\n  sector: health\n", encoding="utf-8")
    assert policies.active_sector() == "health"
    assert "Apache Spark" not in get_skill_aliases()
    profile_path.write_text("preferences:\n  roles: [x]\n", encoding="utf-8")
    assert policies.active_sector() is None
    assert "Apache Spark" in get_skill_aliases()


# --- Eval con otros sectores ------------------------------------------------------------------


def test_the_eval_uses_each_file_profile_and_reports_by_file() -> None:
    report = evaluation.run(use_embeddings=False)
    sources = {s.path: s for s in report.sources}
    assert sources["evals/matching/arquitectura.jsonl"].profile.endswith(
        "profiles/arquitectura.yaml"
    )
    assert sources["evals/matching/seed.jsonl"].profile == "perfil de demo"
    by_file = {s.path.split("/")[-1]: s.metrics for s in report.by_source}
    assert set(by_file) >= {
        "seed.jsonl",
        "arquitectura.jsonl",
        "psicologia.jsonl",
        "hosteleria.jsonl",
    }
    # Hecho cuando: el eval no técnico da precisión y recall comparables a los de datos.
    data = by_file["seed.jsonl"]
    for name in ("arquitectura.jsonl", "psicologia.jsonl", "hosteleria.jsonl"):
        metrics = by_file[name]
        assert metrics.precision is not None and metrics.precision >= 0.85, name
        assert metrics.recall is not None and metrics.recall >= 0.85, name
        assert metrics.f1 is not None and data.f1 is not None and metrics.f1 >= data.f1 - 0.05, name
    assert "## Por fichero" in evaluation.to_markdown(report)


# --- Casos que no deben casar (revisión de la fase 55.5) ---------------------------------------


def test_an_assistant_title_is_not_the_wanted_role() -> None:
    profile = own_profile("psicologia", roles=["Enfermera"])
    with alias_sector(None):
        fit = scorer.preferences_fit(
            "Auxiliar de enfermería", offer("Auxiliar de enfermería"), profile, 60
        )
    assert fit.role == 0.0


def test_words_that_differ_in_a_letter_are_not_the_same_word() -> None:
    profile = own_profile("arquitectura", roles=["Data Analyst"])
    with alias_sector(None):
        fit = scorer.preferences_fit("Date Analyst", offer("Date Analyst"), profile, 60)
    assert fit.role < 1.0  # «date» no es «data» (vale el parecido, no la regla del género)


def test_a_language_certificate_needs_the_level() -> None:
    psychologist = own_profile("psicologia")  # inglés B2
    result = credential_coverage(
        [
            req("language_certificate", "Inglés C1"),
            req("language_certificate", "Certificado de inglés B1"),
            req("language_certificate", "Inglés"),
            req("language_certificate", "Francés B1"),
        ],
        psychologist,
    )
    assert [c.name for c in result.covered] == ["Certificado de inglés B1", "Inglés"]
    assert [m.name for m in result.missing] == ["Inglés C1", "Francés B1"]


def test_a_skill_without_level_does_not_cover_a_language_certificate() -> None:
    data = own_profile("hosteleria").model_dump(mode="json")
    data["skills"].append({"name": "Inglés", "level": "F"})
    cook = CandidateProfile.model_validate(data)
    assert credential_coverage([req("language_certificate", "Inglés C1")], cook).ratio == 0.0


def test_the_filter_discards_a_registration_the_profile_lacks() -> None:
    cook = own_profile("hosteleria", require_credentials=True)
    ext = offer(
        "Cocinero/a",
        locations=["Santiago de Compostela"],
        required_credentials=[req("registration", "Colegiación").model_dump()],
    )
    result = hard_filters.evaluate("Cocinero/a", ext, cook, FILTERS)
    assert [f.filter for f in result.failures] == ["credential"]
