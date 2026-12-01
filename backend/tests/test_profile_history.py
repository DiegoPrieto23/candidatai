"""Historial de «Mi perfil» (fase 44.6): cambios por bloques entre versiones, lista y restaurar."""

import copy
import shutil
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import UI_ORIGIN
from app.api.main import create_app
from app.core import migrations
from app.core.config import REPO_ROOT
from app.core.db import session_scope
from app.models import AgentRun, ProfileAction, ProfileEdit, ProfileVersion
from app.models.base import utcnow
from app.schemas.profile import CandidateProfile
from app.services import profile as profiles
from app.services import profile_editor as editor
from app.services import profile_history as history

EXAMPLE = REPO_ROOT / "demo" / "profile.example.yaml"
JSON = {"Origin": UI_ORIGIN, "Content-Type": "application/json"}
LOCAL = "http://127.0.0.1:8000"


def _base() -> dict[str, Any]:
    return profiles.load_from_yaml(EXAMPLE).model_dump(mode="json")


def _changes(old: dict[str, Any], new: dict[str, Any]) -> list[dict[str, Any]]:
    return [c.model_dump(exclude_defaults=True) for c in history.compare(old, new)]


def _other_level(level: str) -> str:
    return "B" if level != "B" else "F"


# --- Comparación -----------------------------------------------------------------------------


def test_same_data_has_no_changes() -> None:
    assert history.compare(_base(), _base()) == []


def test_a_field_change_says_before_and_after_in_its_block() -> None:
    old, new = _base(), _base()
    new["headline"] = "Data Engineer · Python"
    new["summary"]["en"] = "Data engineer."
    new["personal"]["city"] = "Vigo"
    [change] = _changes(old, new)
    assert change["block"] == "personal" and change["kind"] == "changed"
    paths = {tuple(f["path"]): (f.get("before"), f.get("after")) for f in change["fields"]}
    assert paths[("headline",)] == (old["headline"], "Data Engineer · Python")
    assert paths[("summary", "en")] == (old["summary"]["en"], "Data engineer.")
    assert paths[("city",)] == (old["personal"]["city"], "Vigo")


def test_an_education_title_by_language_is_named_by_its_text() -> None:
    """Fase 49.5: el título por idioma no sale como diccionario en el nombre del elemento."""
    old, new = _base(), _base()
    new["education"][0]["title"]["en"] = "BSc in Data Engineering"
    [change] = _changes(old, new)
    label = "Grado en Ciencia e Ingeniería de Datos · Universidad ficticia de Galicia"
    assert change["label"] == label
    assert change["fields"] == [
        {
            "path": ["title", "en"],
            "before": "BSc in Data Science and Engineering",
            "after": "BSc in Data Engineering",
        }
    ]


def test_a_plain_title_that_gets_its_two_languages_is_one_change() -> None:
    old, new = _base(), _base()
    old["education"][0]["title"] = "Grado en Ciencia e Ingeniería de Datos"
    [change] = _changes(old, new)
    assert change["kind"] == "changed" and "{" not in change["label"]
    assert ["title", "en"] in [f["path"] for f in change["fields"]]


def test_skills_are_matched_by_name_added_removed_and_changed() -> None:
    old, new = _base(), _base()
    first, second = old["skills"][0], old["skills"][1]
    new["skills"] = [s for s in new["skills"] if s["name"] != second["name"]]
    new["skills"][0] = {**first, "level": _other_level(first["level"])}
    new["skills"].append({"name": "Rust", "level": "B", "category": None})
    changes = _changes(old, new)
    by_kind = {(c["kind"], c["label"]): c for c in changes}
    changed = by_kind[("changed", first["name"])]
    assert changed["fields"] == [
        {"path": ["level"], "before": first["level"], "after": _other_level(first["level"])}
    ]
    # Sin «Nombre: Rust»: ya es el nombre del elemento.
    assert by_kind[("added", "Rust")]["fields"] == [{"path": ["level"], "after": "B"}]
    removed = by_kind[("removed", second["name"])]
    assert {"path": ["level"], "before": second["level"]} in removed["fields"]
    assert {c["block"] for c in changes} == {"skills"}


