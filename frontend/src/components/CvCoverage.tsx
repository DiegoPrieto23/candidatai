import { ListChecksIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { CvView } from '@/api/client'
import { Reveal } from '@/components/Reveal'
import { SECTION_LABEL } from '@/lib/labels'
import { cn } from '@/lib/utils'

type CoverageItem = CvView['content']['coverage'][number]

/**
 * La matriz de cobertura del CV (fase 49): cuántos requisitos de la oferta cubre, cuáles quedan sin
 * prueba en el perfil y cuáles ha dicho el candidato que no tiene. Los CVs anteriores no la llevan.
 */
export function CvCoverage({ coverage }: { coverage: CoverageItem[] }) {
  const { t } = useTranslation('cv', { keyPrefix: 'coverage' })
  if (coverage.length === 0) return null
  const covered = coverage.filter((c) => c.status === 'covered').length
  const gaps = coverage.filter((c) => c.status === 'gap').map((c) => c.requirement)
  const declined = coverage.filter((c) => c.status === 'declined').map((c) => c.requirement)
  return (
    <div className="space-y-2 text-sm" aria-label={t('aria')}>
      <p className="flex items-center gap-2 font-medium">
        <ListChecksIcon className="size-[18px] text-primary" weight="duotone" />
        {t('summary', { covered, total: coverage.length })}
      </p>
      {gaps.length > 0 && <p className="text-muted-foreground">{t('gaps', { list: gaps.join(' · ') })}</p>}
      {declined.length > 0 && (
        <p className="text-muted-foreground">{t('declined', { list: declined.join(' · ') })}</p>
      )}
      <Reveal label={t('show')} className="space-y-1.5">
        <ul className="space-y-1.5">
          {coverage.map((item) => (
            <li key={item.requirement} className="rounded-md bg-muted/70 px-3 py-2">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-foreground/90">{item.requirement}</span>
                <span
                  className={cn(
                    'shrink-0 text-xs font-medium',
                    item.status === 'covered' ? 'text-primary' : 'text-muted-foreground',
                  )}
                >
                  {t(`status.${item.status}`)} · {t(`kind.${item.kind}`)}
                </span>
              </span>
              {item.status === 'covered' && (
                <span className="block text-xs text-muted-foreground">
                  {t('where', { list: item.where.map((w) => SECTION_LABEL[w]).join(', ') })}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Reveal>
    </div>
  )
}
