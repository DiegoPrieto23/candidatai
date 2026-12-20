"""CV de una oferta y plantillas (fase 08.2). Capa fina sobre `services/documents/service.py`.

Renderizar desde aquí no usa IA: combina el contenido ya guardado con otra plantilla u opciones.
Los ficheros solo se sirven desde `data/` (renders) y desde las carpetas de plantillas (previews).
"""

from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Path, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.api.deps import SessionDep
from app.schemas.cv import CvRenderOptions
from app.services import profile as profile_service
from app.services.documents import (
    corrections,
    cover_letter,
    cv_brief,
    default_template,
    service,
    template_admin,
    template_share,
    template_style,
    templates,
    uploads,
)
from app.services.documents.service import FileNotAvailableError
from app.services.pipeline import Actor

router = APIRouter(tags=["cv"])

_MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


@router.get("/templates", operation_id="list_templates")
def list_templates() -> service.TemplateList:
    """Plantillas de CV disponibles (integradas y tuyas) y las que no son válidas."""
    return service.list_cv_templates()


@router.get(
    "/templates/{template_id}/preview.png",
    operation_id="get_template_preview",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}},
)
def get_template_preview(template_id: str) -> FileResponse:
    """Primera página de la preview de una plantilla, generada con el perfil demo."""
    return FileResponse(service.template_preview(template_id), media_type="image/png")


@router.get(
    "/templates/{template_id}/source.png",
    operation_id="get_template_source",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}},
)
def get_template_source(template_id: str) -> FileResponse:
    """Primera página del CV original del que se creó la plantilla («Mi CV»)."""
    # La autoría de plantillas trae python-docx, numpy y Pillow: se carga al usarla, no al
    # arrancar la API.
    from app.services.documents import authoring

    png = authoring.source_png(template_id)
    if png is None:
        raise FileNotAvailableError("Esta plantilla no tiene vista del original.")
    return FileResponse(png, media_type="image/png")


@router.get(
    "/templates/{template_id}/preview-real.png",
    operation_id="get_template_real_preview",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}},
)
def get_template_real_preview(session: SessionDep, template_id: str) -> FileResponse:
    """La plantilla con tu perfil (sin agente). La primera vez tarda lo que la conversión a PDF."""
    from app.services.documents import authoring

    return FileResponse(authoring.real_preview_png(session, template_id), media_type="image/png")


class DefaultTemplate(BaseModel):
    template_id: str | None  # `preferences.cv.default_template` del perfil vigente


@router.get("/templates/default", operation_id="get_default_template")
def get_default_template(session: SessionDep) -> DefaultTemplate:
    try:
        stored = profile_service.current(session)
    except profile_service.ProfileNotFoundError:
        return DefaultTemplate(template_id=None)
    return DefaultTemplate(template_id=stored.profile.preferences.cv.default_template)


@router.post("/templates/{template_id}/default", operation_id="set_default_template")
def set_default_template(
    session: SessionDep, template_id: str
) -> default_template.DefaultTemplateResult:
    """Fija la plantilla por defecto en data/profile.yaml (conserva comentarios) y lo importa."""
    return default_template.set_default_template(session, template_id)


@router.get("/templates/hidden", operation_id="list_hidden_templates")
def list_hidden_templates() -> list[service.TemplateInfo]:
    """Las plantillas de la app que eliminaste de tu lista (se pueden restaurar)."""
    return service.list_hidden_cv_templates()


@router.post("/templates/{template_id}/restore", operation_id="restore_template")
def restore_template(template_id: str) -> template_admin.RestoreTemplateResult:
    """Devuelve a tu lista una plantilla de la app que habías eliminado."""
    return template_admin.restore_template(template_id)


@router.patch("/templates/{template_id}", operation_id="rename_template")
def rename_template(
    template_id: str, body: template_admin.RenameTemplateInput
) -> service.TemplateInfo:
    """Cambia el nombre de una plantilla tuya. El id no cambia: los CVs ya hechos lo usan."""
    template_admin.rename_template(template_id, body.name)
    return service.template_info(templates.get(template_id))


@router.delete("/templates/{template_id}", operation_id="delete_template")
def delete_template(session: SessionDep, template_id: str) -> template_admin.DeleteTemplateResult:
    """Elimina una plantilla tuya y el CV subido del que salió, o quita de tu lista una de la app
    (no se borra del programa y se puede restaurar). Los CVs ya generados se quedan."""
    return template_admin.delete_template(session, template_id)


@router.post("/templates/{template_id}/duplicate", operation_id="duplicate_template")
def duplicate_template(
    template_id: str, body: template_share.DuplicateInput
) -> template_share.DuplicateResult:
    """Copia una plantilla (de la app o tuya) como plantilla tuya, con un id nuevo (fase 57.9a)."""
    return template_share.duplicate(template_id, body.name)


