"""El perfil de ejemplo, el fichero sin importar y «Borrar perfil» (fase 52.2)."""

import shutil
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.agent_interface.errors import ToolError
from app.agent_interface.registry import CallContext
from app.agent_interface.runner import call_tool
from app.agent_interface.tools import TOOLS_BY_NAME
from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.config import DEMO_MARKER
from app.core.db import session_scope
from app.services import profile as profiles
from app.services import profile_editor, profile_proposals, profile_reset, profile_state, prompts
from tests.profile_support import EXAMPLE_NAME, OWN_NAME, own_profile_text, write_own_profile

MCP = CallContext(channel="mcp", client_name="test", audit=False)
JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}


def _write_example() -> Path:
    target = profiles.default_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(profiles.EXAMPLE_PATH, target)
    return target


def _hash(path: Path) -> str:
    return profile_editor.file_hash(path.read_bytes())


# --- Estado del fichero ------------------------------------------------------------------------


def test_the_state_of_the_file(isolated_env: Path, session: Session) -> None:
    assert profile_state.state(session).state == "missing"

    path = _write_example()
    current = profile_state.state(session)
    assert current.state == "example"
    assert {"personal.name", "personal.email", "headline"} <= set(current.example_fields)

    write_own_profile()
    assert profile_state.state(session).state == "not_imported"
    profiles.import_profile(session, path)
    assert profile_state.state(session).state == "ok"

    path.write_text("personal: [roto", encoding="utf-8")
    assert profile_state.state(session).state == "invalid"
    path.write_text("schema_version: 1\npersonal: {name: X}\n", encoding="utf-8")
    assert profile_state.state(session).state == "invalid"  # le falta casi todo


def test_a_mixed_profile_lists_what_is_still_from_the_example(
    isolated_env: Path, session: Session
) -> None:
    """Con un nombre propio, es el perfil de la persona, pero se dice qué sigue siendo del ejemplo:
    lo corto que puede ser de cualquiera («Python») no cuenta."""
    text = own_profile_text().replace("lucia.varela@example.com", "persona@example.org")
    profiles.default_path().parent.mkdir(parents=True, exist_ok=True)
    profiles.default_path().write_text(text, encoding="utf-8")
    current = profile_state.state(session)
    assert current.state == "not_imported"
    assert "personal.name" not in current.example_fields
    assert "personal.email" not in current.example_fields
    assert "personal.phone" in current.example_fields and "summary.es" in current.example_fields
    assert not any(field.startswith("skills") for field in current.example_fields)


def test_the_demo_profile_is_never_flagged(isolated_env: Path, session: Session) -> None:
    _write_example()
    (isolated_env / DEMO_MARKER).write_text("", encoding="utf-8")
    current = profile_state.state(session)
    assert current.state == "not_imported" and current.example_fields == []


def test_the_editor_tells_the_state(isolated_env: Path, session: Session) -> None:
    _write_example()
    editable = profile_editor.get_editable(session)
    assert editable.state == "example" and "personal.name" in editable.example_fields
    assert profile_editor.get_editable(session, isolated_env / "nada.yaml").state == "missing"


# --- Importarlo ----------------------------------------------------------------------------------


def test_import_the_file_that_was_changed_by_hand(isolated_env: Path, session: Session) -> None:
    path = write_own_profile()
    result = profile_reset.import_file(session, _hash(path))
    assert result.created and profile_state.state(session).state == "ok"
    assert profiles.current(session).profile.personal.name == OWN_NAME
    again = profile_reset.import_file(session, _hash(path))
    assert not again.created and again.profile_version_id == result.profile_version_id
    with pytest.raises(profile_editor.ProfileConflictError):
        profile_reset.import_file(session, "otro-hash")


def test_the_example_is_never_imported(isolated_env: Path, session: Session) -> None:
    path = _write_example()
    with pytest.raises(profile_reset.ProfileStateError, match="ejemplo"):
        profile_reset.import_file(session, _hash(path))
    with pytest.raises(profiles.ProfileNotFoundError):
        profiles.current(session)


