import { useState, type ReactNode } from 'react'
import { ArrowBendDownRightIcon, ChatCircleDotsIcon, CheckIcon, InfoIcon, ProhibitIcon, RobotIcon } from '@phosphor-icons/react'
import { Trans, useTranslation } from 'react-i18next'
import type { MatchView, Schemas } from '@/api/client'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { serverText } from '@/lib/i18n'
import { isSemanticNotInstalled, scoreNote } from '@/lib/scoreNotes'
import { AgentButton } from '@/components/AgentButton'
import { Hint } from '@/components/Hint'
import { SemanticScoreHint } from '@/components/SemanticMatching'
import { useAnswerJobQuestion, useAssessThreshold, useAssistantMode, useSalaryGap } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors'
import { COMPONENT_LABEL, HARD_FILTER_LABEL, LEVEL_LABEL, VERDICT_LABEL, formatMoney } from '@/lib/labels'
import { cn } from '@/lib/utils'

/** Puntos por encima del mínimo de «Por revisar» desde los que el encaje es bueno. */
const HIGH_FIT_MARGIN = 15

type ScoreTier = 'high' | 'mid' | 'low'

/** En palabras: por debajo del mínimo de «Por revisar», bajo; 15 puntos por encima, bueno. */
function scoreTier(score: number, threshold: number): ScoreTier {
  if (score < threshold) return 'low'
  return score >= threshold + HIGH_FIT_MARGIN ? 'high' : 'mid'
}

/**
 * Encaje 0-100: número tabular sobre 100, una barra fina y, si se sabe el mínimo de «Por revisar»,
 * qué tal es en palabras. Por debajo de ese mínimo, atenuado. Al pasar el ratón explica qué mide;
 * en grande, además, con un ⓘ que se alcanza con el teclado.
 */