def test_reordering_is_a_move_not_a_remove_and_add() -> None:
    old, new = _base(), _base()
    new["skills"].insert(0, new["skills"].pop(2))  # la tercera, primera
    [change] = _changes(old, new)
    assert change["kind"] == "moved"
    assert change["label"] == old["skills"][2]["name"]
    assert change["position"] == (3, 1)
    assert "fields" not in change


def test_a_moved_and_edited_item_counts_as_changed() -> None:
    old, new = _base(), _base()
    moved = new["skills"].pop(2)
    new["skills"].insert(0, {**moved, "category": "Otra"})
    [change] = _changes(old, new)
    assert change["kind"] == "changed" and change["position"] == (3, 1)


def test_nested_achievements_are_their_own_changes_under_their_experience() -> None:
    old, new = _base(), _base()
    job = new["experience"][1]
    before_text = job["achievements"][0]["text"]
    job["achievements"][0]["text"] = "Texto nuevo."
    job["achievements"].append({"id": "a99", "text": "Logro nuevo.", "skills": ["Python"]})
    del job["achievements"][1]
    changes = _changes(old, new)
    parent = f"{job['role']} · {job['company']}"
    assert all(c["block"] == "experience" for c in changes)
    assert all(c["parent"] == parent and c["within"] == "achievements" for c in changes)
    assert [c["kind"] for c in changes] == ["changed", "added", "removed"]
    assert changes[0]["fields"] == [
        {"path": ["text"], "before": before_text, "after": "Texto nuevo."}
    ]
    # Sin el id a la vista: es interno.
    assert changes[1]["fields"] == [
        {"path": ["text"], "after": "Logro nuevo."},
        {"path": ["skills"], "added": ["Python"]},
    ]


def test_lists_of_words_say_what_came_in_and_what_went_out() -> None:
    old, new = _base(), _base()
    roles = new["preferences"]["roles"]
    gone = roles.pop(0)
    roles.append("Ingeniería de plataformas")
    new["basic_skills"] = [*old["basic_skills"], "Kafka"]
    changes = _changes(old, new)
    search = next(c for c in changes if c["block"] == "search")
    assert search["fields"] == [
        {"path": ["roles"], "added": ["Ingeniería de plataformas"], "removed": [gone]}
    ]
    skills = next(c for c in changes if c["block"] == "skills")
    assert skills["fields"] == [{"path": ["basic_skills"], "added": ["Kafka"]}]


def test_cv_and_letter_preferences_go_to_their_own_blocks() -> None:
    old, new = _base(), _base()
    new["preferences"]["cv"]["max_pages"] = 3
    new["preferences"]["cv"]["photo_policy"]["by_country"]["FR"] = False
    letter_before = old["preferences"].get("cover_letter") or {}
    new["preferences"]["cover_letter"] = {**letter_before, "tone": "seco"}
    changes = _changes(old, new)
    cv = next(c for c in changes if c["block"] == "cv")
    paths = {tuple(f["path"]): f for f in cv["fields"]}
    assert paths[("max_pages",)]["after"] == 3
    assert paths[("photo_policy", "by_country", "FR")] == {
        "path": ["photo_policy", "by_country", "FR"],
        "after": False,
    }
    letter = next(c for c in changes if c["block"] == "letter")
    assert [f["path"] for f in letter["fields"]] == [["tone"]]
    assert letter["fields"][0]["after"] == "seco"


def test_private_only_says_it_changed() -> None:
    old, new = _base(), _base()
    new["private"] = {"salary_floor_eur": 99999}
    [change] = history.compare(old, new)
    assert change.block == "private" and change.hidden and change.fields == []
    assert "99999" not in change.model_dump_json()


