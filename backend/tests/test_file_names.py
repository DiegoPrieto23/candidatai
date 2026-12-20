"""Nombre del fichero al descargar un CV o una carta (fase 57.1)."""

from datetime import date

import pytest
from pydantic import ValidationError

from app.schemas.profile import CvPreferences
from app.services.documents import file_names
from app.services.documents.file_names import DEFAULT_PATTERN, build_stem

DAY = date(2026, 12, 18)


def stem(pattern: str | None = None, **overrides: object) -> str:
    values: dict[str, object] = {
        "full_name": "Lucía Varela Otero",
        "company": "Acme Analytics, S.L.",
        "title": "Data Engineer (Sr.)",
        "day": DAY,
        "kind": "cv",
        "language": "es",
    }
    values.update(overrides)
    return build_stem(pattern, **values)  # type: ignore[arg-type]


def test_default_pattern() -> None:
    assert stem() == "Lucia_Varela_Otero_CV_Acme_Analytics"
    assert stem(DEFAULT_PATTERN) == stem("") == stem("   ") == stem(None)


@pytest.mark.parametrize(
    ("kind", "language", "label"),
    [("cv", "es", "CV"), ("cv", "en", "Resume"), ("cover_letter", "es", "Carta"),
     ("cover_letter", "en", "Cover_Letter")],
)  # fmt: skip
def test_document_label_follows_document_language(kind: str, language: str, label: str) -> None:
    assert stem("{documento}", kind=kind, language=language) == label


def test_all_variables_and_english_aliases() -> None:
    spanish = stem("{fecha}-{nombre}-{apellido}-{documento}-{empresa}-{puesto}")
    assert spanish == "2026-12-18-Lucia-Varela_Otero-CV-Acme_Analytics-Data_Engineer_Sr"
    english = stem("{date}-{name}-{surname}-{document}-{company}-{title}")
    assert english == spanish


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Núria Çelik Muñoz", "Nuria_Celik_Munoz"),
        ("José-María O'Neill", "Jose_Maria_O_Neill"),
        ("Zoë 🚀 Ångström", "Zoe_Angstrom"),
        ("Ana", "Ana"),
    ],
)
def test_transliterates_names(name: str, expected: str) -> None:
    assert stem("{nombre}_{apellido}", full_name=name) == expected


def test_strips_characters_windows_rejects() -> None:
    result = stem('{empresa} <x>:"/\\|?* {puesto}', company="A/B: C*D", title='E?"F')
    assert result == "A_B_C_D_x_E_F"
    assert all(ch.isalnum() or ch in "_.-" for ch in result)


def test_legal_form_is_dropped_from_company() -> None:
    assert stem("{empresa}", company="ACME, S.A.U.") == "ACME"
    assert stem("{empresa}", company="Globex Corporation Inc.") == "Globex"
    # Si solo queda la forma jurídica, se conserva.
    assert stem("{empresa}", company="S.L.") == "SL"


def test_missing_data_leaves_no_double_separator() -> None:
    assert stem(company=None) == "Lucia_Varela_Otero_CV"
    assert stem("{empresa}_{nombre}", company="") == "Lucia"
    assert stem("{nombre}-{puesto}-{empresa}", title=None) == "Lucia-Acme_Analytics"
    assert stem("{fecha}_{nombre}", day=None) == "Lucia"


def test_empty_result_falls_back_to_document_label() -> None:
    assert stem("{empresa}", company=None, kind="cover_letter", language="en") == "Cover_Letter"


def test_length_is_limited() -> None:
    long_company = "Empresa " * 30
    result = stem("{nombre}_{empresa}_{puesto}_{empresa}", company=long_company, title="X" * 200)
    assert len(result) <= file_names.MAX_STEM
    assert not result.endswith(("_", "-", "."))
    # Cada dato, como mucho 40 caracteres.
    assert stem("{puesto}", title="Y" * 200) == "Y" * file_names.MAX_PART


def test_windows_reserved_names_are_prefixed() -> None:
    assert stem("{empresa}", company="CON") == "_CON"
    assert stem("{empresa}", company="nul") == "_nul"
    assert stem("{empresa}", company="Console") == "Console"


def test_literal_text_in_pattern_is_kept() -> None:
    assert stem("CV de {nombre} para {empresa}") == "CV_de_Lucia_para_Acme_Analytics"


def test_unknown_variable_falls_back_to_default() -> None:
    assert file_names.unknown_variables("{nombre}_{edad}_{ }") == ["edad", " "]
    assert stem("{edad}") == stem()


def test_file_name_adds_extension() -> None:
    assert file_names.file_name("Lucia_CV", ".pdf") == "Lucia_CV.pdf"
    assert file_names.file_name("Lucia_CV", "docx") == "Lucia_CV.docx"


def test_profile_validates_pattern() -> None:
    policy = {"default": True}
    assert CvPreferences(photo_policy=policy, file_name="  ").file_name is None
    assert CvPreferences(photo_policy=policy, file_name=" {nombre} ").file_name == "{nombre}"
    with pytest.raises(ValidationError, match="Variable desconocida"):
        CvPreferences(photo_policy=policy, file_name="{nombre}_{edad}")
    with pytest.raises(ValidationError, match="como mucho"):
        CvPreferences(photo_policy=policy, file_name="x" * (file_names.MAX_PATTERN + 1))
    # Sin patrón no se vuelca: el hash de los perfiles que no lo usan no cambia.
    assert "file_name" not in CvPreferences(photo_policy=policy).model_dump()