@router.get("/templates/{template_id}/export/check", operation_id="check_template_export")
def check_template_export(session: SessionDep, template_id: str) -> template_share.ExportCheck:
    """Si la plantilla lleva datos personales (entonces no se exporta) y qué imágenes lleva."""
    return template_share.check_export(session, template_id)


@router.get(
    "/templates/{template_id}/export",
    operation_id="export_template",
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}}},
)
def export_template(session: SessionDep, template_id: str) -> Response:
    """La plantilla en un fichero `.cai-template`, sin datos personales ni el CV original."""
    name, data = template_share.export(session, template_id)
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("/templates/{template_id}/style", operation_id="get_template_style")
def get_template_style(template_id: str) -> template_style.StyleView:
    """Lo que se puede ajustar en una plantilla y cómo está ahora (fase 57.9b)."""
    return template_style.view(template_id)


@router.post("/templates/{template_id}/style/preview", operation_id="preview_template_style")
def preview_template_style(
    template_id: str, body: template_style.StyleInput
) -> template_style.StylePreview:
    """Renderiza la plantilla con los ajustes del editor, sin guardarlos."""
    return template_style.preview_draft(template_id, body)


@router.get(
    "/templates/{template_id}/style/preview/{version}.png",
    operation_id="get_template_style_preview",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}},
)
def get_template_style_preview(template_id: str, version: str) -> FileResponse:
    return FileResponse(template_style.draft_png(template_id, version), media_type="image/png")


@router.put("/templates/{template_id}/style", operation_id="save_template_style")
def save_template_style(
    template_id: str, body: template_style.StyleInput
) -> template_style.StylePreview:
    """Guarda los ajustes en una plantilla tuya y rehace su vista previa de la galería."""
    return template_style.save(template_id, body)


@router.post("/templates/import", operation_id="stage_template_import")
async def stage_template_import(
    file: UploadFile = File(...),  # noqa: B008
) -> template_share.ImportPreview:
    """Abre un `.cai-template`, lo comprueba y genera su vista previa. Aún no se añade."""
    data = await file.read(template_share.MAX_TOTAL_BYTES + 1)
    return template_share.stage_import(data, file.filename or "")


@router.get(
    "/templates/import/{token}/preview.png",
    operation_id="get_template_import_preview",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}},
)
def get_template_import_preview(token: str) -> FileResponse:
    return FileResponse(template_share.import_preview_png(token), media_type="image/png")


@router.post("/templates/import/{token}/accept", operation_id="accept_template_import")
def accept_template_import(
    token: str, body: template_share.AcceptImportInput
) -> template_share.DuplicateResult:
    """Añade a tus plantillas la que se importó (se valida otra vez al moverla)."""
    return template_share.accept_import(token, body.name)