def test_blocks_follow_the_editor_order_and_are_counted() -> None:
    old, new = _base(), _base()
    new["preferences"]["cv"]["max_pages"] = 3
    for skill in new["skills"][:2]:
        skill["level"] = _other_level(skill["level"])
    new["headline"] = "Otro"
    changes = history.compare(old, new)
    assert history.blocks_of(changes) == ["personal", "skills", "cv"]
    assert [(c.block, c.changes) for c in history.summarize(changes)] == [
        ("personal", 1),
        ("skills", 2),
        ("cv", 1),
    ]


# --- Acciones, origen y restaurar ------------------------------------------------------------


@pytest.fixture
def path(isolated_env: Path, session: Session) -> Path:
    target = isolated_env / "profile.yaml"
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(EXAMPLE, target)
    profiles.import_profile(session, target, origin="agent")
    session.commit()
    return target


def _hash(path: Path) -> str:
    return editor.file_hash(path.read_bytes())


def _save_headline(session: Session, path: Path, text: str, **kw: Any) -> None:
    editor.save_section(session, "headline", text, _hash(path), path=path, **kw)


def _bump_skill(session: Session, path: Path, **kw: Any) -> list[dict[str, Any]]:
    skills = copy.deepcopy(yaml.safe_load(path.read_text(encoding="utf-8"))["skills"])
    skills[0]["level"] = _other_level(skills[0]["level"])
    editor.save_section(session, "skills", skills, _hash(path), path=path, **kw)
    return skills


def _run(session: Session, action: str = "import-profile-from-cv") -> int:
    row = AgentRun(
        action=action,
        agent="claude",
        status="running",
        prompt="-",
        command=["claude"],
        unset_env=[],
        output_format="stream-json",
        progress=[],
        questions=[],
        cancel_requested=False,
    )
    session.add(row)
    session.flush()
    return row.id


def _age_last_action(session: Session, minutes: int) -> None:
    """Como si la última acción hubiera terminado hace `minutes` minutos."""
    action = session.scalars(select(ProfileAction).order_by(ProfileAction.id.desc())).first()
    assert action is not None
    action.updated_at = utcnow() - timedelta(minutes=minutes)
    session.flush()


def test_each_version_keeps_where_it_came_from(session: Session, path: Path) -> None:
    _save_headline(session, path, "Uno")
    editor.undo_last(session, _hash(path), path=path)
    origins = list(session.scalars(select(ProfileVersion.origin).order_by(ProfileVersion.id)))
    assert origins == ["agent", "ui", "undo"]


def test_saves_in_a_row_are_one_entry_with_every_section(session: Session, path: Path) -> None:
    _save_headline(session, path, "Uno")
    _bump_skill(session, path)
    _save_headline(session, path, "Dos")
    page = history.list_actions(session)
    assert [a.kind for a in page.actions] == ["manual", "agent"]
    saved = page.actions[0]
    assert saved.versions == 3 and saved.current
    assert [(s.block, s.changes) for s in saved.summary] == [("personal", 1), ("skills", 1)]
    assert saved.created_at <= saved.updated_at


def test_a_manual_save_after_the_window_is_a_new_entry(session: Session, path: Path) -> None:
    _save_headline(session, path, "Uno")
    _age_last_action(session, 6)
    _save_headline(session, path, "Dos")
    assert [a.kind for a in history.list_actions(session).actions] == ["manual", "manual", "agent"]


def test_one_agent_run_is_one_entry_however_long_it_takes(session: Session, path: Path) -> None:
    run_id = _run(session)
    _save_headline(session, path, "Uno", origin="agent", run_id=run_id)
    _age_last_action(session, 30)  # el usuario tardó en contestar la segunda propuesta
    _bump_skill(session, path, origin="agent", run_id=run_id)
    first = history.list_actions(session).actions[0]
    assert (first.kind, first.versions) == ("cv_import", 2)
    # Otra ejecución, aunque sea seguida, es otra entrada; una que no trae un CV, «agent».
    other = _run(session, action="improve-profile-item")
    _save_headline(session, path, "Dos", origin="agent", run_id=other)
    assert [a.kind for a in history.list_actions(session).actions] == [
        "agent",
        "cv_import",
        "agent",
    ]


