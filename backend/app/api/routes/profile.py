"""«Mi perfil» editable (fase 25.7): leer y guardar `data/profile.yaml` por secciones.

Solo la UI: quien pulsa «Guardar» es el usuario. Escribir lleva `require_ui` y leer el perfil
completo (con email y teléfono), `require_ui_read`. El agente no tiene nada equivalente: escribe el
perfil con `update-profile` y `expand`, que preguntan antes, y `get_profile` sigue sin contacto.
"""

import base64
import binascii
from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from app.agent_interface.errors import ToolError
from app.api.deps import EmptyBody, SessionDep, require_ui, require_ui_read
from app.core.config import get_settings
from app.services import profile as profiles
from app.services import (
    profile_editor,
    profile_history,
    profile_meter,
    profile_reset,
    search_titles,
    sectors,
)
from app.services import profile_suggestions as suggestions
from app.services.documents import photo
from app.services.profile import ProfileSection

router = APIRouter(tags=["profile"])


class SaveSectionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_hash: str | None = Field(description="El `file_hash` que leyó la UI.")
    content: Any = Field(description="La sección entera, como la devuelve `GET /profile/editable`.")
    dry_run: bool = False  # devuelve el diff sin escribir


class SalaryFloorBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_hash: str | None = Field(description="El `file_hash` que leyó la UI.")
    salary_floor_eur: int | None = Field(
        gt=0, le=1_000_000_000, description="Bruto anual, en su moneda; `null` lo quita."
    )
    salary_floor_currency: str | None = Field(
        default=None,
        pattern=r"^[A-Z]{3}$",
        description="Su moneda (ISO 4217). Sin ella, se conserva la que tenía (euros si no había).",
    )


class UndoBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_hash: str | None


@router.get(
    "/profile/editable",
    operation_id="get_editable_profile",
    dependencies=[Depends(require_ui_read)],
)
def get_editable_profile(session: SessionDep) -> profile_editor.EditableProfile:
    """El perfil del fichero tal cual (sin `private`), con su `file_hash` y si valida."""
    return profile_editor.get_editable(session)


@router.post("/profile", operation_id="create_profile", dependencies=[Depends(require_ui)])
def create_profile(
    session: SessionDep, body: profiles.MinimalProfile
) -> profile_editor.CreateResult:
    """«Empezar a mano»: crea tu perfil mínimo sin agente. `conflict` si ya existe el fichero."""
    return profile_editor.create_profile(session, body)


@router.get(
    "/profile/pending-sector",
    operation_id="get_pending_sector",
    dependencies=[Depends(require_ui_read)],
)
def get_pending_sector(session: SessionDep) -> sectors.PendingSector:
    """El sector elegido en Primeros pasos antes de tener perfil (fase 55.3). Con perfil, el
    sector está en `preferences.sector`."""
    return sectors.pending(session)


@router.put(
    "/profile/pending-sector",
    operation_id="set_pending_sector",
    dependencies=[Depends(require_ui)],
)
def set_pending_sector(session: SessionDep, body: sectors.PendingSector) -> sectors.PendingSector:
    """Guarda el sector elegido sin perfil; pasa al perfil al crearlo. `sector: null` lo borra."""
    return sectors.save_pending(session, body)


@router.get(
    "/profile/pending-country",
    operation_id="get_pending_country",
    dependencies=[Depends(require_ui_read)],
)
def get_pending_country(session: SessionDep) -> sectors.PendingCountry:
    """El país donde se busca, elegido en Primeros pasos antes de tener perfil (fase 56.3). Con
    perfil, está en `preferences.search_country`."""
    return sectors.pending_country(session)


@router.put(
    "/profile/pending-country",
    operation_id="set_pending_country",
    dependencies=[Depends(require_ui)],
)
def set_pending_country(
    session: SessionDep, body: sectors.PendingCountry
) -> sectors.PendingCountry:
    """Guarda el país elegido sin perfil; pasa al perfil al crearlo. `search_country: null` lo
    borra."""
    return sectors.save_pending_country(session, body)


