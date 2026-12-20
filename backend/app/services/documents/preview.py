"""Previews de plantillas: un CV de muestra sacado del perfil, sin agente.

`preview_content` elige de forma determinista qué mostrar según la `capacity` de la plantilla (los
primeros logros de cada experiencia, las skills F/C+ por categoría…). No sustituye al redactor:
solo sirve para ver cómo queda una plantilla. Las integradas guardan su `preview.pdf` generado con
el perfil FICTICIO de `demo/` y su foto (una silueta generada, no una persona): `preview.pdf` y
`preview.png` (la primera página, para las miniaturas de la UI).
"""

import shutil
import tempfile
from datetime import date
from pathlib import Path
from typing import Any

from app.core.config import REPO_ROOT
from app.schemas.cover_letter import CoverLetterContent
from app.schemas.cv import CvContent, CvLanguage, TemplateCapacity, TemplateMeta
from app.schemas.profile import CandidateProfile
from app.services import profile as profile_service
from app.services.documents import context, photo
from app.services.documents.engines import render_files
from app.services.documents.templates import (
    Template,
    TemplateInvalidError,
    TemplateIssue,
    load_meta,
)


def _shorten(text: str, limit: int) -> str:
    """Recorta en la última frase (o palabra) completa que quepa en `limit` caracteres."""
    text = " ".join(text.split())
    if limit <= 0 or len(text) <= limit:
        return text
    cut = text[:limit]
    end = cut.rfind(". ")
    if end >= limit // 2:
        return cut[: end + 1]
    return cut.rsplit(" ", 1)[0].rstrip(",;:") + "…"


def preview_content(
    profile: CandidateProfile, template: Template, language: CvLanguage = "es"
) -> CvContent:
    capacity = template.meta.capacity
    summary = getattr(profile.summary, language) or profile.summary.es or profile.summary.en or ""

    # Reparte los bullets entre experiencias por turnos: primero el primer logro de cada una.
    budget = max(capacity.experience_bullets, len(profile.experience))
    chosen: dict[str, list[dict[str, object]]] = {e.id: [] for e in profile.experience}
    depth = 0
    while budget > 0 and any(len(e.achievements) > depth for e in profile.experience):
        for exp in profile.experience:
            if budget > 0 and len(exp.achievements) > depth:
                ach = exp.achievements[depth]
                text = ach.text.rstrip(".") + (f" ({ach.metrics})" if ach.metrics else "") + "."
                chosen[exp.id].append({"text": text, "evidence": [f"{exp.id}/{ach.id}"]})
                budget -= 1
        depth += 1
    experience = [
        {"experience_id": e.id, "bullets": chosen[e.id]} for e in profile.experience if chosen[e.id]
    ]

    groups: dict[str, list[str]] = {}
    for skill in profile.skills:
        if skill.level in ("F", "C+"):
            groups.setdefault(skill.category or "Skills", []).append(skill.name)
    skills = [
        {"group": group, "items": items}
        for group, items in list(groups.items())[: max(capacity.skill_groups, 1)]
    ]

    return CvContent.model_validate(
        {
            "language": language,
            "subtitle": profile.headline,
            "summary": _shorten(summary, capacity.summary_chars) or profile.headline,
            "experience": experience,
            "projects": [
                {"project_id": p.id, "bullets": [{"text": p.text, "evidence": [p.id]}]}
                for p in profile.projects
            ],
            "skills": skills,
            "education_ids": [e.id for e in profile.education],
            "certification_ids": [c.id for c in profile.certifications],
            "extra_sections": [
                {"section_id": x.id, "item_ids": [i.id for i in x.items]}
                for x in profile.extra_sections
            ],
            "languages": [
                {"language": lang.language, "level": lang.level}
                for lang in profile.languages
                if not lang.regional
            ],
            "include_regional_language": False,
            "keywords_targeted": [],
        }
    )


DEMO_PHOTO = REPO_ROOT / "demo" / "photo.png"
PREVIEW_WIDTH_PX = 800


