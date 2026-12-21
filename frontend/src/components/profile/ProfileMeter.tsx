/**
 * Medidor del perfil (fase 57.7): lo completo que está, en un anillo, y qué mejorar primero, con
 * el bloque donde se arregla, la ayuda del agente si la hay y «No aplica». Lo calcula la app, sin
 * agente; se vuelve a pedir con cada guardado (va con el `file_hash`).
 */
import { useRef, useState } from 'react'
import {
  ArrowRightIcon,
  ChatsCircleIcon,
  GraduationCapIcon,
  LinkIcon,
  ListChecksIcon,
  SealCheckIcon,
  TextAlignLeftIcon,
  TranslateIcon,
  TrendUpIcon,
  BriefcaseIcon,
  IdentificationBadgeIcon,
  type Icon,
} from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useProfileMeter, useSetMeterNotApplicable, type MeterCheck } from '@/api/queries'
import { AgentButton } from '@/components/AgentButton'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/errors'

const ICONS: Record<MeterCheck['id'], Icon> = {
  summary: TextAlignLeftIcon,
  experience_achievements: BriefcaseIcon,
  achievement_figures: TrendUpIcon,
  skills: ListChecksIcon,
  languages: TranslateIcon,
  education: GraduationCapIcon,
  stories: ChatsCircleIcon,
  project_links: LinkIcon,
  certification_links: SealCheckIcon,
  public_link: LinkIcon,
  credential: IdentificationBadgeIcon,
}

/** El título de cada bloque, en `profileEditor` (las mismas claves que la página). */
const BLOCK_TITLES: Record<MeterCheck['block'], string> = {
  personal: 'blocks.personal.title',
  experience: 'blocks.experience.title',
  skills: 'blocks.skills.title',
  languages: 'blocks.languages.title',
  education: 'blocks.education.title',
  stories: 'blocks.stories.title',
  projects: 'blocks.projects.title',
  certifications: 'blocks.certifications.title',
}

function Ring({ score, label }: { score: number; label: string }) {
  const radius = 44
  const length = 2 * Math.PI * radius
  return (
    <div
      className="relative size-28 shrink-0"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score}
      aria-label={label}
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="9" className="stroke-muted" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${(length * score) / 100} ${length}`}
          className="stroke-primary transition-[stroke-dasharray] duration-500"
        />
      </svg>
      <span className="absolute inset-0 grid place-content-center text-center" aria-hidden>
        <span className="tabular text-3xl leading-none font-semibold tracking-tight">{score}</span>
      </span>
    </div>
  )
}

export function ProfileMeter({
  fileHash,
  onGo,
}: {
  fileHash: string | null | undefined
  onGo: (block: MeterCheck['block']) => void
}) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'meter' })
  const { t: te } = useTranslation('profileEditor')
  const meter = useProfileMeter(fileHash)
  const mark = useSetMeterNotApplicable()
  const [showSkipped, setShowSkipped] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  if (!meter.data) return null
  const { score, checks, top, sector, counted } = meter.data
  const byId = new Map(checks.map((check) => [check.id, check]))
  const pending = top.flatMap((id) => byId.get(id) ?? [])
  const skipped = checks.filter((check) => check.status === 'not_applicable')

  const title = (check: MeterCheck) => {
    const missing = check.total - check.done
    switch (check.id) {
      case 'summary':
        return check.missing.length && check.done > 0
          ? t('checks.summary.missing', { languages: check.missing.map((lang) => t(`languages.${lang}` as never)).join(', ') })
          : t('checks.summary.empty')
      case 'stories':
        return check.done === 0 ? t('checks.stories.none') : t('checks.stories.few', { count: check.done, total: check.total })
      case 'skills':
        return t('checks.skills.title', { count: check.done, total: check.total })
      case 'public_link':
        return t(`checks.public_link.${sector === 'technology' || sector === 'creative' ? sector : 'other'}`)
      case 'experience_achievements':
      case 'achievement_figures':
      case 'project_links':
      case 'certification_links':
        return t(`checks.${check.id}.title`, { count: missing, total: check.total })
      default:
        return t(`checks.${check.id}.title`)
    }
  }
  const blockTitle = (check: MeterCheck) => te(BLOCK_TITLES[check.block] as never)

  return (
    <section aria-labelledby="profile-meter-title" className="rounded-xl border bg-card p-4 shadow-xs">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-6">
        <div className="grid content-start justify-items-center gap-1.5 pt-1">
          <Ring score={score} label={t('ringLabel', { score })} />
          <h2 id="profile-meter-title" className="text-sm font-medium">
            {t('title')}
          </h2>
          {sector && <p className="max-w-32 text-center text-xs text-muted-foreground">{te(`sector.names.${sector}` as never)}</p>}
        </div>
        <div className="min-w-0">
          <h3
            ref={heading}
            tabIndex={-1}
            className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase outline-none"
          >
            {t('first')}
          </h3>
          {pending.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">{counted === 0 ? t('allSkipped') : t('allDone')}</p>
          ) : (
            <ul className="divide-y">
              {pending.map((check) => {
                const IconFor = ICONS[check.id]
                return (
                  // Con la página estrecha (el panel del agente abierto), los botones van bajo el texto.
                  <li
                    key={check.id}
                    className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-2.5 @4xl:grid-cols-[1.25rem_minmax(0,1fr)_auto] @4xl:items-center @4xl:py-2"
                  >
                    <IconFor className="size-5 text-muted-foreground" aria-hidden />
                    <div className="min-w-0 text-sm">
                      <span className="font-medium">{title(check)}</span>
                      <span className="ml-1.5 rounded-full bg-success/10 px-1.5 text-xs text-success">
                        <span aria-hidden>+{check.gain}</span>
                        <span className="sr-only">{t('gain', { count: check.gain })}</span>
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {blockTitle(check)} · {t(`checks.${check.id}.hint` as never)}
                      </span>
                    </div>
                    <div className="col-start-2 flex flex-wrap items-center gap-1.5 @4xl:col-start-auto @4xl:flex-nowrap">
                      <Button type="button" variant="outline" size="sm" onClick={() => onGo(check.block)}>
                        <ArrowRightIcon aria-hidden />
                        {t('goTo', { block: blockTitle(check) })}
                      </Button>
                      {check.action && <AgentButton action={check.action}>{t('help')}</AgentButton>}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={mark.isPending}
                        aria-label={t('skipLabel', { item: title(check) })}
                        // El botón desaparece con su fila: el foco vuelve a la lista.
                        onClick={() =>
                          mark.mutate({ check: check.id, value: true }, { onSuccess: () => heading.current?.focus() })
                        }
                      >
                        {t('skip')}
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {skipped.length > 0 && (
            <div className="mt-2 text-xs text-muted-foreground">
              <button
                type="button"
                className="underline-offset-2 hover:underline"
                aria-expanded={showSkipped}
                onClick={() => setShowSkipped((open) => !open)}
              >
                {t('skipped', { count: skipped.length })}
              </button>
              {showSkipped && (
                <ul className="mt-1.5 grid gap-1">
                  {skipped.map((check) => (
                    <li key={check.id} className="flex items-center gap-2">
                      <span>{title(check)}</span>
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        className="h-auto p-0"
                        disabled={mark.isPending}
                        onClick={() => mark.mutate({ check: check.id, value: false })}
                      >
                        {t('unskip')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {mark.error && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {errorMessage(mark.error)}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
