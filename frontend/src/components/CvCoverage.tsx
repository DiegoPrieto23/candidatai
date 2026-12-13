import { ListChecksIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { CvView } from '@/api/client'
import { useJobRequirements } from '@/api/queries'
import { Reveal } from '@/components/Reveal'
import { SECTION_LABEL } from '@/lib/labels'
import { cn } from '@/lib/utils'

type CoverageItem = CvView['content']['coverage'][number]

/** Como `fold_key` del servidor: sin mayúsculas ni espacios de más. */
const requirementKey = (text: string) => text.toLocaleLowerCase().split(/\s+/).filter(Boolean).join(' ')

/**
 * La matriz de cobertura del CV (fase 49): cuántos requisitos de la oferta cubre, cuáles quedan sin
 * prueba en el perfil y cuáles ha dicho el candidato que no tiene. Los CVs anteriores no la llevan.
 *
 * Un hueco que el perfil sí respalda (según el cruce de requisitos de la app) no se llama «sin prueba
 * en el perfil»: es el CV el que no lo cuenta, y se arregla con una corrección.
 */
export function CvCoverage({ coverage, jobId }: { coverage: CoverageItem[]; jobId: number }) {
  const { t } = useTranslation('cv', { keyPrefix: 'coverage' })
  const requirements = useJobRequirements(jobId, coverage.length > 0)
  if (coverage.length === 0) return null
  const backed = new Set(
    (requirements.data?.requirements ?? [])
      .filter((r) => r.status === 'supported')
      .map((r) => requirementKey(r.text)),
  )
  const covered = coverage.filter((c) => c.status === 'covered').length
  const allGaps = coverage.filter((c) => c.status === 'gap').map((c) => c.requirement)
  const backedGaps = allGaps.filter((r) => backed.has(requirementKey(r)))
  const gaps = allGaps.filter((r) => !backed.has(requirementKey(r)))
  const declined = coverage.filter((c) => c.status === 'declined').map((c) => c.requirement)
  return (
    <div className="space-y-2 text-sm" aria-label={t('aria')}>
      <p className="flex items-center gap-2 font-medium">
        <ListChecksIcon className="size-[18px] text-primary" weight="duotone" />
        {t('summary', { covered, total: coverage.length })}
      </p>
      {backedGaps.length > 0 && (
        <p className="text-muted-foreground">{t('backedGaps', { list: backedGaps.join(' · ') })}</p>
      )}
      {gaps.length > 0 && <p className="text-muted-foreground">{t('gaps', { list: gaps.join(' · ') })}</p>}
      {declined.length > 0 && (
        <p className="text-muted-foreground">{t('declined', { list: declined.join(' · ') })}</p>
      )}
      <Reveal label={t('show')} className="space-y-1.5">
        <ul className="space-y-1.5">
          {coverage.map((item) => (
            <li key={item.requirement} className="rounded-md bg-muted/70 px-3 py-2">
              {/* Sin `flex-wrap`: un requisito largo ocupa dos líneas y el estado sigue a la derecha. */}
              <span className="flex items-baseline justify-between gap-x-4">
                <span className="min-w-0 flex-1 break-words text-foreground/90">{item.requirement}</span>
                <span
                  className={cn(
                    'shrink-0 text-right text-xs font-medium whitespace-nowrap',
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