@router.delete(
    "/templates/import/{token}",
    operation_id="cancel_template_import",
    status_code=status.HTTP_204_NO_CONTENT,
)
def cancel_template_import(token: str) -> Response:
    template_share.cancel_import(token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/uploads", operation_id="list_uploads")
def list_uploads() -> list[uploads.UploadInfo]:
    """CVs subidos para convertirlos en plantilla y si ya se importaron."""
    return uploads.list_uploads()


@router.post("/uploads", operation_id="upload_cv", status_code=status.HTTP_201_CREATED)
async def upload_cv(
    file: UploadFile = File(...),  # noqa: B008
    template_name: str | None = Form(default=None, max_length=200),  # noqa: B008
) -> uploads.UploadInfo:
    """Guarda un CV en data/uploads/ (máximo 10 MB) para importarlo con tu agente, con el nombre
    que tendrá la plantilla (opcional)."""
    data = await file.read(uploads.MAX_BYTES + 1)
    return uploads.save_upload(file.filename or "cv", data, template_name)


@router.delete(
    "/uploads/{name}", operation_id="delete_upload", status_code=status.HTTP_204_NO_CONTENT
)
def delete_upload(name: str) -> Response:
    uploads.delete_upload(name)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/jobs/{job_id}/cv/brief", operation_id="get_cv_brief")
def get_cv_brief(session: SessionDep, job_id: int) -> cv_brief.CvBriefView:
    """Indicaciones del CV de esta oferta (vacías si no hay)."""
    return cv_brief.get_brief(session, job_id)


@router.post("/jobs/{job_id}/cv/brief", operation_id="save_cv_brief")
def save_cv_brief(
    session: SessionDep, job_id: int, body: cv_brief.CvBriefInput
) -> cv_brief.CvBriefView:
    """Indicaciones del CV de esta oferta; sustituyen a las anteriores (vacías: borrar)."""
    return cv_brief.save_brief(session, job_id, body)


@router.get("/jobs/{job_id}/cv", operation_id="get_job_cv")
def get_job_cv(session: SessionDep, job_id: int) -> service.JobCv:
    """CV vigente de la oferta: contenido, verificación y renders con sus avisos."""
    return service.get_job_cv(session, job_id)


@router.get("/jobs/{job_id}/cv/history", operation_id="get_cv_history")
def get_cv_history(session: SessionDep, job_id: int) -> corrections.CvHistory:
    """Las versiones del CV, con qué cambió cada una, y la última corrección pedida."""
    return corrections.get_history(session, job_id)


@router.post(
    "/jobs/{job_id}/cv/corrections",
    operation_id="request_cv_correction",
    status_code=status.HTTP_201_CREATED,
)
def request_cv_correction(
    session: SessionDep, job_id: int, body: corrections.CorrectionInput
) -> corrections.CorrectionView:
    """Guarda qué corregir para que lo lea tu agente; sustituye a la que siga pendiente."""
    return corrections.request_correction(session, job_id, body)


@router.post("/cv-corrections/{correction_id}/cancel", operation_id="cancel_cv_correction")
def cancel_cv_correction(session: SessionDep, correction_id: int) -> corrections.CorrectionView:
    return corrections.cancel(session, correction_id)


@router.post("/jobs/{job_id}/cv/edit", operation_id="edit_cv", status_code=status.HTTP_201_CREATED)
def edit_cv(
    session: SessionDep, job_id: int, body: corrections.CvEditInput
) -> corrections.EditResult:
    """Versión nueva con los textos que has cambiado, sin agente y con el mismo estilo."""
    return corrections.save_user_edit(session, job_id, body)


@router.post("/documents/{document_id}/restore", operation_id="restore_cv_version")
def restore_cv_version(session: SessionDep, document_id: int) -> service.JobCv:
    """Vuelve a una versión del CV. No borra ninguna."""
    return corrections.restore_version(session, document_id)


@router.post(
    "/documents/{document_id}/renders",
    operation_id="render_document",
    status_code=status.HTTP_201_CREATED,
)
def render_document(
    session: SessionDep, document_id: int, body: CvRenderOptions
) -> service.RenderResult:
    """Renderiza el CV con otra plantilla u opciones, sin agente (tarda lo que la conversión)."""
    return service.render(session, document_id, body, actor=Actor.USER)


@router.post("/renders/{render_id}/select", operation_id="select_render")
def select_render(
    session: SessionDep, render_id: int
) -> service.RenderResult | cover_letter.LetterRenderResult:
    """Marca este render como el que se enviará (uno por CV o por carta)."""
    if service.render_kind(session, render_id) == cover_letter.LETTER_KIND:
        return cover_letter.select_render(session, render_id)
    return service.select_render(session, render_id)


def _render_file(session: SessionDep, render_id: int, kind: Literal["pdf", "docx"]) -> FileResponse:
    path = service.render_file(session, render_id, kind)
    return FileResponse(
        path,
        media_type=_MEDIA_TYPES[kind],
        filename=service.render_download_name(session, render_id, kind),
        content_disposition_type="inline" if kind == "pdf" else "attachment",
    )


@router.get(
    "/renders/{render_id}/pdf",
    operation_id="get_render_pdf",
    response_class=FileResponse,
    responses={200: {"content": {"application/pdf": {}}}},
)
def get_render_pdf(session: SessionDep, render_id: int) -> FileResponse:
    return _render_file(session, render_id, "pdf")


@router.get(
    "/renders/{render_id}/cover.png",
    operation_id="get_render_cover",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}},
)
def get_render_cover(session: SessionDep, render_id: int) -> FileResponse:
    """La portada del PDF de un render, en pequeño (la miniatura de la ficha)."""
    from app.services.documents.authoring import pdf_thumbnail

    pdf = service.render_file(session, render_id, "pdf")
    return FileResponse(pdf_thumbnail(pdf, f"render-{render_id}"), media_type="image/png")


@router.get(
    "/renders/{render_id}/pages/{page}.png",
    operation_id="get_render_page",
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}}}},
)
def get_render_page(
    session: SessionDep, render_id: int, page: Annotated[int, Path(ge=1)]
) -> FileResponse:
    """Una página del PDF de un render, como imagen (la vista previa de la ficha)."""
    from app.services.documents.authoring import pdf_page

    pdf = service.render_file(session, render_id, "pdf")
    return FileResponse(pdf_page(pdf, f"render-{render_id}", page), media_type="image/png")


@router.get(
    "/renders/{render_id}/docx",
    operation_id="get_render_docx",
    response_class=FileResponse,
    responses={200: {"content": {_MEDIA_TYPES["docx"]: {}}}},
)
def get_render_docx(session: SessionDep, render_id: int) -> FileResponse:
    return _render_file(session, render_id, "docx")
