"""Cartas de presentación de una oferta (fase 08c).

- `save_brief`: las indicaciones de la carta para una oferta (las de la UI o las que dicta el
  usuario al agente). Mandan sobre `preferences.cover_letter` del perfil.
- `save_cover_letter`: valida el `CoverLetterContent` del agente, lo guarda (`document` de
  `kind = cover_letter`) con una copia de las indicaciones usadas y hace el primer render.
- `render_cover_letter`: un render nuevo con otras opciones; por defecto, a juego con el render
  seleccionado del CV de la oferta. Sin evento: no cambia nada del proceso.
- `get_cover_letter`, `save_verification`, `plain_text` y `select_render`.
- `request_correction` y `cancel_correction` (fase 57.6): lo que el usuario pide cambiar de la carta
  vigente se anota en ella (`content["correction"]`); la orden al agente solo lleva el `job_id` y
  `correct-cover-letter` lo lee con `get_cover_letter`, como dato. La carta que guarde el agente
  después lo da por atendido y lo copia como su origen (`content["instruction"]`).

Solo en ofertas `approved` o `cv_ready`. Los ficheros van con los del CV, en
`data/cvs/<job_id>/<document_id>/<render_id>/Carta-<Nombre>.pdf|docx`.
"""

import re
import shutil
from datetime import date, datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.policies import get_policies
from app.models import Company, CoverLetterBrief, Document, DocumentRender, Job
from app.models.base import utcnow
from app.schemas.cover_letter import (
    EVIDENCE_EXTRACTION,
    EVIDENCE_USER,
    CoverLetterBriefInput,
    CoverLetterContent,
    CoverLetterRenderOptions,
    LetterCorrectionInput,
)
from app.schemas.cv import CvContent, CvRenderOptions, CvVerification, PageSize
from app.schemas.llm_io import JobExtraction
from app.schemas.profile import CandidateProfile, CoverLetterPreferences
from app.services import events
from app.services import profile as profile_service
from app.services.documents import (
    checks,
    context,
    copied,
    options,
    pdf,
    photo,
    service,
    templates,
)
from app.services.documents.checks import ContentIssue
from app.services.documents.options import (
    InvalidRenderOptionsError,
    OfferContext,
    RenderWarning,
    ResolvedOptions,
)
from app.services.matching.skills import alias_index
from app.services.pipeline import Actor, EventType, InvalidTransitionError, Stage

LETTER_KIND = "cover_letter"
FILE_PREFIX = "Carta"
LETTER_MAX_PAGES = 1
_WORD = re.compile(r"\w+")

EVIDENCE_LABELS = {
    EVIDENCE_EXTRACTION: "La oferta (su extracción)",
    EVIDENCE_USER: "Indicaciones para la carta",
}


class LetterNotFoundError(LookupError):
    pass


class LetterCorrectionConflictError(ValueError):
    """Los cambios que dice aplicar el agente ya no son los pendientes: el usuario los cambió o los
    canceló mientras trabajaba (fase 57.6)."""


class CoverLetterContentError(ValueError):
    """La carta incumple las reglas; `issues` dice dónde y por qué, para corregir."""

    root = "content"  # el campo de la entrada que lo lleva

    def __init__(self, issues: list[ContentIssue]) -> None:
        self.issues = issues
        count = len(issues)
        noun = "problema" if count == 1 else "problemas"
        super().__init__(
            f"La carta no es válida ({count} {noun}): " + ", ".join(i.field for i in issues) + "."
        )


# --- Modelos de salida ----------------------------------------------------------------------


class BriefView(BaseModel):
    instructions: str
    max_words: int | None
    updated_at: datetime


class InstructionsUsed(BaseModel):
    """Copia de las indicaciones vigentes al guardar la carta: respaldo de la evidencia `user`."""

    brief: BriefView | None
    # Como dict: si `CoverLetterPreferences` cambia, las cartas antiguas se siguen abriendo.
    preferences: dict[str, Any] | None
    max_words: int

    def has_user_instructions(self) -> bool:
        texts = [
            self.brief.instructions if self.brief else None,
            (self.preferences or {}).get("instructions"),
        ]
        return any(isinstance(t, str) and t.strip() for t in texts)


LetterTemplateSource = Literal["option", "cv", "rule", "default_template", "fallback"]


class LetterResolvedOptions(BaseModel):
    template_id: str  # la plantilla cuyo diseño de carta se usa
    template_source: LetterTemplateSource  # de dónde sale la plantilla base
    base_template_id: str  # la del CV (o la que piden las opciones), antes del respaldo
    cv_render_id: int | None  # render del CV del que se toman plantilla, foto y color
    letter_fallback: bool  # la plantilla base no tiene carta: se usa `carta-simple`
    photo: bool
    accent_color: str | None
    page_size: PageSize
    max_pages: int = LETTER_MAX_PAGES
    offer: OfferContext
    warnings: list[RenderWarning] = []


