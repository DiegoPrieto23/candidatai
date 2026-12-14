import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowClockwiseIcon, ArrowDownIcon, ArrowUpIcon, CaretRightIcon, ChartBarHorizontalIcon, CheckIcon, CircleNotchIcon, ListChecksIcon, ProhibitIcon, WarningIcon } from '@phosphor-icons/react'
import type { AgentTaskView } from '@/api/client'
import {
  useAgentRunEvents,
  useAgentsOverview,
  useOpenAgentRun,
  useSendAgentMessage,
  type AgentRunEvent,
} from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { PANEL_DEFAULT, PANEL_MIN, PANEL_STEP, clampPanel, loadPanelWidth, panelMax, savePanelWidth } from '@/lib/panelWidth'
import { errorMessage } from '@/lib/errors'
import { Elapsed, StepBar } from '@/components/agentTaskParts'
import { AssessmentSummaryDialog } from '@/components/AssessmentSummaryDialog'
import { SUMMARY_ACTIONS } from '@/lib/assessmentSummary'
import { PromptCard } from '@/components/PromptCard'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import {
  PROMPT_TOOLS,
  groupTools,
  mergeByTime,
  pairTools,
  parseTodos,
  resultLink,
  retriedTools,
  simplify,
  terminalLines,
  toolCall,
  toolLabel,
  type PanelEntry,
  type RunItem,
  type SubagentItem,
} from '@/lib/agentTasks'

/** Lo que el panel necesita de una ejecución: desde su aviso o desde el historial de la ficha. */
export type PanelTarget = Pick<
  AgentTaskView,
  'action' | 'job_id' | 'subject' | 'agent' | 'started_at' | 'finished_at' | 'steps' | 'asks_permissions' | 'status' | 'outcome'
> & { run_id: number }

/** Los fallos ya corregidos por el agente: se cuentan como un paso más, no como un problema. */
const Retried = createContext<Set<number>>(new Set())

