"""El perfil sin ventana (fase 51.2): el agente lee los documentos subidos y **propone**; la app
guarda con el clic del usuario.

Ninguna herramienta del agente escribe `data/profile.yaml` ni `data/contexto/`: eso sigue siendo
cosa de «Mi perfil» (`profile_editor`, solo desde la UI). Aquí el agente:

- lista y lee el CV y la exportación de LinkedIn que se subieron en «Mi perfil»
  (`data/documentos/cv/` y `linkedin/`). El texto lo extrae la app y se entrega envuelto como
  contenido no confiable, con la detección de inyección (POLICIES §6): una referencia o una oferta
  pegada pueden traer instrucciones de otros. De una exportación de LinkedIn (`.zip`) solo se leen
  los ficheros con datos del propio perfil, nunca mensajes ni contactos (son de terceros);
- propone crear el perfil (lo mínimo, como «Empezar a mano»), cambiar una sección entera o un
  fichero de contexto. La app lo valida y calcula el antes y el después **sin escribir**
  (`save_section` con `dry_run`), y lo deja como un aviso `profile_change` que se contesta en el
  panel de la ejecución: «Guardar», «Pedir cambios» (con un texto para el agente) o «Descartar».
  Al guardar, lo aplica el mismo servicio que «Mi perfil» (validación, historial, versión y
  recálculo); si el fichero cambió entre medias, no se escribe (`conflict`) y el agente vuelve a
  proponer sobre lo que hay.

Excepción: las skills cuyo nivel acaba de elegir el usuario en una cuadrícula de `ask_user` de la
misma ejecución. Si la propuesta no trae nada más, se guarda sin volver a preguntar
(`_already_answered`) y la tarjeta queda en la conversación como guardada. Los textos se confirman
siempre.

El agente no ve el correo, el teléfono ni `private` (`get_profile`): en `personal`, lo que no
manda se conserva y no puede cambiar un dato que ya existe y no ve. Sí puede proponerlos cuando
están vacíos (al crear el perfil desde el CV), y el usuario los ve en la tarjeta. El diff que se
guarda oculta el correo y el teléfono de las líneas que no cambian.
"""

import difflib
import io
import re
import zipfile
from datetime import timedelta
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import UserPrompt
from app.models.base import utcnow
from app.schemas.profile import CandidateProfile
from app.services import (
    context,
    profile_editor,
    profile_proposal_changes,
    profile_reset,
    profile_state,
    sectors,
    source_documents,
    style_samples,
    untrusted,
)
from app.services import profile as profiles
from app.services.profile import MinimalProfile, ProfileSection
from app.services.profile_proposal_changes import ChangeChoice, ProposalChange
from app.services.source_documents import SourceDocumentInfo, UploadFolder

# Los niveles de una cuadrícula: el código solo o seguido de su palabra («C+ · Bastante»).
_LEVEL = re.compile(r"(F|C\+|C|B)(?=$|[\s·:()\-–—])")

ProposalTarget = Literal["profile_create", "profile", "context"]
Decision = Literal["save", "changes", "discard"]
DECISIONS: tuple[str, ...] = ("save", "changes", "discard")
ProposalOutcome = Literal["saved", "changes", "discarded", "conflict", "invalid"]

PROPOSAL_TIMEOUT_SECONDS = 900  # leer un cambio del perfil lleva más que contestar una pregunta
MAX_REASON = 600
MAX_COMMENT = 2000
MAX_DOCUMENT_CHARS = 60_000
MAX_ZIP_MEMBER_BYTES = 400_000
MAX_ZIP_MEMBER_CHARS = 15_000  # por fichero: uno grande no deja sin sitio a los demás
# De la exportación de LinkedIn, solo lo que es del propio perfil (sin mensajes ni contactos).
LINKEDIN_FILES = (
    "Profile.csv",
    "Positions.csv",
    "Education.csv",
    "Skills.csv",
    "Certifications.csv",
    "Languages.csv",
    "Projects.csv",
    "Honors.csv",
    "Courses.csv",
    "Volunteering.csv",
    "Publications.csv",
)
_LINKEDIN_STEMS = frozenset(Path(name).stem.casefold() for name in LINKEDIN_FILES)
PRIVATE_PERSONAL = ("email", "phone")
_PRIVATE_LINE = re.compile(r"^([ +-]\s*(?:email|phone):)\s*(\S.*)$")
_TITLES = {
    "profile_create": "Crear el perfil",
    "profile": "Cambio en el perfil",
    "context": "Cambio en el contexto",
}


