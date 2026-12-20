import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { i18n, loadLanguage, setSearchRegion } from '@/lib/i18n'
import { forgetInboxView } from '@/lib/inboxReturn'
import { LANGUAGES } from '@/locales'

// Los textos de todos los idiomas, ya cargados: los tests cambian de idioma sin esperar a la red.
await Promise.all(LANGUAGES.map(loadLanguage))

// `findBy…` espera 1 s por defecto: poco con toda la suite en paralelo.
configure({ asyncUtilTimeout: 4000 })

// Los tests arrancan en español (fase 23.6): los que prueban el inglés lo cambian ellos.
beforeEach(async () => {
  if (i18n.language !== 'es') await i18n.changeLanguage('es')
})

// Un texto sin traducción sale con su clave en crudo («tasks.actions.x.running»): que falle la prueba
// que lo enseña. Con `defaultValue` no cuenta: ya dice algo.
const rawTexts = new Set<string>()
i18n.options.parseMissingKeyHandler = (key: string, defaultValue?: string) => {
  // `historyText` pregunta si un campo o un nivel tiene nombre y, si no, usa el valor: la clave no se
  // enseña.
  if (defaultValue === undefined && !/^(history\.fields|levels|seniority|remote)\./.test(key)) rawTexts.add(key)
  return defaultValue ?? key
}
// El país de búsqueda de un test no cambia el formato de fechas del siguiente.
afterEach(() => setSearchRegion(null))

afterEach(() => {
  const found = [...rawTexts]
  rawTexts.clear()
  expect(found, 'textos en crudo').toEqual([])
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  forgetInboxView()
  document.documentElement.classList.remove('dark')
  try {
    localStorage.clear()
    sessionStorage.clear()
  } catch {
    // jsdom sin almacenamiento
  }
})

// jsdom no implementa estas API que usan Radix y el tema.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Element.prototype.scrollIntoView ??= () => {}
window.scrollTo = () => {}
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}
