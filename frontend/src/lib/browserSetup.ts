import { useSyncExternalStore } from 'react'
import { useAgentLauncher } from '@/api/queries'
import type { Schemas } from '@/api/client'

const STORAGE_KEY = 'candidatai.browserSetup.done'
const listeners = new Set<() => void>()
// Sin almacenamiento, vale hasta recargar.
let memory = ''

function read(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? memory
  } catch {
    return memory
  }
}

/** Da por hecho el paso con este agente: con otro, vuelve a salir. */
function confirm(agent: string) {
  memory = agent
  try {
    localStorage.setItem(STORAGE_KEY, agent)
  } catch {
    // Se queda en memoria.
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export interface BrowserSetup {
  browser: Schemas['AgentBrowser']
  /** Ya funcionó en una búsqueda, quien usa la app dice que está hecho, o no hay nada que conectar: sin
   * navegador propio, el agente lee los portales en una ventana de la app. */
  done: boolean
  confirm: () => void
}

/**
 * Conectar el agente de «Buscar ofertas» con el navegador: hace falta para buscar en los portales, no
 * para elegirlos. La app no puede ver si la extensión está puesta: se da por hecho cuando una búsqueda
 * ha traído ofertas o cuando se confirma. `null`: no se sabe aún, o no hay agente que buscar.
 */
export function useBrowserSetup(): BrowserSetup | null {
  const browser = useAgentLauncher().data?.browser
  const confirmed = useSyncExternalStore(subscribe, read)
  if (!browser) return null
  return { browser, done: browser.worked || !browser.supported || confirmed === browser.agent, confirm: () => confirm(browser.agent) }
}