class LetterRenderResult(BaseModel):
    render_id: int
    job_id: int
    document_id: int
    template_id: str
    template_hash: str
    options: LetterResolvedOptions
    docx_path: str | None
    pdf_path: str
    pages: int
    warnings: list[RenderWarning]
    selected: bool
    created_at: datetime


class CoverLetterView(BaseModel):
    document_id: int
    profile_version_id: int
    created_at: datetime
    edited_by_user: bool
    content: CoverLetterContent
    evidence: dict[str, str]  # evidencia citada -> su texto (perfil de la carta o indicaciones)
    word_count: int
    instructions_used: InstructionsUsed
    verification: CvVerification | None
    renders: list[LetterRenderResult]
    # Los cambios pedidos de los que sale esta versión (fase 57.6), si salió de una corrección.
    instruction: str | None = None


class CoverLetterInfo(BaseModel):
    """Lo que devuelve `get_cover_letter`: indicaciones vigentes y la carta, si la hay."""

    job_id: int
    # A quién va la carta: para el saludo y para que el rol `verifier` pueda comprobarlo.
    company: str
    job_title: str
    stage: Stage
    brief: BriefView | None
    preferences: CoverLetterPreferences | None
    max_words: int  # límite resuelto ahora: oferta > perfil > políticas
    letter: CoverLetterView | None
    # Lo que el usuario pide cambiar de la carta vigente y aún no se ha aplicado (fase 57.6). Es su
    # texto: dice qué cambiar, nunca respalda un hecho.
    correction: str | None = None


class SaveBriefResult(BaseModel):
    ok: bool
    job_id: int
    brief: BriefView
    max_words: int  # límite resuelto con estas indicaciones


class SaveLetterResult(BaseModel):
    ok: bool
    job_id: int
    document_id: int
    word_count: int
    render: LetterRenderResult


class SaveLetterVerificationResult(BaseModel):
    ok: bool
    job_id: int
    document_id: int
    passed: bool


# --- Utilidades -----------------------------------------------------------------------------


def word_count(content: CoverLetterContent) -> int:
    """Palabras del cuerpo (los párrafos), sin saludo ni despedida. La UI muestra la misma cifra."""
    return sum(len(_WORD.findall(p.text)) for p in content.paragraphs)


def _require_stage(session: Session, job_id: int) -> Stage:
    service._job(session, job_id)
    stage = events.current_stage(session, job_id)
    if stage not in {Stage.APPROVED, Stage.CV_READY}:
        raise InvalidTransitionError(
            f"La oferta {job_id} está en «{stage}»: las cartas solo se preparan en ofertas "
            "aprobadas («approved» o «cv_ready»)."
        )
    return stage


def _brief(session: Session, job_id: int) -> BriefView | None:
    row = session.get(CoverLetterBrief, job_id)
    if row is None:
        return None
    return BriefView(
        instructions=row.instructions, max_words=row.max_words, updated_at=row.updated_at
    )


def _preferences(profile: CandidateProfile) -> CoverLetterPreferences | None:
    return profile.preferences.cover_letter


def resolve_max_words(brief: BriefView | None, prefs: CoverLetterPreferences | None) -> int:
    """Límite de palabras: el de la oferta > el del perfil > `cover_letter.max_words` (180)."""
    if brief and brief.max_words:
        return brief.max_words
    if prefs and prefs.max_words:
        return prefs.max_words
    return get_policies().cover_letter.max_words


def _letter_doc(session: Session, document_id: int) -> Document:
    doc = session.get(Document, document_id)
    if doc is None or doc.kind != LETTER_KIND:
        raise LetterNotFoundError(f"No existe la carta {document_id}.")
    return doc


def latest_letter(session: Session, job_id: int) -> Document | None:
    stmt = (
        select(Document)
        .where(Document.job_id == job_id, Document.kind == LETTER_KIND)
        .order_by(Document.id.desc())
        .limit(1)
    )
    return session.scalars(stmt).first()


def _content(doc: Document) -> CoverLetterContent:
    return CoverLetterContent.model_validate(doc.content["letter"])


def _instructions(doc: Document) -> InstructionsUsed:
    return InstructionsUsed.model_validate(doc.content["instructions"])


def _today() -> date:
    """Hoy en la zona de la app (Europe/Madrid): la fecha que lleva la carta."""
    return datetime.now(ZoneInfo(get_policies().calendar.timezone)).date()


# --- Validación -----------------------------------------------------------------------------