def pdf_to_png(
    pdf_file: Path, png_file: Path, width_px: int = PREVIEW_WIDTH_PX, page_index: int = 0
) -> Path:
    """Una página del PDF (la primera, por defecto) como PNG de `width_px` de ancho."""
    import pypdfium2

    document = pypdfium2.PdfDocument(pdf_file)
    try:
        if page_index >= len(document):
            raise FileNotFoundError(f"El PDF no tiene la página {page_index + 1}.")
        page = document[page_index]
        image = page.render(scale=width_px / page.get_width()).to_pil()
        page.close()
    finally:
        document.close()
    png_file.parent.mkdir(parents=True, exist_ok=True)
    image.convert("RGB").save(png_file, format="PNG", optimize=True)
    return png_file


def render_preview(
    template: Template,
    profile: CandidateProfile,
    output_pdf: Path,
    photo_source: Path | None = None,
    output_png: Path | None = None,
) -> Path:
    """Renderiza la plantilla con el contenido de muestra del perfil en `output_pdf` (y el PNG)."""
    content = preview_content(profile, template)
    hidden = list(template.meta.style.hidden_sections)
    ctx = context.build_context(content, profile, hidden, accent_color=None)
    accent = template.meta.options.accent_color
    if accent is not None:
        ctx["accent_color"] = accent.default
    workdir = Path(tempfile.mkdtemp(prefix="cai-preview-"))
    try:
        photo_file = None
        if photo_source is not None and template.meta.photo.supported:
            meta = template.meta.photo
            photo_file = photo.prepared_photo(photo_source, meta.shape, meta.size_mm, workdir)
        _docx, pdf_file = render_files(
            template, ctx, workdir, "preview", template.meta.page.size, photo_file
        )
        output_pdf.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(pdf_file, output_pdf)
        if output_png is not None:
            pdf_to_png(output_pdf, output_png)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    return output_pdf


def write_builtin_preview(template_dir: Path) -> Path:
    """`preview.pdf` y `preview.png` de una integrada, con el perfil y la foto demo (ficticios)."""
    template = Template(meta=load_meta(template_dir), path=template_dir)
    demo = profile_service.load_from_yaml(profile_service.EXAMPLE_PATH)
    return render_preview(
        template,
        demo,
        template_dir / "preview.pdf",
        photo_source=DEMO_PHOTO,
        output_png=template_dir / "preview.png",
    )


def demo_context() -> dict[str, Any]:
    """Contexto del contrato con el perfil demo y todo su contenido (sin límite de capacidad)."""
    demo = profile_service.load_from_yaml(profile_service.EXAMPLE_PATH)
    meta = TemplateMeta(
        id="mapeo",
        name="mapeo",
        engine="docx",
        origin="user",
        ats_friendly=True,
        sections=["summary"],
        capacity=TemplateCapacity(summary_chars=5000, experience_bullets=100, skill_groups=50),
    )
    content = preview_content(demo, Template(meta=meta, path=Path()))
    ctx = context.build_context(content, demo, [])
    ctx["photo"] = "[foto]"
    ctx["accent_color"] = "#1F4E79"
    return ctx


def check_renders(template: Template) -> None:
    """Renderiza la plantilla (sin PDF) con todo el perfil demo: si falla, `TemplateInvalidError`.

    Detecta lo que no ve la comprobación de variables: atributos que no existen (`e.rol`),
    bloques sin cerrar o marcadores que Word partió.
    """
    ctx = demo_context()
    workdir = Path(tempfile.mkdtemp(prefix="cai-check-"))
    try:
        photo_file = None
        if template.meta.photo.supported:
            meta = template.meta.photo
            photo_file = photo.prepared_photo(DEMO_PHOTO, meta.shape, meta.size_mm, workdir)
        if template.meta.engine == "html":
            from app.services.documents.engines.html import render_string

            render_string(template, ctx, photo_file)
        else:
            from app.services.documents.engines.docx import render_docx

            render_docx(template, ctx, workdir / "check.docx", template.meta.page.size, photo_file)
    except Exception as exc:
        issue = TemplateIssue(field=template.engine_file.name, reason=f"No renderiza: {exc}")
        raise TemplateInvalidError(template.id, [issue]) from exc
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


# --- Carta de presentación (fase 08c) -------------------------------------------------------