@router.put(
    "/profile/sections/{section}",
    operation_id="save_profile_section",
    dependencies=[Depends(require_ui)],
)
def save_profile_section(
    session: SessionDep, section: ProfileSection, body: SaveSectionBody
) -> profile_editor.SaveResult:
    """Guarda una sección: fusiona con lo que había (conserva comentarios), valida el perfil
    entero, copia el anterior, crea la versión y recalcula los scores. `conflict` si el fichero
    cambió; `referenced` si se borra lo que cita una historia STAR."""
    return profile_editor.save_section(
        session, section, body.content, body.file_hash, dry_run=body.dry_run
    )


@router.get(
    "/profile/salary-floor",
    operation_id="get_salary_floor",
    dependencies=[Depends(require_ui_read)],
)
def get_salary_floor() -> profile_editor.SalaryFloor:
    """Tu sueldo mínimo (`private.salary_floor_eur`). Solo la UI: el agente nunca ve la cifra."""
    return profile_editor.get_salary_floor()


@router.put(
    "/profile/salary-floor",
    operation_id="save_salary_floor",
    dependencies=[Depends(require_ui)],
)
def save_salary_floor(
    session: SessionDep, body: SalaryFloorBody
) -> profile_editor.SalaryFloorResult:
    """Guarda el sueldo mínimo en `private` (sin diff), crea la versión y recalcula los filtros."""
    return profile_editor.save_salary_floor(
        session, body.salary_floor_eur, body.file_hash, currency=body.salary_floor_currency
    )


class FileHashBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_hash: str | None = Field(description="El `file_hash` que leyó la UI.")


class EraseProfileBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_hash: str | None = Field(description="El `file_hash` que leyó la UI.")
    confirm: str = Field(max_length=200, description="El nombre del perfil, tal cual se ve.")


@router.post(
    "/profile/import-file", operation_id="import_profile_file", dependencies=[Depends(require_ui)]
)
def import_profile_file(session: SessionDep, body: FileHashBody) -> profile_reset.ImportFileResult:
    """«Importarlo»: el fichero, cambiado a mano y sin importar, pasa a ser la versión vigente."""
    return profile_reset.import_file(session, body.file_hash)


@router.post(
    "/profile/remove-example",
    operation_id="remove_example_profile",
    dependencies=[Depends(require_ui)],
)
def remove_example_profile(
    session: SessionDep, body: FileHashBody
) -> profile_reset.EraseProfileResult:
    """«Sustituirlo por uno nuevo»: quita el perfil de ejemplo (con copia). Solo si lo es."""
    return profile_reset.remove_example(session, body.file_hash)


@router.post("/profile/erase", operation_id="erase_profile", dependencies=[Depends(require_ui)])
def erase_profile(session: SessionDep, body: EraseProfileBody) -> profile_reset.EraseProfileResult:
    """«Borrar perfil»: el fichero, la foto y sus copias, con una copia previa en
    `data/backups/`. `confirm` es el nombre del perfil."""
    return profile_reset.erase(session, body.confirm, body.file_hash)


@router.post("/profile/undo", operation_id="undo_profile", dependencies=[Depends(require_ui)])
def undo_profile(session: SessionDep, body: UndoBody) -> profile_editor.UndoResult:
    """Vuelve a la copia anterior al último guardado."""
    return profile_editor.undo_last(session, body.file_hash)


# El historial lleva tu contacto (`private`, oculto): solo para la UI, como `cai profile diff`.
@router.get(
    "/profile/history",
    operation_id="list_profile_actions",
    dependencies=[Depends(require_ui_read)],
)
def list_profile_actions(
    session: SessionDep,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=profile_history.PAGE_SIZE, ge=1, le=100),
) -> profile_history.ActionPage:
    """El historial del perfil, una fila por acción (importar desde un CV, una ejecución del
    agente, unos guardados seguidos…), de la más reciente a la más antigua."""
    return profile_history.list_actions(session, offset, limit)


