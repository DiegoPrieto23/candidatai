"""Avisos al usuario (captcha, login…): los que esperan respuesta y tu respuesta desde el pop-up.

Capa fina sobre `services/prompts.py`. Los crea el agente (`request_user_action`) o el worker en
una candidatura asistida; aquí solo se leen y se contestan.
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import SessionDep, require_ui
from app.services import profile_proposals, prompts
from app.services.skill_answers import SkillAnswerIn

router = APIRouter(prefix="/prompts", tags=["prompts"])


class AnswerBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outcome: prompts.Outcome  # `done` («Ya está») o `skipped` («Saltar»)
    answer: str | None = Field(default=None, max_length=prompts.MAX_ANSWER)  # preguntas del agente
    # Fase 49.2, la tanda de skills: la respuesta a cada skill (por su `key`) y a cada duda.
    # Fase 54.3: con «Sí», el nivel (obligatorio), la categoría y dónde se usó.
    skill_answers: dict[str, prompts.SkillAnswerValue | SkillAnswerIn] | None = Field(
        default=None, max_length=20
    )
    doubt_answers: list[str] | None = Field(default=None, max_length=10)
    # Fase 51.1, una tanda de `ask_user`: una respuesta por pregunta, en orden.
    question_answers: list[prompts.QuestionAnswerIn] | None = Field(
        default=None, max_length=prompts.MAX_QUESTIONS
    )
    # Fase 51.2, una propuesta del perfil: `answer` es `save`, `changes` o `discard` y, con
    # `changes`, `comment` dice qué cambiar.
    comment: str | None = Field(default=None, max_length=prompts.MAX_ANSWER)
    # Fase 52.4: con `save`, qué cambios de la propuesta se aceptan (por su `id`) y, en un texto,
    # el corregido. Sin ella, se guarda entera.
    selection: dict[str, profile_proposals.ChangeChoice] | None = Field(
        default=None, max_length=500
    )


@router.get("/pending", operation_id="list_pending_prompts")
def list_pending_prompts(session: SessionDep) -> prompts.PendingPrompts:
    """Avisos que esperan tu respuesta, para el pop-up."""
    return prompts.list_pending(session)


@router.post(
    "/{prompt_id}/answer", operation_id="answer_prompt", dependencies=[Depends(require_ui)]
)
def answer_prompt(session: SessionDep, prompt_id: int, body: AnswerBody) -> prompts.PromptView:
    """«Ya está» o «Saltar». En una candidatura asistida, «Ya está» vuelve a rellenar la página.
    Solo desde la UI (fase 48.1b): ninguna otra web puede contestar un permiso. Que no lo conteste
    el propio agente lo garantiza su techo sin ventana: no tiene terminal ni web."""
    return prompts.answer(
        session,
        prompt_id,
        body.outcome,
        body.answer,
        skill_answers=body.skill_answers,
        doubt_answers=body.doubt_answers,
        question_answers=body.question_answers,
        comment=body.comment,
        selection=body.selection,
    )
