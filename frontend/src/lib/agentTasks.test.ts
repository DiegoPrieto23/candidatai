import { describe, expect, it } from 'vitest'
import type { AgentRunEvent } from '@/api/queries'
import { groupTools, mergeByTime, pairTools, parseTodos, simplify, terminalLines, toolCall, type TasksT } from '@/lib/agentTasks'

let seq = 0
function event(kind: AgentRunEvent['kind'], tool: string | null, more: Partial<AgentRunEvent> = {}): AgentRunEvent {
  return { seq: ++seq, at: '2026-11-03T10:00:00Z', kind, tool, text: null, ok: null, sub: false, ...more }
}

describe('pairTools: cada herramienta con su resultado', () => {
  it('empareja en orden dos llamadas iguales', () => {
    const items = pairTools([
      event('tool_start', 'get_profile'),
      event('tool_start', 'get_profile'),
      event('tool_result', 'get_profile', { ok: true }),
      event('tool_result', 'get_profile', { ok: false }),
    ])
    expect(items.map((i) => (i.kind === 'tool' ? i.result?.ok : null))).toEqual([true, false])
  })

  it('no mezcla lo del subagente con lo del agente principal', () => {
    const items = pairTools([
      event('tool_start', 'get_profile', { sub: true }),
      event('tool_start', 'get_profile'),
      event('tool_result', 'get_profile', { ok: true }),
    ])
    expect(items.map((i) => (i.kind === 'tool' ? [i.start.sub, i.result?.ok ?? null] : null))).toEqual([
      [true, null],
      [false, true],
    ])
  })

  it('un resultado sin inicio se ve igual (p. ej. una denegación)', () => {
    const items = pairTools([event('text', null, { text: 'hola' }), event('tool_result', 'file_change', { ok: false, text: 'denied' })])
    expect(items).toHaveLength(2)
    const tool = items[1]
    expect(tool.kind === 'tool' && tool.start.tool === 'file_change' && tool.result?.text === 'denied').toBe(true)
  })
})

describe('fase 51.1: como la terminal', () => {
  const t = ((key: string) => key) as unknown as TasksT

  it('la herramienta con su detalle', () => {
    expect(toolCall('Read', 'docs/POLICIES.md')).toBe('Read(docs/POLICIES.md)')
    expect(toolCall('get_profile', null)).toBe('get_profile')
  })

  it('la lista de tareas: lo que no se entiende, fuera', () => {
    expect(parseTodos('[{"text":"Leer","status":"completed"},{"text":"Preguntar","status":"raro"},{"text":""},7]')).toEqual([
      { text: 'Leer', status: 'completed' },
      { text: 'Preguntar', status: 'pending' },
    ])
    expect(parseTodos('no es JSON')).toEqual([])
    expect(parseTodos(null)).toEqual([])
  })

  it('en la pestaña «Terminal», cada tarea con su casilla', () => {
    const lines = terminalLines(t, [
      event('todo', null, { text: '[{"text":"Leer","status":"completed"},{"text":"Preguntar","status":"in_progress"},{"text":"Guardar","status":"pending"}]' }),
    ])
    expect(lines.map((line) => line.text)).toEqual(['  ☒ Leer', '  ◼ Preguntar', '  ☐ Guardar'])
  })

  it('pliega cuatro herramientas seguidas ya terminadas, no las que siguen en marcha', () => {
    const done = (tool: string) => [event('tool_start', tool), event('tool_result', tool, { ok: true })]
    const finished = mergeByTime(pairTools([...done('a'), ...done('b'), ...done('c'), ...done('d'), event('text', null, { text: 'Hola' })]), [])
    const grouped = groupTools(finished)
    expect(grouped.map((entry) => entry.kind)).toEqual(['tools', 'item'])
    expect(grouped[0].kind === 'tools' && grouped[0].tools).toHaveLength(4)

    const running = mergeByTime(pairTools([...done('a'), ...done('b'), ...done('c'), event('tool_start', 'd')]), [])
    expect(groupTools(running).map((entry) => entry.kind)).toEqual(['item', 'item', 'item', 'item'])
    const few = mergeByTime(pairTools([...done('a'), ...done('b'), ...done('c')]), [])
    expect(groupTools(few)).toHaveLength(3)
  })
})