def test_a_run_interrupted_by_a_manual_save_starts_a_new_entry(
    session: Session, path: Path
) -> None:
    """«Deshacer» vuelve a como estaba antes de la acción: solo se agrupa lo que va seguido."""
    run_id = _run(session)
    _save_headline(session, path, "Uno", origin="agent", run_id=run_id)
    _bump_skill(session, path)
    _save_headline(session, path, "Dos", origin="agent", run_id=run_id)
    kinds = [a.kind for a in history.list_actions(session).actions]
    assert kinds == ["cv_import", "manual", "cv_import", "agent"]


def test_the_agent_without_a_run_groups_by_time(session: Session, path: Path) -> None:
    _save_headline(session, path, "Uno", origin="agent")  # la del fixture es de hace un momento
    assert [a.versions for a in history.list_actions(session).actions] == [2]
    _age_last_action(session, 11)
    _save_headline(session, path, "Dos", origin="agent")
    assert [a.versions for a in history.list_actions(session).actions] == [1, 2]


def test_restoring_and_undoing_are_always_their_own_entry(session: Session, path: Path) -> None:
    first = history.list_actions(session).actions[0]
    _save_headline(session, path, "Uno")
    editor.restore_version(session, first.version_id, _hash(path), path=path)
    _save_headline(session, path, "Dos")
    editor.undo_last(session, _hash(path), path=path)
    kinds = [a.kind for a in history.list_actions(session).actions]
    assert kinds == ["undo", "manual", "restore", "manual", "agent"]


def test_an_accepted_proposal_goes_to_its_run(session: Session, path: Path) -> None:
    from app.services import profile_proposals
    from tests.profile_support import write_own_profile

    assert path == profiles.default_path()
    profiles.import_profile(session, write_own_profile(path), origin="ui")  # no el de ejemplo
    run_id = _run(session)
    for text in ("Uno", "Dos"):
        prompt = profile_proposals.propose_change(session, "headline", text, "Del CV", run_id)
        profile_proposals.decide(session, prompt, "save", None)
        assert (prompt.answers or {}).get("outcome") == "saved"
    latest = history.list_actions(session).actions[0]
    assert (latest.kind, latest.versions) == ("cv_import", 2)
    origins = session.scalars(select(ProfileVersion.origin).order_by(ProfileVersion.id.desc()))
    assert list(origins)[:2] == ["agent", "agent"]


@pytest.mark.usefixtures("separate_profile_actions")
def test_the_list_goes_newest_first_with_what_changed(session: Session, path: Path) -> None:
    _save_headline(session, path, "Uno")
    _save_headline(session, path, "Dos")
    page = history.list_actions(session)
    assert [a.kind for a in page.actions] == ["manual", "manual", "agent"]
    newest, _, first = page.actions
    assert newest.current and not newest.restorable
    assert [(s.block, s.changes) for s in newest.summary] == [("personal", 1)]
    assert first.first and first.summary == [] and first.restorable
    assert not page.has_more


@pytest.mark.usefixtures("separate_profile_actions")
def test_the_list_comes_in_pages(session: Session, path: Path) -> None:
    for n in range(4):
        _save_headline(session, path, f"Titular {n}")
    page = history.list_actions(session, limit=2)
    assert len(page.actions) == 2 and page.has_more
    assert not page.actions[1].first
    rest = history.list_actions(session, offset=4, limit=2)
    assert [a.first for a in rest.actions] == [True] and not rest.has_more