function ToolRow({ start, result, live, details }: { start: AgentRunEvent; result: AgentRunEvent | null; live: boolean; details: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks' })
  const denied = result?.ok === false && result.text === 'denied'
  const retried = useContext(Retried).has(result?.seq ?? -1)
  const icon = !result ? (
    live ? (
      <CircleNotchIcon className="size-4 animate-spin text-primary" weight="bold" aria-hidden />
    ) : (
      <span className="size-4" aria-hidden />
    )
  ) : result.ok ? (
    <CheckIcon className="size-4 text-primary" weight="bold" aria-hidden />
  ) : denied ? (
    <ProhibitIcon className="size-4 text-muted-foreground" weight="bold" aria-hidden />
  ) : retried || live ? (
    <ArrowClockwiseIcon className="size-4 text-muted-foreground" weight="bold" aria-hidden />
  ) : (
    <WarningIcon className="size-4 text-warning-foreground" weight="fill" aria-hidden />
  )
  return (
    <li className={cn('flex items-start gap-2.5 text-sm', details && start.sub && 'pl-5')}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="break-words">{toolLabel(t, start.tool, start.text)}</span>{' '}
        {/* Con «Ver detalles», como en la terminal: la herramienta con su detalle, Read(docs/POLICIES.md). */}
        {details && (
          <code className="rounded bg-accent px-1.5 py-px font-mono text-xs break-all text-accent-foreground">{toolCall(start.tool, start.text)}</code>
        )}
        {details && start.sub && <span className="ml-1.5 text-xs text-muted-foreground">{t('panel.bySubagent')}</span>}
        {result && !result.ok && (
          <span className="block text-xs text-muted-foreground">{denied ? t('panel.denied') : t(retried ? 'panel.toolRetried' : live ? 'panel.toolRetrying' : 'panel.toolFailed')}</span>
        )}
      </span>
    </li>
  )
}

function EventRow({ event, target, first }: { event: AgentRunEvent; target: PanelTarget; first: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks' })
  if (event.kind === 'system') {
    return (
      <li className="flex items-center gap-2 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        {first ? t('panel.started') : t('panel.resumed')}
      </li>
    )
  }
  if (event.kind === 'user') {
    return (
      <li className="max-w-[85%] self-end rounded-lg rounded-br-sm bg-primary px-3 py-2 text-sm whitespace-pre-wrap break-words text-primary-foreground">
        {event.text}
      </li>
    )
  }
  if (event.kind === 'text') {
    // Texto del agente: contenido no confiable. Markdown como en la terminal, sin HTML.
    return (
      <li className="max-w-[92%] self-start rounded-lg rounded-bl-sm bg-muted px-3 py-2 text-sm">
        <SafeMarkdown text={event.text ?? ''} />
      </li>
    )
  }
  if (event.kind === 'result') {
    const to = event.ok ? resultLink(target) : null
    return (
      <li className="rounded-lg border p-3 text-sm">
        <p className="flex items-center gap-2 font-medium">
          {event.ok ? (
            <CheckIcon className="size-4 text-primary" weight="bold" aria-hidden />
          ) : (
            <WarningIcon className="size-4 text-warning-foreground" weight="fill" aria-hidden />
          )}
          {event.ok ? t('panel.finished') : t('panel.finishedWithError')}
        </p>
        {event.text && <SafeMarkdown text={event.text} className="mt-2 text-muted-foreground" />}
        {to && (
          <Button asChild size="sm" className="mt-3">
            <Link to={to}>{t('see')}</Link>
          </Button>
        )}
      </li>
    )
  }
  if (event.kind === 'error') {
    return (
      <li role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
        <p className="font-medium text-destructive">{t('panel.error')}</p>
        {event.text && <p className="mt-1 whitespace-pre-wrap break-words">{event.text}</p>}
      </li>
    )
  }
  return null
}

/**
 * La lista de tareas del agente (fase 51.1), como la enseña la terminal. La última, entera; las
 * anteriores, en una línea con lo hecho.
 */
function TodoRow({ event, latest }: { event: AgentRunEvent; latest: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.panel' })
  const todos = parseTodos(event.text)
  if (todos.length === 0) return null
  const completed = todos.filter((todo) => todo.status === 'completed').length
  if (!latest) {
    return (
      <li className="flex items-center gap-2 text-xs text-muted-foreground">
        <ListChecksIcon className="size-4" aria-hidden />
        {t('todoUpdated', { done: completed, total: todos.length })}
      </li>
    )
  }
  return (
    <li aria-label={t('todoTitle')} className="rounded-lg border bg-card p-3 text-sm">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <ListChecksIcon className="size-4" weight="bold" aria-hidden />
        {t('todoTitle')}
        <span className="tabular ml-auto font-normal normal-case">{t('todoCount', { done: completed, total: todos.length })}</span>
      </p>
      <ul className="space-y-1">
        {todos.map((todo, index) => (
          <li key={index} className="flex items-start gap-2">
            {todo.status === 'completed' ? (
              <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" weight="bold" aria-label={t('todoDone')} />
            ) : todo.status === 'in_progress' ? (
              <CircleNotchIcon className="mt-0.5 size-4 shrink-0 text-primary" weight="bold" aria-label={t('todoDoing')} />
            ) : (
              <span role="img" className="mt-0.5 size-4 shrink-0 rounded-sm border border-muted-foreground/50" aria-label={t('todoPending')} />
            )}
            <span className={cn('break-words', todo.status === 'completed' && 'text-muted-foreground line-through', todo.status === 'in_progress' && 'font-medium')}>
              {todo.text}
            </span>
          </li>
        ))}
      </ul>
    </li>
  )
}

/** Varias herramientas seguidas ya terminadas: plegadas en una línea, como en la terminal. */
function ToolGroup({ tools, live, details }: { tools: Extract<PanelEntry, { kind: 'item' }>[]; live: boolean; details: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.panel' })
  const retried = useContext(Retried)
  const failed = !live && tools.some((entry) => entry.item.kind === 'tool' && entry.item.result?.ok === false && !retried.has(entry.item.result.seq))
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2.5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <CaretRightIcon className="size-4 transition-transform group-open:rotate-90" aria-hidden />
          {t('toolsGroup', { count: tools.length })}
          {failed && <WarningIcon className="size-4 text-warning-foreground" weight="fill" aria-label={t('toolFailed')} />}
        </summary>
        <ol className="mt-2 flex flex-col gap-2.5">
          {tools.map((entry) =>
            entry.item.kind === 'tool' ? <ToolRow key={entry.item.start.seq} start={entry.item.start} result={entry.item.result} live={live} details={details} /> : null,
          )}
        </ol>
      </details>
    </li>
  )
}

/** Un subagente en una línea («Redactando el CV», con su rueda) que se despliega (fase 54.6). */
function SubagentRow({ item, live }: { item: SubagentItem; live: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks' })
  const { result } = item
  const icon = !result ? (
    live ? (
      <CircleNotchIcon className="size-4 animate-spin text-primary" weight="bold" aria-hidden />
    ) : (
      <span className="size-4" aria-hidden />
    )
  ) : result.ok ? (
    <CheckIcon className="size-4 text-primary" weight="bold" aria-hidden />
  ) : (
    <WarningIcon className="size-4 text-warning-foreground" weight="fill" aria-hidden />
  )
  const label = toolLabel(t, item.start.tool, item.start.text)
  const failed = result && !result.ok ? <span className="block text-xs text-muted-foreground">{t('panel.toolFailed')}</span> : null
  const tools = item.children.filter((child): child is Extract<RunItem, { kind: 'tool' }> => child.kind === 'tool')
  if (tools.length === 0) {
    return (
      <li className="flex items-start gap-2.5 text-sm">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          {label}
          {failed}
        </span>
      </li>
    )
  }
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2.5 text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          {icon}
          <span className="flex-1">
            {label}
            {failed}
          </span>
          <CaretRightIcon className="size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <ol aria-label={label} className="mt-2 flex flex-col gap-2.5 border-l pl-4">
          {tools.map((tool) => (
            <ToolRow key={tool.start.seq} start={tool.start} result={tool.result} live={live} details={false} />
          ))}
        </ol>
      </details>
    </li>
  )
}

/**
 * Escribirle al agente (fase 48.1c). Mientras trabaja, se le pasa con su siguiente herramienta;
 * al terminar, retoma la misma conversación. Si su agente no sabe retomarla sin ventana, se ofrece
 * abrirla en una ventana.
 */
function Compose({ runId, reply }: { runId: number; reply: 'live' | 'resume' | 'window' | 'none' }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.panel.compose' })
  const send = useSendAgentMessage(runId)
  const open = useOpenAgentRun()
  const [text, setText] = useState('')
  if (reply === 'none') return null
  if (reply === 'window') {
    return (
      <div className="space-y-2 border-t px-4 py-3">
        <p className="text-xs text-muted-foreground">{t('windowOnly')}</p>
        <Button size="sm" variant="outline" disabled={open.isPending} onClick={() => open.mutate(runId)}>
          {t('openWindow')}
        </Button>
        {open.isError && (
          <p role="alert" className="text-xs text-destructive">
            {errorMessage(open.error)}
          </p>
        )}
      </div>
    )
  }
  const submit = () => {
    const clean = text.trim()
    if (!clean) return
    send.mutate(clean, { onSuccess: () => setText('') })
  }
  return (
    <form
      className="space-y-1.5 border-t px-3 py-2.5"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="flex items-end gap-1.5 rounded-lg border bg-background p-1.5 pl-2.5 focus-within:border-ring">
        <Textarea
          aria-label={t('label')}
          placeholder={reply === 'live' ? t('placeholderLive') : t('placeholderResume')}
          value={text}
          maxLength={20000}
          rows={1}
          className="min-h-0 flex-1 resize-none border-0 bg-transparent p-1 shadow-none focus-visible:ring-0"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // Intro envía; Mayús+Intro, salto de línea.
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
        />
        <Button type="submit" size="icon" className="size-8 shrink-0" aria-label={t('send')} disabled={send.isPending || !text.trim()}>
          <ArrowUpIcon weight="bold" />
        </Button>
      </div>
      <p className="px-1 text-xs text-muted-foreground">{reply === 'live' ? t('hintLive') : t('hintResume')}</p>
      {send.isError && (
        <p role="alert" className="px-1 text-xs text-destructive">
          {errorMessage(send.error)}
        </p>
      )}
    </form>
  )
}

const STATUS_KEYS = ['queued', 'running', 'done', 'needs_user', 'failed', 'cancelled', 'timeout'] as const

/**
 * El borde izquierdo del panel, que se arrastra para hacerlo más ancho o más estrecho. Con el
 * teclado, las flechas (izquierda, más ancho); Inicio y Fin, lo mínimo y lo máximo. Doble clic: la
 * anchura de siempre.
 */
function ResizeHandle({ width, onResize, onDone }: { width: number; onResize: (width: number) => void; onDone: (width: number) => void }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks' })
  const drag = useRef<{ x: number; width: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const viewport = typeof window === 'undefined' ? 1920 : window.innerWidth
  const set = (next: number, done: boolean) => {
    const clamped = clampPanel(next, window.innerWidth)
    onResize(clamped)
    if (done) onDone(clamped)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('panel.resize')}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={panelMax(viewport)}
      aria-valuenow={width}
      tabIndex={0}
      title={t('panel.resizeHint')}
      className="group absolute inset-y-0 -left-1.5 z-10 hidden w-3 cursor-col-resize touch-none outline-none sm:block"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, width }
        setDragging(true)
      }}
      onPointerMove={(event) => {
        if (drag.current) set(drag.current.width + drag.current.x - event.clientX, false)
      }}
      onPointerUp={(event) => {
        if (!drag.current) return
        set(drag.current.width + drag.current.x - event.clientX, true)
        drag.current = null
        setDragging(false)
      }}
      onPointerCancel={() => {
        drag.current = null
        setDragging(false)
      }}
      onDoubleClick={() => set(PANEL_DEFAULT, true)}
      onKeyDown={(event) => {
        const next =
          event.key === 'ArrowLeft'
            ? width + PANEL_STEP
            : event.key === 'ArrowRight'
              ? width - PANEL_STEP
              : event.key === 'Home'
                ? PANEL_MIN
                : event.key === 'End'
                  ? panelMax(window.innerWidth)
                  : null
        if (next === null) return
        event.preventDefault()
        set(next, true)
      }}
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary',
          dragging && 'bg-primary',
        )}
      />
    </div>
  )
}

