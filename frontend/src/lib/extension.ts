/**
 * Hablar con la extensión «Enviar a CandidatAI» desde la UI. Su manifiesto deja que las páginas de
 * `127.0.0.1` y `localhost` le escriban (`externally_connectable`): así la UI sabe si está
 * instalada y conectada, y le pasa el token al pulsar «Conectar» sin que nadie lo copie.
 */

import { useQuery } from '@tanstack/react-query'
import { API_URL } from '@/api/client'

/** Lo que responde la extensión (`service_worker.js`, `answerApp`). */
export interface ExtensionReply {
  version: string
  connected: boolean
  kind: string // `connected`, `no_token`, `unauthorized`, `offline`…
  message: string
}

interface ChromeRuntime {
  sendMessage: (extensionId: string, message: unknown, callback: (reply: unknown) => void) => void
  lastError?: { message?: string }
}

function runtime(): ChromeRuntime | null {
  const chrome = (globalThis as { chrome?: { runtime?: Partial<ChromeRuntime> } }).chrome
  return typeof chrome?.runtime?.sendMessage === 'function' ? (chrome.runtime as ChromeRuntime) : null
}

/** El sistema del equipo: cambia cómo se escribe una ruta en la ventana de elegir carpeta. */
export function desktopOs(): 'windows' | 'mac' | 'linux' {
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (/Mac OS X|Macintosh/.test(agent)) return 'mac'
  if (/Linux|X11|CrOS/.test(agent) && !/Windows/.test(agent)) return 'linux'
  return 'windows'
}

function isReply(value: unknown): value is ExtensionReply {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ExtensionReply).version === 'string' &&
    typeof (value as ExtensionReply).connected === 'boolean'
  )
}

/**
 * Un mensaje a la extensión. `null` si no responde: no está instalada, es de antes de que supiera
 * hablar con la app o el navegador no es Chromium. Va con la dirección de la API (`apiUrl`): si
 * `cai start` arrancó en otro puerto porque el 8000 estaba ocupado, la extensión pasa a usarla.
 */
export function askExtension(
  extensionId: string,
  message: { type: 'ping' } | { type: 'pair'; token: string },
  timeoutMs = 8000,
): Promise<ExtensionReply | null> {
  const chrome = runtime()
  if (!chrome) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs)
    try {
      chrome.sendMessage(extensionId, { ...message, apiUrl: API_URL }, (reply) => {
        clearTimeout(timer)
        // Leer `lastError` evita que Chrome lo dé por no atendido (y lo saque en la consola).
        resolve(chrome.lastError || !isReply(reply) ? null : reply)
      })
    } catch {
      clearTimeout(timer)
      resolve(null)
    }
  })
}

/**
 * Lo que dice la extensión, preguntado cada 2 s hasta que está conectada: así una página avanza sola
 * mientras la cargas en el navegador (`poll: false`, solo al montar y al volver a la ventana).
 * `null`: no responde (sin instalar o de una versión antigua).
 */
export function useExtensionReply(extensionId: string | undefined, { poll = true }: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: ['extension', 'reply', extensionId],
    queryFn: () => askExtension(extensionId ?? '', { type: 'ping' }),
    enabled: Boolean(extensionId),
    refetchInterval: (query) => (poll && !query.state.data?.connected ? 2000 : false),
    refetchOnWindowFocus: true,
  })
}

/** `-1`, `0` o `1`, como `a` sea anterior, igual o posterior a `b` («0.10.0» > «0.9.1»). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return Math.sign(d)
  }
  return 0
}
