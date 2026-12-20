import type { TFunction } from 'i18next'
import type { AgentTaskView, PromptView } from '@/api/client'
import type { AgentAction, AgentRunEvent } from '@/api/queries'

/** Los textos del aviso (`nav`, `tasks`). */
export type TasksT = TFunction<'nav', 'tasks'>

/** Las acciones que cambian el perfil (fase 51.2): su resultado está en «Mi perfil». */
const PROFILE_ACTIONS = new Set<string>([
  'create-profile',
  'import-profile-from-cv',
  'improve-profile-item',
  'propose-stories',
  'add-skills',
  'add-projects',
  'translate-summary',
  'expand',
])

/** Dónde se ve el resultado. Lo que es de una oferta va a su ficha, en la pestaña que toca. */
export function resultLink(task: Pick<AgentTaskView, 'action' | 'job_id'>): string | null {
  const action = task.action as AgentAction
  if (action === 'process-jobs') return '/bandeja'
  if (action === 'assess-fit') return '/bandeja/revision'
  if (action === 'review-replies') return '/respuestas'
  if (action === 'configure-platforms') return '/fuentes/plataformas'
  if (PROFILE_ACTIONS.has(action)) return '/perfil'
  // Fase 51.3: sin oferta, lo que hacen se ve en su página.
  if (action === 'training-plan' || action === 'project-ideas') return '/perfil/skills'
  if (action === 'review-search') return '/resultados'
  if (action === 'broaden-search') return '/buscar'
  if (action === 'draft-follow-ups') return '/procesos'
  if (task.job_id === null) return null
  if (action === 'research-company') return `/jobs/${task.job_id}?tab=company`
  if (action === 'draft-message' || action === 'draft-follow-up') return `/jobs/${task.job_id}?tab=process`
  return `/jobs/${task.job_id}`
}

/** Las herramientas con nombre propio en el aviso; las demás, una frase general por su tipo. */
const NAMED_TOOLS = new Set([
  'get_policies',
  'get_requirements_coverage',
  'get_skill_questions',
  'get_skill_gaps',
  'propose_profile_change',
  'propose_source',
  'render_cv',
  'get_profile',
  'get_context',
  'get_extraction',
  'get_match',
  'get_cv_brief',
  'check_job_open',
  'list_cv_templates',
  'check_cv_fit',
  'save_cv_content',
  'get_cv_content',
  'save_cv_verification',
  'get_cv_correction',
  'get_cover_letter',
  'save_cover_letter',
  'save_cover_letter_verification',
  'save_fit_assessment',
  'save_extraction',
  'list_jobs',
  'get_job',
  'get_status',
  'list_source_documents',
  'read_source_document',
  'get_market_data',
  'get_training_plan',
  'save_training_plan',
  'get_project_ideas',
  'save_project_ideas',
  'mark_project_idea_in_profile',
  'save_interview_notes',
  'save_message_draft',
  'get_interviews',
  'Skill',
  'Read',
  'WebSearch',
  'WebFetch',
  'skill',
  'command_execution',
  'web_search',
  'file_change',
])

/** Los subagentes de los skills, con lo que hacen (fase 54.6). */
const SUBAGENTS = new Set(['writer', 'verifier', 'extractor', 'classifier'])

function isSubagentTool(tool: string | null | undefined): boolean {
  return tool === 'Agent' || tool === 'Task' || tool === 'task' || tool === 'collab_tool_call'
}

/**
 * Lo que hace una herramienta, en palabras: «Leyendo el perfil», «Redactando el CV». Nunca el
 * nombre técnico (fase 54.6): lo que no tiene frase propia dice si consulta o guarda en la app.
 */
export function toolLabel(t: TasksT, tool: string | null | undefined, detail?: string | null): string {
  if (!tool) return t('tools.unknown' as never)
  if (isSubagentTool(tool)) {
    return detail && SUBAGENTS.has(detail) ? t(`subagents.${detail}` as never) : t('subagents.other' as never)
  }
  const name = tool.replace(/^mcp__.+?__/, '')
  if (!NAMED_TOOLS.has(name)) {
    if (/^(get|list|read|check|search)_/.test(name)) return t('tools.consulting' as never)
    if (/^(save|propose|mark|record|add|render|complete|finish|decline)_/.test(name)) return t('tools.saving' as never)
    return t('tools.unknown' as never)
  }
  const key = name.toLowerCase()
  return t(`tools.${key}` as never, { detail: detail ?? '?' })
}

/** El paso en curso («3/6 · Redactar») o, si no hay pasos, nada. */
export function stepText(t: TasksT, steps: AgentTaskView['steps']): string | null {
  const index = steps.findIndex((step) => step.state === 'current')
  if (index < 0) return null
  return t('stepOf' as never, { n: index + 1, total: steps.length, step: t(`steps.${steps[index].id}` as never) })
}