# --- Lo que lee el agente ----------------------------------------------------------------------


def _get_profile(**args: Any) -> dict[str, Any]:
    result = call_tool(TOOLS_BY_NAME["get_profile"], args, MCP)
    return result.model_dump(mode="json")


def test_get_profile_reads_the_file_even_if_nobody_imported_it(isolated_env: Path) -> None:
    """Lo que bloqueaba «Importar información desde un CV»: el fichero estaba y no se importó."""
    migrations.upgrade()
    write_own_profile()
    profile = _get_profile(sections=["personal"])["profile"]
    assert profile["personal"]["name"] == OWN_NAME
    with session_scope() as session:
        version = profiles.current_version(session)
        assert version.origin == "agent"


def test_get_profile_explains_the_example_and_a_broken_file(isolated_env: Path) -> None:
    migrations.upgrade()
    with session_scope() as session:  # aunque una versión anterior esté importada
        profiles.import_profile(session, profiles.EXAMPLE_PATH)
    path = _write_example()
    with pytest.raises(ToolError) as exc:
        _get_profile()
    assert (
        "ejemplo" in exc.value.info.message and "propose_profile_create" in exc.value.info.message
    )
    assert "cai " not in exc.value.info.message

    path.write_text(own_profile_text().replace("headline:", "headlin:"), encoding="utf-8")
    with pytest.raises(ToolError) as exc:
        _get_profile()
    assert "«Mi perfil»" in exc.value.info.message and "cai " not in exc.value.info.message


def test_creating_from_a_cv_replaces_the_example_without_conflict(
    isolated_env: Path, session: Session
) -> None:
    """«Importar información desde un CV» con el perfil de ejemplo: se empieza de cero."""
    path = _write_example()
    with pytest.raises(profiles.ProfileNotFoundError, match="ejemplo"):
        profile_proposals.propose_change(session, "headline", "Analista", "Del CV.")
    minimal = profiles.MinimalProfile(
        name="Persona Nueva", headline="Analista", role="Data Analyst", seniority=["mid"]
    )
    prompt = profile_proposals.propose_create(session, minimal, "Del CV subido.")
    done = prompts.answer(session, prompt.id, "done", "save")
    assert done.proposal is not None and done.proposal.outcome == "saved"
    assert EXAMPLE_NAME not in path.read_text(encoding="utf-8")
    assert profiles.current(session).profile.personal.name == "Persona Nueva"
    backups = list((isolated_env / "backups").glob("profile-*/profile.yaml"))
    assert len(backups) == 1 and EXAMPLE_NAME in backups[0].read_text(encoding="utf-8")


# --- Sustituir el de ejemplo y borrar ----------------------------------------------------------


def test_remove_the_example_only_if_it_is(isolated_env: Path, session: Session) -> None:
    path = write_own_profile()
    with pytest.raises(profile_reset.ProfileStateError, match="Borrar perfil"):
        profile_reset.remove_example(session, _hash(path))
    assert path.exists()

    path = _write_example()
    result = profile_reset.remove_example(session, _hash(path))
    assert not path.exists() and result.backup.startswith("backups/profile-")
    assert (isolated_env / result.backup / "profile.yaml").is_file()
    assert profile_state.state(session).state == "missing"


def _own_profile_with_photo_and_history(isolated_env: Path, session: Session) -> Path:
    path = write_own_profile()
    profiles.import_profile(session, path)
    (isolated_env / "photo.png").write_bytes(b"png")
    (isolated_env / "photo-original.jpg").write_bytes(b"jpg")
    history = profile_editor.history_dir()
    history.mkdir(parents=True)
    (history / "20261130T000000000000Z.yaml").write_text("antes", encoding="utf-8")
    (isolated_env / "contexto").mkdir()
    (isolated_env / "contexto" / "narrativa.md").write_text("Se queda.", encoding="utf-8")
    return path


