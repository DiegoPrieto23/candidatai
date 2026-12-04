"""Las «Preguntas pendientes» de la valoración de una oferta, contestadas desde su ficha
(fase 54.4).

La respuesta va al Asistente como una petición más (`assistant.create` con la pregunta como
contexto): el agente propone el cambio del perfil con la tarjeta de siempre y, aceptado o no,
vuelve a valorar la oferta teniendo en cuenta lo contestado. La respuesta se guarda en
`job_question_answers`: la ficha ya no enseña esa pregunta y `get_match` la da como contestada para
que la siguiente valoración no la repita.

Solo se contesta una pregunta que esté en la valoración vigente de la oferta: así nadie mete en el
contexto del agente un texto que no salió de la app.
"""

from datetime import datetime
from typing import TYPE_CHECKING

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Job, JobQuestionAnswer, Match
from app.services.events import JobNotFoundError

if TYPE_CHECKING:  # `assistant` arrastra el lanzador: aquí solo se importa al contestar
    from app.services import assistant


class AnsweredQuestion(BaseModel):
    question: str
    answer: str
    created_at: datetime
    assistant_request_id: int | None  # la petición del Asistente que la atendió


class QuestionNotFoundError(LookupError):
    """La pregunta no está en la valoración vigente de la oferta."""


class AlreadyAnsweredError(ValueError):
    """La pregunta ya está contestada."""


def _fold(text: str) -> str:
    # Igual que la ficha (`toLowerCase`): las dos comparan las preguntas del mismo modo.
    return " ".join(text.split()).lower()


def pending_questions(session: Session, job_id: int) -> list[str]:
    """Las preguntas de la valoración vigente (la última con valoración) de la oferta."""
    assessment = session.scalar(
        select(Match.assessment)
        .where(Match.job_id == job_id, Match.assessment.is_not(None))
        .order_by(Match.id.desc())
        .limit(1)
    )
    return [str(q) for q in (assessment or {}).get("questions_for_user") or []]


def answered(session: Session, job_id: int) -> list[AnsweredQuestion]:
    """Las contestadas. Si la petición del Asistente falló o se canceló sin respuesta, no cuenta:
    la pregunta vuelve a salir para contestarla otra vez."""
    from app.services import assistant

    rows = [
        row
        for row in session.scalars(
            select(JobQuestionAnswer)
            .where(JobQuestionAnswer.job_id == job_id)
            .order_by(JobQuestionAnswer.id)
        )
        if row.assistant_request_id is None
        or not assistant.finished_badly(session, row.assistant_request_id)
    ]
    return [
        AnsweredQuestion(
            question=row.question,
            answer=row.answer,
            created_at=row.created_at,
            assistant_request_id=row.assistant_request_id,
        )
        for row in rows
    ]


def is_answered(question: str, done: list[AnsweredQuestion]) -> bool:
    return _fold(question) in {_fold(a.question) for a in done}


def answer(
    session: Session, job_id: int, question: str, text: str, mode: "assistant.Mode"
) -> "assistant.AssistantView":
    """Guarda la respuesta y se la pasa al Asistente, en una conversación nueva."""
    from app.services import assistant

    if session.get(Job, job_id) is None:
        raise JobNotFoundError(f"No existe la oferta {job_id}.")
    clean = text.strip()
    if not clean:
        raise ValueError("Falta escribir la respuesta.")
    asked = next(
        (q for q in pending_questions(session, job_id) if _fold(q) == _fold(question)), None
    )
    if asked is None:
        raise QuestionNotFoundError(
            "Esa pregunta ya no está en la valoración de la oferta: puede que se haya vuelto a "
            "valorar."
        )
    if is_answered(asked, answered(session, job_id)):
        raise AlreadyAnsweredError("Esa pregunta ya está contestada.")
    return assistant.create(
        session,
        clean[: assistant.MAX_TEXT],
        mode,
        job_question=assistant.JobQuestionContext(job_id=job_id, question=asked),
    )
