import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { WarningIcon } from '@phosphor-icons/react'
import type { AssessmentSummary } from '@/api/client'
import { useAssessmentSummary } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { inboxLink } from '@/lib/assessmentSummary'

/**
 * Barras horizontales de un solo tono (una serie: el número de ofertas por grupo), en el orden
 * natural de los grupos, con el valor en la punta. Al pasar el ratón, el grupo y su número. Es solo
 * visual (`aria-hidden`): la tabla de debajo dice lo mismo en texto, también al teclado y al lector.
 */
function Bars({ summary }: { summary: AssessmentSummary }) {
  const { t } = useTranslation('nav', { keyPrefix: 'assessmentSummary' })
  const max = Math.max(1, ...summary.groups.map((g) => g.count))
  return (
    <div className="grid gap-0.5" aria-hidden data-testid="summary-bars">
      {summary.groups.map((group) => (
        <Tooltip key={group.key}>
          <TooltipTrigger asChild>
            {/* La fila entera es la zona del ratón: más grande que la barra. */}
            <div className="grid grid-cols-[9rem_1fr] items-center gap-3 rounded-sm py-1 hover:bg-foreground/[0.03]">
              <span className="truncate text-sm text-muted-foreground">{t(`groups.${group.key}`)}</span>
              <span className="flex items-center gap-2">
                <span
                  className="h-4 rounded-r-[4px] bg-primary"
                  style={{ width: `${(group.count / max) * 85}%`, minWidth: '4px' }}
                />
                <span className="tabular text-sm font-medium">{group.count}</span>
              </span>
            </div>
          </TooltipTrigger>
          <TooltipContent side="top">{t('barTip', { group: t(`groups.${group.key}`), count: group.count })}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}

function Table({ summary, onPick }: { summary: AssessmentSummary; onPick: () => void }) {
  const { t } = useTranslation('nav', { keyPrefix: 'assessmentSummary' })
  const rows = summary.injection ? [...summary.groups, summary.injection] : summary.groups
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t('caption')}</caption>
      <thead>
        <tr className="border-b text-left text-xs text-muted-foreground">
          <th scope="col" className="py-1.5 font-medium">{t('group')}</th>
          <th scope="col" className="py-1.5 text-right font-medium">{t('jobs')}</th>
          <th scope="col" className="py-1.5"><span className="sr-only">{t('see')}</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((group) => (
          <tr key={group.key} className="border-b last:border-0">
            <th scope="row" className="py-1.5 text-left font-normal">
              <span className="inline-flex items-center gap-1.5">
                {group.key === 'injection' && <WarningIcon className="size-4 text-warning-foreground" weight="fill" aria-hidden />}
                {t(`groups.${group.key}`)}
              </span>
              <span className="block text-xs text-muted-foreground">{t(`hints.${group.key}`)}</span>
            </th>
            <td className="tabular py-1.5 text-right font-medium">{group.count}</td>
            <td className="py-1.5 pl-3 text-right">
              <Button asChild size="sm" variant="ghost" onClick={onPick}>
                <Link to={inboxLink(group)} aria-label={t('seeGroup', { group: t(`groups.${group.key}`) })}>
                  {t('see')}
                </Link>
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Fase 54.2: qué pasó con cada oferta de una valoración, calculado por la app. */
export function AssessmentSummaryDialog({
  runId,
  open,
  onOpenChange,
}: {
  runId: number
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation('nav', { keyPrefix: 'assessmentSummary' })
  const { data, isPending, isError } = useAssessmentSummary(open ? runId : null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {data && data.total > 0 ? t('description', { count: data.total, read: data.read }) : t('descriptionEmpty')}
          </DialogDescription>
        </DialogHeader>
        {isPending ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : isError || !data || data.total === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <div className="grid gap-5">
            <Bars summary={data} />
            <Table summary={data} onPick={() => onOpenChange(false)} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
