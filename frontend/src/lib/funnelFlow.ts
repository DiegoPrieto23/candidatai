/**
 * El dibujo del embudo, centrado: las fases en fila sobre una línea media, cada una tan alta como
 * las candidaturas que llegaron a ella. La franja que sigue adelante va por arriba de cada fase y
 * se estrecha hacia la siguiente; lo que se quedó sale por abajo, una franja por grupo, hasta una
 * marca con su texto antes de la fase siguiente. Debajo de todo, el eje con el nombre y la cifra
 * de cada fase. Solo geometría, sin React, para poder probarla.
 *
 * El alto de cada franja es proporcional a las candidaturas que lleva. Lo muy pequeño conserva un
 * mínimo para que se vea: solo afecta al dibujo, las cifras que se leen son las reales.
 */

export const FLOW_STEPS = ['applied', 'replied', 'interview', 'offer', 'accepted'] as const
export type FlowStep = (typeof FLOW_STEPS)[number]
export type StopOutcome = 'open' | 'rejected' | 'withdrawn' | 'expired'

export interface FlowStop {
  step: string
  outcome: StopOutcome
  count: number
}

export interface FlowNode {
  step: FlowStep
  count: number
  x: number
  y: number
  height: number
}

export interface FlowRibbon {
  key: string
  step: FlowStep
  /** La franja de un grupo que se quedó en este paso; `null`: los que pasaron al siguiente. */
  outcome: StopOutcome | null
  count: number
  path: string
}

/** La conversión de un paso al siguiente, escrita encima de su franja. */
export interface FlowRate {
  step: FlowStep
  x: number
  y: number
}

export interface FlowEnd {
  key: string
  step: FlowStep
  outcome: StopOutcome
  count: number
  x: number
  y: number
  height: number
}

export interface FlowLayout {
  nodes: FlowNode[]
  ribbons: FlowRibbon[]
  rates: FlowRate[]
  ends: FlowEnd[]
  /** Dónde va el eje con los nombres de las fases. */
  axis: number
  height: number
}

export const NODE_WIDTH = 12
export const END_WIDTH = 4
/** El alto de la fase de todas las enviadas. */
const FULL_HEIGHT = 140
const MIN_HEIGHT = 3
/** Lo que queda arriba para la conversión de la primera franja. */
const TOP = 26
/** Lo que baja el primer grupo por debajo de su fase. */
const DROP = 18
/** Lo que ocupa una línea de texto junto a una marca: dos seguidas no se pisan. */
const END_MIN_ROW = 16
const END_GAP = 6
/** Dónde acaba una franja de las que se quedaron, entre dos fases: a su derecha va su texto. */
const END_AT = 0.5
/** Lo que separa el eje de lo más bajo del dibujo, y lo que ocupan su nombre y su cifra. */
const AXIS_GAP = 20
const AXIS_TEXT = 46
/** El margen de cada lado, para que el nombre de la primera y la última fase quepa. */
const SIDE = 40

/** Una franja entre dos tramos verticales, con las curvas en la mitad. */
function ribbon(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): string {
  const middle = (x0 + x1) / 2
  return [
    `M${x0} ${y0}`,
    `C${middle} ${y0} ${middle} ${y1} ${x1} ${y1}`,
    `L${x1} ${y1 + h1}`,
    `C${middle} ${y1 + h1} ${middle} ${y0 + h0} ${x0} ${y0 + h0}`,
    'Z',
  ].join(' ')
}

export function layoutFlow(counts: Record<FlowStep, number>, stops: readonly FlowStop[], width: number): FlowLayout {
  const scale = FULL_HEIGHT / Math.max(1, counts.applied)
  const size = (count: number) => (count > 0 ? Math.max(count * scale, MIN_HEIGHT) : 0)
  // A los lados, el margen para el nombre de la primera y de la última fase, centrados en el eje.
  const gap = (width - NODE_WIDTH - 2 * SIDE) / (FLOW_STEPS.length - 1)
  const middle = TOP + FULL_HEIGHT / 2

  const nodes: FlowNode[] = FLOW_STEPS.map((step, index) => {
    const height = size(counts[step])
    return { step, count: counts[step], x: SIDE + index * gap, y: middle - height / 2, height }
  })
  const ribbons: FlowRibbon[] = []
  const rates: FlowRate[] = []
  const ends: FlowEnd[] = []
  let lowest = middle + FULL_HEIGHT / 2

  nodes.forEach((node, index) => {
    const next = nodes[index + 1]
    if (!next) return
    const from = node.x + NODE_WIDTH
    if (next.count > 0) {
      ribbons.push({
        key: `${node.step}:next`,
        step: node.step,
        outcome: null,
        count: next.count,
        path: ribbon(from, node.y, next.height, next.x, next.y, next.height),
      })
    }
    if (node.count > 0) {
      rates.push({ step: next.step, x: (from + next.x) / 2, y: Math.min(node.y, next.y) - 10 })
    }
    let source = node.y + next.height
    let target = node.y + node.height + DROP
    const endX = from + (next.x - from) * END_AT
    for (const stop of stops) {
      if (stop.step !== node.step || stop.count <= 0) continue
      const height = size(stop.count)
      const key = `${stop.step}:${stop.outcome}`
      ribbons.push({
        key,
        step: node.step,
        outcome: stop.outcome,
        count: stop.count,
        path: ribbon(from, source, height, endX, target, height),
      })
      ends.push({ key, step: node.step, outcome: stop.outcome, count: stop.count, x: endX, y: target, height })
      source += height
      target += Math.max(height, END_MIN_ROW) + END_GAP
      lowest = Math.max(lowest, target)
    }
  })

  const axis = Math.ceil(lowest) + AXIS_GAP
  return { nodes, ribbons, rates, ends, axis, height: axis + AXIS_TEXT }
}

/** A dónde lleva cada franja: a esa etapa en la Bandeja. */
export function stopLink(step: string, outcome: StopOutcome): string {
  if (outcome !== 'open') return '/bandeja?stage=closed'
  return step === 'applied' ? '/bandeja?stage=applied' : '/bandeja?stage=in_process'
}

/** El grupo más grande de los que se quedaron en un paso. */
export function biggestStop(stops: readonly FlowStop[]): FlowStop | null {
  return stops.reduce<FlowStop | null>((best, stop) => (stop.count > (best?.count ?? 0) ? stop : best), null)
}