_LETTER_TEXT: dict[CvLanguage, dict[str, str]] = {
    "es": {
        "greeting": "Estimado equipo de selección:",
        "close": "Me encantaría contaros con más detalle cómo puedo ayudar a vuestro equipo.",
        "sign_off": "Un saludo,",
        "recipient": "Equipo de selección",
    },
    "en": {
        "greeting": "Dear hiring team,",
        "close": "I would be glad to tell you more about how I can help your team.",
        "sign_off": "Kind regards,",
        "recipient": "Hiring team",
    },
}


def letter_preview_content(
    profile: CandidateProfile, language: CvLanguage = "es"
) -> CoverLetterContent:
    """Carta de muestra con el perfil: solo para ver un diseño, nunca se guarda ni se envía."""
    text = _LETTER_TEXT[language]
    summary = getattr(profile.summary, language) or profile.summary.es or profile.summary.en
    paragraphs = [{"text": _shorten(summary or profile.headline, 420), "evidence": ["preview"]}]
    for exp in profile.experience[:2]:
        if exp.achievements:
            ach = exp.achievements[0]
            line = f"{exp.role} en {exp.company}: {ach.text.rstrip('.')}."
            paragraphs.append({"text": line, "evidence": ["preview"]})
    paragraphs.append({"text": text["close"], "evidence": ["preview"]})
    prefs = profile.preferences.cover_letter
    sign_off = getattr(prefs.sign_off, language) if prefs else None
    return CoverLetterContent.model_validate(
        {
            "language": language,
            "recipient": text["recipient"],
            "greeting": text["greeting"],
            "paragraphs": paragraphs,
            "sign_off": sign_off or text["sign_off"],
            "keywords_targeted": [],
        }
    )


def _letter_accent(template: Template) -> str | None:
    accent = template.meta.options.accent_color
    return accent.default if accent is not None else None


def demo_letter_context() -> dict[str, Any]:
    demo = profile_service.load_from_yaml(profile_service.EXAMPLE_PATH)
    ctx = context.build_letter_context(
        letter_preview_content(demo), demo, demo.headline, "#1F4E79", date(2026, 1, 15)
    )
    ctx["photo"] = "[foto]"
    return ctx


def render_letter_preview(
    template: Template,
    profile: CandidateProfile,
    output_pdf: Path,
    photo_source: Path | None = None,
    output_png: Path | None = None,
) -> Path:
    """La carta de la plantilla (`letter.*`) con una carta de muestra del perfil."""
    if template.letter_file is None:
        raise TemplateInvalidError(
            template.id, [TemplateIssue(field="letter", reason="No tiene diseño de carta.")]
        )
    content = letter_preview_content(profile)
    ctx = context.build_letter_context(
        content, profile, profile.headline, _letter_accent(template), date.today()
    )
    workdir = Path(tempfile.mkdtemp(prefix="cai-letter-preview-"))
    try:
        photo_file = None
        if photo_source is not None and template.meta.photo.supported:
            meta = template.meta.photo
            photo_file = photo.prepared_photo(photo_source, meta.shape, meta.size_mm, workdir)
        _docx, pdf_file = render_files(
            template,
            ctx,
            workdir,
            "letter-preview",
            template.meta.page.size,
            photo_file,
            file=template.letter_file,
        )
        output_pdf.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(pdf_file, output_pdf)
        if output_png is not None:
            pdf_to_png(output_pdf, output_png)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    return output_pdf


def check_letter_renders(template: Template) -> None:
    """Renderiza la carta (sin PDF) con una carta de muestra: si falla, `TemplateInvalidError`."""
    if template.letter_file is None:
        return
    ctx = demo_letter_context()
    workdir = Path(tempfile.mkdtemp(prefix="cai-check-letter-"))
    try:
        photo_file = None
        if template.meta.photo.supported:
            meta = template.meta.photo
            photo_file = photo.prepared_photo(DEMO_PHOTO, meta.shape, meta.size_mm, workdir)
        if template.meta.engine == "html":
            from app.services.documents.engines.html import render_string

            render_string(template, ctx, photo_file, template.letter_file.name)
        else:
            from app.services.documents.engines.docx import render_docx

            render_docx(
                template,
                ctx,
                workdir / "check-letter.docx",
                template.meta.page.size,
                photo_file,
                file=template.letter_file,
            )
    except Exception as exc:
        issue = TemplateIssue(field=template.letter_file.name, reason=f"No renderiza: {exc}")
        raise TemplateInvalidError(template.id, [issue]) from exc
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
