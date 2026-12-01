"""Las propuestas del perfil, cambio a cambio (fase 52.4): qué cambia, sin YAML ni ids, y la
sección con solo lo aceptado."""

import copy
from typing import Any

import pytest
import yaml

from app.core.config import REPO_ROOT
from app.services.profile_proposal_changes import ChangeChoice, apply, changes

EXAMPLE = yaml.safe_load((REPO_ROOT / "demo" / "profile.example.yaml").read_text(encoding="utf-8"))


def _section(name: str) -> Any:
    return copy.deepcopy(EXAMPLE[name])


def _by_field(found: list[Any]) -> dict[tuple[str, str | None], Any]:
    return {(c.kind, c.field): c for c in found}


def test_experience_changes_are_named_by_company_and_role_without_ids() -> None:
    before = _section("experience")
    after = copy.deepcopy(before)
    after[0]["role"] = "Senior Data Engineer"
    after[0]["achievements"][0]["text"] += " Con dbt."
    after[0]["achievements"][1]["skills"].append("dbt")
    after[0]["achievements"].append({"text": "Formé a dos personas nuevas."})
    del after[1]

    found = changes("experience", before, after)
    by = _by_field(found)
    assert len(found) == 5
    role = by[("modified", "role")]
    assert role.item == "Norte Consulting (ficticia) · Senior Data Engineer"
    assert (role.before, role.after, role.editable) == (
        "Data Engineer",
        "Senior Data Engineer",
        True,
    )
    text = by[("modified", "text")]
    assert text.within == "achievements" and text.editable
    chip = by[("added", "skills")]
    assert chip.chip and chip.after == "dbt" and not chip.editable
    added = by[("added", "achievements")]
    assert added.after == {"text": "Formé a dos personas nuevas."} and added.within is None
    removed = by[("removed", "experience")]
    assert removed.item == "DataGal (ficticia) · Junior Data Engineer"
    assert all("exp-" not in (c.item or "") for c in found)  # sin ids a la vista


def test_only_the_accepted_changes_are_applied_and_the_rest_stays() -> None:
    before = _section("experience")
    after = copy.deepcopy(before)
    after[0]["role"] = "Senior Data Engineer"
    after[0]["achievements"][1]["skills"].append("dbt")
    del after[1]
    found = {c.field: c.id for c in changes("experience", before, after)}

    result, accepted, discarded = apply(
        "experience",
        before,
        after,
        {
            found["role"]: ChangeChoice(accept=False),
            found["experience"]: ChangeChoice(accept=False),
        },
    )
    assert accepted == [found["skills"]] and sorted(discarded) == sorted(
        [found["role"], found["experience"]]
    )
    assert result[0]["role"] == "Data Engineer"
    assert "dbt" in result[0]["achievements"][1]["skills"]
    assert [item["id"] for item in result] == ["exp-norteconsulting", "exp-datagal"]


def test_an_accepted_text_can_be_corrected() -> None:
    before = _section("experience")
    after = copy.deepcopy(before)
    after[0]["achievements"][0]["text"] = "Texto del agente."
    change = changes("experience", before, after)[0]
    result, _, _ = apply(
        "experience", before, after, {change.id: ChangeChoice(value="  Texto corregido. ")}
    )
    assert result[0]["achievements"][0]["text"] == "Texto corregido."
    with pytest.raises(ValueError, match="vacío"):
        apply("experience", before, after, {change.id: ChangeChoice(value=" ")})


def test_skills_are_chips_matched_by_name_and_levels_are_not_free_text() -> None:
    before = _section("skills")
    after = copy.deepcopy(before)
    after[1]["level"] = "C+"
    after.append({"name": "dbt", "level": "C"})
    after.pop(0)
    by = _by_field(changes("skills", before, after))
    assert by[("added", "skills")].chip and by[("added", "skills")].item == "dbt"
    assert by[("removed", "skills")].item == "Python"
    level = by[("modified", "level")]
    assert level.item == "SQL" and not level.editable

    result, _, _ = apply(
        "skills", before, after, {by[("removed", "skills")].id: ChangeChoice(accept=False)}
    )
    assert result[0]["name"] == "Python"  # lo quitado que no se acepta vuelve a su sitio
    assert [s["name"] for s in result][-1] == "dbt"


def test_scalars_and_defaults_do_not_make_noise() -> None:
    before = _section("experience")
    after = copy.deepcopy(before)
    for experience in after:  # lo que `get_profile` rellena por defecto no es un cambio
        for achievement in experience["achievements"]:
            achievement.setdefault("nda", False)
            achievement.setdefault("metrics", None)
    assert changes("experience", before, after) == []
    headline = changes("headline", "Data Engineer", "Analytics Engineer")
    assert [(c.kind, c.field, c.before, c.after) for c in headline] == [
        ("modified", "headline", "Data Engineer", "Analytics Engineer")
    ]


def test_a_selection_from_another_proposal_or_editing_a_non_text_is_an_error() -> None:
    before = _section("skills")
    after = copy.deepcopy(before)
    after[0]["level"] = "C"
    level = changes("skills", before, after)[0]
    with pytest.raises(ValueError, match="no corresponde"):
        apply("skills", before, after, {'["#otra"]': ChangeChoice()})
    with pytest.raises(ValueError, match="no se puede editar"):
        apply("skills", before, after, {level.id: ChangeChoice(value="F")})


def test_new_items_without_id_keep_their_own_decision() -> None:
    before = _section("experience")[:1]
    after = copy.deepcopy(before)
    after.append(
        {"company": "Primera", "role": "Data Engineer", "start": "2020-01", "end": "2020-06"}
    )
    after.append(
        {"company": "Segunda", "role": "Data Engineer", "start": "2019-01", "end": "2019-06"}
    )
    first, second = changes("experience", before, after)
    assert first.id != second.id
    result, accepted, discarded = apply(
        "experience", before, after, {first.id: ChangeChoice(accept=False)}
    )
    assert (accepted, discarded) == ([second.id], [first.id])
    assert [item["company"] for item in result][1:] == ["Segunda"]


def test_a_list_with_items_without_key_is_one_change() -> None:
    before = [{"id": "", "text": "Uno."}, {"id": "", "text": "Dos."}]
    after = [{"id": "", "text": "Uno."}]
    found = changes("experience", before, after)
    assert len(found) == 1 and found[0].kind == "modified"
    result, _, _ = apply("experience", before, after, {found[0].id: ChangeChoice(accept=False)})
    assert result == before