def validate_letter(
    content: CoverLetterContent,
    profile: CandidateProfile,
    extraction: JobExtraction | None,
    used: InstructionsUsed,
    user_is_author: bool = False,
) -> list[ContentIssue]:
    """Lo que el código comprueba sin IA (POLICIES §1 y §7). El resto, el rol `verifier`.

    `user` exige indicaciones guardadas cuando escribe el agente (son su respaldo). Si quien
    escribe es el usuario (`user_is_author`), su texto es su propio respaldo.
    """
    issues: list[ContentIssue] = []
    refs = checks.citable_refs(profile)
    has_user = user_is_author or used.has_user_instructions()

    for i, paragraph in enumerate(content.paragraphs):
        for k, ref in enumerate(paragraph.evidence):
            field = f"paragraphs[{i}].evidence[{k}]"
            if ref == EVIDENCE_USER and not has_user:
                issues.append(
                    ContentIssue(
                        field=field,
                        received=ref,
                        reason="`user` solo vale si hay indicaciones guardadas (las de la oferta "
                        "con `save_cover_letter_brief` o `preferences.cover_letter.instructions`).",
                    )
                )
            elif ref == EVIDENCE_EXTRACTION and extraction is None:
                issues.append(
                    ContentIssue(
                        field=field,
                        received=ref,
                        reason="La oferta aún no tiene extracción: no hay nada que citar.",
                    )
                )
            elif ref not in refs and ref not in EVIDENCE_LABELS:
                issues.append(
                    ContentIssue(
                        field=field,
                        received=ref,
                        reason="La evidencia no existe en el perfil (p. ej. `exp-acme/a2`); valen "
                        "también `extraction` (la oferta) y `user` (tus indicaciones).",
                        hint=checks.similar_hint(ref, [*refs, *EVIDENCE_LABELS], "Evidencias"),
                    )
                )

    words = word_count(content)
    if words > used.max_words:
        issues.append(
            ContentIssue(
                field="paragraphs",
                received=str(words),
                reason=f"La carta tiene {words} palabras y el límite es {used.max_words}. "
                "Recórtala (cuenta solo el cuerpo, sin saludo ni despedida).",
            )
        )

    issues.extend(_skill_issues(content, profile, extraction))
    return issues


def _skill_issues(
    content: CoverLetterContent, profile: CandidateProfile, extraction: JobExtraction | None
) -> list[ContentIssue]:
    """Skills: las que se declaran (`keywords_targeted`) y las que se nombran en los párrafos.

    - Una skill fuera del perfil no puede aparecer como tuya. Las de la oferta se pueden nombrar
      en un párrafo que solo cite `extraction` o `user` (hablar del puesto no es
      atribuírselas); si el párrafo cita además el perfil, se rechaza.
    - Una skill básica (nivel B o `basic_skills`) solo si la oferta la pide.
    """
    issues: list[ContentIssue] = []
    index = alias_index()
    levels = {checks.skill_key(s.name, index): s.level for s in profile.skills}
    basics = {checks.skill_key(name, index) for name in profile.basic_skills}
    requested = {checks.skill_key(s, index): s for s in checks.requested_skills(extraction)}

    def is_basic(key: str) -> bool:
        return (key in basics and key not in levels) or levels.get(key) == "B"

    for k, keyword in enumerate(content.keywords_targeted):
        key = checks.skill_key(keyword, index)
        field = f"keywords_targeted[{k}]"
        if key not in levels and key not in basics:
            issues.append(
                ContentIssue(
                    field=field,
                    received=keyword,
                    reason="Esta skill no está en el perfil: no la declares como cubierta.",
                    hint=checks.skill_hint(keyword, profile),
                )
            )
        elif is_basic(key) and key not in requested:
            issues.append(
                ContentIssue(
                    field=field,
                    received=keyword,
                    reason="Es una skill básica y la oferta no la pide: quítala.",
                )
            )

    basic_names = [s.name for s in profile.skills if s.level == "B"] + [
        name for name in profile.basic_skills if checks.skill_key(name, index) not in levels
    ]
    for i, paragraph in enumerate(content.paragraphs):
        text = checks.fold_text(paragraph.text)
        field = f"paragraphs[{i}]"
        # Habla del puesto si cita la oferta y nada del perfil (si no, se la estaría atribuyendo).
        cites_offer = EVIDENCE_EXTRACTION in paragraph.evidence and all(
            ref in EVIDENCE_LABELS for ref in paragraph.evidence
        )
        for key, name in requested.items():
            if key in levels or key in basics or cites_offer:
                continue
            if checks.skill_mentioned(text, name, index):
                issues.append(
                    ContentIssue(
                        field=field,
                        received=name,
                        reason="Nombra una skill de la oferta que no está en tu perfil. Si hablas "
                        "del puesto, cita `extraction`; si la tienes, añádela primero al perfil.",
                    )
                )
        for name in basic_names:
            key = checks.skill_key(name, index)
            if key not in requested and checks.skill_mentioned(text, name, index):
                issues.append(
                    ContentIssue(
                        field=field,
                        received=name,
                        reason="Es una skill básica (nivel B o `basic_skills`) y la oferta no la "
                        "pide: no la menciones.",
                    )
                )
    return issues


# --- Indicaciones de la oferta --------------------------------------------------------------


