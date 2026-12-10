"""Los skills y roles del agente sirven para cualquier profesión (fase 55.7).

Lo propio de software o datos (código, «stack», blog de ingeniería, GitHub) solo aparece como un
caso más, condicionado al puesto o al sector; los formatos de entrevista y las fuentes de otros
oficios están nombrados.
"""

import pytest

from app.core.config import REPO_ROOT

AGENTS = REPO_ROOT / ".agents"


def _read(relative: str) -> str:
    """El texto con los espacios y saltos de línea normalizados: reflujar no rompe el test."""
    return " ".join((AGENTS / relative).read_text(encoding="utf-8").split())


def _all_texts() -> dict[str, str]:
    files = [*AGENTS.glob("skills/*/SKILL.md"), *AGENTS.glob("roles/*.md")]
    return {str(p.relative_to(AGENTS)): _read(str(p.relative_to(AGENTS))) for p in files}


# Red de seguridad contra las frases que ya se quitaron, no garantía de que no quede sesgo: lo
# nuevo se revisa a mano.
@pytest.mark.parametrize(
    "phrase",
    [
        "encaje técnico",
        "cultura de ingeniería",
        "Prueba técnica dbt",
        "Entrevista técnica con el",
        "skills del stack",
        "Snowflake aparece en",
        "Data Engineer for Acme",
        "(RR. HH., técnica o caso)",
    ],
)
def test_no_tech_only_phrase_left(phrase: str) -> None:
    found = [name for name, text in _all_texts().items() if phrase in text]
    assert not found, f"«{phrase}» sigue en {found}"


def test_prepare_interview_formats_by_profession() -> None:
    text = _read("skills/prepare-interview/SKILL.md")
    for fmt in ("Caso clínico", "Clase de prueba", "Revisión de portfolio", "Role-play"):
        assert fmt in text
    # El código, solo en puestos de software o datos.
    assert "Solo en puestos de software o datos, ejemplos de código" in text
    assert "`code` y `` `código` ``, solo en puestos de software o datos" in text
    assert "Nada de jerga informática fuera de los puestos de software o datos" in text


def test_mock_interview_cases_by_profession() -> None:
    text = _read("skills/mock-interview/SKILL.md")
    for case in ("caso clínico", "clase de prueba", "portfolio", "role-play"):
        assert case in text
    assert "Fuera de los puestos de software o datos, nada de código" in text


def test_research_company_sources_by_sector() -> None:
    text = _read("skills/research-company/SKILL.md")
    assert "en tecnología, el blog de ingeniería" in text
    assert "preferences.sector" in text
    assert "en salud y psicología" in text


def test_expand_links_by_sector() -> None:
    text = _read("skills/expand/SKILL.md")
    assert "GitHub y Kaggle, en tecnología" in text
    for source in ("Behance", "ORCID", "Colegio profesional o registro oficial"):
        assert source in text


@pytest.mark.parametrize(
    ("relative", "field"),
    [
        ("skills/assess-fit/SKILL.md", "breakdown.credentials"),
        ("skills/generate-cv/SKILL.md", "breakdown.credentials.missing"),
        ("skills/generate-cover-letter/SKILL.md", "required_credentials"),
        ("roles/writer.md", "breakdown.credentials.covered[].profile_item"),
        ("roles/verifier.md", "required_credentials"),
    ],
)
def test_credentials_are_handled(relative: str, field: str) -> None:
    assert field in _read(relative), f"{relative} no trata los requisitos habilitantes"
