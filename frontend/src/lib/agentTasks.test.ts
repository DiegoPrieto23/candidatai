import { describe, expect, it } from 'vitest'
import type { AgentRunEvent } from '@/api/queries'
import { groupTools, mergeByTime, pairTools, parseTodos, terminalLines, toolCall, type TasksT } from '@/lib/agentTasks'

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
