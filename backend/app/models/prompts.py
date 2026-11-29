from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UTCDateTime, utcnow


class UserPrompt(Base):
    """Un aviso para que hagas algo en el navegador (resolver un captcha, iniciar sesión…).

    Lo crea el agente al buscar ofertas o el worker en una candidatura asistida; la UI lo enseña en
    un pop-up y tú lo contestas («Ya está» o «Saltar»). Si nadie contesta antes de `expires_at`,
    caduca y quien lo pidió sigue sin ello. Nunca se resuelve un captcha por ti.
    """

    __tablename__ = "user_prompts"

    id: Mapped[int] = mapped_column(primary_key=True)
    # captcha | anti_bot | login_required | question | permission | skill_check
    kind: Mapped[str] = mapped_column(String(24))
    message: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(2000))
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id"))
    attempt_id: Mapped[int | None] = mapped_column(ForeignKey("application_attempts.id"))
    # pending | done | skipped | expired
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    answered_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Preguntas del agente (`ask_user`): respuestas para elegir, lo contestado y de qué oferta va.
    options: Mapped[list[str] | None] = mapped_column(JSON)
    answer: Mapped[str | None] = mapped_column(Text)
    job_id: Mapped[int | None]
    # Fase 48.1b: la ejecución sin ventana que lo pidió (se contesta en su panel) y, en un permiso
    # (`kind = permission`), la herramienta; lo que quiere hacer con ella va en `message` y la
    # respuesta (`once`, `always` o `deny`) en `answer`.
    run_id: Mapped[int | None] = mapped_column(ForeignKey("agent_runs.id"), index=True)
    tool: Mapped[str | None] = mapped_column(String(80))
    # Fase 49.2: la tanda de skills antes del CV (`kind = skill_check`). `items`: las skills que se
    # preguntan y las dudas del agente; `answers`: lo contestado a cada una.
    items: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    answers: Mapped[dict[str, Any] | None] = mapped_column(JSON)