/** Una herramienta con su resultado (si ya llegó), o un evento suelto de la conversación. */
export type RunItem =
  | { kind: 'tool'; start: AgentRunEvent; result: AgentRunEvent | null }
  | { kind: 'other'; event: AgentRunEvent }

/** Junta cada `tool_start` con el primer `tool_result` de la misma herramienta que venga detrás. */
export function pairTools(events: AgentRunEvent[]): RunItem[] {
  const items: RunItem[] = []
  const open: Extract<RunItem, { kind: 'tool' }>[] = []
  for (const event of events) {
    if (event.kind === 'tool_start') {
      const item = { kind: 'tool' as const, start: event, result: null }
      items.push(item)
      open.push(item)
    } else if (event.kind === 'tool_result') {
      const index = open.findIndex((item) => item.start.tool === event.tool && item.start.sub === event.sub)
      if (index >= 0) {
        open[index].result = event
        open.splice(index, 1)
      } else {
        // Sin su inicio (algún agente solo avisa al acabar): se ve igual, sobre todo si se denegó.
        items.push({ kind: 'tool', start: { ...event, kind: 'tool_start', text: null }, result: event })
      }
    } else {
      items.push({ kind: 'other', event })
    }
  }
  return items
}


/**
 * Los fallos que el agente corrigió (el `seq` de su resultado): después, la misma herramienta con lo
 * mismo salió bien, aunque fuera al tercer intento. Una denegación no cuenta nunca: es una decisión
 * de quien usa la app.
 */
export function retriedTools(items: RunItem[]): Set<number> {
  const retried = new Set<number>()
  items.forEach((item, index) => {
    if (item.kind !== 'tool' || item.result?.ok !== false || item.result.text === 'denied') return
    const fixed = items
      .slice(index + 1)
      .some((later) => later.kind === 'tool' && later.start.tool === item.start.tool && later.start.sub === item.start.sub && later.start.text === item.start.text && later.result?.ok === true)
    if (fixed) retried.add(item.result.seq)
  })
  return retried
}

/** Un subagente con lo que hizo dentro: una sola línea en la conversación (fase 54.6). */
export type SubagentItem = { kind: 'subagent'; start: AgentRunEvent; result: AgentRunEvent | null; children: RunItem[] }

/**
 * Lo que lee quien no quiere detalles (fase 54.6): un fallo seguido de un reintento correcto de la
 * misma herramienta no sale, y lo que hace un subagente va dentro de su línea. Con «Ver detalles»,
 * todo tal cual.
 */
export function simplify(items: RunItem[]): (RunItem | SubagentItem)[] {
  const retried = retriedTools(items)
  const kept = items.filter((item) => !(item.kind === 'tool' && item.result && retried.has(item.result.seq)))
  // Los eventos no dicen de qué subagente son: lo de un subagente va con el último abierto. Con
  // varios a la vez, alguno puede ir en la línea de otro; «Ver detalles» lo enseña tal cual.
  const out: (RunItem | SubagentItem)[] = []
  let open: SubagentItem | null = null
  for (const item of kept) {
    const sub = item.kind === 'tool' ? item.start.sub : item.event.sub
    if (sub && open) {
      open.children.push(item)
      continue
    }
    if (item.kind === 'tool' && !item.start.sub && isSubagentTool(item.start.tool)) {
      open = { kind: 'subagent', start: item.start, result: item.result, children: [] }
      out.push(open)
      continue
    }
    if (!sub) open = null
    out.push(item)
  }
  return out
}

/** Las herramientas con que el agente pregunta o pide permiso: en el panel las sustituye su tarjeta. */
export const PROMPT_TOOLS = new Set(['ask_user', 'ask_skills', 'wait_user_action', 'request_permission'])

/** Un paso de la conversación o una pregunta/permiso, para pintarlos juntos en orden. */
export type PanelEntry = { kind: 'item'; item: RunItem | SubagentItem } | { kind: 'prompt'; prompt: PromptView }

function itemTime(item: RunItem | SubagentItem): number {
  return Date.parse(item.kind === 'other' ? item.event.at : item.start.at)
}

/**
 * Junta la conversación y las preguntas por la hora. Una pregunta va antes que el primer paso
 * guardado después de ella (los pasos se guardan por tandas, unos segundos tarde); con la misma
 * hora, primero el paso.
 */
export function mergeByTime(items: (RunItem | SubagentItem)[], prompts: PromptView[]): PanelEntry[] {
  const merged: PanelEntry[] = []
  const queue = [...prompts].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  for (const item of items) {
    while (queue.length > 0 && Date.parse(queue[0].created_at) < itemTime(item)) {
      merged.push({ kind: 'prompt', prompt: queue.shift() as PromptView })
    }
    merged.push({ kind: 'item', item })
  }
  for (const prompt of queue) merged.push({ kind: 'prompt', prompt })
  return merged
}

