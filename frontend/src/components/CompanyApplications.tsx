/**
 * «Ya hay candidaturas en esta empresa» (fase 57.2, variante A): una línea bajo la cabecera de la
 * revisión rápida y de la ficha con las candidaturas en curso enlazadas y su etapa, y las cerradas
 * tras enviarlas en «y N cerradas», que se despliegan en la misma línea.
 */
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { BriefcaseIcon } from '@phosphor-icons/react'
import { useCompanyApplications } from '@/api/queries'
import type { Schemas } from '@/api/client'
import { StageBadge } from '@/components/StageBadge'
import { closingLabel } from '@/lib/labels'
import { cn } from '@/lib/utils'

type Item = Schemas['CompanyApplication']

function Entry({ item, closed }: { item: Item; closed?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Link to={`/jobs/${item.job_id}`} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
        {item.title}
      </Link>
      {closed && item.closed_by ? (
        <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground">
          {closingLabel(item.closed_by)}
        </span>
      ) : (
        <StageBadge stage={item.stage} className="h-5 px-2" />
      )}
    </span>
  )
}

/** `count`: las en curso que ya trae la fila (revisión rápida); sin él (la ficha), se consulta. */
export function CompanyApplicationsLine({ jobId, count, className }: { jobId: number; count?: number; className?: string }) {
  const { t } = useTranslation('job')
  const [showClosed, setShowClosed] = useState(false)
  const { data } = useCompanyApplications(jobId, count === undefined || count > 0)
  if (!data || data.active.length === 0) return null
  return (
    <p className={cn('mt-3 flex items-start gap-1.5 text-sm', className)} role="note">
      <BriefcaseIcon className="mt-0.5 size-4 shrink-0 text-primary" weight="duotone" aria-hidden />
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span>{t('companyApps.active', { count: data.active.length, company: data.company })}</span>
        {data.active.map((item, i) => (
          <Fragment key={item.job_id}>
            {i > 0 && <span aria-hidden>·</span>}
            <Entry item={item} />
          </Fragment>
        ))}
        {data.closed.length > 0 &&
          (showClosed ? (
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground">
              <span>{t('companyApps.closedLabel', { count: data.closed.length })}</span>
              {data.closed.map((item, i) => (
                <Fragment key={item.job_id}>
                  {i > 0 && <span aria-hidden>·</span>}
                  <Entry item={item} closed />
                </Fragment>
              ))}
            </span>
          ) : (
            <button
              type="button"
              className="text-xs text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground"
              onClick={() => setShowClosed(true)}
            >
              {t('companyApps.showClosed', { count: data.closed.length })}
            </button>
          ))}
      </span>
    </p>
  )
}

/** El número junto a la empresa en las listas, con su explicación al pasar el ratón. */
export function CompanyAppsBadge({ count, company, className }: { count?: number; company: string; className?: string }) {
  const { t } = useTranslation('job')
  if (!count) return null
  const title = t('companyApps.badgeTitle', { count, company })
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-1.5 py-px text-[0.7rem] leading-4 font-semibold whitespace-nowrap text-primary',
        className,
      )}
      role="img"
      title={title}
      aria-label={title}
    >
      <BriefcaseIcon className="size-3" weight="bold" aria-hidden />
      {count}
    </span>
  )
}
