"""Editor de ajustes de una plantilla propia (fase 57.9b).

Lo seguro de tocar, sin editar el código de la plantilla: el color de acento (si la plantilla lo
admite), la tipografía (de una lista), el tamaño del texto y los márgenes (solo motor docx), las
secciones visibles por defecto y la foto (sí o no, y su forma). Se guarda en `template.yaml`
(`style`, `options.accent_color.default`, `photo`) y se aplica al renderizar:

- motor docx: se retocan las fuentes, los tamaños y los márgenes del Word ya generado;
- motor html: una hoja de estilo añadida al final cambia la fuente.

El color va por la opción de color de acento que ya usan los dos motores. En HTML no se escala el
texto ni se cambian los márgenes: cada diseño fija sus tamaños y algunos llegan al borde.
"""

import hashlib
import io
import os
import re
import shutil
import tempfile
import threading
from pathlib import Path
from typing import Any

import yaml as pyyaml
from pydantic import BaseModel, Field, ValidationError
from ruamel.yaml import YAML

from app.core.validation import describe_error
from app.schemas.cv import (
    FONT_CHOICES,
    HexColor,
    PhotoShape,
    SectionName,
    TemplateMeta,
    TemplateStyle,
)
from app.services.documents import photo, templates
from app.services.documents.engines.html import PHOTO_URL
from app.services.documents.templates import META_FILE, Template

# Respaldo de cada fuente en HTML: si no está instalada, otra del mismo tipo.
_SERIF = frozenset({"Cambria", "Georgia", "Garamond", "Times New Roman"})


class StyleInput(BaseModel):
    """Los ajustes que manda el editor, todos a la vez: guardar reemplaza el bloque `style` entero.
    `None` en la fuente, el tamaño o los márgenes: los de la plantilla (se quita el ajuste)."""

    accent_color: HexColor | None = None
    font: str | None = Field(default=None, max_length=40)
    font_scale: float | None = Field(default=None, ge=0.85, le=1.2)
    margins_mm: float | None = Field(default=None, ge=8, le=30)
    hidden_sections: list[SectionName] = []
    photo: bool | None = None  # solo si la plantilla tiene hueco de foto
    photo_shape: PhotoShape | None = None


class StyleView(BaseModel):
    """Lo que se puede ajustar en una plantilla y cómo está ahora."""

    template_id: str
    name: str
    engine: str
    editable: bool  # las de la app se duplican antes de ajustarlas
    accent_choices: list[str] | None  # `None`: la plantilla no admite color de acento
    fonts: list[str]
    scalable: bool  # tamaño del texto y márgenes: solo docx
    photo_slot: bool  # tiene hueco de foto (aunque ahora esté quitada)
    sections: list[SectionName]
    current: StyleInput
    preview_version: str  # para pedir la preview guardada sin caché


class StylePreview(BaseModel):
    template_id: str
    version: str  # para pedir el PNG sin caché
    pages: int
    max_pages: int
    warnings: list[str]


class TemplateNotEditableError(ValueError):
    """Es una plantilla de la app: se duplica antes de ajustarla."""


# --- Lo que se puede ajustar ----------------------------------------------------------------


def _fonts(meta: TemplateMeta) -> list[str]:
    return list(dict.fromkeys([*meta.fonts, *FONT_CHOICES]))


def _photo_slot(meta: TemplateMeta) -> bool:
    return meta.photo.supported or meta.style.photo_off


def view(template_id: str) -> StyleView:
    from app.services.documents import template_admin

    template = templates.get(template_id)
    meta = template.meta
    accent = meta.options.accent_color
    return StyleView(
        template_id=meta.id,
        name=meta.name,
        engine=meta.engine,
        editable=template_admin.is_user_template(template),
        accent_choices=list(accent.choices) if accent else None,
        fonts=_fonts(meta),
        scalable=meta.engine == "docx",
        photo_slot=_photo_slot(meta),
        sections=list(meta.sections),
        current=StyleInput(
            accent_color=accent.default if accent else None,
            font=meta.style.font,
            font_scale=meta.style.font_scale,
            margins_mm=meta.style.margins_mm,
            hidden_sections=list(meta.style.hidden_sections),
            photo=meta.photo.supported if _photo_slot(meta) else None,
            photo_shape=meta.photo.shape if _photo_slot(meta) else None,
        ),
        preview_version=_mtime(template.path / "preview.png"),
    )