describe('fase 54.6: simplify, lo que se lee sin detalles', () => {
  it('un fallo con reintento correcto no sale; uno sin reintento, sí', () => {
    seq = 0
    const items = pairTools([
      event('tool_start', 'check_cv_fit'),
      event('tool_result', 'check_cv_fit', { ok: false }),
      event('tool_start', 'check_cv_fit'),
      event('tool_result', 'check_cv_fit', { ok: true }),
      event('tool_start', 'render_cv'),
      event('tool_result', 'render_cv', { ok: false }),
    ])
    const out = simplify(items)
    expect(out.map((item) => (item.kind === 'other' ? 'x' : `${item.start.tool}:${item.result?.ok}`))).toEqual([
      'check_cv_fit:true',
      'render_cv:false',
    ])
  })

  it('lo del subagente va dentro de su línea', () => {
    seq = 0
    const items = pairTools([
      event('tool_start', 'Agent', { text: 'writer' }),
      event('tool_start', 'get_profile', { sub: true }),
      event('tool_result', 'get_profile', { ok: true, sub: true }),
      event('tool_result', 'Agent', { ok: true }),
      event('tool_start', 'save_cv_verification'),
    ])
    const out = simplify(items)
    expect(out).toHaveLength(2)
    expect(out[0].kind).toBe('subagent')
    if (out[0].kind === 'subagent') expect(out[0].children).toHaveLength(1)
  })
})

describe('fase 54.6: la conversación de un CV, en pocas líneas', () => {
  it('lectura, redacción con reintentos y verificación caben en seis líneas', () => {
    seq = 0
    const ok = (tool: string, sub = false) => [event('tool_start', tool, { sub }), event('tool_result', tool, { ok: true, sub })]
    const failed = (tool: string) => [event('tool_start', tool, { sub: true }), event('tool_result', tool, { ok: false, sub: true })]
    const events = [
      event('system', null, { text: 'started' }),
      ...ok('Skill'),
      ...ok('get_cv_brief'),
      ...ok('get_policies'),
      ...ok('get_profile'),
      ...ok('get_extraction'),
      event('tool_start', 'Agent', { text: 'writer' }),
      ...ok('get_profile', true),
      ...failed('check_cv_fit'),
      ...failed('check_cv_fit'),
      ...ok('check_cv_fit', true),
      ...ok('save_cv_content', true),
      event('tool_result', 'Agent', { ok: true }),
      event('tool_start', 'Agent', { text: 'verifier' }),
      ...ok('get_cv_content', true),
      ...ok('save_cv_verification', true),
      event('tool_result', 'Agent', { ok: true }),
      event('result', null, { ok: true, text: 'CV listo.' }),
    ]
    const lines = groupTools(mergeByTime(simplify(pairTools(events)), []))
    expect(lines.map((line) => (line.kind === 'tools' ? 'group' : line.kind === 'item' ? line.item.kind : line.kind))).toEqual([
      'other',
      'group',
      'subagent',
      'subagent',
      'other',
    ])
    // Ningún fallo a la vista: los dos de la medida se reintentaron bien.
    const shown = lines.flatMap((line) => (line.kind === 'tools' ? line.tools.map((entry) => entry.item) : line.kind === 'item' ? [line.item] : []))
    expect(shown.some((item) => item.kind === 'tool' && item.result?.ok === false)).toBe(false)
  })
})

describe('fase 54.6: lo que no se oculta', () => {
  it('una denegación sale aunque luego la herramienta vaya bien', () => {
    seq = 0
    const items = pairTools([
      event('tool_start', 'Read', { text: 'a.md' }),
      event('tool_result', 'Read', { ok: false, text: 'denied' }),
      event('tool_start', 'Read', { text: 'a.md' }),
      event('tool_result', 'Read', { ok: true }),
    ])
    expect(simplify(items)).toHaveLength(2)
  })

  it('un fallo seguido de otra llamada distinta que sale bien no es un reintento', () => {
    seq = 0
    const items = pairTools([
      event('tool_start', 'Read', { text: 'a.md' }),
      event('tool_result', 'Read', { ok: false }),
      event('tool_start', 'Read', { text: 'b.md' }),
      event('tool_result', 'Read', { ok: true }),
    ])
    expect(simplify(items)).toHaveLength(2)
  })
})