def test_erase_needs_the_name_and_the_current_file(isolated_env: Path, session: Session) -> None:
    path = _own_profile_with_photo_and_history(isolated_env, session)
    with pytest.raises(profile_reset.ProfileStateError, match="no coincide"):
        profile_reset.erase(session, "BORRAR", _hash(path))
    with pytest.raises(profile_editor.ProfileConflictError):
        profile_reset.erase(session, OWN_NAME, "otro-hash")
    assert path.exists() and (isolated_env / "photo.png").exists()


def test_erase_backs_up_and_removes_the_profile_but_keeps_the_rest(
    isolated_env: Path, session: Session
) -> None:
    path = _own_profile_with_photo_and_history(isolated_env, session)
    before = profiles.current_version(session).id
    result = profile_reset.erase(session, f"  {OWN_NAME.upper()} ", _hash(path))

    for gone in ("profile.yaml", "photo.png", "photo-original.jpg"):
        assert not (isolated_env / gone).exists(), gone
        assert (isolated_env / result.backup / gone).is_file(), gone
    assert not list(profile_editor.history_dir().glob("*.yaml"))
    assert (isolated_env / result.backup / "profile-history").is_dir()
    assert (isolated_env / "contexto" / "narrativa.md").exists()  # el contexto se queda

    # Las versiones siguen (los CVs las citan), pero ninguna es la vigente.
    assert profiles.get_version(session, before).profile.personal.name == OWN_NAME
    with pytest.raises(profiles.ProfileNotFoundError):
        profiles.current(session)
    assert profile_editor.get_editable(session).state == "missing"

    # El mismo perfil, otra vez: versión nueva, aunque sea igual que la de antes.
    path = write_own_profile()
    assert profile_state.state(session).state == "not_imported"
    again = profiles.import_profile(session, path)
    assert again.created and again.profile_version_id > before
    assert profiles.current(session).profile_version_id == again.profile_version_id


def test_an_unreadable_profile_is_erased_with_the_word(
    isolated_env: Path, session: Session
) -> None:
    path = profiles.default_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("personal: [roto", encoding="utf-8")
    assert profile_reset.confirm_word() is None
    with pytest.raises(profile_reset.ProfileStateError):
        profile_reset.erase(session, "Lucía", _hash(path))
    profile_reset.erase(session, "BORRAR", _hash(path))
    assert not path.exists()


# --- API ---------------------------------------------------------------------------------------


@pytest.fixture
def client(isolated_env: Path) -> Iterator[TestClient]:
    migrations.upgrade()
    with TestClient(create_app(), base_url="http://127.0.0.1:8000") as client:
        yield client


def test_the_api_imports_replaces_and_erases_only_from_the_ui(
    isolated_env: Path, client: TestClient
) -> None:
    path = _write_example()
    editable = client.get("/profile/editable", headers={"Origin": UI_ORIGIN}).json()
    assert editable["state"] == "example" and "personal.name" in editable["example_fields"]

    body = {"file_hash": _hash(path)}
    other_web = {"Origin": "https://otra-web.example", "Content-Type": "application/json"}
    for route in ("/profile/remove-example", "/profile/import-file", "/profile/erase"):
        sent = {**body, "confirm": EXAMPLE_NAME} if route.endswith("erase") else body
        assert client.post(route, json=sent, headers=other_web).status_code == 403, route
    assert path.exists()
    refused = client.post("/profile/import-file", json=body, headers=JSON)
    assert refused.status_code == 422 and "ejemplo" in refused.json()["error"]["message"]
    removed = client.post("/profile/remove-example", json=body, headers=JSON)
    assert removed.status_code == 200 and not path.exists()

    path = write_own_profile()
    imported = client.post("/profile/import-file", json={"file_hash": _hash(path)}, headers=JSON)
    assert imported.status_code == 200 and imported.json()["created"]

    erase = {"file_hash": _hash(path), "confirm": "otra persona"}
    assert client.post("/profile/erase", json=erase, headers=JSON).status_code == 422
    erase["confirm"] = OWN_NAME
    erased = client.post("/profile/erase", json=erase, headers=JSON)
    assert erased.status_code == 200 and "backups/profile-" in erased.json()["backup"]
    assert not client.get("/profile/editable", headers={"Origin": UI_ORIGIN}).json()["exists"]


