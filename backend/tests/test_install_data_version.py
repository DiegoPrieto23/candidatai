"""Los instaladores no ponen una versión anterior encima de datos que dejó una más nueva.

`install.ps1` e `install.sh` llevan el mismo código de Python (solo la biblioteca estándar) que lee
la versión de la base de datos y la busca en las migraciones de la app que se va a instalar. Aquí se
ejecuta ese código tal cual, sacado de cada instalador, en todos los sistemas."""

import re
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path

import pytest

from app.core import migrations
from app.core.config import REPO_ROOT

VERSIONS = REPO_ROOT / "backend" / "alembic" / "versions"
BLOCK = re.compile(r"^# >>> data-version-check\n(.*?)^# <<< data-version-check$", re.M | re.S)


def _snippet(installer: str) -> str:
    text = (REPO_ROOT / installer).read_text(encoding="utf-8").replace("\r\n", "\n")
    match = BLOCK.search(text)
    assert match, f"{installer} no lleva la comprobación de la versión de los datos"
    return match.group(1)


def test_both_installers_carry_the_same_check() -> None:
    assert _snippet("install.ps1") == _snippet("install.sh")


def test_it_knows_exactly_the_revisions_of_the_app() -> None:
    namespace: dict[str, object] = {"re": re}
    line = next(ln for ln in _snippet("install.sh").splitlines() if ln.startswith("pattern ="))
    exec(line, namespace)  # noqa: S102  (una línea de nuestro propio instalador)
    pattern = namespace["pattern"]
    assert isinstance(pattern, re.Pattern)
    found = {
        rev for path in VERSIONS.glob("*.py") for rev in pattern.findall(path.read_text("utf-8"))
    }
    assert found == migrations.known_revisions()


@pytest.fixture
def script(tmp_path: Path) -> Path:
    path = tmp_path / "check.py"
    path.write_text(_snippet("install.ps1"), encoding="utf-8")
    return path


def _check(script: Path, db: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603
        [sys.executable, "-I", str(script), str(db), str(VERSIONS)],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def _db_at(path: Path, revision: str) -> Path:
    with closing(sqlite3.connect(path)) as con, con:
        con.execute("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)")
        con.execute("INSERT INTO alembic_version VALUES (?)", (revision,))
    return path


def test_data_from_a_newer_version_stops_the_install(script: Path, tmp_path: Path) -> None:
    db = _db_at(tmp_path / "candidatai.db", "9999")
    before = db.read_bytes()
    result = _check(script, db)
    assert (result.returncode, result.stdout.strip()) == (3, "9999")
    assert db.read_bytes() == before  # solo lee


@pytest.mark.parametrize("revision", ["0001", "0049"])
def test_data_the_app_knows_lets_it_install(script: Path, tmp_path: Path, revision: str) -> None:
    result = _check(script, _db_at(tmp_path / "candidatai.db", revision))
    assert (result.returncode, result.stdout) == (0, "")


def test_without_data_or_without_a_version_it_installs(script: Path, tmp_path: Path) -> None:
    assert _check(script, tmp_path / "missing.db").returncode == 0
    empty = tmp_path / "empty.db"
    with closing(sqlite3.connect(empty)) as con, con:
        con.execute("CREATE TABLE t (x)")
    assert _check(script, empty).returncode == 0