@router.get(
    "/profile/history/{action_id}",
    operation_id="get_profile_action_changes",
    dependencies=[Depends(require_ui_read)],
)
def get_profile_action_changes(
    session: SessionDep, action_id: int
) -> profile_history.ActionChanges:
    """Lo que cambió esa acción, por bloques, y lo que cambiaría volver a como quedó."""
    return profile_history.action_changes(session, action_id)


class RestoreBody(UndoBody):
    # Sin bloques, la acción entera; con ellos, solo esas secciones.
    blocks: list[profile_history.Block] | None = None


@router.post(
    "/profile/history/{action_id}/restore",
    operation_id="restore_profile_action",
    dependencies=[Depends(require_ui)],
)
def restore_profile_action(
    session: SessionDep, action_id: int, body: RestoreBody
) -> profile_editor.RestoreResult:
    """Vuelve a como quedó el perfil tras esa acción (o solo esas secciones), como una versión
    nueva que se puede deshacer."""
    _, _, last = profile_history.get_action(session, action_id)
    return profile_editor.restore_version(session, last.id, body.file_hash, blocks=body.blocks)


# --- Foto del CV ---------------------------------------------------------------------------------


class UploadPhotoBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # En JSON para que `require_ui` lo compruebe (un formulario no puede). Unos 14 MB en base64.
    content_base64: str = Field(max_length=photo.MAX_PHOTO_BYTES * 4 // 3 + 8)
    # La foto antes de encuadrarla y el recuadro elegido, para volver a encuadrar desde ella.
    original_base64: str | None = Field(default=None, max_length=photo.MAX_PHOTO_BYTES * 4 // 3 + 8)
    crop: photo.PhotoCrop | None = None


def _profile_or_none() -> profiles.CandidateProfile | None:
    """El perfil, si existe y valida. La foto se puede gestionar igual sin él."""
    path = get_settings().data_dir / "profile.yaml"
    try:
        return profiles.load_from_yaml(path) if path.is_file() else None
    except Exception:  # a medio escribir: lo explica la propia página de «Mi perfil»
        return None


@router.get(
    "/profile/photo", operation_id="get_profile_photo", dependencies=[Depends(require_ui_read)]
)
def get_profile_photo() -> photo.PhotoInfo:
    """Si hay foto para el CV y cuál es."""
    return photo.photo_info(photo.current_photo(_profile_or_none()))


@router.get(
    "/profile/photo/file",
    operation_id="get_profile_photo_file",
    dependencies=[Depends(require_ui_read)],
    response_class=FileResponse,
)
def get_profile_photo_file() -> FileResponse:
    """La imagen, para enseñarla en «Mi perfil»."""
    found = photo.current_photo(_profile_or_none())
    if found is None:
        raise ToolError("not_found", "No hay foto.")
    return FileResponse(found, headers={"Cache-Control": "no-store"})


@router.get(
    "/profile/photo/original",
    operation_id="get_profile_photo_original",
    dependencies=[Depends(require_ui_read)],
    response_class=FileResponse,
)
def get_profile_photo_original() -> FileResponse:
    """La foto antes de encuadrarla, para volver a encuadrar. Sin original, la foto actual."""
    found = photo.original_photo() or photo.current_photo(_profile_or_none())
    if found is None:
        raise ToolError("not_found", "No hay foto.")
    return FileResponse(found, headers={"Cache-Control": "no-store"})


@router.put("/profile/photo", operation_id="save_profile_photo", dependencies=[Depends(require_ui)])
def save_profile_photo(session: SessionDep, body: UploadPhotoBody) -> photo.PhotoInfo:
    """Sube la foto (JPG, PNG o WebP, hasta 10 MB) y sustituye la anterior. Si se encuadró en la
    página, con la original y el recuadro."""
    try:
        content = base64.b64decode(body.content_base64, validate=True)
        original = (
            base64.b64decode(body.original_base64, validate=True)
            if body.original_base64 is not None
            else None
        )
        info = photo.save_photo(content, _profile_or_none(), original=original, crop_area=body.crop)
    except (binascii.Error, ValueError) as exc:  # `PhotoError` es un `ValueError`
        raise ToolError("invalid_request", str(exc)) from exc
    profile_editor.record_edit(
        session, "photo", None, "upload", None, profile_editor.file_hash(content)
    )
    return info


@router.delete(
    "/profile/photo", operation_id="delete_profile_photo", dependencies=[Depends(require_ui)]
)
def delete_profile_photo(session: SessionDep, body: EmptyBody) -> photo.PhotoInfo:
    """Quita la foto: los CV siguientes salen sin ella."""
    info = photo.delete_photo(_profile_or_none())
    profile_editor.record_edit(session, "photo", None, "delete", None, None)
    return info


# --- Puestos que sugerir en «Buscar ofertas» ---------------------------------------------------


@router.get(
    "/profile/role-suggestions",
    operation_id="list_role_suggestions",
    dependencies=[Depends(require_ui_read)],
)
def list_role_suggestions(session: SessionDep) -> list[search_titles.RoleSuggestion]:
    """Títulos de lo que apruebas que tus puestos aún no cubren, para añadirlos con un clic."""
    return search_titles.role_suggestions(session)


# --- Propuestas de tu agente (fase 41.2) ------------------------------------------------------


@router.get(
    "/profile/suggestions",
    operation_id="list_profile_suggestions",
    dependencies=[Depends(require_ui_read)],
)
def list_profile_suggestions(session: SessionDep) -> suggestions.PendingSuggestions:
    """Lo que tu agente propone para tu perfil (hoy, el resumen en inglés), pendiente de revisar."""
    return suggestions.pending(session)


@router.post(
    "/profile/suggestions/{suggestion_id}/used",
    operation_id="use_profile_suggestion",
    dependencies=[Depends(require_ui)],
)
def use_profile_suggestion(
    session: SessionDep, suggestion_id: int, body: EmptyBody
) -> suggestions.PendingSuggestions:
    """La pasaste al formulario: deja de estar pendiente. El perfil se guarda con «Guardar»."""
    suggestions.resolve(session, suggestion_id, "used")
    return suggestions.pending(session)


@router.post(
    "/profile/suggestions/{suggestion_id}/discard",
    operation_id="discard_profile_suggestion",
    dependencies=[Depends(require_ui)],
)
def discard_profile_suggestion(
    session: SessionDep, suggestion_id: int, body: EmptyBody
) -> suggestions.PendingSuggestions:
    suggestions.resolve(session, suggestion_id, "discarded")
    return suggestions.pending(session)


class NotApplicableBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    not_applicable: bool = Field(description="`true`: deja de contar; `false`: vuelve a contar.")


@router.get("/profile/meter", operation_id="get_profile_meter")
def get_profile_meter(session: SessionDep) -> profile_meter.ProfileMeter:
    """Fase 57.7: lo completo que está el perfil y qué mejorar primero (sin agente)."""
    profile_reset.ensure_current(session)
    return profile_meter.get_meter(session)


@router.post(
    "/profile/meter/{check}/not-applicable",
    operation_id="set_profile_meter_not_applicable",
    dependencies=[Depends(require_ui)],
)
def set_profile_meter_not_applicable(
    session: SessionDep, check: profile_meter.CheckId, body: NotApplicableBody
) -> profile_meter.ProfileMeter:
    """«No aplica» en una comprobación del medidor, o volver a contarla. Solo el usuario."""
    profile_meter.set_not_applicable(session, check, body.not_applicable)
    return profile_meter.get_meter(session)
