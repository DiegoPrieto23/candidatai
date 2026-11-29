"""Avisos al usuario: «completa el captcha en InfoJobs», «inicia sesión en…».

Los pide el agente al buscar ofertas (`request_user_action`) o el worker en una candidatura
asistida. La UI los enseña en un pop-up (y en una notificación del sistema, si la activaste) y tú
contestas «Ya está» o «Saltar». Quien lo pidió espera como mucho hasta `expires_at` (5 minutos por
defecto, `wait_user_action` en tramos cortos) y luego sigue: si no contestaste, ese paso se salta.

Nada aquí resuelve ni esquiva un captcha: solo te avisa para que lo hagas tú (POLICIES §5.3).

Las preguntas del agente (`ask_user`) van por el mismo camino: así no tienes que ir a su ventana.
Contestas en el pop-up y `wait_user_action` le devuelve `answer`. «Saltar» o que caduque le dice que
te lo pregunte en la terminal, donde siempre puedes contestar también.

Fase 49.2: antes de redactar un CV, la tanda de skills (`ask_skills`) es una pregunta con formato:
cada skill que la oferta pide y el perfil no respalda se contesta «Sí» / «Por encima» / «No», y
cada duda del agente, con texto. La app guarda la marca de «Habilidades por desarrollar» con tu
clic: «No» → «No la tengo» (no vuelve a preguntarse ni sale en el CV) y «Sí» → «La tengo»
(pendiente de pasar al perfil). «Por encima» no deja marca: el agente la añade a los básicos.
"""

import time
from datetime import datetime, timedelta
from typing import Any, Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import session_scope
from app.models import ApplicationAttempt, Source, UserPrompt
from app.models.base import utcnow

PromptKind = Literal["captcha", "anti_bot", "login_required"]
PromptViewKind = Literal[
    "captcha", "anti_bot", "login_required", "question", "permission", "skill_check"
]
# Fase 48.1b: lo que se contesta a un permiso.
PermissionAnswer = Literal["once", "always", "deny"]
PERMISSION_ANSWERS: tuple[str, ...] = ("once", "always", "deny")
PromptStatus = Literal["pending", "done", "skipped", "expired"]
Outcome = Literal["done", "skipped"]
# Fase 49.2: lo que se contesta a cada skill de la tanda.
SkillAnswerValue = Literal["yes", "basic", "no"]

DEFAULT_TIMEOUT_SECONDS = 300
QUESTION_TIMEOUT_SECONDS = 600
MAX_ANSWER = 2000
MAX_DOUBT = 300  # cada duda de la tanda de skills
MAX_WAIT_SECONDS = 55  # cada llamada a `wait`: por debajo del timeout de una herramienta MCP
_POLL_SECONDS = 2.0

_TITLES: dict[str, str] = {
    "captcha": "Completa el captcha",
    "anti_bot": "La web pide comprobar que eres una persona",
    "login_required": "Inicia sesión",
    "question": "Tu agente te pregunta",
    "permission": "El agente pide permiso",
    "skill_check": "Antes de redactar el CV",
}


class PromptNotFoundError(LookupError):
    pass


class SkillAsk(BaseModel):
    """Una skill de la tanda, como la da `skill_check.get_skill_questions`."""

    skill: str
    key: str
    kind: Literal["basic", "preferred"]
    requirement: str | None = None


class SkillAnswer(BaseModel):
    skill: str
    key: str
    answer: SkillAnswerValue


class DoubtAnswer(BaseModel):
    doubt: str
    answer: str  # vacío si la dejó sin contestar


class PromptView(BaseModel):
    id: int
    kind: PromptViewKind
    title: str
    message: str
    url: str | None
    source_id: int | None
    source_name: str | None
    attempt_id: int | None
    status: PromptStatus
    created_at: datetime
    expires_at: datetime
    answered_at: datetime | None
    seconds_left: int  # hasta que caduca; 0 si ya no está pendiente
    options: list[str] = []  # preguntas: respuestas para elegir
    answer: str | None = None  # preguntas: lo que ha contestado; permisos: `once|always|deny`
    job_id: int | None = None
    run_id: int | None = None  # fase 48.1b: la ejecución sin ventana que lo pidió
    tool: str | None = None  # en un permiso, la herramienta (lo que hace, en `message`)
    # Fase 49.2, solo en `skill_check`: lo que se pregunta y, contestado, lo que dijo.
    skills: list[SkillAsk] = []
    doubts: list[str] = []
    skill_answers: list[SkillAnswer] | None = None
    doubt_answers: list[DoubtAnswer] | None = None


