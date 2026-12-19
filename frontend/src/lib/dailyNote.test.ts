import { describe, expect, it } from 'vitest'
import { anotherNote, MAX_ANOTHER, parseState, rollState, shuffle, type NoteState } from '@/lib/dailyNote'

const N = 5

/** Recorre `days` días seguidos y devuelve la frase de cada uno. */
function walk(days: number, start: NoteState | null = null): { seen: number[]; state: NoteState } {
  let state = start
  const seen: number[] = []
  for (let d = 1; d <= days; d++) {
    state = rollState(state, `2026-01-${String(d).padStart(2, '0')}`, N)
    seen.push(state.order[state.pos]!)
  }
  return { seen, state: state! }
}

describe('nota del día', () => {
  it('baraja todas las frases una vez y no empieza por la que se pide evitar', () => {
    for (let i = 0; i < 20; i++) {
      const order = shuffle(N, 2)
      expect([...order].sort()).toEqual([0, 1, 2, 3, 4])
      expect(order[0]).not.toBe(2)
    }
  })

  it('una frase por día, sin repetir hasta agotar la lista', () => {
    const { seen } = walk(N)
    expect(new Set(seen).size).toBe(N)
  })

  it('al agotarla, baraja de nuevo sin repetir la última el día siguiente', () => {
    for (let i = 0; i < 20; i++) {
      const { seen } = walk(N + 1)
      expect(seen[N]).not.toBe(seen[N - 1])
    }
  })

  it('el mismo día devuelve la misma frase (y el mismo objeto)', () => {
    const state = rollState(null, '2026-01-01', N)
    expect(rollState(state, '2026-01-01', N)).toBe(state)
  })

  it('«Otra» pasa a la siguiente hasta el tope del día, y al día siguiente vuelve a poder', () => {
    let state = rollState(null, '2026-01-01', N)
    const seen = [state.order[state.pos]]
    for (let i = 0; i < MAX_ANOTHER + 2; i++) {
      state = anotherNote(state, N)
      seen.push(state.order[state.pos])
    }
    expect(state.another).toBe(MAX_ANOTHER)
    expect(new Set(seen).size).toBe(MAX_ANOTHER + 1)
    state = rollState(state, '2026-01-02', N)
    expect(state.another).toBe(0)
  })

  it('si la lista cambia de tamaño, empieza de nuevo pero sigue apagada si lo estaba', () => {
    const state = { ...rollState(null, '2026-01-01', N), off: true }
    const next = rollState(state, '2026-01-01', N + 2)
    expect(next.order).toHaveLength(N + 2)
    expect(next.off).toBe(true)
  })

  it('un estado con frases repetidas o fuera de rango empieza de nuevo', () => {
    const base = rollState(null, '2026-01-01', N)
    for (const broken of [
      { ...base, order: [0, 0, 1, 2, 3] },
      { ...base, order: [0, 1, 2, 3, 9] },
      { ...base, pos: N },
    ]) {
      const next = rollState(broken, '2026-01-01', N)
      expect(new Set(next.order).size).toBe(N)
      expect(next.pos).toBe(0)
    }
    expect(parseState(JSON.stringify({ ...base, another: -5 }))).toBeNull()
  })

  it('un estado guardado roto no se usa', () => {
    expect(parseState('no es json')).toBeNull()
    expect(parseState('{"order":"x"}')).toBeNull()
    const state = rollState(null, '2026-01-01', N)
    expect(parseState(JSON.stringify(state))).toEqual(state)
  })
})