def test_the_detail_has_changes_restore_blocks_and_the_technical_diff(
    session: Session, path: Path
) -> None:
    first = history.list_actions(session).actions[0]
    _save_headline(session, path, "Uno")
    _bump_skill(session, path)
    latest = history.list_actions(session).actions[0]
    detail = history.action_changes(session, latest.id)
    assert detail.previous_id == first.version_id and detail.current
    assert [c.block for c in detail.changes] == ["personal", "skills"]
    assert detail.restore_blocks == []
    assert "+headline: Uno" in detail.technical_diff and "level" in detail.technical_diff
    old = history.action_changes(session, first.id)
    assert old.changes == [] and old.technical_diff == "" and old.restorable
    assert old.restore_blocks == ["personal", "skills"]
    with pytest.raises(profiles.ProfileNotFoundError):
        history.action_changes(session, 999)


def test_restoring_writes_only_what_changed_and_can_be_undone(session: Session, path: Path) -> None:
    original = path.read_text(encoding="utf-8")
    first = history.list_actions(session).actions[0]
    _save_headline(session, path, "Uno")
    skills = _bump_skill(session, path)

    result = editor.restore_version(session, first.version_id, _hash(path), path=path)

    assert result.blocks == ["personal", "skills"]
    restored = path.read_text(encoding="utf-8")
    assert yaml.safe_load(restored) == yaml.safe_load(original)
    comments = [line for line in original.splitlines() if line.lstrip().startswith("#")]
    assert comments == [line for line in restored.splitlines() if line.lstrip().startswith("#")]
    assert result.file_hash == _hash(path)
    newest = session.scalars(select(ProfileVersion).order_by(ProfileVersion.id.desc())).first()
    assert newest is not None and newest.id == result.profile_version_id
    assert newest.origin == "restore"
    edit = session.scalars(select(ProfileEdit).order_by(ProfileEdit.id.desc())).first()
    assert edit is not None and edit.action == "restore"

    editor.undo_last(session, _hash(path), path=path)  # deshace la restauración
    assert yaml.safe_load(path.read_text(encoding="utf-8"))["skills"] == skills


def test_restoring_only_one_section_leaves_the_rest_as_it_is(session: Session, path: Path) -> None:
    original = yaml.safe_load(path.read_text(encoding="utf-8"))
    first = history.list_actions(session).actions[0]
    _save_headline(session, path, "Uno")
    _bump_skill(session, path)

    result = editor.restore_version(
        session, first.version_id, _hash(path), path=path, blocks=["skills"]
    )

    assert result.blocks == ["skills"]
    now = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert now["skills"] == original["skills"] and now["headline"] == "Uno"
    assert history.list_actions(session).actions[0].kind == "restore"


def test_with_blocks_takes_the_parts_of_preferences_apart() -> None:
    now, old = _base(), _base()
    old["preferences"]["cv"] = {**(old["preferences"].get("cv") or {}), "max_pages": 1}
    old["preferences"]["roles"] = ["Otro puesto"]
    old["headline"] = "Antes"
    cv_only = history.with_blocks(now, old, ["cv"])
    assert cv_only["preferences"]["cv"] == old["preferences"]["cv"]
    assert cv_only["preferences"]["roles"] == now["preferences"]["roles"]
    assert cv_only["headline"] == now["headline"]
    search = history.with_blocks(now, old, ["search", "personal"])
    assert search["preferences"]["roles"] == ["Otro puesto"]
    assert search["preferences"]["cv"] == now["preferences"]["cv"]
    assert search["headline"] == "Antes"