class PendingPrompts(BaseModel):
    prompts: list[PromptView]


def _expire(prompt: UserPrompt, now: datetime) -> None:
    if prompt.status == "pending" and prompt.expires_at <= now:
        prompt.status = "expired"


def _view(session: Session, prompt: UserPrompt, now: datetime | None = None) -> PromptView:
    now = now or utcnow()
    source = session.get(Source, prompt.source_id) if prompt.source_id else None
    pending = prompt.status == "pending"
    return PromptView(
        id=prompt.id,
        kind=prompt.kind,  # type: ignore[arg-type]
        title=_TITLES.get(prompt.kind, "Hace falta que hagas algo en el navegador"),
        message=prompt.message,
        url=prompt.url,
        source_id=prompt.source_id,
        source_name=source.name if source else None,
        attempt_id=prompt.attempt_id,
        status=prompt.status,  # type: ignore[arg-type]
        created_at=prompt.created_at,
        expires_at=prompt.expires_at,
        answered_at=prompt.answered_at,
        seconds_left=max(0, int((prompt.expires_at - now).total_seconds())) if pending else 0,
        options=prompt.options or [],
        answer=prompt.answer,
        job_id=prompt.job_id,
        run_id=prompt.run_id,
        tool=prompt.tool,
        **_check_fields(prompt),
    )


def _check_fields(prompt: UserPrompt) -> dict[str, Any]:
    if prompt.kind != "skill_check":
        return {}
    items = prompt.items or {}
    answers = prompt.answers
    fields: dict[str, Any] = {
        "skills": [SkillAsk.model_validate(s) for s in items.get("skills", [])],
        "doubts": list(items.get("doubts", [])),
    }
    if answers is not None:
        fields["skill_answers"] = [SkillAnswer.model_validate(a) for a in answers["skills"]]
        fields["doubt_answers"] = [DoubtAnswer.model_validate(a) for a in answers["doubts"]]
    return fields


def _get(session: Session, prompt_id: int) -> UserPrompt:
    prompt = session.get(UserPrompt, prompt_id)
    if prompt is None:
        raise PromptNotFoundError(f"No existe el aviso {prompt_id}.")
    return prompt


def request(
    session: Session,
    kind: PromptKind,
    message: str,
    url: str | None = None,
    source_id: int | None = None,
    attempt_id: int | None = None,
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS,
) -> PromptView:
    """Crea un aviso pendiente. Uno anterior para lo mismo (plataforma o intento) se da por
    caducado: solo vale el último."""
    if source_id is not None and session.get(Source, source_id) is None:
        raise PromptNotFoundError(f"No existe la plataforma {source_id}.")
    now = utcnow()
    for old in session.scalars(select(UserPrompt).where(UserPrompt.status == "pending")):
        same = (source_id is not None and old.source_id == source_id) or (
            attempt_id is not None and old.attempt_id == attempt_id
        )
        if same:
            old.status = "expired"
    prompt = UserPrompt(
        kind=kind,
        message=message.strip(),
        url=url,
        source_id=source_id,
        attempt_id=attempt_id,
        status="pending",
        created_at=now,
        expires_at=now + timedelta(seconds=timeout_seconds),
    )
    session.add(prompt)
    session.flush()
    return _view(session, prompt, now)