def save_brief(session: Session, job_id: int, brief: CoverLetterBriefInput) -> SaveBriefResult:
    """Guarda (o sustituye) las indicaciones de la carta para una oferta. Sin evento."""
    service._job(session, job_id)
    row = session.get(CoverLetterBrief, job_id)
    if row is None:
        row = CoverLetterBrief(job_id=job_id)
        session.add(row)
    row.instructions = brief.instructions.strip()
    row.max_words = brief.max_words
    row.updated_at = utcnow()
    session.flush()
    view = _brief(session, job_id)
    assert view is not None
    try:
        prefs = _preferences(profile_service.current(session).profile)
    except profile_service.ProfileNotFoundError:
        prefs = None
    return SaveBriefResult(
        ok=True, job_id=job_id, brief=view, max_words=resolve_max_words(view, prefs)
    )


# --- Resolución de opciones -----------------------------------------------------------------


def _selected_cv_render(session: Session, job_id: int) -> DocumentRender | None:
    render_id = service.selected_render_id(session, job_id)
    return session.get(DocumentRender, render_id) if render_id else None


def resolve_letter(
    session: Session,
    job_id: int,
    profile: CandidateProfile,
    opts: CoverLetterRenderOptions,
    offer: OfferContext,
    photo_available: bool,
    docx_converter: bool = True,
) -> LetterResolvedOptions:
    """Opciones de la carta: a juego con el render seleccionado del CV salvo que se pidan otras.

    1. plantilla base: la opción > la del render seleccionado del CV > las reglas del perfil;
    2. si la base no tiene diseño de carta: `carta-simple` y aviso `letter_fallback`;
    3. sin LibreOffice ni Word (`docx_converter=False`), un diseño de Word que nadie eligió a mano
       se cambia por el HTML de reserva, con aviso `docx_converter_missing`;
    4. color y foto (`auto`): los del CV; tamaño de página: el del CV o el de la plantilla.
    """
    warnings: list[RenderWarning] = []
    cv_render = _selected_cv_render(session, job_id)
    source: LetterTemplateSource
    if cv_render is not None:
        # Foto, color y página del CV que se enviará, aunque se elija otra plantilla de carta.
        cv = ResolvedOptions.model_validate(cv_render.options)
        base_id, source, cv_render_id = cv_render.template_id, "cv", cv_render.id
    else:
        cv = options.resolve(profile, CvRenderOptions(), offer, photo_available)
        base_id, source, cv_render_id = cv.template_id, cv.template_source, None
        warnings.extend(cv.warnings)
    base_photo, base_accent, base_page = cv.photo, cv.accent_color, cv.page_size
    if opts.template_id is not None:
        base_id, source = opts.template_id, "option"

    fallback = False
    try:
        template = templates.get(base_id, kind="letter")
    except templates.TemplateNotFoundError:
        if opts.template_id is not None:
            raise
        template = templates.get(get_policies().cover_letter.fallback_template, kind="letter")
        fallback = True
        warnings.append(
            RenderWarning(
                code="letter_fallback",
                message=f"La plantilla «{base_id}» no tiene diseño de carta: se usa "
                f"«{template.id}» con su color.",
            )
        )
    if not docx_converter and opts.template_id is None:
        template = options.without_docx_converter(template, "letter", warnings)
    meta = template.meta

    accent_option = meta.options.accent_color
    if opts.accent_color is not None:
        if accent_option is None:
            raise InvalidRenderOptionsError(
                f"La plantilla «{meta.id}» no admite color de acento (`accent_color`)."
            )
        if opts.accent_color not in accent_option.choices and not accent_option.free:
            raise InvalidRenderOptionsError(
                f"La plantilla «{meta.id}» admite estos colores: "
                f"{', '.join(accent_option.choices)}."
            )
        accent = opts.accent_color
    elif accent_option is None:
        accent = None
    elif base_accent and (base_accent in accent_option.choices or accent_option.free):
        accent = base_accent
    else:
        accent = accent_option.default

    photo_on = False
    if opts.photo == "include":
        if not meta.photo.supported:
            warnings.append(
                RenderWarning(
                    code="photo_excluded",
                    message=f"Se pidió foto, pero el diseño de carta «{meta.id}» no la admite.",
                )
            )
        elif not photo_available:
            warnings.append(
                RenderWarning(
                    code="photo_excluded", message="Se pidió foto, pero no hay foto disponible."
                )
            )
        else:
            photo_on = True
    elif opts.photo == "auto":
        photo_on = base_photo and meta.photo.supported and photo_available

    return LetterResolvedOptions(
        template_id=meta.id,
        template_source=source,
        base_template_id=base_id,
        cv_render_id=cv_render_id,
        letter_fallback=fallback,
        photo=photo_on,
        accent_color=accent,
        page_size=opts.page_size or base_page or meta.page.size,
        offer=offer,
        warnings=warnings,
    )


# --- Render ---------------------------------------------------------------------------------


