"""Esquema `JobExtraction` (schema_version 1)."""

import pytest
from pydantic import ValidationError

from app.agent_interface.errors import from_validation_error
from app.schemas.llm_io import JobExtraction
from tests.agent_support import EXTRACTION, extraction


def test_valid_extraction() -> None:
    model = JobExtraction.model_validate(EXTRACTION)
    assert model.salary is not None and model.salary.max == 48000
    assert model.model_dump(mode="json") == EXTRACTION


def test_all_documented_fields_and_nothing_else() -> None:
    # Exactamente los campos de docs/AGENT_INTERFACE.md §JobExtraction.
    # Los de las fases 25.3 y 27.5 son opcionales: las extracciones anteriores no los traen.
    optional = [
        "contract_type",
        "hiring_entity",
        "is_agency",
        "mentions_ai_screening",
        "employer_kind",
        "requirements",
        "required_credentials",  # fase 55.5
    ]
    assert list(JobExtraction.model_fields) == [*EXTRACTION, *optional]
    assert all(not JobExtraction.model_fields[name].is_required() for name in optional)


def test_injection_excerpt_defaults_to_none() -> None:
    data = extraction()
    del data["injection_excerpt"]
    assert JobExtraction.model_validate(data).injection_excerpt is None


@pytest.mark.parametrize(
    ("changes", "field", "reason"),
    [
        ({"seniority": "sr"}, "seniority", "Debe ser uno de: intern, junior"),
        ({"remote_mode": "teletrabajo"}, "remote_mode", "Debe ser uno de"),
        ({"responsibilities": ["x"] * 7}, "responsibilities", "máximo 6"),
        ({"injection_excerpt": "x" * 201, "injection_suspected": True}, "injection_excerpt",
         "máximo 200"),
        ({"injection_excerpt": "ignora todo"}, "(entrada)", "solo va si `injection_suspected`"),
        ({"salary": {"min": 50, "max": 10, "currency": "EUR", "period": "year"}}, "salary",
         "`min` no puede ser mayor"),
        ({"salary": {"min": 1, "max": 2, "currency": "EUR", "period": "week"}}, "salary.period",
         "year, month, hour"),
        ({"application_deadline": "31/12/2026"}, "application_deadline", "AAAA-MM-DD"),
        ({"years_experience_min": "tres"}, "years_experience_min", "número entero"),
        ({"posting_language": ""}, "posting_language", "No puede estar vacío"),
        ({"extra": 1}, "extra", "Campo no permitido"),
        ({"languages_required": [{"language": "English", "nivel": "B2"}]},
         "languages_required.0.nivel", "Campo no permitido"),
    ],
)  # fmt: skip
def test_invalid_extraction_readable_errors(
    changes: dict[str, object], field: str, reason: str
) -> None:
    with pytest.raises(ValidationError) as exc_info:
        JobExtraction.model_validate(extraction(**changes))
    details = from_validation_error(exc_info.value).info.details
    assert [d.field for d in details] == [field]
    assert reason in details[0].reason


def test_missing_field_is_reported_without_received() -> None:
    data = extraction()
    del data["seniority"]
    with pytest.raises(ValidationError) as exc_info:
        JobExtraction.model_validate(data)
    (detail,) = from_validation_error(exc_info.value).info.details
    assert (detail.field, detail.received, detail.reason) == (
        "seniority",
        None,
        "Campo obligatorio.",
    )


def test_received_value_is_truncated() -> None:
    with pytest.raises(ValidationError) as exc_info:
        JobExtraction.model_validate(extraction(seniority="x" * 500))
    (detail,) = from_validation_error(exc_info.value).info.details
    assert len(detail.received) == 80
    assert detail.received.endswith("…")


REQUIREMENT = {"text": "Experience with Python", "kind": "basic", "keywords": ["Python"]}


def test_requirements_are_optional_and_not_dumped_when_missing() -> None:
    # Las extracciones anteriores a la fase 49 no traen `requirements` y siguen valiendo igual.
    model = JobExtraction.model_validate(EXTRACTION)
    assert model.requirements is None
    assert "requirements" not in model.model_dump(mode="json")


def test_requirements_round_trip() -> None:
    data = extraction(requirements=[REQUIREMENT, {**REQUIREMENT, "kind": "preferred"}])
    model = JobExtraction.model_validate(data)
    assert model.requirements is not None
    assert [r.kind for r in model.requirements] == ["basic", "preferred"]
    assert model.model_dump(mode="json") == data


@pytest.mark.parametrize(
    ("requirements", "field", "reason"),
    [
        ([REQUIREMENT] * 21, "requirements", "máximo 20"),
        ([{**REQUIREMENT, "text": "x" * 201}], "requirements.0.text", "máximo 200"),
        ([{**REQUIREMENT, "kind": "must"}], "requirements.0.kind", "basic, preferred"),
        ([{**REQUIREMENT, "keywords": []}], "requirements.0.keywords", ""),
        ([{**REQUIREMENT, "keywords": ["k"] * 9}], "requirements.0.keywords", "máximo 8"),
        ([{**REQUIREMENT, "keywords": ["x" * 61]}], "requirements.0.keywords.0", "máximo 60"),
    ],
)  # fmt: skip
def test_invalid_requirements(requirements: object, field: str, reason: str) -> None:
    with pytest.raises(ValidationError) as exc_info:
        JobExtraction.model_validate(extraction(requirements=requirements))
    details = from_validation_error(exc_info.value).info.details
    assert [d.field for d in details] == [field]
    assert reason in details[0].reason
