"""Lo que cambia una propuesta del perfil, cambio a cambio (fase 52.4).

El agente propone una sección entera; aquí se compara con la que hay y se parte en cambios que se
leen sin YAML ni ids: un elemento añadido o quitado (una experiencia, un logro, una skill), un
campo modificado (el rol, el texto de un logro) o un valor de una lista (una skill de un logro,
que la UI pinta como chip). Cada cambio tiene un `id` estable (su ruta en JSON), y el usuario
acepta, edita o descarta cada uno.

`apply` arma la sección final con lo aceptado sobre la que hay: lo descartado se queda como
estaba, los elementos quitados que no se aceptan siguen en su sitio y lo demás sigue el orden de
la propuesta. La validación la hace después el guardado de «Mi perfil», como siempre.

Las listas se emparejan por `id` (experiencia, logros, proyectos…), las skills por su nombre y los
idiomas por el idioma. Una lista de objetos sin clave se compara entera (un solo cambio).
"""

import json
from collections.abc import Callable
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

MAX_EDITED = 5000
ChangeKind = Literal["added", "removed", "modified"]


class _Missing:
    def __repr__(self) -> str:  # pragma: no cover - solo para depurar
        return "MISSING"


MISSING: Any = _Missing()

# Las listas de objetos que se emparejan por un campo que no es el `id`.
_KEYS_BY_FIELD = {"skills": "name", "languages": "language"}
# Solo los textos libres se corrigen aquí; lo demás (fechas, niveles, enlaces, valores de una
# lista cerrada, el correo y el teléfono) se acepta o se descarta.
_EDITABLE = frozenset(
    {
        "text", "context", "role", "company", "city", "headline", "es", "en", "name", "title",
        "center", "issuer", "situation", "task", "action", "result", "metrics", "availability",
        "mobility", "profile_location", "regional", "category", "language",
    }
)  # fmt: skip
# Qué campo nombra un elemento de primer nivel.
_ITEM_LABEL: dict[str, tuple[str, ...]] = {
    "experience": ("company", "role"),
    "projects": ("name",),
    "education": ("title", "center"),
    "certifications": ("name", "issuer"),
    "extra_sections": ("title",),
    "stories": ("title",),
    "skills": ("name",),
    "languages": ("language",),
}


class ProposalChange(BaseModel):
    """Un cambio de una propuesta, para leerlo y decidir sobre él."""

    id: str  # la ruta en JSON: estable entre la propuesta y la decisión
    section: str | None
    kind: ChangeKind
    item: str | None = None  # el elemento de primer nivel, por su nombre («Acme · Data Engineer»)
    within: str | None = None  # la lista anidada donde está («achievements»), si la hay
    # El elemento anidado que cambia (el texto de un logro, recortado), para saber cuál es.
    detail: str | None = None
    field: str | None = None  # el campo (`role`, `text`) o la lista del elemento (`achievements`)
    chip: bool = False  # un valor de una lista de textos (skills de un logro…)
    before: Any = None
    after: Any = None
    editable: bool = False  # un texto: se puede corregir antes de guardarlo


class ChangeChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")

    accept: bool = True
    # El texto corregido, solo en un cambio `editable`.
    value: str | None = Field(default=None, max_length=MAX_EDITED)


def _norm(value: Any) -> Any:
    """Para comparar: sin vacíos ni `false` (los valores por defecto) y los escalares como texto."""
    if isinstance(value, dict):
        items = {k: _norm(v) for k, v in value.items()}
        return {k: v for k, v in items.items() if v is not MISSING}
    if isinstance(value, list):
        items = [_norm(v) for v in value]
        return [v for v in items if v is not MISSING] or MISSING
    if value is None or value is False or value is MISSING:
        return MISSING
    if isinstance(value, str):
        return value.strip() or MISSING
    return str(value)


def _same(before: Any, after: Any) -> bool:
    nb, na = _norm(before), _norm(after)
    if nb is MISSING or na is MISSING:
        return nb is na
    return bool(nb == na)


def _present(value: Any) -> bool:
    return _norm(value) is not MISSING