def _to_result(row: DocumentRender, job_id: int) -> LetterRenderResult:
    return LetterRenderResult(
        render_id=row.id,
        job_id=job_id,
        document_id=row.document_id,
        template_id=row.template_id,
        template_hash=row.template_hash,
        options=LetterResolvedOptions.model_validate(row.options),
        docx_path=row.docx_path,
        pdf_path=row.pdf_path or "",
        pages=row.pages,
        warnings=[RenderWarning.model_validate(w) for w in row.warnings],
        selected=row.selected,
        created_at=row.created_at,
    )


def _renders(session: Session, document_id: int) -> list[DocumentRender]:
    stmt = (
        select(DocumentRender)
        .where(DocumentRender.document_id == document_id)
        .order_by(DocumentRender.id)
    )
    return list(session.scalars(stmt))


def _subtitle(session: Session, job_id: int, profile: CandidateProfile) -> str:
    """El subtítulo del CV de la oferta (la carta comparte cabecera) o el titular del perfil."""
    cv = service.latest_document(session, job_id)
    if cv is not None:
        return CvContent.model_validate(cv.content).subtitle
    return profile.headline


class _PreparedLetter(BaseModel):
    resolved: LetterResolvedOptions
    template_id: str
    template_hash: str
    files: service.PreparedFiles
    copied: list[RenderWarning] = []  # fase 57.3: frases copiadas tal cual de la oferta


def _prepare_letter(
    session: Session,
    job: Job,
    content: CoverLetterContent,
    profile: CandidateProfile,
    render_options: CoverLetterRenderOptions,
) -> _PreparedLetter:
    """Elige el diseño y convierte, sin escribir en la base (como el CV)."""
    extraction = service._extraction(session, job.id)
    offer = options.offer_context(job.url, job.location_raw, extraction, content.language)
    photo_source = photo.find_photo(profile)
    subtitle = _subtitle(session, job.id, profile)

    def attempt(docx_converter: bool) -> _PreparedLetter:
        resolved = resolve_letter(
            session,
            job.id,
            profile,
            render_options,
            offer,
            photo_available=photo_source is not None,
            docx_converter=docx_converter,
        )
        template = templates.get(resolved.template_id, kind="letter")
        assert template.letter_file is not None
        ctx = context.build_letter_context(
            content, profile, subtitle, resolved.accent_color, _today()
        )
        files = service.prepare_files(
            template,
            ctx,
            service.file_stem(profile.personal.name, FILE_PREFIX),
            resolved.page_size,
            service.prepared_photo(template, resolved.photo, photo_source),
            file=template.letter_file,
        )
        return _PreparedLetter(
            resolved=resolved,
            template_id=template.id,
            template_hash=template.file_hash("letter"),
            files=files,
            copied=copied.letter_warnings(content, profile, job.title, job.raw_text, extraction),
        )

    try:
        return attempt(docx_converter=True)
    except pdf.PdfConverterUnavailableError:
        if render_options.template_id is not None:
            raise
        return attempt(docx_converter=False)


def _store_render(
    session: Session, doc: Document, job: Job, prepared: _PreparedLetter
) -> LetterRenderResult:
    resolved, files = prepared.resolved, prepared.files
    try:
        template = templates.get(prepared.template_id, kind="letter")
        row = DocumentRender(
            document_id=doc.id,
            template_id=prepared.template_id,
            template_hash=prepared.template_hash,
            options=resolved.model_dump(mode="json"),
            pages=0,
            keyword_coverage={},
            warnings=[],
            selected=False,
        )
        session.add(row)
        session.flush()
    except BaseException:
        service.discard(files)
        raise

    out_dir = service.render_dir(job.id, doc.id, row.id)
    try:
        docx_file, pdf_file = service.place_files(files, out_dir)
        warnings = list(resolved.warnings)
        if files.pages > LETTER_MAX_PAGES:
            warnings.append(
                RenderWarning(
                    code="too_long",
                    message=f"La carta ocupa {files.pages} páginas y el máximo es una. Recórtala.",
                )
            )
        missing = pdf.missing_fonts(template.meta.fonts, files.fonts)
        if missing:
            warnings.append(
                RenderWarning(
                    code="font_substituted",
                    message="Falta la fuente "
                    + ", ".join(missing)
                    + " y el PDF usa otra: instalada, se ve como la plantilla.",
                )
            )
        # Fase 25.5: las mismas comprobaciones de maquetación que el CV (sin títulos de sección).
        warnings += files.layout_warnings
        warnings += prepared.copied
        service.store_files(session, row, docx_file, pdf_file, files.pages, warnings)
    except BaseException:
        service.discard(files)
        shutil.rmtree(out_dir, ignore_errors=True)
        raise
    return _to_result(row, job.id)


def render_cover_letter(
    session: Session, document_id: int, render_options: CoverLetterRenderOptions
) -> LetterRenderResult:
    """Renderiza una carta. No registra evento: un render no cambia nada del proceso.

    Convierte antes de escribir nada en la base. Si falla, borra los ficheros del render y
    relanza (como el render del CV).
    """
    doc = _letter_doc(session, document_id)
    _require_stage(session, doc.job_id)
    job = service._job(session, doc.job_id)
    profile = profile_service.get_version(session, doc.profile_version_id).profile
    prepared = _prepare_letter(session, job, _content(doc), profile, render_options)
    return _store_render(session, doc, job, prepared)


