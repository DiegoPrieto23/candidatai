/**
 * Textos en el idioma de un documento (el CV o la carta), que puede no ser el del portal: las
 * sugerencias de «Qué corregir» se escriben en el idioma en que se pide el cambio (fase 57.6). Si
 * ese idioma aún no está descargado, se descarga; mientras, y si no existe, valen los del portal.
 */
import { useEffect, useState } from 'react'
import i18n from 'i18next'
import { useTranslation } from 'react-i18next'
import { loadLanguage } from '@/lib/i18n'
import { LANGUAGES } from '@/locales'

/** Una clave del espacio de nombres (sin comprobar el tipo: se arma con el nombre de la sugerencia). */
export type DocumentT = (key: string, options?: Record<string, string>) => string

/** `ready`: ya son los del documento (o no hay otro idioma que esperar). Hasta entonces, mejor no
 * enseñar lo que se escribe con ellos: cambiaría de idioma al llegar. */
export function useDocumentT(
  language: string | null | undefined,
  namespace: 'cv' | 'letter',
): { t: DocumentT; ready: boolean } {
  const { t } = useTranslation(namespace)
  const wanted = language && LANGUAGES.includes(language) ? language : null
  const [, setLoaded] = useState(0)
  const ready = wanted !== null && i18n.hasResourceBundle(wanted, namespace)
  useEffect(() => {
    if (wanted === null || ready) return
    let live = true
    loadLanguage(wanted).then(
      () => live && setLoaded((n) => n + 1),
      () => undefined, // sin red: se quedan los del portal
    )
    return () => {
      live = false
    }
  }, [wanted, ready])
  const translate = (ready ? i18n.getFixedT(wanted, namespace) : t) as unknown as (
    key: string,
    options?: Record<string, string>,
  ) => unknown
  return { t: (key, options) => String(translate(key, options)), ready: wanted === null || ready }
}
