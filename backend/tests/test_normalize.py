import hashlib

import pytest

from app.services.normalize import (
    fingerprint,
    normalize_company,
    normalize_location,
    normalize_title,
    phrase_in_title,
    title_segments,
    translate_title,
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Acme S.L.", "acme"),
        ("ACME, S.A.", "acme"),
        ("Acme SLU", "acme"),
        ("Acme S.L.U.", "acme"),
        ("Globex GmbH", "globex"),
        ("Initech, Inc.", "initech"),
        ("Hooli Co., Ltd.", "hooli"),
        ("Telefónica España", "telefonica espana"),
        ("  Stark   Industries  ", "stark industries"),
        ("Grupo Sa Plus", "grupo sa plus"),  # la forma jurídica solo se quita al final
        ("Idealista.com", "idealista"),  # quien firma con su web es la misma empresa
        ("www.idealista.com", "idealista"),
        ("Idealista.com, S.A.U.", "idealista"),
        ("Acme.com.es", "acme"),
        ("Scale.ai", "scaleai"),  # aquí el final es parte del nombre
        ("S.A. Com", "sa com"),
        ("AG", "ag"),  # nunca deja el nombre vacío
    ],
)
def test_normalize_company(raw: str, expected: str) -> None:
    assert normalize_company(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Data Engineer (m/f/d)", "data engineer"),
        ("Sr. Data Engineer – Remote", "senior data engineer"),
        ("Senior Data Engineer", "senior data engineer"),
        ("Data Engineer (H/M)", "data engineer"),
        ("Data Engineer [f/m/x]", "data engineer"),
        ("Data Engineer (all genders)", "data engineer"),
        ("Data Engineer (Senior)", "data engineer"),
        ("Data Engineer (Remote)", "data engineer"),
        ("Data Engineer - 100% remoto", "data engineer"),
        ("Data Engineer | Híbrido", "data engineer"),
        ("Jr Data Analyst", "junior data analyst"),
        ("🚀 Data   Engineer 🚀", "data engineer"),
        ("Ingeniero/a de Datos", "ingeniero a de datos"),
        ("C++ Developer", "c++ developer"),
        ("C# Developer", "c# developer"),
        ("Remote Sensing Engineer", "remote sensing engineer"),  # «remote» no es sufijo aquí
    ],
)
def test_normalize_title(raw: str, expected: str) -> None:
    assert normalize_title(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Data Engineer (m/f/d)", ["data engineer"]),
        ("Sales Engineer (Data Platform)", ["sales engineer", "data platform"]),
        ("Ingeniero/a de Datos (Data Engineer)", ["ingeniero a de datos", "data engineer"]),
        ("Data Engineer | Snowflake - 100% remoto", ["data engineer", "snowflake"]),
        ("Analytics Engineer / BI Developer", ["analytics engineer", "bi developer"]),
        ("Data Engineer [Senior]", ["data engineer"]),
        ("Big-Data Engineer", ["big data engineer"]),  # guion sin espacios: no separa
    ],
)
def test_title_segments(raw: str, expected: list[str]) -> None:
    assert title_segments(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (None, ""),
        ("", ""),
        ("Madrid, España", "madrid espana"),
        ("Remoto", "remote"),
        ("Remote - Spain", "remote spain"),
        ("A Coruña (Galicia)", "a coruna galicia"),
    ],
)
def test_normalize_location(raw: str | None, expected: str) -> None:
    assert normalize_location(raw) == expected


def test_fingerprint_is_sha256_of_normalized_parts() -> None:
    expected = hashlib.sha256(b"acme|data engineer|madrid").hexdigest()
    assert fingerprint("Acme S.L.", "Data Engineer (m/f/d)", "Madrid") == expected


def test_fingerprint_equal_for_formatting_variants() -> None:
    a = fingerprint("ACME, S.A.", "Sr. Data Engineer – Remote", "Remoto")
    b = fingerprint("Acme S.L.", "Senior Data Engineer (m/f/d)", "remote")
    assert a == b


def test_fingerprint_differs_on_meaningful_changes() -> None:
    base = fingerprint("Acme", "Data Engineer", "Madrid")
    assert fingerprint("Globex", "Data Engineer", "Madrid") != base
    assert fingerprint("Acme", "Senior Data Engineer", "Madrid") != base
    assert fingerprint("Acme", "Data Engineer", "Barcelona") != base
    assert fingerprint("Acme", "Data Engineer", None) != base


@pytest.mark.parametrize(
    ("segment", "expected"),
    [
        ("programador backend", "backend developer"),
        ("programadores", "programadores"),  # palabra completa, no prefijo
        ("analista binario", "analista binario"),
        ("jefa de proyectos", "project manager"),
    ],
)
def test_translate_title_whole_words(segment: str, expected: str) -> None:
    assert translate_title(segment) == expected


def test_short_discard_words_are_not_translated_loosely() -> None:
    # Igual que en inglés: «manager» está en «Project Manager», y por tanto en «Jefe de proyecto».
    assert phrase_in_title("manager", "Jefe de proyecto")
    assert phrase_in_title("project manager", "Jefe de proyecto")
    assert not phrase_in_title("datos", "Data Engineer")