class SourceDocumentNotFoundError(LookupError):
    pass


class ProposalValidationError(profiles.ProfileValidationError):
    """Como `ProfileValidationError`, sin la ruta del fichero: al agente le basta qué falla."""

    def __init__(self, section: str, issues: list[profiles.ProfileIssue]) -> None:
        self.path = Path()  # no se usa: el mensaje y los detalles van sin ruta
        # El correo y el teléfono que ya hay no los ve el agente: tampoco en un error.
        self.issues = [
            issue.model_copy(update={"received": profiles.HIDDEN})
            if issue.field.split(".")[-1] in PRIVATE_PERSONAL and issue.received is not None
            else issue
            for issue in issues
        ]
        fields = ", ".join(issue.field for issue in issues)
        ValueError.__init__(
            self, f"La propuesta de `{section}` no es válida ({len(issues)}): {fields}."
        )


class SourceDocuments(BaseModel):
    documents: list[SourceDocumentInfo]


class SourceDocumentText(BaseModel):
    """Un documento fuente para el agente: envuelto como contenido no confiable."""

    folder: UploadFolder
    name: str
    text: str  # dentro de <untrusted_document>
    risk_flags: list[str]
    truncated: bool


class ProposalView(BaseModel):
    """Lo que el agente propone y, contestado, qué decidió el usuario."""

    target: ProposalTarget
    section: str | None
    reason: str
    diff: str  # unificado; el correo y el teléfono que no cambian salen como `<oculto>`
    # Fase 52.4: lo mismo, cambio a cambio y sin YAML. Vacío en las propuestas de antes.
    changes: list[ProposalChange] = []
    # Se puede guardar solo una parte (cambiar una sección del perfil, no crearlo ni el contexto).
    partial: bool = False
    outcome: ProposalOutcome | None = None
    comment: str | None = None  # «Pedir cambios»: lo que hay que cambiar
    generated_ids: list[str] = []
    profile_version_id: int | None = None
    # Guardado en parte: los cambios (por su `id`) que entraron y los que el usuario descartó.
    accepted: list[str] | None = None
    discarded: list[str] | None = None


# --- Documentos fuente -------------------------------------------------------------------------


def list_sources() -> SourceDocuments:
    """El CV y la exportación de LinkedIn subidos en «Mi perfil», de lo más reciente a lo más
    antiguo."""
    found: list[SourceDocumentInfo] = []
    for folder in source_documents.UPLOAD_FOLDERS:
        found += source_documents.list_documents(folder)
    return SourceDocuments(documents=found)


def _decode(data: bytes) -> str:
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def _zip_text(data: bytes) -> str:
    """De un .zip de LinkedIn, los .csv del propio perfil (en la raíz, como los exporta LinkedIn),
    cada uno con su nombre delante y recortado a su parte."""
    parts: list[str] = []
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        by_name = {info.filename: info for info in archive.infolist() if not info.is_dir()}
        for name in LINKEDIN_FILES:
            info = by_name.get(name)
            if info is None:
                continue
            if info.file_size > MAX_ZIP_MEMBER_BYTES:
                parts.append(
                    f"## {name}\n(no se lee: ocupa más de {MAX_ZIP_MEMBER_BYTES // 1000} KB)"
                )
                continue
            text = _decode(archive.read(info)).strip()
            if len(text) > MAX_ZIP_MEMBER_CHARS:
                text = text[:MAX_ZIP_MEMBER_CHARS] + "\n(recortado)"
            parts.append(f"## {name}\n{text}")
    if not parts:
        raise ValueError(
            "El .zip no tiene ninguno de los ficheros del perfil de LinkedIn ("
            + ", ".join(LINKEDIN_FILES[:4])
            + "…)."
        )
    return "\n\n".join(parts)