def _text(value: Any) -> str:
    if isinstance(value, dict):  # un título por idioma
        return " / ".join(str(v) for v in (value.get("es"), value.get("en")) if v)
    return "" if value is None else str(value)


MAX_DETAIL = 90


def _detail(item: Any) -> str | None:
    if not isinstance(item, dict):
        return None
    main = next((item[k] for k in ("text", "name", "title") if item.get(k)), None)
    text = " ".join(_text(main).split())
    return (text[: MAX_DETAIL - 1] + "…" if len(text) > MAX_DETAIL else text) or None


def item_label(section: str | None, item: Any) -> str | None:
    if not isinstance(item, dict) or section not in _ITEM_LABEL:
        return None
    parts = [_text(item.get(field)).strip() for field in _ITEM_LABEL[section]]
    return " · ".join(p for p in parts if p) or None


def _key_field(field: str | None, items: list[Any]) -> str | None:
    """El campo que empareja los elementos de una lista de objetos, o `None` si no hay."""
    dicts = [i for i in items if isinstance(i, dict)]
    if len(dicts) != len(items) or not dicts:
        return None
    if any("id" in i for i in dicts):
        return "id"
    by_field = _KEYS_BY_FIELD.get(field or "")
    if by_field and all(by_field in i for i in dicts):
        return by_field
    return None


def _key(item: Any, key_field: str | None) -> str:
    if key_field is None:
        return str(item).strip().casefold()
    value = item.get(key_field)
    if value in (None, "") and key_field == "id":
        return ""  # nuevo, sin id todavía: se le pone al guardar
    return str(value).strip().casefold()


def _unique_keys(before: list[Any], after: list[Any], key_field: str | None) -> bool:
    """Sin claves repetidas en ninguna de las dos ni elementos de antes sin clave (si no, la lista
    se compara entera)."""
    if any(not _key(i, key_field) for i in before):
        return False
    for items in (before, after):
        keys = [k for k in (_key(i, key_field) for i in items) if k]
        if len(keys) != len(set(keys)):
            return False
    return True


def _scalars(items: list[Any]) -> bool:
    return all(not isinstance(i, dict | list) for i in items)


Select = Callable[["ProposalChange"], tuple[bool, Any]]