def _mtime(path: Path) -> str:
    try:
        return str(path.stat().st_mtime_ns)
    except OSError:
        return ""


def _apply(data: dict[str, Any], meta: TemplateMeta, style: StyleInput) -> None:
    """Escribe los ajustes en el `template.yaml` (`data`), sin tocar lo demás."""
    if style.accent_color is not None:
        if meta.options.accent_color is None:
            raise ValueError("Esta plantilla no admite color de acento.")
        accent = data["options"]["accent_color"]
        color = style.accent_color.upper()
        choices = [str(c).upper() for c in accent["choices"]]
        if color not in choices:
            accent["choices"].append(color)
        accent["default"] = next(c for c in accent["choices"] if str(c).upper() == color)
    if style.font is not None and style.font not in _fonts(meta):
        raise ValueError(f"La fuente «{style.font}» no está en la lista.")
    unknown = [s for s in style.hidden_sections if s not in meta.sections]
    if unknown:
        raise ValueError(f"La plantilla no tiene estas secciones: {', '.join(unknown)}.")
    if len(set(style.hidden_sections)) >= len(meta.sections):
        raise ValueError("Tiene que quedar al menos una sección visible.")
    scalable = meta.engine == "docx"
    block: dict[str, Any] = {}
    if style.font:
        block["font"] = style.font
    if scalable and style.font_scale is not None and abs(style.font_scale - 1) > 0.001:
        block["font_scale"] = round(style.font_scale, 2)
    if scalable and style.margins_mm is not None:
        block["margins_mm"] = round(style.margins_mm, 1)
    if style.hidden_sections:
        block["hidden_sections"] = [s for s in meta.sections if s in style.hidden_sections]
    # La foto: `photo.supported` y `photo.shape` son lo que usan los motores. En `style` se apunta
    # que había hueco (`photo_off`, para poder volver a ponerla) y la forma elegida aquí
    # (`photo_shape`, que en html cambia la de la hoja de la plantilla).
    if _photo_slot(meta):
        photo_data = data.setdefault("photo", {})
        if style.photo is not None:
            photo_data["supported"] = style.photo
            if not style.photo:
                block["photo_off"] = True
        elif meta.style.photo_off:
            block["photo_off"] = True
        if style.photo_shape is not None:
            photo_data["shape"] = style.photo_shape
            if style.photo_shape != meta.photo.shape or meta.style.photo_shape:
                block["photo_shape"] = style.photo_shape
    if block:
        data["style"] = block
    elif "style" in data:
        del data["style"]


def _yaml() -> YAML:
    yaml = YAML()
    yaml.preserve_quotes = True
    yaml.width = 4096
    return yaml


def _draft(template: Template, style: StyleInput) -> tuple[dict[str, Any], TemplateMeta]:
    yaml = _yaml()
    with (template.path / META_FILE).open(encoding="utf-8") as fh:
        data = yaml.load(fh)
    _apply(data, template.meta, style)
    out = io.StringIO()
    yaml.dump(data, out)
    try:
        meta = TemplateMeta.model_validate(pyyaml.safe_load(out.getvalue()))
    except ValidationError as exc:
        reasons = [describe_error(error)[1] for error in exc.errors(include_url=False)]
        raise ValueError("; ".join(reasons)) from exc
    return data, meta


# --- Vista previa y guardado ----------------------------------------------------------------


_LOCKS: dict[str, threading.Lock] = {}
_LOCKS_GUARD = threading.Lock()


def _lock(template_id: str) -> threading.Lock:
    with _LOCKS_GUARD:
        return _LOCKS.setdefault(template_id, threading.Lock())