def test_with_blocks_covers_every_block_of_the_history() -> None:
    """Un bloque nuevo en el historial tiene que poder restaurarse por separado."""
    from typing import get_args

    now = _base()
    source = copy.deepcopy(now)
    source["headline"] = "Otro"
    source["summary"] = {"es": "Otro resumen"}
    source["experience"] = []
    source["projects"] = []
    source["education"] = []
    source["certifications"] = []
    source["extra_sections"] = [{"id": "x", "title": "Otra", "items": ["a"]}]
    source["languages"] = [{"language": "Klingon", "level": "A1"}]
    source["skills"] = [{"name": "Cobol", "level": "B"}]
    source["stories"] = []
    source["private"] = {"salary_floor_eur": 12345}
    prefs = source["preferences"]
    prefs["cv"] = {**(prefs.get("cv") or {}), "max_pages": 1}
    prefs["cover_letter"] = {"tone": "otro"}
    prefs["roles"] = ["Otro puesto"]
    for block in get_args(history.Block):
        restored = history.with_blocks(now, source, [block])
        assert restored != now, block


def _undo_ready(session: Session, path: Path) -> list[Path]:
    return sorted(editor.history_dir().glob("*.yaml")) if editor.history_dir().exists() else []


def test_an_action_that_started_without_a_copy_takes_it_on_its_first_save(
    session: Session, path: Path
) -> None:
    """«Importarlo» o `cai profile import` empiezan una acción sin escribir el fichero: el primer
    guardado que se suma deja la copia, y deshacer vuelve a ese punto, no a una copia anterior."""
    _save_headline(session, path, "Viejo")  # una acción anterior, con su copia
    _age_last_action(session, 30)
    text = path.read_text(encoding="utf-8").replace("headline: Viejo", "headline: Importado")
    path.write_text(text, encoding="utf-8")
    profiles.import_profile(session, path, origin="ui")  # como «Importarlo»: sin copia
    assert len(_undo_ready(session, path)) == 1
    _bump_skill(session, path)  # se suma a esa acción y deja su copia
    assert len(_undo_ready(session, path)) == 2
    assert history.list_actions(session).actions[0].versions == 2
    editor.undo_last(session, _hash(path), path=path)
    assert profiles.load_from_yaml(path).headline == "Importado"


def test_a_save_that_changes_no_data_leaves_no_copy(session: Session, path: Path) -> None:
    """Solo comentarios o formato: sin versión ni acción, la copia se quita; si no, la siguiente
    copia ya no sería la de antes de la acción."""
    backup = editor._backup(path.read_bytes())
    same = profiles.ImportResult(profile_version_id=1, created=False, content_hash="x")
    editor._settle_backup(session, backup, same)
    assert not backup.exists()


def test_creating_the_profile_from_a_cv_and_its_sections_are_one_entry(
    isolated_env: Path, session: Session
) -> None:
    from app.services.profile import MinimalProfile

    target = profiles.default_path()
    run_id = _run(session, action="create-profile")
    minimal = MinimalProfile(
        name="Candidata de Prueba", headline="Data Engineer", role="Data Engineer",
        seniority=["mid"],
    )  # fmt: skip
    editor.create_profile(session, minimal, origin="agent", run_id=run_id)
    _save_headline(session, target, "Data Engineer senior", origin="agent", run_id=run_id)
    summary = {"es": "Resumen desde el CV."}
    editor.save_section(session, "summary", summary, _hash(target), origin="agent", run_id=run_id)
    [entry] = history.list_actions(session).actions
    assert (entry.kind, entry.versions, entry.first) == ("cv_import", 3, True)
    editor.undo_last(session, _hash(target), path=target)  # vuelve a como quedó al crearlo
    assert profiles.load_from_yaml(target).headline == "Data Engineer"


def test_restoring_a_default_that_the_file_did_not_have(session: Session, path: Path) -> None:
    """`_merge` no escribe `false` en una clave nueva: la restauración tiene que quedar igual."""
    first = history.list_actions(session).actions[0]
    experience = copy.deepcopy(yaml.safe_load(path.read_text(encoding="utf-8"))["experience"])
    experience[0]["achievements"][0]["nda"] = True
    editor.save_section(session, "experience", experience, _hash(path), path=path)
    editor.restore_version(session, first.version_id, _hash(path), path=path)
    restored = profiles.load_from_yaml(path).model_dump(mode="json")
    version = session.get(ProfileVersion, first.version_id)
    assert version is not None
    assert restored == CandidateProfile.model_validate(version.data).model_dump(mode="json")