class _Walker:
    """Recorre la sección de antes y la propuesta a la vez. Con `select`, decide cada cambio
    (aceptado y con qué valor); sin él, acepta todo. En los dos casos apunta los cambios."""

    def __init__(self, section: str | None, select: Select | None) -> None:
        self.section = section
        self.select = select
        self.changes: list[ProposalChange] = []

    def _decide(
        self,
        path: list[str],
        kind: ChangeKind,
        before: Any,
        after: Any,
        *,
        item: str | None,
        within: str | None,
        field: str | None,
        chip: bool = False,
        detail: str | None = None,
    ) -> Any:
        change = ProposalChange(
            id=json.dumps(path, ensure_ascii=False),
            section=self.section,
            kind=kind,
            item=item,
            within=within,
            detail=detail,
            field=field,
            chip=chip,
            before=None if before is MISSING else before,
            after=None if after is MISSING else after,
            editable=kind != "removed"
            and isinstance(after, str)
            and not chip
            and field in _EDITABLE
            and self.section != "preferences",
        )
        self.changes.append(change)
        if self.select is None:
            return after
        accepted, value = self.select(change)
        if not accepted:
            return before
        return after if value is None else value

    def walk(
        self,
        before: Any,
        after: Any,
        path: list[str],
        *,
        item: str | None = None,
        within: str | None = None,
        field: str | None = None,
        detail: str | None = None,
    ) -> Any:
        if _same(before, after):
            return before
        if isinstance(after, dict) and (isinstance(before, dict) or not _present(before)):
            old = before if isinstance(before, dict) else {}
            merged: dict[str, Any] = {}
            for key in [*after.keys(), *(k for k in old if k not in after)]:
                value = self.walk(
                    old.get(key, MISSING),
                    after.get(key, MISSING),
                    [*path, key],
                    item=item,
                    within=within,
                    field=key,
                    detail=detail,
                )
                if value is not MISSING:
                    merged[key] = value
            return merged
        if isinstance(after, list) and (isinstance(before, list) or not _present(before)):
            old_list = before if isinstance(before, list) else []
            if _scalars(after) and _scalars(old_list):
                if _unique_keys(old_list, after, None):
                    return self._list(
                        old_list, after, path, None, item, within, field, chip=True, detail=detail
                    )
            else:
                key_field = _key_field(field, [*old_list, *after])
                if key_field is not None and _unique_keys(old_list, after, key_field):
                    return self._list(old_list, after, path, key_field, item, within, field)
        kind: ChangeKind = (
            "added" if not _present(before) else "removed" if not _present(after) else "modified"
        )
        return self._decide(
            path, kind, before, after, item=item, within=within, field=field, detail=detail
        )

    def _list(
        self,
        before: list[Any],
        after: list[Any],
        path: list[str],
        key_field: str | None,
        item: str | None,
        within: str | None,
        field: str | None,
        chip: bool = False,
        detail: str | None = None,
    ) -> list[Any]:
        top = not path  # los elementos de primer nivel de una sección de lista
        chip = chip or (top and self.section == "skills")  # las skills, como chips
        by_key = {_key(b, key_field): (i, b) for i, b in enumerate(before)}
        seen: set[str] = set()
        result: list[Any] = []
        for position, value in enumerate(after):
            key = _key(value, key_field)
            label = item_label(self.section, value) if top else item
            if key and key in by_key and key not in seen:
                seen.add(key)
                merged = self.walk(
                    by_key[key][1],
                    value,
                    [*path, f"#{key}"],
                    item=label,
                    within=None if top else field,
                    detail=None if top else _detail(by_key[key][1]),
                )
                result.append(merged)
                continue
            seen.add(key)
            kept = self._decide(
                [*path, f"+{key or position}"],  # solo de la propuesta: estable al decidir
                "added",
                MISSING,
                value,
                item=label,
                within=None if top else within,
                field=field,
                chip=chip,
                detail=detail,
            )
            if kept is not MISSING:
                result.append(kept)
        # Lo que se quita: si no se acepta, vuelve a su sitio.
        for key, (index, value) in by_key.items():
            if key in seen:
                continue
            label = item_label(self.section, value) if top else item
            kept = self._decide(
                [*path, f"-{key}"],
                "removed",
                value,
                MISSING,
                item=label,
                within=None if top else within,
                field=field,
                chip=chip,
                detail=detail,
            )
            if kept is not MISSING:
                result.insert(min(index, len(result)), kept)
        return result


def changes(section: str | None, before: Any, after: Any) -> list[ProposalChange]:
    """Los cambios de `before` a `after`, en el orden en que se leen."""
    walker = _Walker(section, None)
    walker.walk(MISSING if before is None else before, after, [], field=section)
    return walker.changes


def apply(
    section: str | None, before: Any, after: Any, selection: dict[str, ChangeChoice]
) -> tuple[Any, list[str], list[str]]:
    """La sección con lo aceptado sobre `before`, y los ids aceptados y descartados. Un cambio que
    no está en `selection` se acepta tal cual; un id que no es de la propuesta es un error."""
    known = {c.id: c for c in changes(section, before, after)}
    unknown = sorted(set(selection) - set(known))
    if unknown:
        raise ValueError("La selección no corresponde a esta propuesta: hay que volver a abrirla.")
    for change_id, choice in selection.items():
        if choice.value is not None and choice.accept and not known[change_id].editable:
            raise ValueError("Ese cambio no se puede editar: solo los textos.")
    accepted: list[str] = []
    discarded: list[str] = []

    def select(change: ProposalChange) -> tuple[bool, Any]:
        choice = selection.get(change.id, ChangeChoice())
        (accepted if choice.accept else discarded).append(change.id)
        value = choice.value.strip() if choice.value is not None else None
        if value == "":
            raise ValueError(
                "Un texto corregido no puede quedar vacío: si sobra, se descarta el cambio."
            )
        return choice.accept, value

    walker = _Walker(section, select)
    result = walker.walk(MISSING if before is None else before, after, [], field=section)
    return (None if result is MISSING else result), accepted, discarded