def ask(
    session: Session,
    question: str,
    options: list[str] | None = None,
    job_id: int | None = None,
    timeout_seconds: int = QUESTION_TIMEOUT_SECONDS,
    run_id: int | None = None,
) -> PromptView:
    """Una pregunta del agente que se contesta en la app. `run_id`: la ejecución sin ventana que
    pregunta (se contesta en su panel)."""
    now = utcnow()
    prompt = UserPrompt(
        kind="question",
        message=question.strip(),
        options=[option.strip() for option in options or [] if option.strip()] or None,
        job_id=job_id,
        run_id=run_id,
        status="pending",
        created_at=now,
        expires_at=now + timedelta(seconds=timeout_seconds),
    )
    session.add(prompt)
    session.flush()
    return _view(session, prompt, now)


class SkillCheckError(ValueError):
    """La tanda no se puede crear como se pide (nada que preguntar, una skill que no toca…)."""


def ask_skills(
    session: Session,
    job_id: int,
    skills: list[str] | None = None,
    doubts: list[str] | None = None,
    timeout_seconds: int = QUESTION_TIMEOUT_SECONDS,
    run_id: int | None = None,
) -> PromptView:
    """La tanda de antes del CV: las skills que da `get_skill_questions` para la oferta (todas, o
    solo las de `skills`, por nombre o forma canónica) y hasta `MAX_DOUBTS` dudas del agente. Las
    skills las calcula la app: así nunca se pregunta lo ya marcado ni pasa del tope."""
    from app.services import skill_check
    from app.services.matching import skills as skill_names

    view = skill_check.get_skill_questions(session, job_id)
    chosen = view.questions
    if skills is not None:
        index = skill_names.alias_index()
        by_key = {q.key: q for q in view.questions}
        omitted = {q.key for q in view.omitted}
        marked = {m.key for m in view.marked}
        wanted: list[str] = []
        for name in skills:
            key = skill_names.canonical(name, index)
            if key not in by_key:
                why = (
                    "ya está marcada"
                    if key in marked
                    else "no cabe en la tanda (va en `omitted`)"
                    if key in omitted
                    else "el perfil ya la respalda o la oferta no la pide"
                )
                raise SkillCheckError(
                    f"«{name.strip()}» no se puede preguntar en la oferta {job_id}: {why}. Mira "
                    "`get_skill_questions`."
                )
            if key not in wanted:
                wanted.append(key)
        chosen = [by_key[key] for key in wanted]
    clean_doubts = list(dict.fromkeys(d.strip() for d in doubts or [] if d.strip()))
    if len(clean_doubts) > skill_check.MAX_DOUBTS:
        raise SkillCheckError(f"Como mucho {skill_check.MAX_DOUBTS} dudas por tanda.")
    if any(len(d) > MAX_DOUBT for d in clean_doubts):
        raise SkillCheckError(f"Cada duda, de {MAX_DOUBT} caracteres como mucho.")
    if not chosen and not clean_doubts:
        raise SkillCheckError(
            "No hay nada que preguntar: ninguna skill pendiente de la oferta ni dudas."
        )
    now = utcnow()
    prompt = UserPrompt(
        kind="skill_check",
        message=_TITLES["skill_check"],
        job_id=job_id,
        run_id=run_id,
        items={
            "skills": [
                SkillAsk(
                    skill=q.skill, key=q.key, kind=q.kind, requirement=q.requirement
                ).model_dump()
                for q in chosen
            ],
            "doubts": clean_doubts,
        },
        status="pending",
        created_at=now,
        expires_at=now + timedelta(seconds=timeout_seconds),
    )
    session.add(prompt)
    session.flush()
    return _view(session, prompt, now)


