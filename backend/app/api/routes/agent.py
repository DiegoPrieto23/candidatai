"""Botones «en tu agente»: qué agente abrirían y abrirlo con la orden de un skill, y
desde la fase 19 lanzarlo en segundo plano y seguir sus ejecuciones.

Capa fina sobre `services/agent_launch.py`. Solo para la UI: no hay herramienta MCP ni comando
`--json` equivalente, a propósito (un agente no se lanza a sí mismo).

Lanzar un programa desde una API local sin autenticación es delicado: cualquier web abierta en el
navegador puede enviar un POST a 127.0.0.1. Por eso `POST /agent/launch` exige que la petición
venga de la UI: `Origin` de la UI (si lo trae) y cuerpo JSON, que desde otra web obliga a una
comprobación previa CORS que esta API no concede.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.agent_interface.errors import ErrorDetail, ToolError
from app.api.deps import EmptyBody, SessionDep, require_ui
from app.core.config import get_settings
from app.services import (
    agent_costs,
    agent_launch,
    agent_permissions,
    agent_prefs,
    agent_registry,
    agent_requests,
    agent_runs,
    agent_tasks,
    assess_threshold,
    assessment_summary,
    assistant,
    chrome,
    job_questions,
    launch_window,
    local_models,
    search_runs,
    spend_tiers,
    ui_language,
)
from app.services.agent_launch import ActionId, LaunchError
from app.services.agent_prefs import Preferences, Resolution
from app.services.assessment_summary import AssessmentSummary
from app.services.ui_language import Lang

router = APIRouter(prefix="/agent", tags=["agent"])

_ERROR_TYPES = {"not_found": "not_found", "invalid_request": "invalid_request"}


class Action(BaseModel):
    id: ActionId
    label: str
    needs_job: bool
    needs_milestone: bool  # acción de un hito de entrevista (`milestone_id`)
    needs_profile_item: bool  # fase 25.7b: de un logro o una historia (`profile_item`)
    needs_upload: bool  # Plantillas: de un CV subido (`upload`)
    prompt: str | None  # la orden (sin oferta); con oferta, la da `launch` o se compone en la UI
    background: bool  # admite «En segundo plano» (fase 19)
    # Fase 24.4: con qué agente iría y por qué; los demás agentes, para elegir solo esta vez; y en
    # segundo plano, con cuál iría (o por qué no).
    agent: Resolution
    alternatives: list[Resolution]
    background_agent: agent_launch.BackgroundInfo | None
    # El botón principal la lanza sin ventana y se sigue en el portal: la acción y su agente pueden
    # ir en segundo plano y no se ha elegido «Abrir en una ventana».
    portal: bool = False
    # Fase 54.5: sin ventana, se sigue en el aviso de abajo a la derecha (`agent_tasks`). Si no,
    # el botón dice dónde aparecerá el resultado.
    notice: bool = False


class AgentBrowser(BaseModel):
    """El navegador del agente que busca ofertas: los portales se recorren con él."""

    agent: str
    agent_name: str
    supported: bool | None  # `None`: sin comprobar con este agente
    # La extensión con la que lo maneja (`None`: no usa una, o no se sabe).
    extension: agent_registry.BrowserExtension | None
    worked: bool  # alguna búsqueda ya trajo ofertas de un portal: no hay nada que conectar


class AgentStatus(agent_launch.AgentInfo):
    actions: list[Action]
    background: agent_launch.BackgroundInfo
    no_agent_installed: bool  # ninguno en el `PATH` (en Docker, siempre `false`)
    # Google Chrome en este equipo (en Docker, `None`): sin él, Inicio recomienda instalarlo.
    chrome_installed: bool | None = None
    # El navegador del agente de «Buscar ofertas» (`None`: ninguno puede lanzarse).
    browser: AgentBrowser | None = None
    open_in_window: bool = False  # «Abrir en una ventana» (`launch_window`)
    # Fase 48.1d: cómo se abre la ventana en Windows y qué se puede elegir (nada fuera de Windows).
    window_style: launch_window.WindowStyle | None = None
    window_styles: list[launch_window.WindowStyle] = []


class RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: ActionId
    job_id: int | None = Field(default=None, ge=1)
    milestone_id: int | None = Field(default=None, ge=1)  # acciones de una entrevista (fase 17)
    search: agent_launch.SearchScope | None = None  # «Buscar ofertas»: portales y búsqueda puntual
    # Fase 47.3: el idioma del portal. Decide el de la orden y el de la ventana, y se guarda para lo
    # que se lanza sin la UI (worker, tareas programadas). El CV y la carta siguen el de la oferta.
    lang: Lang | None = None


class LaunchBody(RequestBody):
    """Fase 24.4: `agent`, `model` y `preset` eligen agente y modelo solo para esta ejecución."""

    agent: str | None = Field(default=None, max_length=32)
    model: str | None = Field(default=None, max_length=100)
    preset: str | None = Field(default=None, max_length=40)
    # Fase 25.7b: «Mejorar con el agente» en un logro (`exp-acme/a2`) o una historia (`st-x`).
    profile_item: str | None = Field(default=None, max_length=130)
    # «Convertir en plantilla»: el nombre de un CV subido en Plantillas (`cv.docx`).
    upload: str | None = Field(default=None, max_length=100)


def _background(res: Resolution, other: Resolution | None) -> agent_launch.BackgroundInfo:
    if res.usable:
        return agent_launch.BackgroundInfo(available=True, agent=res.agent)
    return agent_launch.BackgroundInfo(
        available=False,
        reason=res.blocked,
        suggested=other.agent if other else None,
        suggested_name=other.display_name if other else None,
    )


def _browser(session: SessionDep, ctx: agent_launch.Context) -> AgentBrowser | None:
    _, res = agent_launch.choose(session, "search-jobs", ctx=ctx)
    if res.agent is None:
        return None
    try:
        spec = agent_registry.get(res.agent)
    except agent_registry.ManifestError:
        return None
    return AgentBrowser(
        agent=res.agent,
        agent_name=spec.info.display_name,
        supported=spec.capabilities.browser,
        extension=spec.info.browser_extension,
        # En la demo no se busca de verdad: sus portales de ejemplo no piden conectar nada.
        worked=get_settings().demo_mode or search_runs.browser_worked(session),
    )


@router.get("", operation_id="get_agent_launcher")
def get_agent_launcher(session: SessionDep) -> AgentStatus:
    """Qué agente abren los botones (o por qué no se puede) y las órdenes disponibles, con el
    agente de cada una según tus preferencias (fase 24.4)."""
    ctx = agent_launch.Context(session)
    lang = ui_language.current(session)
    window = launch_window.get(session)
    in_window = window.open_in_window
    actions = []
    for action_id, spec in agent_launch.ACTIONS.items():
        if spec.hidden:
            continue
        _, res = agent_launch.choose(session, action_id, ctx=ctx)
        others = [name for name in ctx.by_name if name != res.agent]
        background = None
        if spec.background:
            _, bg = agent_launch.choose(session, action_id, mode="background", ctx=ctx)
            # Fase 24.5: si su agente no puede, se propone uno que sí.
            other = (
                None
                if bg.usable
                else agent_launch.suggest_background(session, action_id, ctx, skip=bg.agent)
            )
            background = _background(bg, other)
        actions.append(
            Action(
                id=action_id,
                label=spec.label,
                needs_job=spec.needs_job,
                needs_milestone=spec.milestone is not None,
                needs_profile_item=spec.profile_item,
                needs_upload=spec.upload,
                prompt=None
                if spec.needs_job or spec.profile_item or spec.upload or spec.assistant
                else agent_launch.prompt_for(action_id, lang=lang),
                background=bool(spec.background),
                agent=res,
                alternatives=[
                    agent_launch.choose(session, action_id, agent=name, ctx=ctx)[1]
                    for name in others
                ],
                background_agent=background,
                portal=background is not None and background.available and not in_window,
                notice=agent_tasks.followed_in_background(action_id),
            )
        )
    return AgentStatus(
        **agent_launch.info(session).model_dump(),
        actions=actions,
        background=agent_launch.background_info(session),
        no_agent_installed=agent_launch.no_agent_installed(),
        chrome_installed=chrome.installed(),
        browser=_browser(session, ctx),
        open_in_window=in_window,
        window_style=window.window_style,
        window_styles=launch_window.styles(),
    )


@router.get("/permission-rules", operation_id="list_permission_rules")
def list_permission_rules(session: SessionDep) -> agent_permissions.PermissionRules:
    """Lo permitido «siempre en este proyecto» desde el portal (fase 48.1b)."""
    return agent_permissions.list_rules(session)


@router.delete(
    "/permission-rules/{rule_id}",
    operation_id="delete_permission_rule",
    dependencies=[Depends(require_ui)],
)
def delete_permission_rule(
    session: SessionDep, rule_id: int, _body: EmptyBody
) -> agent_permissions.PermissionRules:
    """Quita un «permitir siempre»: la próxima vez se vuelve a preguntar."""
    try:
        return agent_permissions.delete_rule(session, rule_id)
    except agent_permissions.RuleNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc


@router.put(
    "/window-preference",
    operation_id="save_window_preference",
    dependencies=[Depends(require_ui)],
)
def save_window_preference(
    session: SessionDep, body: launch_window.WindowPreference
) -> launch_window.WindowPreference:
    """«Abrir en una ventana»: el botón principal abre el agente en una ventana en vez de seguirlo
    en el portal. `window_style` (fase 48.1d): cómo se abre esa ventana en Windows."""
    return launch_window.save(session, body)


@router.get("/agents", operation_id="list_agents")
def list_agents(session: SessionDep) -> agent_launch.AgentsOverview:
    """Los agentes del manifiesto (fase 24.1): qué son, qué saben hacer y si están instalados, con
    tus preferencias y el agente efectivo de cada acción (fase 24.4). Lo mismo que
    `cai agents list --json`; solo lectura."""
    try:
        return agent_launch.overview(session)
    except agent_registry.ManifestError as exc:
        raise ToolError("internal_error", str(exc)) from exc


@router.get("/local-models", operation_id="get_local_models")
def get_local_models(session: SessionDep) -> local_models.LocalModelsStatus:
    """Si Ollama responde en este equipo, qué modelos tiene y con qué contexto (fase 24.6). Solo
    lee sus metadatos: la app no hace inferencia."""
    return local_models.diagnose_for(session)


@router.put(
    "/preferences", operation_id="save_agent_preferences", dependencies=[Depends(require_ui)]
)
def save_agent_preferences(session: SessionDep, body: Preferences) -> Preferences:
    """Guarda tus preferencias de agente (fase 24.4): sustituye todas las anteriores."""
    try:
        return agent_launch.save_preferences(session, body)
    except agent_prefs.PreferenceError as exc:
        raise _pref_error(exc) from exc


def _pref_error(exc: agent_prefs.PreferenceError) -> ToolError:
    detail = ErrorDetail(field=exc.field, received=None, reason=str(exc))
    return ToolError("invalid_request", str(exc), [detail])


# --- Coste y umbral (fase 25.4) ----------------------------------------------------------------


@router.get("/costs", operation_id="get_agent_costs")
def get_agent_costs(session: SessionDep) -> agent_costs.AgentCosts:
    """Lo que han gastado las ejecuciones en segundo plano en los últimos 7 y 30 días, por acción,
    agente y modelo, y lo que pesan las instrucciones de cada skill. Solo lo que da cada agente."""
    return agent_costs.get_costs(session)


@router.get("/assess-threshold", operation_id="get_assess_threshold")
def get_assess_threshold(session: SessionDep) -> assess_threshold.AssessThreshold:
    """El score mínimo con que valora en segundo plano «Valorar las ofertas nuevas» (en su fase 2) y
    «Valorar las que están por revisar»."""
    return assess_threshold.get_threshold(session)


@router.put(
    "/assess-threshold",
    operation_id="save_assess_threshold",
    dependencies=[Depends(require_ui)],
)
def save_assess_threshold(
    session: SessionDep, body: assess_threshold.AssessThresholdInput
) -> assess_threshold.AssessThreshold:
    """Cambia el umbral (`value: null` vuelve al de `config/policies.yaml`)."""
    return assess_threshold.set_threshold(session, body)


# --- Niveles de gasto (fase 24.6) -------------------------------------------------------------


@router.get("/tiers", operation_id="get_spend_tiers")
def get_spend_tiers(session: SessionDep) -> spend_tiers.TiersView:
    """«Económico», «Equilibrado» y «Máximo»: el agente y modelo de cada acción en cada nivel (lo
    guardado o la propuesta) y cuál coincide con tus preferencias de ahora."""
    return spend_tiers.tiers(session)


@router.put("/tiers/{tier}", operation_id="save_spend_tier", dependencies=[Depends(require_ui)])
def save_spend_tier(
    session: SessionDep, tier: spend_tiers.Tier, body: spend_tiers.TierActions
) -> spend_tiers.TiersView:
    """Guarda lo que pones en un nivel (sustituye lo que tenía)."""
    try:
        return spend_tiers.save_tier(session, tier, body)
    except agent_prefs.PreferenceError as exc:
        raise _pref_error(exc) from exc


@router.post(
    "/tiers/{tier}/reset", operation_id="reset_spend_tier", dependencies=[Depends(require_ui)]
)
def reset_spend_tier(
    session: SessionDep, tier: spend_tiers.Tier, body: EmptyBody
) -> spend_tiers.TiersView:
    """Vuelve a la propuesta de la app."""
    return spend_tiers.reset_tier(session, tier)


@router.post("/tiers/undo", operation_id="undo_spend_tier", dependencies=[Depends(require_ui)])
def undo_spend_tier(session: SessionDep, body: EmptyBody) -> spend_tiers.TiersView:
    """Devuelve las preferencias por acción de antes de aplicar el último nivel."""
    try:
        return spend_tiers.undo(session)
    except agent_prefs.PreferenceError as exc:
        raise _pref_error(exc) from exc


@router.post(
    "/tiers/{tier}/apply", operation_id="apply_spend_tier", dependencies=[Depends(require_ui)]
)
def apply_spend_tier(
    session: SessionDep, tier: spend_tiers.Tier, body: EmptyBody
) -> spend_tiers.TiersView:
    """Pone en tus preferencias por acción las del nivel. Se puede deshacer."""
    try:
        return spend_tiers.apply(session, tier)
    except agent_prefs.PreferenceError as exc:
        raise _pref_error(exc) from exc


def _raise(exc: LaunchError) -> None:
    if exc.code == "unavailable":
        # La UI copia la orden: va en `details` para que no tenga que componerla.
        detail = ErrorDetail(field="prompt", received=exc.prompt, reason=str(exc))
        raise ToolError("agent_unavailable", str(exc), [detail]) from exc
    raise ToolError(_ERROR_TYPES[exc.code], str(exc)) from exc


@router.post(
    "/launch",
    operation_id="launch_agent",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_ui)],
)
def launch_agent(session: SessionDep, body: LaunchBody) -> agent_launch.LaunchResult:
    """Abre tu agente en una terminal con la orden ya escrita. Tú ves y apruebas lo que haga."""
    if body.lang is not None:
        ui_language.save(session, body.lang)
    try:
        return agent_launch.launch(
            session,
            body.action,
            body.job_id,
            body.milestone_id,
            agent=body.agent,
            model=body.model,
            preset=body.preset,
            profile_item=body.profile_item,
            upload=body.upload,
            search=body.search,
        )
    except LaunchError as exc:
        _raise(exc)
        raise


# --- En segundo plano (fase 19) ----------------------------------------------------------------


def _not_found(exc: agent_runs.RunNotFoundError) -> ToolError:
    return ToolError("not_found", str(exc))


# --- Lo que han lanzado los botones ---------------------------------------------------------------


@router.get("/tasks", operation_id="list_agent_tasks")
def list_agent_tasks(session: SessionDep) -> agent_tasks.AgentTaskList:
    """Los avisos abiertos: «Leyendo ofertas…», «Generando el CV…», y cómo han acabado."""
    return agent_tasks.current(session)


@router.post(
    "/tasks/{task_id}/dismiss",
    operation_id="dismiss_agent_task",
)
def dismiss_agent_task(session: SessionDep, task_id: int) -> agent_tasks.AgentTaskList:
    """Cierra un aviso. No para al agente: si sigue en su ventana, sigue."""
    try:
        agent_tasks.dismiss(session, task_id)
    except agent_tasks.AgentTaskNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc
    return agent_tasks.current(session)


@router.post(
    "/tasks/{task_id}/show-window",
    operation_id="show_agent_task_window",
    dependencies=[Depends(require_ui)],
)
def show_agent_task_window(
    session: SessionDep, task_id: int, body: EmptyBody
) -> agent_tasks.ShowWindowResult:
    """«Mostrar la ventana» (fase 48.1d, Windows): restaura la consola del agente y, si Windows lo
    deja, la pone delante. No escribe nada en ella."""
    try:
        return agent_tasks.show_window(session, task_id)
    except agent_tasks.AgentTaskNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc


# --- La búsqueda abierta en la terminal -----------------------------------------------------------


@router.get("/search-run", operation_id="get_search_run")
def get_search_run(session: SessionDep) -> search_runs.SearchRunResponse:
    """La búsqueda de la que avisa la UI («Buscando…», terminada), si hay alguna sin cerrar."""
    return search_runs.current(session)


@router.post(
    "/search-run/{run_id}/dismiss",
    operation_id="dismiss_search_run",
    dependencies=[Depends(require_ui)],
)
def dismiss_search_run(
    session: SessionDep, run_id: int, _body: EmptyBody
) -> search_runs.SearchRunResponse:
    """Cierra el aviso. Si la búsqueda seguía abierta, la app deja de seguirla."""
    try:
        search_runs.dismiss(session, run_id)
    except search_runs.SearchRunNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc
    return search_runs.current(session)


@router.post(
    "/runs",
    operation_id="start_agent_run",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_ui)],
)
def start_agent_run(session: SessionDep, body: LaunchBody) -> agent_runs.AgentRunView:
    """Deja en cola una ejecución en segundo plano (la ejecuta `cai worker`, de una en una)."""
    if body.lang is not None:
        ui_language.save(session, body.lang)
    try:
        return agent_runs.start(
            session,
            body.action,
            body.job_id,
            body.milestone_id,
            agent=body.agent,
            model=body.model,
            preset=body.preset,
            profile_item=body.profile_item,
            search=body.search,
        )
    except LaunchError as exc:
        _raise(exc)
        raise


@router.get("/runs", operation_id="list_agent_runs")
def list_agent_runs(
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    job_id: Annotated[int | None, Query(ge=1)] = None,
) -> agent_runs.AgentRunList:
    """Las últimas ejecuciones en segundo plano (las más recientes primero)."""
    return agent_runs.list_runs(session, limit, job_id)


@router.get("/runs/{run_id}", operation_id="get_agent_run")
def get_agent_run(session: SessionDep, run_id: int) -> agent_runs.AgentRunView:
    try:
        return agent_runs.get_run(session, run_id)
    except agent_runs.RunNotFoundError as exc:
        raise _not_found(exc) from exc


class MessageBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=agent_runs.MAX_MESSAGE)


@router.post(
    "/runs/{run_id}/messages",
    operation_id="send_agent_run_message",
    dependencies=[Depends(require_ui)],
)
def send_agent_run_message(
    session: SessionDep, run_id: int, body: MessageBody
) -> agent_runs.AgentRunEvents:
    """Escribirle al agente (fase 48.1c): mientras trabaja, se le pasa con su siguiente
    herramienta; si ya terminó, se retoma la misma conversación sin ventana."""
    try:
        return agent_runs.send_message(session, run_id, body.text)
    except agent_runs.RunNotFoundError as exc:
        raise _not_found(exc) from exc
    except LaunchError as exc:
        _raise(exc)
        raise


@router.get("/runs/{run_id}/assessment-summary", operation_id="get_assessment_summary")
def get_assessment_summary(session: SessionDep, run_id: int) -> AssessmentSummary:
    """Qué pasó con cada oferta que tocó una valoración en segundo plano («Valorar las ofertas
    nuevas»), calculado con lo que se guardó en la ejecución. Solo para la UI."""
    try:
        return assessment_summary.summarize(session, run_id)
    except assessment_summary.SummaryUnavailable as exc:
        raise ToolError("not_found", f"La ejecución {run_id} no es una valoración.") from exc


@router.get("/runs/{run_id}/events", operation_id="get_agent_run_events")
def get_agent_run_events(
    session: SessionDep, run_id: int, after: Annotated[int, Query(ge=0)] = 0
) -> agent_runs.AgentRunEvents:
    """La conversación de una ejecución (herramientas, texto del agente, resultado) desde `after`.
    Como las demás lecturas de ejecuciones, solo para la UI: no hay herramienta MCP."""
    try:
        return agent_runs.run_events(session, run_id, after)
    except agent_runs.RunNotFoundError as exc:
        raise _not_found(exc) from exc


@router.post(
    "/runs/{run_id}/cancel", operation_id="cancel_agent_run", dependencies=[Depends(require_ui)]
)
def cancel_agent_run(session: SessionDep, run_id: int, body: EmptyBody) -> agent_runs.AgentRunView:
    """En cola: se cancela ya. En curso: el worker para el agente en unos segundos."""
    try:
        return agent_runs.cancel(session, run_id)
    except agent_runs.RunNotFoundError as exc:
        raise _not_found(exc) from exc
    except LaunchError as exc:
        _raise(exc)
        raise


@router.post(
    "/runs/{run_id}/open",
    operation_id="open_agent_run",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_ui)],
)
def open_agent_run(session: SessionDep, run_id: int, body: EmptyBody) -> agent_launch.LaunchResult:
    """«Abrir en terminal»: sigue la sesión de una ejecución terminada (p. ej. para contestar)."""
    try:
        return agent_runs.open_in_terminal(session, run_id)
    except agent_runs.RunNotFoundError as exc:
        raise _not_found(exc) from exc
    except LaunchError as exc:
        _raise(exc)
        raise


# --- Cola de encargos (fase 19) ----------------------------------------------------------------


@router.get("/requests", operation_id="list_agent_requests")
def list_agent_requests(
    session: SessionDep,
    state: Annotated[agent_requests.RequestStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> agent_requests.AgentRequestList:
    """Los encargos para tu próxima sesión del agente (sin `status`, todos)."""
    return agent_requests.list_requests(session, state, limit)


@router.post(
    "/requests",
    operation_id="create_agent_request",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_ui)],
)
def create_agent_request(session: SessionDep, body: RequestBody) -> agent_requests.AgentRequestView:
    """«Dejar para la próxima sesión»: el agente lo verá con `list_agent_requests`."""
    if body.lang is not None:
        ui_language.save(session, body.lang)
    try:
        return agent_requests.create(
            session, body.action, body.job_id, body.milestone_id, body.search
        )
    except LaunchError as exc:
        _raise(exc)
        raise


@router.post(
    "/requests/{request_id}/cancel",
    operation_id="cancel_agent_request",
    dependencies=[Depends(require_ui)],
)
def cancel_agent_request(
    session: SessionDep, request_id: int, body: EmptyBody
) -> agent_requests.AgentRequestView:
    try:
        return agent_requests.cancel(session, request_id)
    except agent_requests.RequestNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc
    except agent_requests.RequestClosedError as exc:
        raise ToolError("invalid_request", str(exc)) from exc


@router.post(
    "/requests/launch",
    operation_id="launch_agent_requests",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_ui)],
)
def launch_agent_requests(
    session: SessionDep, body: EmptyBody
) -> agent_requests.LaunchPendingResult:
    """Fase 51.4: cada encargo pendiente que pueda ir sin ventana, como su propia ejecución (la
    ejecuta `cai worker`); al terminar bien, se cierra solo. Los demás siguen pendientes."""
    return agent_requests.launch_pending(session)


# --- «Asistente», en la ayuda del portal -----------------------------------------------


class AssistantBody(BaseModel):
    """Lo que escribes en la caja. `background`: ahora, en segundo plano; `terminal`: ahora, en una
    terminal a la vista (agentes sin segundo plano); `session`: como encargo para tu próxima
    sesión. Solo texto, sin adjuntos. Sin `conversation_id`, empieza una
    conversación nueva; con él, sigue en esa."""

    model_config = ConfigDict(extra="forbid")

    text: assistant.RequestText
    mode: assistant.Mode
    conversation_id: int | None = None
    lang: Lang | None = None  # el idioma del portal, como al lanzar una acción


@router.get("/assistant", operation_id="list_assistant_requests")
def list_assistant_requests(
    session: SessionDep, limit: Annotated[int, Query(ge=1, le=50)] = assistant.HISTORY
) -> assistant.AssistantList:
    """Las últimas peticiones con su respuesta, la más reciente primero."""
    return assistant.list_recent(session, limit)


@router.post(
    "/assistant",
    operation_id="create_assistant_request",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_ui)],
)
def create_assistant_request(session: SessionDep, body: AssistantBody) -> assistant.AssistantView:
    """Guarda el texto y se lo pasa a tu agente. La orden del agente solo lleva el id."""
    if body.lang is not None:
        ui_language.save(session, body.lang)
    try:
        return assistant.create(session, body.text, body.mode, conversation_id=body.conversation_id)
    except assistant.ConversationNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc
    except LaunchError as exc:
        _raise(exc)
        raise


class JobQuestionBody(BaseModel):
    """Fase 54.4: la respuesta a una «Pregunta pendiente» de la valoración de una oferta."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=2000)
    answer: assistant.RequestText
    mode: assistant.Mode
    lang: Lang | None = None