/**
 * El panel lateral con la conversación de una ejecución sin ventana (fase 48.1a): los pasos, cada
 * herramienta que usa el agente y lo que escribe, sus preguntas y permisos (48.1b), lo que se le
 * escribe y la pestaña «Terminal» (48.1c). No es modal: la página se sigue usando y, en pantallas
 * anchas, se aparta para dejarle sitio.
 */
export function AgentRunPanel({
  target,
  onClose,
  stop,
}: {
  target: PanelTarget
  onClose: () => void
  /** El botón «Detener» del aviso, con su confirmación (sin aviso, no hay). */
  stop?: React.ReactNode
}) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks' })
  const titleId = useId()
  const [tab, setTab] = useState<'chat' | 'terminal'>('chat')
  const [summaryOpen, setSummaryOpen] = useState(false)
  // Fase 54.6: lo técnico (nombres de herramientas, reintentos, pasos del subagente), a petición.
  const [details, setDetails] = useState(false)
  // Lo llegado mientras se lee más arriba: el botón para bajar dice cuánto es.
  const [unseen, setUnseen] = useState(0)
  const runId = target.run_id
  const events = useAgentRunEvents(runId)
  const agents = useAgentsOverview()
  const body = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const stick = useRef(true)
  const [width, setWidth] = useState(() => clampPanel(loadPanelWidth(), window.innerWidth))

  const list = events.data?.events ?? []
  const status = events.data?.status
  const live = status === 'queued' || status === 'running'
  // Las preguntas y los permisos, en su sitio de la conversación (por la hora). Las llamadas con que
  // el agente los hace no se pintan: la tarjeta ya lo dice.
  const items = pairTools(list).filter((item) => item.kind !== 'tool' || !PROMPT_TOOLS.has(item.start.tool ?? ''))
  const merged = mergeByTime(details ? items : simplify(items), events.data?.prompts ?? [])
  const firstSystem = list.find((event) => event.kind === 'system')?.seq
  const lastTodo = [...list].reverse().find((event) => event.kind === 'todo')?.seq

  // En pantallas anchas la página se aparta (CSS con `data-agent-panel`).
  useEffect(() => {
    document.documentElement.dataset.agentPanel = 'open'
    return () => {
      delete document.documentElement.dataset.agentPanel
      document.documentElement.style.removeProperty('--agent-panel-width')
    }
  }, [])
  // Su anchura, para que la página se aparte lo justo (y no más de lo que cabe si la ventana encoge).
  useEffect(() => {
    document.documentElement.style.setProperty('--agent-panel-width', `${width}px`)
  }, [width])
  useEffect(() => {
    const fit = () => setWidth((current) => clampPanel(current, window.innerWidth))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  useEffect(() => heading.current?.focus(), [])
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      // Si Escape ya cerró otra cosa (un menú, un diálogo), el panel se queda.
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  // Lo nuevo se ve sin bajar a mano, salvo que se haya subido a leer algo anterior. Una petición
  // nueva del agente (una pregunta, un permiso, una propuesta) baja siempre: espera respuesta.
  const pending = (events.data?.prompts ?? []).filter((prompt) => prompt.status === 'pending').map((prompt) => prompt.id)
  const pendingKey = pending.join(',')
  const seenPending = useRef(new Set<number>())
  // Se cuenta sobre la conversación sin simplificar: «Ver detalles» no cambia cuánto ha llegado.
  const seenLength = useRef(items.length)
  useLayoutEffect(() => {
    const box = body.current
    const fresh = pending.filter((id) => !seenPending.current.has(id))
    fresh.forEach((id) => seenPending.current.add(id))
    if (!box) return
    if (fresh.length > 0) stick.current = true
    if (stick.current) box.scrollTop = box.scrollHeight
    const grown = items.length - seenLength.current
    seenLength.current = items.length
    setUnseen((count) => (stick.current ? 0 : count + Math.max(0, grown)))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pendingKey` resume `pending`
  }, [merged.length, items.length, pendingKey, tab])
  // Lo que crece después de pintarse (una tarjeta que carga, un texto largo) tampoco deja de verse.
  useEffect(() => {
    const box = body.current
    const content = box?.firstElementChild
    if (!box || !content || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (stick.current) box.scrollTop = box.scrollHeight
    })
    observer.observe(content)
    return () => observer.disconnect()
  }, [tab])

  const agentName =
    agents.data?.agents.find((a) => a.name === target.agent)?.info.display_name ?? target.agent ?? ''
  const statusText = status && (STATUS_KEYS as readonly string[]).includes(status) ? t(`panel.status.${status}` as never) : ''
  const finishedOk = !live && (target.outcome === 'done' || status === 'done')
  const name = t(`actions.${target.action}.${finishedOk ? 'done' : 'running'}` as never)
  // Fase 54.2: al terminar una valoración en tanda, su resumen también desde la conversación.
  const summary = finishedOk && runId != null && SUMMARY_ACTIONS.includes(target.action) ? runId : null
  const tabs = [
    { id: 'chat', label: t('panel.conversation') },
    { id: 'terminal', label: t('panel.terminal') },
  ] as const

  return createPortal(
    <aside
      aria-labelledby={titleId}
      style={{ width }}
      className="fixed inset-y-0 right-0 z-50 flex max-w-full flex-col border-l bg-card shadow-2xl animate-in slide-in-from-right duration-200"
    >
      <ResizeHandle width={width} onResize={setWidth} onDone={savePanelWidth} />
      <div className="flex flex-col gap-3 border-b px-4 pt-3.5 pb-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} ref={heading} tabIndex={-1} className="text-base leading-tight font-semibold outline-none">
              {name}
            </h2>
            {target.subject && <p className="truncate text-sm text-muted-foreground">{target.subject}</p>}
            <p className="tabular mt-0.5 text-xs text-muted-foreground">
              {[agentName, t('panel.noWindow'), statusText].filter(Boolean).join(' · ')}
              {' · '}
              <Elapsed from={target.started_at} until={live ? null : target.finished_at} />
            </p>
          </div>
          {stop}
          <Button variant="ghost" size="icon" className="size-8" aria-label={t('panel.collapse')} onClick={onClose}>
            <CaretRightIcon />
          </Button>
        </div>
        {target.steps.length > 0 && <StepBar steps={target.steps} labelled />}
        <div role="tablist" aria-label={t('panel.views')} className="flex gap-1">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => {
                setTab(item.id)
                stick.current = true
                setUnseen(0)
              }}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring',
                tab === item.id && 'bg-accent text-accent-foreground',
              )}
            >
              {item.label}
            </button>
          ))}
          {tab === 'chat' && (
            <button
              type="button"
              aria-pressed={details}
              onClick={() => setDetails((value) => !value)}
              className={cn(
                'ml-auto rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                details && 'bg-accent text-accent-foreground',
              )}
            >
              {t('panel.showDetails')}
            </button>
          )}
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={body}
        role="tabpanel"
        aria-label={tab === 'chat' ? t('panel.conversation') : t('panel.terminal')}
        onScroll={(event) => {
          const box = event.currentTarget
          stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40
          if (stick.current) setUnseen(0)
        }}
        className={cn(
          'min-h-0 flex-1 overflow-y-auto',
          tab === 'terminal' && 'bg-zinc-950 font-mono text-xs text-zinc-200 dark:bg-black',
        )}
      >
        {tab === 'chat' ? (
          <Retried.Provider value={retriedTools(items)}>
          <ol aria-live="polite" aria-label={t('panel.conversation')} className="flex flex-col gap-2.5 px-4 py-4">
            {events.isPending && <li className="text-sm text-muted-foreground">{t('panel.loading')}</li>}
            {!events.isPending && items.length === 0 && (
              <li className="text-sm text-muted-foreground">{live ? t('panel.waiting') : t('panel.empty')}</li>
            )}
            {groupTools(merged).map((entry) =>
              entry.kind === 'tools' ? (
                <ToolGroup key={`g${entry.first}`} tools={entry.tools} live={live} details={details} />
              ) : entry.kind === 'prompt' ? (
                <PromptCard key={`p${entry.prompt.id}`} prompt={entry.prompt} />
              ) : entry.item.kind === 'subagent' ? (
                <SubagentRow key={entry.item.start.seq} item={entry.item} live={live} />
              ) : entry.item.kind === 'tool' ? (
                <ToolRow key={entry.item.start.seq} start={entry.item.start} result={entry.item.result} live={live} details={details} />
              ) : entry.item.event.kind === 'todo' ? (
                <TodoRow key={entry.item.event.seq} event={entry.item.event} latest={entry.item.event.seq === lastTodo} />
              ) : (
                <EventRow
                  key={entry.item.event.seq}
                  event={entry.item.event}
                  target={target}
                  first={entry.item.event.seq === firstSystem}
                />
              ),
            )}
            {/* Fase 54.6: mientras trabaja o piensa, una rueda al final del chat; no si espera respuesta. */}
            {live && !events.isPending && pending.length === 0 && (
              <li className="flex items-center gap-2 text-xs text-muted-foreground">
                <CircleNotchIcon className="size-4 animate-spin text-primary" weight="bold" aria-hidden />
                <span role="status">{t('panel.working')}</span>
              </li>
            )}
            {summary != null && (
              <li>
                <Button size="sm" variant="outline" onClick={() => setSummaryOpen(true)}>
                  <ChartBarHorizontalIcon />
                  {t('seeSummary')}
                </Button>
                <AssessmentSummaryDialog runId={summary} open={summaryOpen} onOpenChange={setSummaryOpen} />
              </li>
            )}
          </ol>
          </Retried.Provider>
        ) : (
          // La misma conversación, tal cual y en orden, como en una consola. Solo lectura.
          <pre aria-label={t('panel.terminal')} className="px-3 py-3 whitespace-pre-wrap break-words">
            {terminalLines(t, list).map((line, index) => (
              <span key={index} className={cn('block', line.tone === 'dim' && 'text-zinc-400', line.tone === 'accent' && 'text-teal-300', line.tone === 'warn' && 'text-amber-300', line.tone === 'error' && 'text-red-400')}>
                {line.text}
              </span>
            ))}
          </pre>
        )}
      </div>
      {unseen > 0 && tab === 'chat' && (
        <Button
          aria-label={`${t('panel.jumpLatest')} · ${t('panel.newMessages', { count: unseen })}`}
          size="sm"
          variant="secondary"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md"
          onClick={() => {
            const box = body.current
            stick.current = true
            setUnseen(0)
            if (box) box.scrollTop = box.scrollHeight
          }}
        >
          <ArrowDownIcon />
          {t('panel.jumpLatest')}
          <span aria-hidden className="tabular text-xs text-muted-foreground">· {t('panel.newMessages', { count: unseen })}</span>
        </Button>
      )}
      </div>
      {/* Al terminar ya no hace falta: debajo queda cómo seguir. */}
      {live && !target.asks_permissions && (
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t('panel.noPermissions')}</p>
      )}
      {events.data && <Compose runId={runId} reply={events.data.reply} />}
    </aside>,
    document.body,
  )
}