/** La herramienta como la escribe la terminal: `Read(docs/POLICIES.md)`, `get_profile`. */
export function toolCall(tool: string | null | undefined, detail?: string | null): string {
  return `${tool ?? '?'}${detail ? `(${detail})` : ''}`
}

/** Una tarea de la lista del agente (evento `todo`, fase 51.1). */
export type Todo = { text: string; status: 'pending' | 'in_progress' | 'completed' }

/** La lista de un evento `todo` (JSON en `text`). Lo que no se entiende, fuera. */
export function parseTodos(text: string | null | undefined): Todo[] {
  if (!text) return []
  try {
    const data: unknown = JSON.parse(text)
    if (!Array.isArray(data)) return []
    return data.flatMap((item): Todo[] => {
      if (typeof item !== 'object' || item === null) return []
      const { text: label, status } = item as { text?: unknown; status?: unknown }
      if (typeof label !== 'string' || !label.trim()) return []
      const known = status === 'in_progress' || status === 'completed' ? status : 'pending'
      return [{ text: label, status: known }]
    })
  } catch {
    return []
  }
}

/** Desde cuántas herramientas seguidas y terminadas se pliegan en una línea. */
export const TOOL_GROUP_MIN = 4

/** Lo que pinta la conversación: una entrada o varias herramientas plegadas. */
export type GroupedEntry =
  | PanelEntry
  | { kind: 'tools'; first: number; tools: Extract<PanelEntry, { kind: 'item' }>[] }

/**
 * Como la terminal, que pliega las herramientas: las seguidas y ya terminadas (al menos
 * `TOOL_GROUP_MIN`) van juntas en una línea que se despliega. Las de un subagente cuentan igual.
 * La última tanda, si alguna sigue en marcha, se queda a la vista.
 */
export function groupTools(entries: PanelEntry[]): GroupedEntry[] {
  const out: GroupedEntry[] = []
  let run: Extract<PanelEntry, { kind: 'item' }>[] = []
  const flush = () => {
    const finished = run.every((entry) => entry.item.kind === 'tool' && entry.item.result !== null)
    if (run.length >= TOOL_GROUP_MIN && finished) {
      const first = run[0].item
      out.push({ kind: 'tools', first: first.kind === 'tool' ? first.start.seq : 0, tools: run })
    } else out.push(...run)
    run = []
  }
  for (const entry of entries) {
    if (entry.kind === 'item' && entry.item.kind === 'tool') run.push(entry)
    else {
      flush()
      out.push(entry)
    }
  }
  flush()
  return out
}

/** Una línea de la pestaña «Terminal», con su tono. */
export type TerminalLine = { text: string; tone: 'normal' | 'dim' | 'accent' | 'warn' | 'error' }

/**
 * La conversación como en una consola (fase 48.1c): cada paso en una línea, en orden y tal cual,
 * solo lectura. Lo que escribe el agente es texto plano.
 */
export function terminalLines(t: TasksT, events: AgentRunEvent[]): TerminalLine[] {
  const retried = retriedTools(pairTools(events))
  const lines: TerminalLine[] = []
  let started = false
  for (const event of events) {
    const indent = event.sub ? '  ↳ ' : ''
    switch (event.kind) {
      case 'system':
        lines.push({ text: `· ${started ? t('panel.resumed') : t('panel.started')}`, tone: 'dim' })
        started = true
        break
      case 'tool_start':
        lines.push({ text: `${indent}● ${toolCall(event.tool, event.text)}`, tone: 'accent' })
        break
      case 'todo':
        // Como la terminal: la lista entera cada vez que cambia.
        for (const todo of parseTodos(event.text)) {
          const mark = todo.status === 'completed' ? '☒' : todo.status === 'in_progress' ? '◼' : '☐'
          lines.push({ text: `  ${mark} ${todo.text}`, tone: todo.status === 'completed' ? 'dim' : 'normal' })
        }
        break
      case 'tool_result':
        lines.push({
          text: `${indent}  ⎿ ${event.ok ? t('panel.terminalOk') : event.text === 'denied' ? t('panel.denied') : t(retried.has(event.seq) ? 'panel.toolRetried' : 'panel.toolFailed')}`,
          tone: event.ok ? 'dim' : 'warn',
        })
        break
      case 'text':
        lines.push({ text: `● ${event.text ?? ''}`, tone: 'normal' })
        break
      case 'user':
        lines.push({ text: `> ${event.text ?? ''}`, tone: 'normal' })
        break
      case 'result':
        lines.push({ text: `${event.ok ? '✓' : '✗'} ${event.ok ? t('panel.finished') : t('panel.finishedWithError')}`, tone: event.ok ? 'accent' : 'error' })
        if (event.text) lines.push({ text: event.text, tone: 'normal' })
        break
      case 'error':
        lines.push({ text: `✗ ${event.text ?? t('panel.error')}`, tone: 'error' })
        break
      default:
        break
    }
  }
  return lines
}