def test_restoring_needs_the_hash_the_ui_read(session: Session, path: Path) -> None:
    first = history.list_actions(session).actions[0]
    _save_headline(session, path, "Uno")
    with pytest.raises(editor.ProfileConflictError):
        editor.restore_version(session, first.version_id, "otro", path=path)


def test_an_old_version_that_no_longer_validates_is_not_restorable(
    session: Session, path: Path
) -> None:
    first = session.scalars(select(ProfileVersion)).one()
    first.data = {**first.data, "headline": ""}  # con el esquema de hoy no valida
    session.flush()
    _save_headline(session, path, "Uno")
    assert not history.list_actions(session).actions[1].restorable
    with pytest.raises(profiles.ProfileValidationError):
        editor.restore_version(session, first.id, _hash(path), path=path)


def test_the_api_lists_shows_and_restores(isolated_env: Path) -> None:
    migrations.upgrade()
    target = isolated_env / "profile.yaml"
    shutil.copyfile(EXAMPLE, target)
    with session_scope() as session:
        profiles.import_profile(session, target, origin="agent")
    with TestClient(create_app(), base_url=LOCAL) as client:
        state = client.get("/profile/editable").json()
        body = {"file_hash": state["file_hash"], "content": "Uno"}
        assert client.put("/profile/sections/headline", json=body, headers=JSON).status_code == 200
        page = client.get("/profile/history").json()
        assert [a["kind"] for a in page["actions"]] == ["manual", "agent"]
        first = page["actions"][1]["id"]
        detail = client.get(f"/profile/history/{first}").json()
        assert detail["restorable"] and detail["restore_blocks"] == ["personal"]
        file_hash = client.get("/profile/editable").json()["file_hash"]
        restored = client.post(
            f"/profile/history/{first}/restore",
            json={"file_hash": file_hash, "blocks": ["personal"]},
            headers=JSON,
        )
        assert restored.status_code == 200, restored.text
        assert restored.json()["blocks"] == ["personal"]
        assert client.get("/profile/history").json()["actions"][0]["kind"] == "restore"
        assert client.get("/profile/history/999").status_code == 404
        bad = client.post(
            f"/profile/history/{first}/restore",
            json={"file_hash": file_hash, "blocks": ["nada"]},
            headers=JSON,
        )
        assert bad.status_code == 422


def test_restoring_one_section_leaves_the_rest_of_the_file_byte_for_byte(
    session: Session, path: Path
) -> None:
    original = path.read_text(encoding="utf-8")
    first = history.list_actions(session).actions[0]
    _save_headline(session, path, "Uno")
    editor.restore_version(session, first.version_id, _hash(path), path=path)
    assert path.read_text(encoding="utf-8") == original


def test_empty_values_repeated_names_and_a_field_equal_to_the_name() -> None:
    old, new = _base(), _base()
    old["personal"]["github"] = None
    new["personal"].pop("github", None)  # None y ausente: lo mismo
    old["personal"]["mobility"] = ""
    new["personal"]["mobility"] = None
    assert history.compare(old, new) == []

    # Dos con el mismo nombre: se emparejan en orden, sin mezclarse.
    old["skills"] = [{"name": "Go", "level": "B"}, {"name": "Go", "level": "C"}]
    new["skills"] = [{"name": "Go", "level": "B"}, {"name": "Go", "level": "F"}]
    [change] = _changes(old, new)
    assert change["fields"] == [{"path": ["level"], "before": "C", "after": "F"}]

    # Solo se omite el campo que da el nombre; otro con el mismo texto se queda.
    new["skills"].append({"name": "Datos", "level": "B", "category": "Datos"})
    added = next(c for c in _changes(old, new) if c["kind"] == "added")
    assert [f["path"] for f in added["fields"]] == [["level"], ["category"]]