def _drafts_dir(template_id: str) -> Path:
    from app.services.documents import authoring

    folder = authoring.previews_dir() / "style" / template_id
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def _version(style: StyleInput) -> str:
    """Un borrador, un nombre: dos peticiones con ajustes distintos no se pisan el fichero."""
    return hashlib.sha256(style.model_dump_json().encode()).hexdigest()[:16]


_KEEP_DRAFTS = 6  # los últimos borradores de cada plantilla; los demás se borran


def _render(template: Template, pdf_path: Path, png_path: Path) -> StylePreview:
    from app.services import profile as profile_service
    from app.services.documents import pdf, preview

    candidate = profile_service.load_from_yaml(profile_service.EXAMPLE_PATH)
    preview.render_preview(
        template, candidate, pdf_path, photo_source=preview.DEMO_PHOTO, output_png=png_path
    )
    info = pdf.read_pdf(pdf_path)
    meta = template.meta
    warnings = []
    if info.pages > meta.page.max_pages:
        warnings.append(
            f"Con el perfil de ejemplo ocupa {info.pages} páginas y la plantilla admite "
            f"{meta.page.max_pages}."
        )
    wanted = [meta.style.font] if meta.style.font else meta.fonts
    missing = pdf.missing_fonts(wanted, info.fonts)
    if missing:
        warnings.append(
            f"La fuente {', '.join(missing)} no está instalada en este equipo: el PDF usa otra."
        )
    return StylePreview(
        template_id=meta.id,
        version=png_path.stem,
        pages=info.pages,
        max_pages=meta.page.max_pages,
        warnings=warnings,
    )


def preview_draft(template_id: str, style: StyleInput) -> StylePreview:
    """Renderiza la plantilla con los ajustes del editor, sin guardarlos."""
    template = templates.get(template_id)
    _data, meta = _draft(template, style)
    folder = _drafts_dir(template.id)
    version = _version(style)
    with _lock(template.id):
        result = _render(
            Template(meta=meta, path=template.path),
            folder / f"{version}.pdf",
            folder / f"{version}.png",
        )
        drafts = sorted(folder.glob("*.png"), key=lambda p: p.stat().st_mtime_ns, reverse=True)
        for old in drafts[_KEEP_DRAFTS:]:
            old.unlink(missing_ok=True)
            old.with_suffix(".pdf").unlink(missing_ok=True)
    return result