def read_source(folder: UploadFolder, name: str) -> SourceDocumentText:
    """El texto de un documento subido, extraído por la app."""
    missing = SourceDocumentNotFoundError(
        f"No existe el documento «{name}» en {folder}/ (mira `list_source_documents`)."
    )
    if Path(name).name != name or "\\" in name or name.startswith("."):
        raise missing
    path = source_documents.folder_path(folder) / name
    suffix = path.suffix.casefold()
    if not path.is_file() or suffix not in source_documents.FORMATS[folder]:
        raise missing
    if suffix == ".csv" and Path(name).stem.casefold() not in _LINKEDIN_STEMS:
        # Un .csv suelto de LinkedIn, solo si es de los del propio perfil (no `Connections.csv`
        # ni mensajes: son datos de terceros).
        raise ValueError(
            f"«{name}» no es uno de los ficheros del perfil de LinkedIn ("
            + ", ".join(LINKEDIN_FILES[:4])
            + "…): no se lee."
        )
    data = path.read_bytes()
    try:
        if suffix == ".zip":
            text = _zip_text(data)
        elif suffix == ".csv":
            text = _decode(data).strip()
        else:
            text = style_samples.extract_text(suffix, data)
    except ValueError:
        raise
    except Exception as exc:  # un PDF o un Word dañado: la librería lanza lo que sea
        raise ValueError(f"No se pudo leer el texto de «{name}» ({type(exc).__name__}).") from exc
    if not text.strip():
        raise ValueError(
            f"«{name}» no tiene texto que leer (¿un PDF escaneado?). Pide al usuario que suba el "
            "CV en Word o en texto."
        )
    truncated = len(text) > MAX_DOCUMENT_CHARS
    if truncated:
        text = text[:MAX_DOCUMENT_CHARS]
    flags = [str(flag) for flag in untrusted.assess(text).flags]
    return SourceDocumentText(
        folder=folder,
        name=path.name,
        text=untrusted.wrap_untrusted_document(path.name, text, flags),
        risk_flags=flags,
        truncated=truncated,
    )


# --- Propuestas --------------------------------------------------------------------------------


def _mask_private(diff: str, proposed: set[str]) -> str:
    """En el diff de `personal` (lo recibe el agente), el correo y el teléfono salen como
    `<oculto>` salvo los que propone el propio agente (`proposed`), aunque el YAML los reescriba."""
    lines = []
    for line in diff.splitlines(keepends=True):
        end = "\n" if line.endswith("\n") else ""
        match = _PRIVATE_LINE.match(line.rstrip("\r\n"))
        value = match.group(2).split(" #", 1)[0].strip().strip("\"'") if match else ""
        hide = match is not None and value not in proposed
        lines.append(f"{match.group(1)} {profiles.HIDDEN}{end}" if hide and match else line)
    return "".join(lines)


def _create(
    session: Session,
    target: ProposalTarget,
    section: str | None,
    content: Any,
    reason: str,
    diff: str,
    base_hash: str | None,
    run_id: int | None,
    timeout_seconds: int,
    changes: list[ProposalChange],
) -> UserPrompt:
    now = utcnow()
    clean_reason = " ".join(reason.split())[:MAX_REASON]
    prompt = UserPrompt(
        kind="profile_change",
        message=f"{_TITLES[target]}{f' · {section}' if section else ''}: {clean_reason}",
        items={
            "target": target,
            "section": section,
            "content": content,
            "reason": clean_reason,
            "diff": diff,
            "base_hash": base_hash,
            "changes": [change.model_dump(mode="json") for change in changes],
        },
        run_id=run_id,
        status="pending",
        created_at=now,
        expires_at=now + timedelta(seconds=timeout_seconds),
    )
    session.add(prompt)
    session.flush()
    return prompt


def propose_create(
    session: Session,
    minimal: MinimalProfile,
    reason: str,
    run_id: int | None = None,
    timeout_seconds: int = PROPOSAL_TIMEOUT_SECONDS,
) -> UserPrompt:
    """Crear el perfil con lo mínimo (lo de «Empezar a mano»). Solo si aún no hay perfil o el que
    hay es el de ejemplo (fase 52.2): al guardarlo, lo sustituye."""
    if profile_state.state(session).state not in ("missing", "example"):
        raise ValueError(
            "Ya hay perfil: propón cada cambio con `propose_profile_change` (lee antes el perfil "
            "con `get_profile`)."
        )
    # El sector elegido en Primeros pasos manda sobre el que deduzca el agente del CV; si lo
    # cambia, el motivo de la propuesta lo dice.
    if sectors.overrides(session, minimal):
        reason = f"{reason} (Sector: el elegido en Primeros pasos.)"
    minimal = sectors.with_pending(session, minimal)
    data = minimal.to_data()
    CandidateProfile.model_validate(data)
    text = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=100)
    diff = "".join(
        difflib.unified_diff(
            [], text.splitlines(keepends=True), "profile.yaml (no existe)", "profile.yaml (nuevo)"
        )
    )
    content = minimal.model_dump(mode="json")
    found = [
        change
        for key, value in data.items()
        if key != "schema_version"
        for change in profile_proposal_changes.changes(key, None, value)
    ]
    return _create(
        session, "profile_create", None, content, reason, diff, None, run_id, timeout_seconds,
        found,
    )  # fmt: skip