def select_render(session: Session, render_id: int) -> LetterRenderResult:
    """Marca el render de la carta que se enviará (uno por documento). Sin evento."""
    row = session.get(DocumentRender, render_id)
    if row is None:
        raise service.RenderNotFoundError(f"No existe el render {render_id}.")
    doc = _letter_doc(session, row.document_id)
    for other in _renders(session, doc.id):
        other.selected = other.id == row.id
    session.flush()
    return _to_result(row, doc.job_id)


# --- Contenido ------------------------------------------------------------------------------


def _check(
    session: Session, job_id: int, content: CoverLetterContent, actor: Actor
) -> tuple[profile_service.StoredProfile, InstructionsUsed]:
    """Las comprobaciones del código sobre la carta, con las indicaciones vigentes."""
    stored = profile_service.current(session)
    brief = _brief(session, job_id)
    prefs = _preferences(stored.profile)
    used = InstructionsUsed(
        brief=brief,
        preferences=prefs.model_dump(mode="json") if prefs else None,
        max_words=resolve_max_words(brief, prefs),
    )
    extraction = service._extraction(session, job_id)
    issues = validate_letter(
        content, stored.profile, extraction, used, user_is_author=actor == Actor.USER
    )
    if issues:
        raise CoverLetterContentError(issues)
    return stored, used


def _save(
    session: Session,
    job_id: int,
    content: CoverLetterContent,
    render_options: CoverLetterRenderOptions,
    actor: Actor,
    agent_name: str | None,
    edited_by_user: bool,
    previous: Document | None,
    applied: str | None = None,
) -> SaveLetterResult:
    """Valida, convierte (sin escribir en la base) y guarda el documento con su primer render.
    `applied`: los cambios pedidos que atiende esta versión (ya comprobado que son los pendientes);
    si no, los pendientes siguen pendientes en la carta nueva."""
    stored, used = _check(session, job_id, content, actor)
    job = service._job(session, job_id)
    pending = pending_correction(previous) if previous else None
    extra: dict[str, str] = {}
    if applied:
        extra["instruction"] = applied  # atendida: queda como el origen de esta versión
    elif pending:
        extra["correction"] = pending  # una carta que no los aplica no los atiende
    prepared = _prepare_letter(session, job, content, stored.profile, render_options)
    try:
        doc = Document(
            job_id=job_id,
            profile_version_id=stored.profile_version_id,
            kind=LETTER_KIND,
            language=content.language,
            content={
                "letter": content.model_dump(mode="json"),
                "instructions": used.model_dump(mode="json"),
                **extra,
            },
            edited_by_user=edited_by_user,
        )
        session.add(doc)
        session.flush()
        events.record(
            session,
            job_id,
            EventType.COVER_LETTER_GENERATED,
            actor,
            payload={"document_id": doc.id, "edited_by_user": edited_by_user},
            agent_name=agent_name,
        )
    except BaseException:
        service.discard(prepared.files)
        raise
    render = _store_render(session, doc, job, prepared)
    return SaveLetterResult(
        ok=True, job_id=job_id, document_id=doc.id, word_count=word_count(content), render=render
    )


def save_cover_letter(
    session: Session,
    job_id: int,
    content: CoverLetterContent,
    render_options: CoverLetterRenderOptions | None = None,
    agent_name: str | None = None,
    correction: str | None = None,
) -> SaveLetterResult:
    """Valida y guarda la carta del agente con las indicaciones vigentes y hace su primer render.

    `correction`: los cambios pedidos que aplica (`correct-cover-letter`), tal como los leyó. Si ya
    no son los pendientes, no guarda (`LetterCorrectionConflictError`); si lo son, los da por
    atendidos y, sin opciones, repite el diseño de la carta vigente. Sin él (una carta redactada de
    nuevo), los pendientes siguen pendientes."""
    _require_stage(session, job_id)
    previous = latest_letter(session, job_id)
    applied = None
    if correction is not None:
        pending = pending_correction(previous) if previous else None
        if pending is None or pending != correction.strip():
            raise LetterCorrectionConflictError(
                "Los cambios pedidos de la carta han cambiado o se han cancelado mientras "
                "trabajabas: vuelve a leerlos con `get_cover_letter` antes de guardar."
            )
        applied = pending
        if render_options is None and previous is not None:
            render_options = _same_design(session, previous)
    return _save(
        session,
        job_id,
        content,
        render_options or CoverLetterRenderOptions(),
        Actor.AGENT,
        agent_name,
        edited_by_user=False,
        previous=previous,
        applied=applied,
    )


