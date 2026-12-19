import { CheckIcon, ClockIcon, PackageIcon, PlayIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useProjectIdeas, useSetProjectIdeaStatus, type ProjectIdea, type ProjectIdeaUserStatus } from '@/api/queries'
import { AgentButton } from '@/components/AgentButton'
import { ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { dateFormatter } from '@/lib/labels'
import { APP_TIME_ZONE } from '@/lib/time'
import { cn } from '@/lib/utils'

const STARTED = { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short' } as const

const CHIP: Record<ProjectIdea['status'], string> = {
  proposed: 'bg-accent text-accent-foreground',
  in_progress: 'bg-warning text-warning-foreground',
  done: 'bg-success/10 text-success',
  in_profile: 'bg-success/10 text-success',
  dismissed: 'bg-muted text-muted-foreground',
}

function IdeaCard({ idea }: { idea: ProjectIdea }) {
  const { t } = useTranslation('skills', { keyPrefix: 'ideas' })
  const setStatus = useSetProjectIdeaStatus()
  const move = (status: ProjectIdeaUserStatus) => setStatus.mutate({ id: idea.id, status })
  const busy = setStatus.isPending
  const status =
    idea.status === 'in_progress' && idea.started_at
      ? t('status.in_progress_since', { date: dateFormatter(STARTED).format(new Date(idea.started_at)) })
      : t(`status.${idea.status}`)
  const finished = idea.status === 'done' || idea.status === 'in_profile'
  const failed = setStatus.error

  return (
    <li className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-balance">{idea.title}</h3>
        <span className={cn('mt-0.5 shrink-0 rounded-full px-2 py-px text-xs', CHIP[idea.status])}>{status}</span>
      </div>
      <p className="text-sm">{idea.what}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="flex flex-wrap gap-1">
          <span className="sr-only">{t('skillsLabel')}:</span>
          {idea.skills.map((skill) => (
            <span key={skill} className="rounded border px-1.5 text-foreground">
              {skill}
            </span>
          ))}
        </span>
        <span className="inline-flex items-center gap-1">
          <ClockIcon className="size-3.5" aria-hidden />
          {t('hours', { count: idea.hours })}
        </span>
        <span className="inline-flex items-center gap-1">
          <PackageIcon className="size-3.5" aria-hidden />
          {idea.deliverable}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{t('inProfileHint', { hint: idea.profile_hint })}</p>
      {idea.stale && <p className="text-xs text-warning-foreground">{t('stale')}</p>}
      {failed && (
        <p role="alert" className="text-xs text-destructive">
          {t('failed', { message: failed.message })}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {idea.status === 'proposed' && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => move('in_progress')}>
            <PlayIcon />
            {t('start')}
          </Button>
        )}
        {idea.status === 'in_progress' && (
          <>
            <Button size="sm" disabled={busy} onClick={() => move('done')}>
              <CheckIcon />
              {t('finish')}
            </Button>
            <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => move('proposed')}>
              {t('undoStart')}
            </Button>
          </>
        )}
        {idea.status === 'done' && (
          <AgentButton action="add-projects" primary>
            {t('addToProfile')}
          </AgentButton>
        )}
        <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => move('dismissed')}>
          {finished ? t('hide') : t('dismiss')}
        </Button>
      </div>
    </li>
  )
}

/**
 * Ideas de proyectos para demostrar las skills marcadas «No la tengo» (fase 57.5, variante A): una
 * tarjeta por idea con todo a la vista y las acciones de su estado. Las descartadas no salen (se
 * guardan para que el agente no las vuelva a proponer).
 */
export function ProjectIdeas({ gapsMarked }: { gapsMarked: number }) {
  const { t } = useTranslation('skills', { keyPrefix: 'ideas' })
  const { data, error, refetch } = useProjectIdeas()
  const ideas = (data?.ideas ?? []).filter((idea) => idea.status !== 'dismissed')
  // Sin huecos marcados ni ideas, no hay nada que proponer: la sección no sale.
  if (!error && ideas.length === 0 && gapsMarked === 0) return null

  return (
    <section aria-labelledby="project-ideas" className="rounded-xl border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="project-ideas" className="font-semibold">
            {t('title')}
          </h2>
          <p className="mt-1 max-w-[68ch] text-sm text-muted-foreground">{t('intro')}</p>
        </div>
        {gapsMarked > 0 && (
          <AgentButton action="project-ideas" primary={ideas.length === 0}>
            {t('propose')}
          </AgentButton>
        )}
      </div>
      {error ? (
        <div className="mt-4">
          <ErrorState error={error} onRetry={() => void refetch()} />
        </div>
      ) : ideas.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="mt-4 grid gap-3 lg:grid-cols-2">
          {ideas.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} />
          ))}
        </ul>
      )}
    </section>
  )
}