# --- Nada de órdenes para el usuario -----------------------------------------------------------


def test_every_run_without_a_window_says_not_to_ask_for_commands() -> None:
    from app.services import agent_launch

    for lang, phrase in (("es", "Nunca pidas al usuario que ejecute órdenes"), ("en", "Never ask")):
        for note in (
            agent_launch.background_note(lang, can_ask=True),  # type: ignore[arg-type]
            agent_launch.background_note(lang, can_ask=False),  # type: ignore[arg-type]
            agent_launch.assistant_note(lang),  # type: ignore[arg-type]
        ):
            assert phrase in note, (lang, note)


def test_no_skill_asks_the_user_to_run_a_command() -> None:
    import re

    from app.core.config import REPO_ROOT

    asks = re.compile(
        r"(dile|pídele|pide(le)?|tell (them|the user)|ask (them|the user)) (que |to )?"
        r"(ejecute|ejecutar|run)\b",
        re.IGNORECASE,
    )
    for path in sorted((REPO_ROOT / ".agents").rglob("*.md")):
        text = path.read_text(encoding="utf-8")
        assert not asks.search(text), path


# --- Casos límite (revisión de la 52.2) --------------------------------------------------------


def test_after_erasing_neither_history_nor_diff_show_the_old_profile(
    isolated_env: Path, session: Session
) -> None:
    from app.services import profile_history

    path = write_own_profile()
    profiles.import_profile(session, path)
    profile_reset.erase(session, OWN_NAME, _hash(path))
    for read in (
        lambda: profile_history.list_versions(session),
        lambda: profiles.diff_last_two(session),
        lambda: profiles.get_public_profile(session),
    ):
        with pytest.raises(profiles.ProfileNotFoundError):
            read()


def test_a_photo_outside_the_data_folder_is_neither_copied_nor_deleted(
    isolated_env: Path, tmp_path: Path, session: Session
) -> None:
    outside = tmp_path / "fuera"
    outside.mkdir()
    (outside / "photo.png").write_bytes(b"png")
    path = write_own_profile()
    text = path.read_text(encoding="utf-8").replace(
        "cv:\n", f"cv:\n    photo_file: {(outside / 'photo.png').as_posix()}\n", 1
    )
    path.write_text(text, encoding="utf-8")
    result = profile_reset.erase(session, OWN_NAME, _hash(path))
    assert (outside / "photo.png").exists() and not path.exists()
    assert not (isolated_env / result.backup / "photo.png").exists()


def test_odd_files_do_not_break_the_page_or_the_erase(isolated_env: Path, session: Session) -> None:
    path = profiles.default_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("personal: [Lucía, Varela]\n", encoding="utf-8")
    assert profile_reset.confirm_word(path) is None
    path.write_bytes(b"personal:\n  name: \xff\xfe\n")
    assert profile_state.state(session).state == "invalid"
    assert profile_reset.confirm_word(path) is None
    assert profile_editor.get_editable(session).erase_confirm is None
    profile_reset.erase(session, "DELETE", _hash(path))
    assert not path.exists()


def test_the_editor_gives_the_word_to_type(isolated_env: Path, session: Session) -> None:
    write_own_profile()
    assert profile_editor.get_editable(session).erase_confirm == OWN_NAME


def test_an_import_made_for_the_agent_is_recorded(isolated_env: Path, session: Session) -> None:
    from sqlalchemy import select

    from app.models import ProfileEdit

    write_own_profile()
    profile_reset.ensure_current(session)
    actions = list(session.scalars(select(ProfileEdit.action)))
    assert actions == ["import"]
    profile_reset.ensure_current(session)  # ya al día: nada más
    assert list(session.scalars(select(ProfileEdit.action))) == ["import"]