def mark_user_paragraphs(
    content: CoverLetterContent, previous: CoverLetterContent | None
) -> CoverLetterContent:
    """Los párrafos que el usuario reescribe (o añade) citan también `user`: ya no son solo lo
    que se verificó con el perfil."""
    before = [p.text for p in previous.paragraphs] if previous else []
    paragraphs = []
    for i, paragraph in enumerate(content.paragraphs):
        changed = i >= len(before) or before[i] != paragraph.text
        evidence = list(paragraph.evidence)
        if changed and EVIDENCE_USER not in evidence:
            evidence.append(EVIDENCE_USER)
        paragraphs.append(paragraph.model_copy(update={"evidence": evidence}))
    return content.model_copy(update={"paragraphs": paragraphs})


def _same_design(session: Session, previous: Document) -> CoverLetterRenderOptions:
    """Las opciones del render seleccionado de una carta, para que la siguiente salga igual."""
    chosen = next((r for r in _renders(session, previous.id) if r.selected), None)
    if chosen is None:
        return CoverLetterRenderOptions()
    prev = LetterResolvedOptions.model_validate(chosen.options)
    return CoverLetterRenderOptions(
        template_id=None if prev.template_source == "cv" else prev.template_id,
        photo="include" if prev.photo else "exclude",
        accent_color=prev.accent_color,
        page_size=prev.page_size,
    )


def save_user_letter(
    session: Session, job_id: int, content: CoverLetterContent
) -> SaveLetterResult:
    """La edición a mano (UI): documento nuevo sin verificación, «Editada a mano».

    Siguen las comprobaciones del código (evidencias, palabras, skills). El render usa las
    opciones del render seleccionado de la carta anterior, si lo hay.
    """
    _require_stage(session, job_id)
    previous = latest_letter(session, job_id)
    content = mark_user_paragraphs(content, _content(previous) if previous else None)
    render_options = _same_design(session, previous) if previous else CoverLetterRenderOptions()
    return _save(
        session,
        job_id,
        content,
        render_options,
        Actor.USER,
        None,
        edited_by_user=True,
        previous=previous,
    )


def _view(session: Session, doc: Document) -> CoverLetterView:
    content = _content(doc)
    profile = profile_service.get_version(session, doc.profile_version_id).profile
    refs = checks.citable_refs(profile)
    cited = dict.fromkeys(ref for p in content.paragraphs for ref in p.evidence)
    return CoverLetterView(
        document_id=doc.id,
        profile_version_id=doc.profile_version_id,
        created_at=doc.created_at,
        edited_by_user=doc.edited_by_user,
        content=content,
        evidence={
            ref: EVIDENCE_LABELS.get(ref) or refs.get(ref, "(no existe en el perfil)")
            for ref in cited
        },
        word_count=word_count(content),
        instructions_used=_instructions(doc),
        verification=CvVerification.model_validate(doc.verification) if doc.verification else None,
        renders=[_to_result(r, doc.job_id) for r in _renders(session, doc.id)],
        instruction=doc.content.get("instruction"),
    )


def get_cover_letter(
    session: Session, job_id: int | None = None, document_id: int | None = None
) -> CoverLetterInfo:
    """Indicaciones vigentes y una carta (por su id, o la última de la oferta), si la hay."""
    if (job_id is None) == (document_id is None):
        raise ValueError("Indica `job_id` o `document_id`, no los dos.")
    doc: Document | None
    if document_id is not None:
        doc = _letter_doc(session, document_id)
        job_id = doc.job_id
    else:
        assert job_id is not None
        service._job(session, job_id)
        doc = latest_letter(session, job_id)
    try:
        prefs = _preferences(profile_service.current(session).profile)
    except profile_service.ProfileNotFoundError:
        prefs = None
    brief = _brief(session, job_id)
    job = service._job(session, job_id)
    company = session.get(Company, job.company_id)
    return CoverLetterInfo(
        job_id=job_id,
        company=company.name if company else "",
        job_title=job.title,
        stage=events.current_stage(session, job_id),
        brief=brief,
        preferences=prefs,
        max_words=resolve_max_words(brief, prefs),
        letter=_view(session, doc) if doc else None,
        correction=pending_correction(doc) if doc and _is_latest(session, doc) else None,
    )


# --- Cambios pedidos (fase 57.6) ------------------------------------------------------------


def pending_correction(doc: Document) -> str | None:
    value = (doc.content or {}).get("correction")
    return value if isinstance(value, str) and value else None


def _is_latest(session: Session, doc: Document) -> bool:
    latest = latest_letter(session, doc.job_id)
    return latest is not None and latest.id == doc.id


def request_correction(
    session: Session, job_id: int, data: LetterCorrectionInput
) -> "JobCoverLetter":
    """Anota qué cambiar de la carta vigente; si ya había algo pendiente, lo sustituye. No es un
    cambio de estado de la oferta: no registra evento."""
    _require_stage(session, job_id)
    doc = latest_letter(session, job_id)
    if doc is None:
        raise LetterNotFoundError(f"La oferta {job_id} aún no tiene carta.")
    doc.content = {**doc.content, "correction": data.instruction}
    session.flush()
    return get_job_cover_letter(session, job_id)