def _plain(value: Any) -> Any:
    """Para comparar datos: sin valores vacíos (lo que `get_profile` rellena por defecto) y con
    las fechas como texto."""
    if isinstance(value, dict):
        items = {k: _plain(v) for k, v in value.items()}
        return {k: v for k, v in items.items() if v not in (None, "", [], {})}
    if isinstance(value, list):
        return [_plain(v) for v in value]
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, bool | int | float) or value is None:
        return value
    return str(value)


def _same(old: Any, new: Any) -> bool:
    return bool(_plain(old) == _plain(new))


def _resolve_personal(old: dict[str, Any], new: Any) -> Any:
    """`personal` tal como lo ve el agente, con el correo y el teléfono que no ve."""
    if not isinstance(new, dict):
        return new
    merged = dict(new)
    for key in PRIVATE_PERSONAL:
        before = old.get(key)
        given = merged.get(key)
        if given in (None, "", profiles.HIDDEN):
            if before:
                merged[key] = before  # lo que no ve se conserva
            else:
                merged.pop(key, None)
        elif before and given != before:
            raise ValueError(
                f"`personal.{key}` ya tiene un valor que no ves: no se cambia desde aquí (se "
                "cambia en «Mi perfil»). Quítalo de la propuesta."
            )
    return merged


def _fold(name: Any) -> str:
    return " ".join(str(name).split()).casefold()


def _answered_levels(session: Session, run_id: int) -> dict[str, str]:
    """El nivel que el usuario eligió para cada skill en las cuadrículas de la ejecución (manda la
    última respuesta). Si además escribió algo, esa pregunta no cuenta: puede matizar lo elegido."""
    levels: dict[str, str] = {}
    rows = session.scalars(
        select(UserPrompt)
        .where(
            UserPrompt.run_id == run_id,
            UserPrompt.kind == "question",
            UserPrompt.status == "done",
        )
        .order_by(UserPrompt.answered_at, UserPrompt.id)
    )
    for prompt in rows:
        for reply in (prompt.answers or {}).get("questions") or []:
            for row in reply.get("rows") or []:
                level = _LEVEL.match(row.get("selected") or "")
                if level is None or reply.get("text"):
                    levels.pop(_fold(row["item"]), None)
                else:
                    levels[_fold(row["item"])] = level.group(1)
    return levels


def _already_answered(session: Session, run_id: int, section: str, old: Any, new: Any) -> bool:
    """Si la propuesta solo añade skills, o cambia su nivel, con lo que el usuario ya eligió en esta
    ejecución. Cualquier otra cosa (quitar, renombrar, reordenar, otra categoría) se confirma."""
    if section != "skills":
        return False
    before = {_fold(skill["name"]): _plain(skill) for skill in old or []}
    after = {_fold(skill["name"]): _plain(skill) for skill in new}
    if len(after) != len(new) or [name for name in after if name in before] != list(before):
        return False
    levels = _answered_levels(session, run_id)
    for name, skill in after.items():
        if skill == before.get(name):
            continue
        if levels.get(name) != skill["level"]:
            return False
        if name in before and {**before[name], "level": skill["level"]} != skill:
            return False
    return True


