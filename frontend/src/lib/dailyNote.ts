import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { toLocalDateInput } from '@/lib/time'

/**
 * La nota de ánimo de Inicio: una frase al día de una lista fija (en `locales/<idioma>/encouragement.json`).
 * Se recorre en un orden barajado, una por día, sin repetir hasta agotar la lista; entonces se baraja
 * otra vez. «Otra» pasa a la siguiente hasta `MAX_ANOTHER` veces al día. Todo se guarda en este
 * navegador, como el tema: no es un dato de la búsqueda.
 */
export const MAX_ANOTHER = 3

const STORAGE_KEY = 'cai-daily-note'

export type NoteState = {
  /** Orden barajado de las frases (sus posiciones en la lista). */
  order: number[]
  /** Por dónde va en `order`. */
  pos: number
  /** El día (`YYYY-MM-DD`) de la frase actual. */
  day: string
  /** Cuántas veces se ha pulsado «Otra» ese día. */
  another: number
  /** El día en que se ocultó, si se ocultó. */
  hidden: string | null
  /** Apagada del todo. */
  off: boolean
}

/** Un orden al azar de `0…n-1`; si se da `avoidFirst`, no empieza por ella (para no repetir al rebarajar). */
export function shuffle(n: number, avoidFirst?: number, random: () => number = Math.random): number[] {
  const order = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[order[i], order[j]] = [order[j]!, order[i]!]
  }
  if (n > 1 && order[0] === avoidFirst) [order[0], order[1]] = [order[1]!, order[0]!]
  return order
}

function isState(value: unknown): value is NoteState {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    Array.isArray(v.order) &&
    v.order.every((i) => Number.isInteger(i)) &&
    Number.isInteger(v.pos) &&
    typeof v.day === 'string' &&
    Number.isInteger(v.another) &&
    (v.another as number) >= 0 &&
    (v.hidden === null || typeof v.hidden === 'string') &&
    typeof v.off === 'boolean'
  )
}

export function parseState(raw: string | null): NoteState | null {
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(raw)
    return isState(value) ? value : null
  } catch {
    return null
  }
}

/** Avanza una posición; al acabar la lista, la baraja de nuevo sin empezar por la última que salió. */
function step(state: NoteState, n: number, random?: () => number): Pick<NoteState, 'order' | 'pos'> {
  if (state.pos + 1 < state.order.length) return { order: state.order, pos: state.pos + 1 }
  return { order: shuffle(n, state.order[state.pos], random), pos: 0 }
}

/**
 * El estado para el día `day` con una lista de `n` frases: si cambia el día, la siguiente frase y
 * «Otra» a cero. Si la lista ha cambiado de tamaño (otra versión de la app), empieza de nuevo.
 * Sin cambios devuelve el mismo objeto.
 */
export function rollState(state: NoteState | null, day: string, n: number, random?: () => number): NoteState {
  // Válido si `order` es una permutación de `0…n-1` y `pos` cae dentro.
  const permutation = state !== null && state.order.length === n && new Set(state.order).size === n && state.order.every((i) => i >= 0 && i < n)
  const posOk = state !== null && state.pos >= 0 && state.pos < n
  if (!permutation || !posOk) {
    return { order: shuffle(n, undefined, random), pos: 0, day, another: 0, hidden: null, off: state?.off ?? false }
  }
  if (state.day === day) return state
  return { ...state, ...step(state, n, random), day, another: 0 }
}

/** «Otra»: la siguiente frase, si quedan intentos hoy. */
export function anotherNote(state: NoteState, n: number, random?: () => number): NoteState {
  if (state.another >= MAX_ANOTHER) return state
  return { ...state, ...step(state, n, random), another: state.another + 1 }
}

// --- Almacenamiento ---------------------------------------------------------------------------------

const listeners = new Set<() => void>()
// Sin almacenamiento (ventana privada, sin cuota…) el estado dura lo que la página: tras el primer
// fallo al guardar se lee siempre de `memory`, o «Otra» y «Ocultar hoy» no harían nada.
let memory: string | null = null
let storageBroken = false

function read(): string | null {
  if (storageBroken) return memory
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return memory
  }
}

function write(state: NoteState): void {
  const raw = JSON.stringify(state)
  memory = raw
  try {
    localStorage.setItem(STORAGE_KEY, raw)
  } catch {
    storageBroken = true
  }
  listeners.forEach((notify) => notify())
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify)
  // Otra pestaña la cambia: que esta lo vea.
  const onStorage = (event: StorageEvent) => event.key === STORAGE_KEY && notify()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(notify)
    window.removeEventListener('storage', onStorage)
  }
}

const today = () => toLocalDateInput(new Date())

/** Si la nota está apagada, y cómo encenderla o apagarla (el interruptor de la barra lateral). */
export function useDailyNoteEnabled() {
  const raw = useSyncExternalStore(subscribe, read, () => null)
  const enabled = !(parseState(raw)?.off ?? false)
  const setEnabled = useCallback((on: boolean) => {
    const current = parseState(read())
    const base: NoteState = current ?? { order: [], pos: 0, day: '', another: 0, hidden: null, off: false }
    write({ ...base, off: !on, hidden: on ? null : base.hidden })
  }, [])
  return { enabled, setEnabled }
}

/** La frase de hoy (su posición en una lista de `count`) y las acciones de la nota. */
export function useDailyNote(count: number) {
  const raw = useSyncExternalStore(subscribe, read, () => null)
  // El día se vuelve a mirar al volver a la pestaña: abierta pasada la medianoche, cambia la frase.
  const [day, setDay] = useState(today)
  useEffect(() => {
    const check = () => setDay(today())
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  const stored = useMemo(() => parseState(raw), [raw])
  // Leer no escribe: el estado del día se calcula aquí y se guarda después, en el efecto.
  const state = useMemo(() => (count > 0 ? rollState(stored, day, count) : null), [stored, day, count])

  useEffect(() => {
    if (state && state !== stored) write(state)
  }, [state, stored])

  const another = useCallback(() => {
    if (state) write(anotherNote(state, count))
  }, [state, count])
  const hideToday = useCallback(() => {
    if (state) write({ ...state, hidden: day })
  }, [state, day])
  const turnOff = useCallback(() => {
    if (state) write({ ...state, off: true })
  }, [state])

  const visible = state !== null && !state.off && state.hidden !== day
  return {
    index: state ? state.order[state.pos]! : 0,
    visible,
    canAnother: state !== null && state.another < MAX_ANOTHER,
    another,
    hideToday,
    turnOff,
  }
}