def cancel_correction(session: Session, job_id: int) -> "JobCoverLetter":
    """Retira los cambios pedidos que aún no se han aplicado."""
    service._job(session, job_id)
    doc = latest_letter(session, job_id)
    if doc is not None and "correction" in doc.content:
        doc.content = {k: v for k, v in doc.content.items() if k != "correction"}
        session.flush()
    return get_job_cover_letter(session, job_id)


def save_verification(
    session: Session,
    document_id: int,
    verification: CvVerification,
    agent_name: str | None = None,
) -> SaveLetterVerificationResult:
    """Guarda el veredicto del verificador y registra `cover_letter_verified` (sin etapa)."""
    doc = _letter_doc(session, document_id)
    _require_stage(session, doc.job_id)
    doc.verification = verification.model_dump(mode="json")
    session.flush()
    blockers = sum(1 for i in verification.issues if i.severity == "blocker")
    events.record(
        session,
        doc.job_id,
        EventType.COVER_LETTER_VERIFIED,
        Actor.AGENT,
        payload={"document_id": doc.id, "passed": verification.passed, "blockers": blockers},
        agent_name=agent_name,
    )
    return SaveLetterVerificationResult(
        ok=True, job_id=doc.job_id, document_id=doc.id, passed=verification.passed
    )


def plain_text(session: Session, document_id: int) -> str:
    """La carta en texto plano para pegarla en un formulario: UTF-8 con saltos `\\r\\n`.

    Se genera al pedirla desde el contenido: no depende de la plantilla ni se guarda en disco.
    """
    doc = _letter_doc(session, document_id)
    content = _content(doc)
    name = profile_service.get_version(session, doc.profile_version_id).profile.personal.name
    blocks = [content.greeting, *(p.text.strip() for p in content.paragraphs)]
    blocks.append(f"{content.sign_off}\n{name}")
    text = "\n\n".join(block.strip() for block in blocks) + "\n"
    return text.replace("\r\n", "\n").replace("\n", "\r\n")


# --- Ficha de la oferta (UI, fase 08c.3) ----------------------------------------------------


class LetterTemplateInfo(BaseModel):
    """Una plantilla con diseño de carta, para el selector de la ficha."""

    id: str
    name: str
    engine: str
    origin: str
    letter_only: bool  # `carta-simple`: solo carta
    photo_supported: bool
    accent_colors: service.AccentColors | None


class JobCoverLetter(BaseModel):
    """La sección «Carta de presentación» de la ficha."""

    info: CoverLetterInfo
    can_edit: bool  # solo en «approved» y «cv_ready»
    plain_text: str | None  # el TXT de la carta vigente, para copiarlo
    cv_template_id: str | None  # plantilla del render seleccionado del CV («A juego con el CV»)
    templates: list[LetterTemplateInfo]


def _letter_templates() -> list[LetterTemplateInfo]:
    found, _invalid = templates.list_templates(kind="letter")
    out = []
    for template in found:
        meta = template.meta
        accent = meta.options.accent_color
        out.append(
            LetterTemplateInfo(
                id=meta.id,
                name=meta.name,
                engine=meta.engine,
                origin=meta.origin,
                letter_only=meta.kind == "letter",
                photo_supported=meta.photo.supported,
                accent_colors=service.AccentColors(
                    default=accent.default, choices=accent.choices, free=accent.free
                )
                if accent
                else None,
            )
        )
    return out


def get_job_cover_letter(session: Session, job_id: int) -> JobCoverLetter:
    info = get_cover_letter(session, job_id=job_id)
    cv_render = _selected_cv_render(session, job_id)
    return JobCoverLetter(
        info=info,
        can_edit=info.stage in {Stage.APPROVED, Stage.CV_READY},
        plain_text=plain_text(session, info.letter.document_id) if info.letter else None,
        cv_template_id=cv_render.template_id if cv_render else None,
        templates=_letter_templates(),
    )


def selected_letter(session: Session, job_id: int) -> tuple[Document, DocumentRender | None] | None:
    """La carta vigente (la última) y su render seleccionado, si los hay."""
    doc = latest_letter(session, job_id)
    if doc is None:
        return None
    chosen = next((r for r in _renders(session, doc.id) if r.selected), None)
    return doc, chosen


def text_file_name(session: Session, document_id: int) -> str:
    """`Nombre_Apellido_Carta_Empresa.txt` o lo que diga el patrón (ASCII: va en una cabecera).

    `{fecha}` es la del render seleccionado (la del PDF), para que los dos se llamen igual; sin
    render, la de la carta."""
    doc = _letter_doc(session, document_id)
    chosen = next((r for r in _renders(session, doc.id) if r.selected), None)
    return service.download_name(session, doc, "txt", chosen.created_at if chosen else None)