@router.post(
    "/assistant/job-question/{job_id}",
    operation_id="answer_job_question",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_ui)],
)
def answer_job_question(
    session: SessionDep, job_id: int, body: JobQuestionBody
) -> assistant.AssistantView:
    """Guarda la respuesta y se la pasa al Asistente: propone el cambio del perfil con su tarjeta y
    vuelve a valorar la oferta. La pregunta tiene que estar en la valoración vigente."""
    if body.lang is not None:
        ui_language.save(session, body.lang)
    try:
        return job_questions.answer(session, job_id, body.question, body.answer, body.mode)
    except LaunchError as exc:
        _raise(exc)
        raise


@router.get("/assistant/conversations", operation_id="list_assistant_conversations")
def list_assistant_conversations(session: SessionDep) -> assistant.ConversationList:
    """El historial del panel: la conversación con actividad más reciente primero."""
    return assistant.list_conversations(session)


@router.get("/assistant/conversations/{conversation_id}", operation_id="get_assistant_conversation")
def get_assistant_conversation(
    session: SessionDep, conversation_id: int
) -> assistant.ConversationView:
    try:
        return assistant.get_conversation(session, conversation_id)
    except assistant.ConversationNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc


@router.delete(
    "/assistant/conversations/{conversation_id}",
    operation_id="delete_assistant_conversation",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_ui)],
)
def delete_assistant_conversation(
    session: SessionDep, conversation_id: int, _body: EmptyBody
) -> Response:
    """Borra la conversación (con confirmación en la UI), cancelando lo que siga en marcha."""
    try:
        assistant.delete_conversation(session, conversation_id)
    except assistant.ConversationNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc
    except LaunchError as exc:
        _raise(exc)
        raise
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/assistant/{request_id}", operation_id="get_assistant_request")
def get_assistant_request(session: SessionDep, request_id: int) -> assistant.AssistantView:
    try:
        return assistant.get(session, request_id)
    except assistant.AssistantNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc


@router.post(
    "/assistant/{request_id}/cancel",
    operation_id="cancel_assistant_request",
    dependencies=[Depends(require_ui)],
)
def cancel_assistant_request(
    session: SessionDep, request_id: int, body: EmptyBody
) -> assistant.AssistantView:
    try:
        return assistant.cancel(session, request_id)
    except assistant.AssistantNotFoundError as exc:
        raise ToolError("not_found", str(exc)) from exc
    except LaunchError as exc:
        _raise(exc)
        raise


# --- El idioma del portal (fase 47.3) ------------------------------------------------------------


class LanguageBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lang: Lang


class LanguageView(BaseModel):
    lang: Lang


@router.put("/language", operation_id="set_ui_language", dependencies=[Depends(require_ui)])
def set_ui_language(session: SessionDep, body: LanguageBody) -> LanguageView:
    """El idioma elegido en el portal: el de las órdenes al agente y sus ventanas, también de lo
    que se lanza sin la UI. El CV y la carta siguen el idioma de la oferta."""
    return LanguageView(lang=ui_language.save(session, body.lang))