def _answer_check(
    session: Session,
    prompt: UserPrompt,
    skill_answers: dict[str, SkillAnswerValue] | None,
    doubt_answers: list[str] | None,
) -> None:
    """Guarda lo contestado a la tanda y las marcas: cada skill, con su respuesta."""
    from app.services import skill_gaps

    items = prompt.items or {}
    asked = [SkillAsk.model_validate(s) for s in items.get("skills", [])]
    doubts: list[str] = list(items.get("doubts", []))
    given = skill_answers or {}
    missing = [s.skill for s in asked if s.key not in given]
    if missing:
        raise ValueError("Falta contestar: " + ", ".join(missing) + ".")
    extra = sorted(set(given) - {s.key for s in asked})
    if extra:
        raise ValueError("No se preguntó por: " + ", ".join(extra) + ".")
    if len(doubt_answers or []) > len(doubts):
        raise ValueError(f"Se preguntaron {len(doubts)} dudas.")
    texts = [(t or "").strip()[:MAX_ANSWER] for t in doubt_answers or []]
    texts += [""] * (len(doubts) - len(texts))
    for item in asked:
        value = given[item.key]
        if value == "no":
            skill_gaps.set_mark(session, item.skill, "gap")
        elif value == "yes":
            skill_gaps.set_mark(session, item.skill, "have")
    prompt.answers = {
        "skills": [
            SkillAnswer(skill=s.skill, key=s.key, answer=given[s.key]).model_dump() for s in asked
        ],
        "doubts": [
            DoubtAnswer(doubt=d, answer=a).model_dump() for d, a in zip(doubts, texts, strict=True)
        ],
    }


def get(session: Session, prompt_id: int) -> PromptView:
    prompt = _get(session, prompt_id)
    now = utcnow()
    _expire(prompt, now)
    return _view(session, prompt, now)


def wait(prompt_id: int, max_seconds: int = 50) -> PromptView:
    """Espera a que contestes o caduque, como mucho `max_seconds` (≤ 55). Devuelve el estado:
    si sigue `pending`, vuelve a llamar hasta que deje de estarlo."""
    deadline = time.monotonic() + min(max(max_seconds, 0), MAX_WAIT_SECONDS)
    while True:
        with session_scope() as session:
            view = get(session, prompt_id)
        if view.status != "pending" or time.monotonic() >= deadline:
            return view
        time.sleep(min(_POLL_SECONDS, max(0.0, deadline - time.monotonic())))


def list_pending(session: Session) -> PendingPrompts:
    """Los avisos que esperan tu respuesta (los caducados se marcan al consultarlos)."""
    now = utcnow()
    rows = list(
        session.scalars(
            select(UserPrompt).where(UserPrompt.status == "pending").order_by(UserPrompt.id)
        )
    )
    for row in rows:
        _expire(row, now)
    return PendingPrompts(prompts=[_view(session, r, now) for r in rows if r.status == "pending"])


def answer(
    session: Session,
    prompt_id: int,
    outcome: Outcome,
    text: str | None = None,
    skill_answers: dict[str, SkillAnswerValue] | None = None,
    doubt_answers: list[str] | None = None,
) -> PromptView:
    """Tu respuesta en la UI: «Ya está» (`done`) o «Saltar» (`skipped`). En una candidatura
    asistida, «Ya está» vuelve a rellenar la página que tienes delante. Una pregunta contestada
    lleva su texto; la tanda de skills, una respuesta por skill (por su `key`) y por duda."""
    prompt = _get(session, prompt_id)
    now = utcnow()
    _expire(prompt, now)
    if prompt.status != "pending":
        raise ValueError(f"Este aviso ya no está pendiente («{prompt.status}»).")
    if prompt.kind == "question" and outcome == "done":
        clean = (text or "").strip()
        if not clean:
            raise ValueError("Falta escribir o elegir una respuesta.")
        prompt.answer = clean[:MAX_ANSWER]
    if prompt.kind == "skill_check" and outcome == "done":
        _answer_check(session, prompt, skill_answers, doubt_answers)
    if prompt.kind == "permission":
        # «Saltar» un permiso es denegarlo.
        choice = (text or "").strip() if outcome == "done" else "deny"
        offered = prompt.options or list(PERMISSION_ANSWERS)
        if choice not in PERMISSION_ANSWERS or choice not in offered:
            raise ValueError(f"Este permiso se contesta con: {', '.join(offered)}.")
        prompt.answer = choice
    prompt.status = outcome
    prompt.answered_at = now
    session.flush()
    if outcome == "done" and prompt.attempt_id is not None:
        from app.services.applier import service as applier

        attempt = session.get(ApplicationAttempt, prompt.attempt_id)
        if attempt is not None and applier._fill_page_problem(session, attempt) is None:
            applier.fill_page(session, prompt.attempt_id)
    return _view(session, prompt, now)