def draft_png(template_id: str, version: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{16}", version):
        raise templates.TemplateNotFoundError("Esa vista previa no existe.")
    png = _drafts_dir(templates.get(template_id).id) / f"{version}.png"
    if not png.is_file():
        raise templates.TemplateNotFoundError("Esa vista previa ya no existe.")
    return png


def _replace(source: Path, target: Path) -> None:
    """Copia `source` sobre `target` de golpe: nunca queda un fichero a medias."""
    tmp = target.with_name(f".{target.name}.tmp")
    shutil.copyfile(source, tmp)
    os.replace(tmp, target)


def save(template_id: str, style: StyleInput) -> StylePreview:
    """Guarda los ajustes en una plantilla propia y rehace su preview de la galería."""
    from app.services.documents import template_admin

    template = templates.get(template_id)
    if not template_admin.is_user_template(template):
        raise TemplateNotEditableError(
            f"«{template.meta.name}» es una plantilla de la app: hay que duplicarla para ajustarla."
        )
    data, meta = _draft(template, style)
    workdir = Path(tempfile.mkdtemp(prefix="cai-style-"))
    try:
        # Primero se renderiza con los ajustes nuevos: si falla, el fichero no se toca.
        result = _render(
            Template(meta=meta, path=template.path), workdir / "preview.pdf", workdir / "p.png"
        )
        with (workdir / META_FILE).open("w", encoding="utf-8", newline="\n") as fh:
            _yaml().dump(data, fh)
        with _lock(template.id):
            _replace(workdir / META_FILE, template.path / META_FILE)
            _replace(workdir / "preview.pdf", template.path / "preview.pdf")
            if (workdir / "p.png").is_file():
                _replace(workdir / "p.png", template.path / "preview.png")
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
    return result


# --- Aplicarlo al renderizar ----------------------------------------------------------------

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_FONT_ATTRS = ("ascii", "hAnsi", "cs", "eastAsia")
_THEME_ATTRS = ("asciiTheme", "hAnsiTheme", "cstheme", "eastAsiaTheme")


def _xml_parts(document: Any) -> list[Any]:
    """Los elementos XML con texto o estilos del Word: cuerpo, estilos, cabeceras y pies."""
    parts = [document.element, document.styles.element]
    for section in document.sections:
        for item in (section.header, section.footer, section.first_page_header):
            if item is not None and not item.is_linked_to_previous:
                parts.append(item._element)
    return parts


def _ensure_default_fonts(document: Any) -> Any:
    """`w:rPrDefault/w:rPr/w:rFonts` de los estilos, creado si no existe."""
    from docx.oxml import OxmlElement

    styles = document.styles.element
    defaults = styles.find(f"{_W}docDefaults")
    if defaults is None:
        defaults = OxmlElement("w:docDefaults")
        styles.insert(0, defaults)
    rpr_default = defaults.find(f"{_W}rPrDefault")
    if rpr_default is None:
        rpr_default = OxmlElement("w:rPrDefault")
        defaults.insert(0, rpr_default)
    rpr = rpr_default.find(f"{_W}rPr")
    if rpr is None:
        rpr = OxmlElement("w:rPr")
        rpr_default.append(rpr)
    fonts = rpr.find(f"{_W}rFonts")
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    return fonts


def apply_docx(document: Any, style: TemplateStyle) -> None:
    """La fuente, el tamaño y los márgenes de `style` en un Word ya renderizado (python-docx)."""
    from docx.shared import Mm

    if style.font:
        _ensure_default_fonts(document)
        for root in _xml_parts(document):
            for fonts in root.iter(f"{_W}rFonts"):
                for attr in _THEME_ATTRS:
                    fonts.attrib.pop(f"{_W}{attr}", None)
                for attr in _FONT_ATTRS:
                    fonts.set(f"{_W}{attr}", style.font)
    if style.font_scale and abs(style.font_scale - 1) > 0.001:
        for root in _xml_parts(document):
            for tag in ("sz", "szCs"):
                for size in root.iter(f"{_W}{tag}"):
                    value = size.get(f"{_W}val")
                    if value and value.isdigit():
                        size.set(f"{_W}val", str(max(2, round(int(value) * style.font_scale))))
    if style.margins_mm is not None:
        for section in document.sections:
            margin = Mm(style.margins_mm)
            section.top_margin = section.bottom_margin = margin
            section.left_margin = section.right_margin = margin


_RADIUS = {"circle": "50%", "square": "0", "rounded": f"{photo.ROUNDED_RADIUS * 100:g}%"}


def style_css(style: TemplateStyle) -> str:
    """La hoja que se añade al final del HTML (motor html): la fuente y la forma de la foto."""
    rules = []
    if style.font:
        fallback = "serif" if style.font in _SERIF else "sans-serif"
        # `_font_name` (esquema) solo deja letras, dígitos, espacios y guiones: no rompe el CSS.
        font = re.sub(r"[^A-Za-z0-9 \-]", "", style.font)
        # Con `!important`, porque las plantillas fijan la fuente en sus clases; el código y el
        # texto monoespaciado conservan la suya.
        keep = ":not(code):not(pre):not(kbd):not(samp)"
        rules.append(f'body, body *{keep} {{ font-family: "{font}", {fallback} !important; }}')
    if style.photo_shape:
        radius = _RADIUS[style.photo_shape]
        rules.append(f'img[src="{PHOTO_URL}"] {{ border-radius: {radius} !important; }}')
    return f"<style>{' '.join(rules)}</style>" if rules else ""


def with_style(html: str, style: TemplateStyle) -> str:
    extra = style_css(style)
    if not extra:
        return html
    at = html.lower().rfind("</head>")
    return html[:at] + extra + html[at:] if at >= 0 else extra + html
