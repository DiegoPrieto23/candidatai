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

Fase 51.1: `ask_user` admite una tanda (`questions`, hasta 4), como las preguntas de la terminal:
cada una con su cabecera corta, opciones con una línea que explica qué implican (una puede ir
recomendada) y una o varias respuestas. Siempre se puede escribir otra cosa. Se contesta con un solo
«Enviar» y vuelve una respuesta por pregunta (`question_answers`) y, en `answer`, todo en texto.
"""

import time
from datetime import datetime, timedelta
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import session_scope
from app.models import ApplicationAttempt, Source, UserPrompt
from app.models.base import utcnow
from app.schemas.profile import SkillLevel
from app.services import profile_proposals, source_proposals
from app.services.profile_proposals import ProposalView
from app.services.skill_answers import SkillAnswerIn, SkillTarget
from app.services.source_proposals import SourceProposalView

PromptKind = Literal["captcha", "anti_bot", "login_required"]
PromptViewKind = Literal[
    "captcha", "anti_bot", "login_required", "question", "permission", "skill_check",
    "profile_change", "source_change",
]  # fmt: skip
# Fase 48.1b: lo que se contesta a un permiso.
PermissionAnswer = Literal["once", "always", "deny"]
PERMISSION_ANSWERS: tuple[str, ...] = ("once", "always", "deny")
PromptStatus = Literal["pending", "done", "skipped", "expired"]
Outcome = Literal["done", "skipped"]
# Fase 49.2: lo que se contesta a cada skill de la tanda.
SkillAnswerValue = Literal["yes", "basic", "no"]

# Fase 51.1: la tanda de `ask_user`.
MAX_QUESTIONS = 4
MAX_OPTIONS = 6
MAX_ITEMS = 16  # filas de una cuadrícula (`items`): p. ej. las skills de un bloque
MAX_QUESTION = 500
MAX_HEADER = 30
MAX_LABEL = 80
MAX_DESCRIPTION = 200

DEFAULT_TIMEOUT_SECONDS = 300
QUESTION_TIMEOUT_SECONDS = 600
MAX_ANSWER = 20_000  # fase 51.3: cabe un contrato o unas notas largas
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
    "profile_change": "Cambio propuesto en el perfil",
    "source_change": "Portal propuesto",
}


class PromptNotFoundError(LookupError):
    pass


class SkillAsk(BaseModel):
    """Una skill de la tanda, como la da `skill_check.get_skill_questions`."""

    skill: str
    key: str
    kind: Literal["basic", "preferred"]
    requirement: str | None = None
    # Fase 54.3: marcada «La tengo» y sin respaldo en el perfil (solo falta el nivel), y la
    # categoría que propone la app para guardarla en `skills`.
    have_marked: bool = False
    category: str | None = None


class SkillAnswer(BaseModel):
    skill: str
    key: str
    answer: SkillAnswerValue
    # Fase 54.3: con «Sí», lo que se guardó en el perfil.
    level: SkillLevel | None = None
    category: str | None = None
    used_in: str | None = None


class DoubtAnswer(BaseModel):
    doubt: str
    answer: str  # vacío si la dejó sin contestar


class QuestionOption(BaseModel):
    """Una respuesta para elegir de una pregunta de la tanda."""

    label: str = Field(min_length=1, max_length=MAX_LABEL, description="Lo que se elige (corto).")
    description: str | None = Field(
        default=None,
        max_length=MAX_DESCRIPTION,
        description="Una línea con lo que implica elegirla, si no es evidente.",
    )
    recommended: bool = Field(default=False, description="La que recomiendas (como mucho una).")


class Question(BaseModel):
    """Una pregunta de la tanda (`ask_user` con `questions`)."""

    question: str = Field(min_length=1, max_length=MAX_QUESTION, description="La pregunta.")
    header: str | None = Field(
        default=None,
        max_length=MAX_HEADER,
        description="Etiqueta corta de la pregunta («Seniority», «Nivel de SQL»…).",
    )
    options: list[QuestionOption] = Field(
        default_factory=list,
        max_length=MAX_OPTIONS,
        description="Respuestas para elegir. Sin opciones, solo se contesta con texto; con ellas, "
        "también puede escribir otra cosa.",
    )
    multi_select: bool = Field(
        default=False, description="Se puede elegir más de una opción (p. ej. varios niveles)."
    )
    items: list[str] = Field(
        default_factory=list,
        max_length=MAX_ITEMS,
        description="Cuadrícula: una fila por elemento (p. ej. cada skill) y, en cada una, se "
        "elige una de las `options` (p. ej. los niveles F, C+, C, B). La respuesta, por fila.",
    )
    ranked: bool = Field(
        default=False,
        description="Se eligen varias por orden de preferencia (la primera, la que más; p. ej. los "
        "puestos que busca): la respuesta llega en ese orden. Implica `multi_select`.",
    )

    @model_validator(mode="after")
    def _check(self) -> "Question":
        if self.items:
            if len(self.options) < 2:
                raise ValueError("Una cuadrícula (`items`) necesita al menos dos opciones.")
            if self.multi_select or self.ranked:
                raise ValueError("Una cuadrícula (`items`) elige una opción por fila.")
            rows = [item.strip() for item in self.items]
            if any(not row or len(row) > MAX_LABEL for row in rows):
                raise ValueError(f"Cada fila de `items` lleva texto (hasta {MAX_LABEL}).")
            if len(set(rows)) != len(rows):
                raise ValueError("Las filas de una cuadrícula no pueden repetirse.")
        if self.ranked:
            if not self.options:
                raise ValueError("`ranked` necesita opciones.")
            self.multi_select = True
        labels = [o.label.strip() for o in self.options]
        if len(set(labels)) != len(labels):
            raise ValueError("Las opciones de una pregunta no pueden repetirse.")
        if sum(o.recommended for o in self.options) > 1:
            raise ValueError("Como mucho una opción recomendada por pregunta.")
        if self.multi_select and not self.options:
            raise ValueError("`multi_select` necesita opciones.")
        return self


class RowAnswer(BaseModel):
    """Una fila de una cuadrícula: el elemento y la opción elegida (`None`: sin elegir)."""

    item: str
    selected: str | None = None


class QuestionAnswer(BaseModel):
    """Lo contestado a una pregunta de la tanda: las opciones elegidas y, si escribió, su texto."""

    question: str
    header: str | None = None
    selected: list[str] = []
    ranked: bool = False  # `selected` va por orden de preferencia
    rows: list[RowAnswer] = []  # en una cuadrícula, lo elegido en cada fila
    text: str = ""


class QuestionAnswerIn(BaseModel):
    """Lo que manda la UI por cada pregunta, en orden."""

    model_config = ConfigDict(extra="forbid")

    selected: list[str] = Field(default_factory=list, max_length=MAX_OPTIONS)
    # En una cuadrícula, la opción de cada fila, en orden («» si no eligió ninguna).
    rows: list[str] = Field(default_factory=list, max_length=MAX_ITEMS)
    text: str = Field(default="", max_length=MAX_ANSWER)


class PromptView(BaseModel):
    # Qué hacer ahora, en la respuesta de `wait_user_action` mientras nadie contesta.
    next_step: str | None = None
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
    # Fase 54.3: para el «Sí», dónde se pudo usar (logros y proyectos del perfil) y las
    # categorías que ya usa el perfil.
    skill_targets: list[SkillTarget] = []
    skill_categories: list[str] = []
    profile_version_id: int | None = None  # contestada: la versión del perfil que guardó
    # Fase 51.1, una tanda de `ask_user`: las preguntas y, contestada, una respuesta por pregunta.
    questions: list[Question] = []
    question_answers: list[QuestionAnswer] | None = None
    # Fase 51.2, `profile_change`: lo que el agente propone para el perfil o el contexto y,
    # contestado, lo que decidió el usuario (`profile_proposals`).
    proposal: ProposalView | None = None
    # Fase 54.7: un portal propuesto (`source_change`) y, contestado, lo que decidió el usuario.
    source_proposal: SourceProposalView | None = None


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
        **_question_fields(prompt),
        proposal=profile_proposals.view(prompt),
        source_proposal=source_proposals.view(prompt),
    )


def _question_fields(prompt: UserPrompt) -> dict[str, Any]:
    if prompt.kind != "question" or not prompt.items or "questions" not in prompt.items:
        return {}
    fields: dict[str, Any] = {
        "questions": [Question.model_validate(q) for q in prompt.items["questions"]]
    }
    if prompt.answers is not None and "questions" in prompt.answers:
        fields["question_answers"] = [
            QuestionAnswer.model_validate(a) for a in prompt.answers["questions"]
        ]
    return fields


def _check_fields(prompt: UserPrompt) -> dict[str, Any]:
    if prompt.kind != "skill_check":
        return {}
    items = prompt.items or {}
    answers = prompt.answers
    fields: dict[str, Any] = {
        "skills": [SkillAsk.model_validate(s) for s in items.get("skills", [])],
        "doubts": list(items.get("doubts", [])),
        "skill_targets": [SkillTarget.model_validate(t) for t in items.get("targets", [])],
        "skill_categories": list(items.get("categories", [])),
    }
    if answers is not None:
        fields["profile_version_id"] = answers.get("profile_version_id")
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


def _clean_question(question: Question) -> Question:
    return Question(
        question=question.question.strip(),
        header=(question.header or "").strip() or None,
        options=[
            QuestionOption(
                label=o.label.strip(),
                description=(o.description or "").strip() or None,
                recommended=o.recommended,
            )
            for o in question.options
        ],
        multi_select=question.multi_select,
        items=[item.strip() for item in question.items],
        ranked=question.ranked,
    )


def _batch_message(questions: list[Question]) -> str:
    """La tanda en texto, para donde no se pinta la tarjeta (notificación, historial)."""
    if len(questions) == 1:
        return questions[0].question
    return "\n".join(f"{i}. {q.question}" for i, q in enumerate(questions, start=1))


def ask(
    session: Session,
    question: str | None = None,
    options: list[str] | None = None,
    job_id: int | None = None,
    timeout_seconds: int = QUESTION_TIMEOUT_SECONDS,
    run_id: int | None = None,
    questions: list[Question] | None = None,
) -> PromptView:
    """Una pregunta del agente que se contesta en la app. `run_id`: la ejecución sin ventana que
    pregunta (se contesta en su panel). Con `questions` (fase 51.1), una tanda de hasta 4, cada
    una con sus opciones; `question` y `options` son la forma de una sola pregunta."""
    if questions is not None and not questions:
        raise ValueError("`questions` vacío: pon al menos una pregunta.")
    if questions:
        if question or options:
            raise ValueError("Usa `question` (con `options`) o `questions`, no los dos.")
        if len(questions) > MAX_QUESTIONS:
            raise ValueError(f"Como mucho {MAX_QUESTIONS} preguntas por tanda.")
        batch = [_clean_question(q) for q in questions]
        message = _batch_message(batch)
        items: dict[str, Any] | None = {"questions": [q.model_dump() for q in batch]}
        clean_options = None
    else:
        if not (question or "").strip():
            raise ValueError("Falta la pregunta (`question` o `questions`).")
        message = (question or "").strip()
        items = None
        clean_options = [o.strip() for o in options or [] if o.strip()] or None
    now = utcnow()
    prompt = UserPrompt(
        kind="question",
        message=message,
        items=items,
        options=clean_options,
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
    from app.services import profile as profiles
    from app.services import skill_answers as answers_to_profile

    profile = profiles.current(session).profile
    now = utcnow()
    prompt = UserPrompt(
        kind="skill_check",
        message=_TITLES["skill_check"],
        job_id=job_id,
        run_id=run_id,
        items={
            "skills": [
                SkillAsk(
                    skill=q.skill,
                    key=q.key,
                    kind=q.kind,
                    requirement=q.requirement,
                    have_marked=q.have_marked,
                    category=answers_to_profile.suggest_category(profile, q.skill),
                ).model_dump()
                for q in chosen
            ],
            "doubts": clean_doubts,
            "targets": [t.model_dump() for t in answers_to_profile.targets(profile)],
            "categories": answers_to_profile.categories(profile),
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
    skill_answers: dict[str, SkillAnswerValue | SkillAnswerIn] | None,
    doubt_answers: list[str] | None,
) -> None:
    """Guarda lo contestado a la tanda, las marcas y, con «Sí» o «Por encima», el perfil (fase
    54.3, `skill_answers.save`): una sola versión nueva. Si el perfil no se puede guardar, la
    tanda sigue pendiente y el error dice por qué."""
    from app.services import skill_answers as answers_to_profile
    from app.services import skill_gaps

    items = prompt.items or {}
    asked = [SkillAsk.model_validate(s) for s in items.get("skills", [])]
    doubts: list[str] = list(items.get("doubts", []))
    given = {
        key: value if isinstance(value, SkillAnswerIn) else SkillAnswerIn(answer=value)
        for key, value in (skill_answers or {}).items()
    }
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
    no_level = [s.skill for s in asked if given[s.key].answer == "yes" and not given[s.key].level]
    if no_level:
        raise ValueError("Falta el nivel de: " + ", ".join(no_level) + ".")
    for item in asked:
        value = given[item.key].answer
        if value == "no":
            skill_gaps.set_mark(session, item.skill, "gap")
        elif value == "yes":
            skill_gaps.set_mark(session, item.skill, "have")
    # Lo último, la escritura del perfil: si algo falla antes, el fichero no ha cambiado.
    saved = answers_to_profile.save(
        session, [(s.skill, given[s.key]) for s in asked], prompt.run_id
    )
    prompt.answers = {
        "skills": [_answered(s, given[s.key]) for s in asked],
        "profile_version_id": saved.profile_version_id,
        "doubts": [
            DoubtAnswer(doubt=d, answer=a).model_dump() for d, a in zip(doubts, texts, strict=True)
        ],
    }


def _answered(asked: SkillAsk, given: SkillAnswerIn) -> dict[str, Any]:
    yes = given.answer == "yes"
    return SkillAnswer(
        skill=asked.skill,
        key=asked.key,
        answer=given.answer,
        level=given.level if yes else None,
        category=((given.category or "").strip() or None) if yes else None,
        used_in=given.used_in if yes else None,
    ).model_dump()


def _answer_batch(
    prompt: UserPrompt, batch: list[Question], given: list[QuestionAnswerIn] | None
) -> None:
    """Valida y guarda lo contestado a una tanda: cada pregunta, con alguna opción suya o texto."""
    given = given or []
    if len(given) != len(batch):
        raise ValueError(f"Se preguntaron {len(batch)} cosas: falta contestar alguna.")
    answers: list[QuestionAnswer] = []
    for number, (question, reply) in enumerate(zip(batch, given, strict=True), start=1):
        labels = [o.label for o in question.options]
        selected = list(dict.fromkeys(reply.selected))
        unknown = [s for s in selected if s not in labels]
        if unknown:
            raise ValueError(f"La pregunta {number} no tiene la opción «{unknown[0]}».")
        if len(selected) > 1 and not question.multi_select:
            raise ValueError(f"La pregunta {number} admite una sola opción.")
        clean = reply.text.strip()[:MAX_ANSWER]
        rows = _rows(number, question, reply.rows)
        if question.items:
            if selected:
                raise ValueError(f"La pregunta {number} se contesta fila a fila.")
            if not clean and any(row.selected is None for row in rows):
                raise ValueError(f"Falta elegir alguna fila de la pregunta {number}.")
        elif not selected and not clean:
            raise ValueError(f"Falta contestar la pregunta {number}.")
        answers.append(
            QuestionAnswer(
                question=question.question,
                header=question.header,
                # Por orden de preferencia, el suyo; si no, el de las opciones.
                selected=selected if question.ranked else [s for s in labels if s in selected],
                ranked=question.ranked,
                rows=rows,
                text=clean,
            )
        )
    prompt.answers = {"questions": [a.model_dump() for a in answers]}
    prompt.answer = _batch_answer_text(answers)


def _rows(number: int, question: Question, given: list[str]) -> list[RowAnswer]:
    """Lo elegido en cada fila de una cuadrícula, validado; sin filas, nada."""
    if not question.items:
        if given:
            raise ValueError(f"La pregunta {number} no tiene filas.")
        return []
    if given and len(given) != len(question.items):
        raise ValueError(f"La pregunta {number} tiene {len(question.items)} filas.")
    labels = {o.label for o in question.options}
    rows: list[RowAnswer] = []
    for item, value in zip(question.items, given or [""] * len(question.items), strict=True):
        if value and value not in labels:
            raise ValueError(f"La pregunta {number} no tiene la opción «{value}».")
        rows.append(RowAnswer(item=item, selected=value or None))
    return rows


def _batch_answer_text(answers: list[QuestionAnswer]) -> str:
    """Lo contestado a la tanda en texto: una línea por pregunta. Cada línea se recorta a su parte
    de `MAX_ANSWER`, para que quepan todas (el detalle completo va en `question_answers`)."""
    share = MAX_ANSWER // max(len(answers), 1) - 1
    lines: list[str] = []
    for number, a in enumerate(answers, start=1):
        chosen = [f"{i}. {s}" for i, s in enumerate(a.selected, 1)] if a.ranked else a.selected
        if any(r.selected for r in a.rows):
            chosen = [", ".join(f"{r.item}: {r.selected or 'sin elegir'}" for r in a.rows)]
        parts = list(chosen) + ([a.text] if a.text else [])
        name = a.header or (a.question if len(answers) == 1 else f"Pregunta {number}")
        line = " ".join(f"{name}: {'; '.join(parts)}".split("\n"))
        lines.append(line if len(line) <= share else line[: share - 1] + "…")
    return "\n".join(lines)


def just_created(session: Session, prompt: UserPrompt) -> PromptView:
    """La vista de un aviso recién creado, con el tiempo contado desde su creación (como `ask`)."""
    return _view(session, prompt, prompt.created_at)


def get(session: Session, prompt_id: int) -> PromptView:
    prompt = _get(session, prompt_id)
    now = utcnow()
    _expire(prompt, now)
    return _view(session, prompt, now)


KEEP_WAITING = (
    "El usuario aún no ha contestado: lo está revisando. Vuelve a llamar ahora a "
    "`wait_user_action` con el mismo `prompt_id`. No termines ni respondas hasta que deje de estar "
    "`pending`: lo que queda de la tarea se perdería."
)


def pending_of_run(session: Session, run_id: int) -> bool:
    """Si una ejecución sin ventana tiene algo esperando respuesta."""
    found = session.scalar(
        select(UserPrompt.id)
        .where(
            UserPrompt.run_id == run_id,
            UserPrompt.status == "pending",
            UserPrompt.expires_at > utcnow(),
        )
        .limit(1)
    )
    return found is not None


def close_questions(session: Session, run_id: int) -> None:
    """Al detener una ejecución, nadie espera ya la respuesta a sus preguntas y permisos: se
    cierran. Los cambios propuestos se quedan: se pueden guardar igual."""
    session.execute(
        update(UserPrompt)
        .where(
            UserPrompt.run_id == run_id,
            UserPrompt.status == "pending",
            UserPrompt.kind.not_in(("profile_change", "source_change")),
        )
        .values(status="expired")
        .execution_options(synchronize_session=False)
    )


def wait(prompt_id: int, max_seconds: int = 50) -> PromptView:
    """Espera a que contestes o caduque, como mucho `max_seconds` (≤ 55). Devuelve el estado:
    si sigue `pending`, vuelve a llamar hasta que deje de estarlo."""
    seconds = min(max(max_seconds, 0), MAX_WAIT_SECONDS)
    deadline = time.monotonic() + max(seconds, get_settings().agent_wait_seconds)
    while True:
        with session_scope() as session:
            view = get(session, prompt_id)
        if view.status != "pending" or time.monotonic() >= deadline:
            if view.status == "pending":
                view.next_step = KEEP_WAITING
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
    skill_answers: dict[str, SkillAnswerValue | SkillAnswerIn] | None = None,
    doubt_answers: list[str] | None = None,
    question_answers: list[QuestionAnswerIn] | None = None,
    comment: str | None = None,
    selection: dict[str, profile_proposals.ChangeChoice] | None = None,
) -> PromptView:
    """Tu respuesta en la UI: «Ya está» (`done`) o «Saltar» (`skipped`). En una candidatura
    asistida, «Ya está» vuelve a rellenar la página que tienes delante. Una pregunta contestada
    lleva su texto; la tanda de skills, una respuesta por skill (por su `key`) y por duda; una
    tanda de `ask_user`, una por pregunta (`question_answers`), en orden. Una propuesta del perfil
    (`profile_change`), `save`, `changes` (con `comment`) o `discard`; «Saltar» es descartarla.
    Con `save`, `selection` guarda solo los cambios aceptados (fase 52.4)."""
    prompt = _get(session, prompt_id)
    now = utcnow()
    _expire(prompt, now)
    if prompt.status != "pending":
        raise ValueError(f"Este aviso ya no está pendiente («{prompt.status}»).")
    batch = _question_fields(prompt).get("questions")
    if batch and outcome == "done":
        _answer_batch(prompt, batch, question_answers)
    elif prompt.kind == "question" and outcome == "done":
        clean = (text or "").strip()
        if not clean:
            raise ValueError("Falta escribir o elegir una respuesta.")
        prompt.answer = clean[:MAX_ANSWER]
    if prompt.kind == "skill_check" and outcome == "done":
        _answer_check(session, prompt, skill_answers, doubt_answers)
    if prompt.kind == "profile_change":
        profile_proposals.decide(
            session,
            prompt,
            (text or "").strip() if outcome == "done" else "discard",
            comment,
            selection if outcome == "done" else None,
        )
    if prompt.kind == source_proposals.KIND:
        source_proposals.decide(
            session, prompt, (text or "").strip() if outcome == "done" else "discard", comment
        )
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