def propose_change(
    session: Session,
    section: ProfileSection,
    content: Any,
    reason: str,
    run_id: int | None = None,
    timeout_seconds: int = PROPOSAL_TIMEOUT_SECONDS,
) -> UserPrompt:
    """Una sección entera del perfil, como la da `get_profile` con lo cambiado. Se valida y se
    calcula el diff sin escribir; un error de validación vuelve al agente con cada problema."""
    # Fase 52.2: no sobre el perfil de ejemplo, y con el fichero importado si iba por delante.
    profile_reset.ensure_current(session)
    editable = profile_editor.get_editable(session)
    if not editable.exists or editable.profile is None:
        raise profiles.ProfileNotFoundError(
            "Aún no hay perfil: empieza con `propose_profile_create`."
        )
    proposed: set[str] = set()
    if section == "personal":
        if isinstance(content, dict):
            given = (content.get(key) for key in PRIVATE_PERSONAL)
            proposed = {str(v).strip() for v in given if v and v != profiles.HIDDEN}
        content = _resolve_personal(editable.profile.get("personal") or {}, content)
    try:
        result = profile_editor.save_section(
            session, section, content, editable.file_hash, dry_run=True
        )
    except profiles.ProfileValidationError as exc:
        # Sin la ruta del fichero: el agente solo necesita qué falla y dónde.
        raise ProposalValidationError(section, exc.issues) from exc
    # Una lista sin ids (idiomas…) se reescribe aunque no cambie: cuenta lo que dice, no su formato.
    if not result.changed or _same(editable.profile.get(section), content):
        raise ValueError(f"La sección `{section}` quedaría igual: no hay nada que proponer.")
    diff = _mask_private(result.diff, proposed) if section == "personal" else result.diff
    # El correo y el teléfono que no se proponen no salen: `_resolve_personal` los deja igual.
    found = profile_proposal_changes.changes(section, editable.profile.get(section), content)
    prompt = _create(
        session, "profile", section, content, reason, diff, editable.file_hash, run_id,
        timeout_seconds, found,
    )  # fmt: skip
    if run_id is not None and _already_answered(
        session, run_id, section, editable.profile.get(section), content
    ):
        decide(session, prompt, "save", None)
        if (prompt.answers or {}).get("outcome") == "saved":
            prompt.status = "done"
            prompt.answered_at = utcnow()
        else:  # no se pudo guardar: que decida el usuario, como siempre
            prompt.answers = prompt.answer = None
        session.flush()
    return prompt


def propose_context(
    session: Session,
    section: context.ContextSection,
    text: str,
    reason: str,
    run_id: int | None = None,
    timeout_seconds: int = PROPOSAL_TIMEOUT_SECONDS,
) -> UserPrompt:
    """Un fichero de contexto entero (`data/contexto/<section>.md`)."""
    document = context.get_document(section)
    new = text.replace("\r\n", "\n").rstrip("\n") + "\n"
    if len(new.encode("utf-8")) > context.MAX_BYTES:
        raise context.ContextTooLargeError(
            f"{context.file_name(section)} pasaría de {context.MAX_BYTES // 1024} KB: acórtalo."
        )
    old = document.text if document.exists else ""
    if old.replace("\r\n", "\n") == new:
        raise ValueError(f"{context.file_name(section)} quedaría igual: no hay nada que proponer.")
    name = context.file_name(section)
    diff = "".join(
        difflib.unified_diff(
            old.replace("\r\n", "\n").splitlines(keepends=True),
            new.splitlines(keepends=True),
            f"{name} (ahora)",
            f"{name} (con el cambio)",
        )
    )
    found = [
        ProposalChange(
            id="[]",
            section=section,
            kind="modified" if old.strip() else "added",
            field="context",
            before=old.replace("\r\n", "\n") or None,
            after=new,
        )
    ]
    return _create(
        session, "context", section, new, reason, diff, document.file_hash, run_id,
        timeout_seconds, found,
    )  # fmt: skip


# --- Lo que decide el usuario ------------------------------------------------------------------


def view(prompt: UserPrompt) -> ProposalView | None:
    items = prompt.items or {}
    if prompt.kind != "profile_change" or "target" not in items:
        return None
    answers = prompt.answers or {}
    found = [ProposalChange.model_validate(c) for c in items.get("changes") or []]
    return ProposalView(
        target=items["target"],
        section=items.get("section"),
        reason=items.get("reason") or "",
        diff=items.get("diff") or "",
        changes=found,
        partial=items["target"] == "profile" and bool(found),
        outcome=answers.get("outcome"),
        comment=answers.get("comment"),
        generated_ids=list(answers.get("generated_ids") or []),
        profile_version_id=answers.get("profile_version_id"),
        accepted=answers.get("accepted"),
        discarded=answers.get("discarded"),
    )


