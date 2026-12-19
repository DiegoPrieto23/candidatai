import { WarningIcon } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Schemas } from '@/api/client'
import { InlineCode } from '@/components/States'
import { codeLabel, inSourceLanguage, serverText } from '@/lib/i18n'

type Warning = Schemas['RenderWarning']

const COPIED = 'copied_from_offer'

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
  const copied = warnings.filter((w) => w.code === COPIED)
  const others = warnings.filter((w) => w.code !== COPIED)
  return (
    <ul className={className ?? 'mt-3 space-y-1.5'}>
      {copied.length > 0 && <CopiedPhrases warnings={copied} />}
      {others.map((warning, i) => (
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

/** Las frases copiadas tal cual de la oferta (fase 57.3), en un solo aviso que se despliega: cada
 * una con dónde sale en el CV o la carta. */
function CopiedPhrases({ warnings }: { warnings: Warning[] }) {
  const { t } = useTranslation('cv', { keyPrefix: 'copied' })
  const [open, setOpen] = useState(false)
  const listId = useId()
  return (
    <li className="text-sm text-warning-foreground">
      <span className="flex items-start gap-2">
        <WarningIcon className="mt-0.5 size-4 shrink-0" weight="duotone" />
        <span>
          {t('summary', { count: warnings.length })}{' '}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={t(open ? 'hideAria' : 'showAria', { count: warnings.length })}
            onClick={() => setOpen((v) => !v)}
            className="text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
          >
            {open ? t('hide') : t('show')}
          </button>
        </span>
      </span>
      {open && (
        <ul id={listId} className="mt-1.5 ml-6 space-y-1.5 text-foreground">
          {warnings.map((warning, i) => (
            <li key={i}>
              {warning.location && (
                <span className="block text-xs text-muted-foreground">
                  {t(`where.${whereKey(warning.location)}`, {
                    name: warning.location.name ?? '',
                    item: warning.location.item ?? '',
                  })}
                </span>
              )}
              <q className="italic">{warning.quote ?? warning.message}</q>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** Una experiencia o un proyecto que ya no está en el perfil llega sin nombre. */
function whereKey(location: NonNullable<Warning['location']>): string {
  const named = location.section === 'experience' || location.section === 'projects'
  return named && !location.name ? `${location.section}_noname` : location.section
}
