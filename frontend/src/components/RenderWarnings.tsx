import { WarningIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { Schemas } from '@/api/client'
import { InlineCode } from '@/components/States'
import { codeLabel, inSourceLanguage, serverText } from '@/lib/i18n'

type Warning = Schemas['RenderWarning']

/** Cómo se arregla: el texto del `fix`, salvo los avisos que lo dicen a su manera (`underfilled`
 * también es `content`, pero se arregla ampliando, no recortando). */
function fixText(warning: Warning, byFix: string): string {
  return codeLabel(`cv:layout.fixByCode.${warning.code}`) ?? byFix
}

/** El texto del aviso. Si su arreglo ya lo explica en el idioma de la UI (`fixByCode`), fuera del
 * español basta la etiqueta: el detalle del servidor solo está en español. Se pierden sus cifras (en
 * `underfilled`, el porcentaje y las líneas libres) y lo mismo pasará con cualquier código que se
 * añada a `fixByCode`. */
function warningText(warning: Warning): string {
  const label = codeLabel(`cv:warnings.${warning.code}`)
  if (label && !inSourceLanguage() && codeLabel(`cv:layout.fixByCode.${warning.code}`)) return label
  return serverText(label, warning.message)
}

/**
 * Avisos de un render del CV o de la carta. Los de maquetación (fase 25.5) dicen además la página
 * y cómo arreglarlo: con una opción de render, sin agente, o recortando (o ampliando, si queda hueco)
 * con tu agente.
 */
export function RenderWarnings({ warnings, className }: { warnings: Warning[]; className?: string }) {
  const { t } = useTranslation('cv', { keyPrefix: 'layout' })
  if (warnings.length === 0) return null
  return (
    <ul className={className ?? 'mt-3 space-y-1.5'}>
      {warnings.map((warning, i) => (
        <li key={i} className="flex items-start gap-2 text-sm text-warning-foreground">
          <WarningIcon className="mt-0.5 size-4 shrink-0" weight="duotone" />
          <span>
            <InlineCode text={warningText(warning)} />
            {(warning.page != null || warning.fix) && (
              <span className="block text-xs text-muted-foreground">
                {warning.page != null && t('page', { page: warning.page })}
                {warning.page != null && warning.fix && ' · '}
                {warning.fix && fixText(warning, t(`fix.${warning.fix}`))}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}