def decide(
    session: Session,
    prompt: UserPrompt,
    decision: str,
    comment: str | None,
    selection: dict[str, ChangeChoice] | None = None,
) -> None:
    """«Guardar», «Pedir cambios» o «Descartar». Al guardar, lo aplica el servicio de «Mi
    perfil»; si el fichero cambió desde la propuesta, no se escribe y queda `conflict`; si ya no
    se puede guardar por otra cosa (una historia cita lo que se quita, el esquema cambió), queda
    `invalid` con el motivo, para que el agente no se quede esperando.

    Con `selection` (fase 52.4), solo lo aceptado de una sección del perfil, con los textos que
    el usuario corrigió. Si lo elegido no se puede guardar (una historia cita un logro que se
    descarta…), es un error y la propuesta sigue pendiente: lo que falla es la elección, no la
    propuesta. Sin nada aceptado, es descartarla."""
    if decision not in DECISIONS:
        raise ValueError(f"Una propuesta se contesta con: {', '.join(DECISIONS)}.")
    items = prompt.items or {}
    target: ProposalTarget = items["target"]
    clean = " ".join((comment or "").split())[:MAX_COMMENT] or None
    answers: dict[str, Any] = {"outcome": None, "comment": clean}
    if decision == "save" and selection:
        if target != "profile" or not items.get("changes"):
            raise ValueError("Esta propuesta se guarda entera o se descarta.")
        content, accepted, discarded = _selected(session, items, selection)
        if accepted is not None:
            answers.update(accepted=accepted, discarded=discarded)
            if not accepted:
                decision = "discard"
            items = {**items, "content": content}
    if decision == "discard":
        answers["outcome"] = "discarded"
    elif decision == "changes":
        if not clean:
            raise ValueError("Falta decir qué hay que cambiar.")
        answers["outcome"] = "changes"
    else:
        try:
            answers.update(_save(session, target, items, prompt.run_id))
            answers["outcome"] = "saved"
        except profile_editor.ProfileConflictError:
            answers["outcome"] = "conflict"
        except profiles.ProfileValidationError as exc:
            answers["outcome"] = "invalid"
            answers["comment"] = "No es válido: " + ", ".join(i.field for i in exc.issues) + "."
        except ValueError as exc:  # ProfileReferencedError, ContextTooLargeError…
            answers["outcome"] = "invalid"
            answers["comment"] = str(exc)[:MAX_COMMENT]
    prompt.answers = answers
    prompt.answer = answers["outcome"]


def _selected(
    session: Session, items: dict[str, Any], selection: dict[str, ChangeChoice]
) -> tuple[Any, list[str] | None, list[str] | None]:
    """La sección con lo elegido, comprobada sin escribir. Si el perfil cambió desde la
    propuesta, no se elige nada (`None`): el guardado lo marcará como `conflict`."""
    section = items["section"]
    editable = profile_editor.get_editable(session)
    if editable.profile is None or editable.file_hash != items.get("base_hash"):
        return items["content"], None, None
    before = editable.profile.get(section)
    content, accepted, discarded = profile_proposal_changes.apply(
        section, before, items["content"], selection
    )
    if not accepted:
        return content, accepted, discarded
    try:
        profile_editor.save_section(session, section, content, editable.file_hash, dry_run=True)
    except profiles.ProfileValidationError as exc:
        fields = ", ".join(issue.field for issue in exc.issues)
        raise ValueError(f"Con lo elegido, el perfil no sería válido ({fields}).") from exc
    except profile_editor.ProfileReferencedError as exc:
        raise ValueError(f"Con lo elegido no se puede guardar: {exc}") from exc
    return content, accepted, discarded


def _save(
    session: Session, target: ProposalTarget, items: dict[str, Any], run_id: int | None
) -> dict[str, Any]:
    content = items["content"]
    if target == "profile_create":
        # Fase 52.2: si el perfil que hay es el de ejemplo, el nuevo lo sustituye (con copia). Son
        # dos pasos con su propio lock: si crear fallara, el ejemplo ya se quitó, pero queda su
        # copia en `data/backups/` y «Mi perfil» vuelve a ofrecer empezar.
        current = profile_state.state(session)
        if current.state == "example":
            raw = profile_editor._read(profiles.default_path())
            profile_reset.remove_example(
                session, profile_editor.file_hash(raw) if raw is not None else None
            )
        created = profile_editor.create_profile(
            session, MinimalProfile.model_validate(content), origin="agent", run_id=run_id
        )
        return {"profile_version_id": created.profile_version_id}
    if target == "profile":
        saved = profile_editor.save_section(
            session, items["section"], content, items["base_hash"], origin="agent", run_id=run_id
        )
        return {
            "profile_version_id": saved.profile_version_id,
            "generated_ids": saved.generated_ids,
        }
    document, before = context.save_document(items["section"], content, items["base_hash"])
    profile_editor.record_edit(
        session, "context", items["section"], "save", before, document.file_hash
    )
    return {}