export function ScoreBadge({
  score,
  threshold,
  size = 'md',
  className,
}: {
  score: number | null | undefined
  threshold?: number
  size?: 'md' | 'lg'
  className?: string
}) {
  const { t } = useTranslation('match')
  // Sin umbral (Bandeja, Inicio), el de la configuración: la misma consulta que la página «Agente».
  const known = useAssessThreshold(score != null && threshold == null).data?.triage_threshold
  if (score == null) {
    return <span className={cn('text-xs text-muted-foreground/70', className)}>{t('noScore')}</span>
  }
  const limit = threshold ?? known
  const tier = limit != null ? scoreTier(score, limit) : null
  const low = tier === 'low'
  const hint =
    limit != null
      ? t('scoreHint', { threshold: limit, high: limit + HIGH_FIT_MARGIN })
      : t('scoreHintPlain')
  const badge = (
    <span
      className={cn('inline-flex flex-col items-end gap-1', size === 'md' && className)}
      aria-label={t('scoreAria', { score }) + (tier ? `, ${t(`tier.${tier}`)}` : '')}
    >
      <span
        className={cn(
          'tabular leading-none font-semibold',
          size === 'lg' ? 'text-4xl tracking-tight' : 'text-base',
          low ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {score}
        <span className={cn('font-normal text-muted-foreground', size === 'lg' ? 'text-base' : 'text-[0.7rem]')}>
          /100
        </span>
      </span>
      <span className={cn('h-1 overflow-hidden rounded-full bg-foreground/[0.07]', size === 'lg' ? 'w-16' : 'w-9')}>
        <span
          className={cn('block h-full rounded-full', low ? 'bg-muted-foreground/40' : 'bg-primary')}
          style={{ width: `${score}%` }}
        />
      </span>
      {tier && (
        <span className={cn('leading-none whitespace-nowrap text-muted-foreground', size === 'lg' ? 'text-xs' : 'text-[0.7rem]')}>
          {t(`tier.${tier}`)}
        </span>
      )}
    </span>
  )
  if (size === 'md') return <Hint text={hint}>{badge}</Hint>
  return (
    <span className={cn('inline-flex items-start gap-1.5', className)}>
      {badge}
      <Hint text={hint} label={t('scoreHintLabel')} />
    </span>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2.5">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </div>
  )
}

/** Partes del encaje que solo cuentan en algunas ofertas: sin valor, no se enseñan. */
const OPTIONAL_COMPONENTS: ReadonlySet<string> = new Set(['credentials_coverage', 'role_fit'])

/** Cada parte del encaje, con qué mide y cuántos puntos suma de los que puede dar. */
function Components({ components }: { components: Schemas['ScoreComponent'][] }) {
  const { t } = useTranslation('match')
  return (
    <dl className="space-y-2">
      {/* Los requisitos habilitantes y el puesto solo salen si cuentan (fase 55.5). */}
      {components.filter((c) => c.value != null || !OPTIONAL_COMPONENTS.has(c.name)).map((c) => (
        <div key={c.name} className="grid grid-cols-[8.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm">
          <dt className={cn('flex items-center gap-1.5', c.value == null && 'text-muted-foreground')}>
            {COMPONENT_LABEL[c.name]}
            <Hint
              label={t('componentHintLabel', { name: COMPONENT_LABEL[c.name] })}
              text={
                <>
                  {t(`component.${c.name}`)}{' '}
                  {c.value == null
                    ? t('componentOff')
                    : t('componentPoints', {
                        points: Math.round(c.points),
                        max: Math.round(c.effective_weight * 100),
                      })}
                </>
              }
            />
          </dt>
          <dd className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.06]">
            {c.value != null && (
              <span className="block h-full rounded-full bg-primary/70" style={{ width: `${c.value * 100}%` }} />
            )}
          </dd>
          <dd className="tabular text-right text-xs text-muted-foreground">
            {c.value == null ? '—' : `+${Math.round(c.points)}`}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Titulación, colegiación, carné o idioma certificado que pide la oferta, y si el perfil los tiene. */
function CredentialCoverage({ coverage }: { coverage: Schemas['CredentialCoverage'] }) {
  const { t } = useTranslation('match')
  const kindAndNeed = (kind: Schemas['CredentialRequirement']['kind'], mandatory: boolean) =>
    `${t(`credentialKind.${kind}`)} · ${mandatory ? t('credentialMandatory') : t('credentialPreferred')}`
  return (
    <ul className="flex flex-wrap gap-1.5">
      {coverage.covered.map((c) => (
        <li key={`${c.kind}-${c.name}`}>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2 py-1 text-[0.8rem] leading-none font-medium text-accent-foreground ring-1 ring-primary/15 ring-inset">
                <CheckIcon className="size-3" weight="bold" />
                {c.name}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {kindAndNeed(c.kind, c.mandatory)}. {t('credentialCoveredBy', { item: c.profile_item })}
            </TooltipContent>
          </Tooltip>
        </li>
      ))}
      {coverage.missing.map((c) => (
        <li
          key={`${c.kind}-${c.name}`}
          className="rounded-md border border-dashed border-input px-2 py-[3px] text-[0.8rem] leading-none text-muted-foreground"
          title={`${kindAndNeed(c.kind, c.mandatory)}. ${t('notInProfile')}`}
        >
          <span className="sr-only">{t('missing')}</span>
          {c.name}
        </li>
      ))}
    </ul>
  )
}

function SkillCoverage({ coverage }: { coverage: Schemas['SkillCoverage'] }) {
  const { t } = useTranslation('match')
  if (!coverage.covered.length && !coverage.missing.length) {
    return <p className="text-sm text-muted-foreground">{t('noSkills')}</p>
  }
  return (
    <ul className="flex flex-wrap gap-1.5">
      {coverage.covered.map((c) => (
        <li key={c.skill}>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2 py-1 text-[0.8rem] leading-none font-medium text-accent-foreground ring-1 ring-primary/15 ring-inset">
                <CheckIcon className="size-3" weight="bold" />
                {c.skill}
                <span className="font-mono text-[0.7rem] opacity-70">{c.level === 'basic' ? t('basicShort') : c.level}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {c.profile_skill !== c.skill && t('inProfile', { skill: c.profile_skill })}
              {LEVEL_LABEL[c.level]}
            </TooltipContent>
          </Tooltip>
        </li>
      ))}
      {coverage.missing.map((skill) => (
        <li
          key={skill}
          className="rounded-md border border-dashed border-input px-2 py-[3px] text-[0.8rem] leading-none text-muted-foreground"
          title={t('notInProfile')}
        >
          <span className="sr-only">{t('missing')}</span>
          {skill}
        </li>
      ))}
    </ul>
  )
}

/** Qué significan las letras de nivel de las skills que salen, en el orden de `LEVEL_LABEL`. */
function LevelLegend({ breakdown }: { breakdown: MatchView['breakdown'] }) {
  const { t } = useTranslation('match')
  const present = new Set([...breakdown.must_have.covered, ...breakdown.nice_to_have.covered].map((c) => c.level))
  const levels = (Object.keys(LEVEL_LABEL) as (keyof typeof LEVEL_LABEL)[]).filter((level) => present.has(level))
  if (!levels.length) return null
  return (
    <p className="text-xs text-muted-foreground">
      {t('levelLegend')}{' '}
      {levels.map((level, i) => (
        <span key={level}>
          {i > 0 && ' · '}
          <span className="font-mono">{level === 'basic' ? t('basicShort') : level}</span> {LEVEL_LABEL[level].toLowerCase()}
        </span>
      ))}
    </p>
  )
}

function Assessment({ match, assessMinScore }: { match: MatchView; assessMinScore?: number }) {
  const { t } = useTranslation('match')
  const { t: tAgent } = useTranslation('agent')
  const a = match.assessment
  if (!a) {
    // Fase 25.4: por debajo del umbral, «Valorar las pendientes» en segundo plano no la valora.
    const below = assessMinScore != null && match.score < assessMinScore
    return (
      <div className="space-y-1.5">
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <RobotIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            <Trans
              t={t}
              i18nKey="notAssessed"
              components={{ code: <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground" /> }}
            />
          </span>
        </p>
        {below && (
          <p role="note" className="pl-6 text-xs text-muted-foreground">
            {t('belowAssessThreshold', { score: match.score, threshold: assessMinScore })}
          </p>
        )}
        <div className="pl-6">
          <AgentButton action="assess-fit-job" jobId={match.job_id}>
            {tAgent('actions.assess-fit-job')}
          </AgentButton>
        </div>
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex h-6 items-center rounded-full border px-2.5 text-xs font-medium',
            a.verdict === 'strong' && 'border-primary/25 bg-accent text-accent-foreground',
            a.verdict === 'possible' && 'border-input text-foreground',
            a.verdict === 'weak' && 'border-transparent bg-muted text-muted-foreground',
          )}
        >
          {VERDICT_LABEL[a.verdict]}
        </span>
        {match.assessment_stale && (
          <span className="text-xs text-muted-foreground">
            {/* El texto del agente puede citar el score de entonces: se dice cuál era. */}
            {match.assessment_score != null && match.assessment_score !== match.score
              ? t('staleScore', { was: match.assessment_score, score: match.score })
              : t('stale')}
          </span>
        )}
      </p>
      {/* Solo desfasada: con los mismos datos, volver a valorar gasta y el veredicto varía al azar. */}
      {match.assessment_stale && (
        <AgentButton action="assess-fit-job" jobId={match.job_id}>
          {t('assessAgain')}
        </AgentButton>
      )}
      <p className="text-sm leading-relaxed text-foreground/90">{a.rationale}</p>
      {a.risks.length > 0 && (
        <ul className="space-y-1 text-sm text-foreground/85">
          {a.risks.map((risk) => (
            <li key={risk} className="flex gap-2">
              <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {risk}
            </li>
          ))}
        </ul>
      )}
      <PendingQuestions match={match} questions={a.questions_for_user} />
    </div>
  )
}

const fold = (text: string) => text.split(/\s+/).filter(Boolean).join(' ').toLowerCase()

/** Una «Pregunta pendiente» con su «Responder»: la respuesta va al Asistente (fase 54.4). */
function PendingQuestion({ jobId, question }: { jobId: number; question: string }) {
  const { t } = useTranslation('match')
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const send = useAnswerJobQuestion(jobId)
  const { mode, known } = useAssistantMode()
  const ready = text.trim().length > 0 && known && !send.isPending
  return (
    <li className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 break-words">{question}</span>
        {!open && (
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => setOpen(true)}>
            <ArrowBendDownRightIcon className="size-4" aria-hidden />
            {t('answerQuestion')}
          </Button>
        )}
      </div>
      {open && (
        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (ready) send.mutate({ question, answer: text.trim(), mode })
          }}
        >
          <Textarea
            aria-label={t('answerLabel', { question })}
            placeholder={t('answerPlaceholder')}
            value={text}
            rows={2}
            maxLength={2000}
            autoFocus
            disabled={send.isPending}
            onChange={(event) => setText(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t('answerHint')}</p>
          {send.isError && (
            <p role="alert" className="text-xs text-destructive">
              {errorMessage(send.error)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={send.isPending} onClick={() => setOpen(false)}>
              {t('answerCancel')}
            </Button>
            <Button type="submit" size="sm" disabled={!ready}>
              {t('answerSend')}
            </Button>
          </div>
        </form>
      )}
    </li>
  )
}

/** Las preguntas de la valoración: las contestadas salen aparte, con lo contestado. */
function PendingQuestions({ match, questions }: { match: MatchView; questions: string[] }) {
  const { t } = useTranslation('match')
  const answered = match.answered_questions ?? []
  const done = new Set(answered.map((item) => fold(item.question)))
  const pending = questions.filter((q) => !done.has(fold(q)))
  if (pending.length === 0 && answered.length === 0) return null
  return (
    <div className="space-y-2 rounded-lg border border-primary/20 bg-accent/50 p-3">
      {pending.length > 0 && (
        <>
          <p className="flex items-center gap-1.5 text-xs font-medium text-accent-foreground">
            <ChatCircleDotsIcon className="size-4" weight="duotone" />
            {t('questions')}
          </p>
          <ul className="space-y-2 text-sm">
            {pending.map((q) => (
              <PendingQuestion key={q} jobId={match.job_id} question={q} />
            ))}
          </ul>
        </>
      )}
      {answered.length > 0 && (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CheckIcon className="size-4" aria-hidden />
            {t('answeredQuestions')}
          </p>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {answered.map((item) => (
              <li key={item.question} className="break-words">
                {item.question} → {item.answer}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Con `jobId`, el fallo por sueldo dice cuánto queda por debajo de tu mínimo: solo la UI lo sabe
 * ; el motivo que guarda el servidor no lleva cifras. */
export function FilterFailures({ failures, jobId }: { failures: Schemas['FilterFailure'][]; jobId?: number }) {
  const { t } = useTranslation('match')
  const bySalary = jobId != null && failures.some((f) => f.filter === 'salary')
  const gapView = useSalaryGap(jobId ?? 0, bySalary).data
  const gap = gapView?.gap_eur
  if (!failures.length) return null
  return (
    <div role="note" aria-label={t('failsFilters')} className="rounded-lg border border-foreground/15 bg-muted/60 p-3">
      <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
        <ProhibitIcon className="size-4" weight="bold" />
        {t('failsHardFilters')}
      </p>
      <ul className="space-y-1 pl-5.5 text-sm text-foreground/85">
        {failures.map((f) => (
          <li key={f.filter}>
            {serverText(HARD_FILTER_LABEL[f.filter], f.reason)}
            {f.filter === 'salary' && gap != null && <span className="text-muted-foreground"> {t('salaryGap', { amount: formatMoney(gap, gapView?.currency) })}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Desglose completo de un match: filtros, componentes, skills, notas y valoración del agente. */
/** `assessMinScore`: el umbral de «Valorar las pendientes» en segundo plano (fase 25.4), para decir por qué
 *  una oferta se queda sin valorar. */
export function MatchDetails({ match, assessMinScore }: { match: MatchView; assessMinScore?: number }) {
  const { t } = useTranslation('match')
  const b = match.breakdown
  return (
    <div className="space-y-6">
      <SemanticScoreHint match={match} />
      <FilterFailures failures={match.hard_filters.failures} jobId={match.job_id} />
      <Section title={t('sections.breakdown')}>
        <Components components={b.components} />
      </Section>
      <Section title={t('sections.mustHave')}>
        <SkillCoverage coverage={b.must_have} />
      </Section>
      <Section title={t('sections.niceToHave')}>
        <SkillCoverage coverage={b.nice_to_have} />
      </Section>
      {b.credentials && (b.credentials.covered.length > 0 || b.credentials.missing.length > 0) && (
        <Section title={t('sections.credentials')}>
          <CredentialCoverage coverage={b.credentials} />
        </Section>
      )}
      <LevelLegend breakdown={b} />
      {/* «Sin instalar» ya sale arriba, junto al score (`SemanticScoreHint`). */}
      {b.notes.some((note) => !isSemanticNotInstalled(note)) && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {b.notes
            .filter((note) => !isSemanticNotInstalled(note))
            .map((note) => (
              <li key={note}>{scoreNote(note)}</li>
            ))}
        </ul>
      )}
      <Section title={t('sections.assessment')}>
        <Assessment match={match} assessMinScore={assessMinScore} />
      </Section>
    </div>
  )
}
