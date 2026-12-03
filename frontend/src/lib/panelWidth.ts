/**
 * La anchura del panel de la conversación del agente, que se cambia arrastrando su borde izquierdo
 * y se recuerda en este navegador. Nunca más estrecho que `PANEL_MIN` ni tan ancho que tape la
 * página: deja al menos `PAGE_MIN` a la izquierda.
 */
export const PANEL_DEFAULT = 440 // 27.5rem, la de siempre
export const PANEL_MIN = 360
export const PANEL_STEP = 32 // con las flechas del teclado
const PANEL_MAX = 1100
const PAGE_MIN = 480
const STORAGE_KEY = 'cai-agent-panel-width'

/** La más ancha que cabe en una ventana de `viewport` px. */
export function panelMax(viewport: number): number {
  return Math.max(PANEL_MIN, Math.min(PANEL_MAX, viewport - PAGE_MIN))
}

export function clampPanel(width: number, viewport: number): number {
  return Math.round(Math.min(Math.max(width, PANEL_MIN), panelMax(viewport)))
}

export function loadPanelWidth(): number {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    return PANEL_DEFAULT
  }
  const value = Number(raw)
  return raw !== null && Number.isFinite(value) && value > 0 ? value : PANEL_DEFAULT
}

export function savePanelWidth(width: number): void {
  try {
    if (width === PANEL_DEFAULT) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, String(width))
  } catch {
    // Sin almacenamiento (modo privado estricto): vale para esta vez.
  }
}
