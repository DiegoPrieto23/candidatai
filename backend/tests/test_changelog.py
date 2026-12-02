"""`CHANGELOG.md`, `CHANGELOG.en.md` y las notas de release que salen de ellos (fase 25.6)."""

import importlib.util
import sys
import tomllib
from pathlib import Path
from types import ModuleType

import pytest

from app.core.config import REPO_ROOT


def _load_script() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "release_notes", REPO_ROOT / "scripts" / "release_notes.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["release_notes"] = module
    spec.loader.exec_module(module)
    return module


notes = _load_script()
CHANGELOG = (REPO_ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
CHANGELOG_EN = (REPO_ROOT / "CHANGELOG.en.md").read_text(encoding="utf-8")

GOOD = """# Changelog

## [Sin publicar]

### Añadido
- Algo nuevo.

## [0.2.0] - 2026-11-01

### Añadido
- Una cosa.

### Corregido
- Un fallo.

## [0.1.0] - 2026-10-16

### Añadido
- La primera.

[Sin publicar]: https://example.com/compare/v0.2.0...HEAD
[0.2.0]: https://example.com/compare/v0.1.0...v0.2.0
[0.1.0]: https://example.com/releases/tag/v0.1.0
"""

GOOD_EN = """# Changelog

## [Unreleased]

## [0.2.0] - 2026-11-01

### Added
- One thing.

### Fixed
- A bug.

## [0.1.0] - 2026-10-16

### Added
- The first one.

[Unreleased]: https://example.com/compare/v0.2.0...HEAD
[0.2.0]: https://example.com/compare/v0.1.0...v0.2.0
[0.1.0]: https://example.com/releases/tag/v0.1.0
"""


def test_the_changelog_has_the_expected_structure() -> None:
    assert notes.check(CHANGELOG) == []
    sections, _ = notes.parse(CHANGELOG)
    assert sections[0].name == "Sin publicar"
    # La primera release, 1.0.0, recoge todo lo anterior.
    first = next(s for s in sections if s.name == "1.0.0")
    for mark in ("OpenCode", "Personio", "expand", "cai stats story", "SHA-256", "Docker"):
        assert mark in first.text(), mark


def test_the_english_changelog_matches_the_spanish_one() -> None:
    assert notes.check(CHANGELOG_EN, notes.EN) == []
    assert notes.check_pair(CHANGELOG, CHANGELOG_EN) == []


def test_the_latest_version_is_the_one_in_pyproject() -> None:
    sections, _ = notes.parse(CHANGELOG)
    released = [s.name for s in sections if s.name != "Sin publicar"]
    pyproject = tomllib.loads((REPO_ROOT / "backend" / "pyproject.toml").read_text("utf-8"))
    assert released[0] == pyproject["project"]["version"]


def test_notes_for_a_tag_are_its_section() -> None:
    assert notes.check(GOOD) == []
    body = notes.notes_for("v0.2.0", GOOD)
    assert body == "### Añadido\n- Una cosa.\n\n### Corregido\n- Un fallo.\n"
    assert notes.notes_for("0.1.0", GOOD) == "### Añadido\n- La primera.\n"


@pytest.mark.parametrize(
    ("tag", "message"),
    [("v0.3.0", "no hay sección"), ("prueba", "versión semántica"), ("v1.2", "versión semántica")],
)
def test_notes_fail_without_a_section(tag: str, message: str) -> None:
    with pytest.raises(notes.ChangelogError, match=message):
        notes.notes_for(tag, GOOD)


@pytest.mark.parametrize(
    ("broken", "message"),
    [
        (GOOD.replace("## [Sin publicar]\n", ""), "primera sección"),
        (GOOD.replace("### Corregido", "### Arreglos"), "grupos desconocidos"),
        (GOOD.replace("## [0.2.0] - 2026-11-01", "## [0.0.9] - 2026-11-01"), "más nueva"),
        (GOOD.replace("[0.1.0]: https://example.com/releases/tag/v0.1.0\n", ""), "enlace"),
        (GOOD.replace("## [0.1.0] - 2026-10-16", "## 0.1.0"), "no es «## [Sin publicar]»"),
        (GOOD.replace("- Una cosa.\n", "").replace("- Un fallo.\n", ""), "ninguna entrada"),
    ],
)
def test_check_explains_what_is_wrong(broken: str, message: str) -> None:
    errors = notes.check(broken)
    assert any(message in error for error in errors), errors


def test_the_english_changelog_uses_its_own_headings() -> None:
    assert notes.check(GOOD_EN, notes.EN) == []
    assert notes.notes_for("v0.1.0", GOOD_EN, notes.EN) == "### Added\n- The first one.\n"
    errors = notes.check(GOOD_EN.replace("### Fixed", "### Corregido"), notes.EN)
    assert any("grupos desconocidos" in error for error in errors), errors


@pytest.mark.parametrize(
    ("broken_en", "message"),
    [
        (GOOD_EN.replace("## [0.1.0] - 2026-10-16", "## [0.1.0] - 2026-10-17"), "fecha"),
        (GOOD_EN.replace("- A bug.\n", "- A bug.\n- Another one.\n"), "entradas"),
        (GOOD_EN.replace("### Fixed\n- A bug.\n", ""), "entradas"),
        (
            GOOD_EN.replace("## [0.1.0] - 2026-10-16\n\n### Added\n- The first one.\n", ""),
            "mismas versiones",
        ),
    ],
)
def test_check_pair_finds_what_differs(broken_en: str, message: str) -> None:
    assert notes.check_pair(GOOD, GOOD_EN) == []
    errors = notes.check_pair(GOOD, broken_en)
    assert any(message in error for error in errors), errors


def test_check_pair_ignores_what_is_unreleased() -> None:
    """Lo que está sin publicar se traduce al publicar: mientras tanto, puede no coincidir."""
    unreleased_fix = GOOD_EN.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Fixed\n- X.\n")
    assert notes.check_pair(GOOD, unreleased_fix) == []


def test_release_notes_are_english_with_spanish_below() -> None:
    body = notes.release_notes("v0.2.0", GOOD, GOOD_EN)
    assert body.startswith("### Added\n- One thing.\n\n### Fixed\n- A bug.\n")
    assert "<details>\n<summary>Notas en español</summary>\n\n### Añadido\n- Una cosa." in body
    assert body.rstrip().endswith("</details>")


def test_cli_writes_the_notes_and_fails_without_section(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = tmp_path / "CHANGELOG.md"
    path.write_text(GOOD, encoding="utf-8")
    path_en = tmp_path / "CHANGELOG.en.md"
    path_en.write_text(GOOD_EN, encoding="utf-8")
    files = ["--changelog", str(path), "--changelog-en", str(path_en)]
    assert notes.main(["v0.2.0", *files]) == 0
    out = capsys.readouterr().out
    assert out.startswith("### Added\n- One thing.")
    assert "### Añadido\n- Una cosa." in out
    assert notes.main(["v0.3.0", *files]) == 1
    assert "no hay sección" in capsys.readouterr().err
    assert notes.main(["--check", *files]) == 0
    path_en.write_text(GOOD_EN.replace("- A bug.\n", ""), encoding="utf-8")
    assert notes.main(["--check", *files]) == 1
    assert "no coinciden" in capsys.readouterr().err


def test_the_api_and_the_mcp_server_show_the_version_in_pyproject() -> None:
    """La API y el servidor MCP la leen de los metadatos del paquete: si `pyproject.toml` cambia
    sin `uv sync`, enseñarían la vieja."""
    from app import VERSION

    pyproject = tomllib.loads((REPO_ROOT / "backend" / "pyproject.toml").read_text("utf-8"))
    assert pyproject["project"]["version"] == VERSION
