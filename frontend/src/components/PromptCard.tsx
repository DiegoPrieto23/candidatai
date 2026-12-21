import { useTranslation } from 'react-i18next'
import { ChatCircleDotsIcon, GlobeIcon, LockKeyIcon, UserCircleGearIcon } from '@phosphor-icons/react'
import type { PromptView } from '@/api/client'
import { useAnswerPrompt, useAnsweringPromptIds, usePromptAnswerFailure } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { SkillCheckAnswered, SkillCheckForm } from '@/components/SkillCheckForm'
import { QuestionAnswered, QuestionForm } from '@/components/QuestionForm'
import { ProfileProposal } from '@/components/ProfileProposal'
import { SourceProposal } from '@/components/SourceProposal'

function clock(seconds: number): string {
  const s = Math.max(0, seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Lo que se contestó, en palabras. */
function Answered({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  let text: string
  if (prompt.status === 'expired') text = prompt.kind === 'permission' ? t('expiredPermission') : t('expired')
  else if (prompt.kind === 'permission' && prompt.answer === 'always' && isPage(prompt)) text = t('answers.alwaysPage')
  else if (prompt.kind === 'permission') text = t(`answers.${prompt.answer ?? 'deny'}` as never)
  else if (prompt.status === 'skipped') text = t('skipped')
  else if (prompt.kind === 'skill_check') return <SkillCheckAnswered prompt={prompt} />
  else if (prompt.question_answers) return <QuestionAnswered prompt={prompt} />
  else text = t('answer', { answer: prompt.answer ?? '' })
  return <p className="text-xs text-muted-foreground">{text}</p>
}

/** Un permiso para abrir una página: «siempre» vale solo para esa dirección, y se dice. */
const isPage = (prompt: PromptView) => /^https?:\/\//i.test(prompt.message)

function Permission({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  const answer = useAnswerPrompt()
  const failure = usePromptAnswerFailure(prompt.id)
  const send = (choice: 'once' | 'always' | 'deny') =>
    answer.mutate({ promptId: prompt.id, outcome: 'done', answer: choice })
  return (
    <div className="space-y-2">
      {failure && (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage(failure.error)}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" disabled={answer.isPending} onClick={() => send('once')}>
          {t('allowOnce')}
        </Button>
        {/* Solo donde la regla cubriría exactamente lo que se ve (lo decide la app). */}
        {prompt.options.includes('always') && (
          <Button size="sm" variant="outline" disabled={answer.isPending} onClick={() => send('always')}>
            {t(isPage(prompt) ? 'allowAlwaysPage' : 'allowAlways')}
          </Button>
        )}
        <Button size="sm" variant="outline" className="text-destructive" disabled={answer.isPending} onClick={() => send('deny')}>
          {t('deny')}
        </Button>
      </div>
    </div>
  )
}

/**
 * Una pregunta o un permiso de una ejecución sin ventana (fase 48.1b), dentro de su conversación:
 * se contesta ahí. Lo que escribe el agente es texto plano, nunca HTML.
 */
export function PromptCard({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  // Fase 52.3: con la respuesta enviándose ya no se puede volver a contestar; la tarjeta lo dice.
  const sending = useAnsweringPromptIds().has(prompt.id)
  const pending = prompt.status === 'pending' && !sending
  const permission = prompt.kind === 'permission'
  const batch = (prompt.questions ?? []).length > 0
  // Fase 54.7: un portal propuesto se decide igual que un cambio del perfil.
  const source = prompt.kind === 'source_change'
  const proposal = prompt.kind === 'profile_change' || source
  const Icon = permission ? LockKeyIcon : source ? GlobeIcon : proposal ? UserCircleGearIcon : ChatCircleDotsIcon
  const title = permission ? t('permissionTitle') : source ? t('sourceProposalTitle') : proposal ? t('proposalTitle') : t('questionTitle')
  if (proposal) {
    // Fase 51.2: un cambio en el perfil que propone el agente, con su antes y después.
    return (
      <li
        aria-label={title}
        className={cn('space-y-2 rounded-lg border p-3 text-sm', pending ? 'border-warning-border bg-warning' : 'bg-card')}
      >
        <p className={cn('flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase', pending ? 'text-warning-foreground' : 'text-muted-foreground')}>
          <Icon className="size-4" weight="bold" aria-hidden />
          {title}
        </p>
        {source ? <SourceProposal prompt={prompt} /> : <ProfileProposal prompt={prompt} />}
        {pending && (
          <p role="timer" aria-live="off" className="tabular text-xs text-muted-foreground">
            {t('proposalExpires', {
              time: prompt.seconds_left < 60 ? t('underMinute') : t('minutes', { count: Math.floor(prompt.seconds_left / 60) }),
            })}
          </p>
        )}
      </li>
    )
  }
  return (
    <li
      aria-label={title}
      className={cn(
        'space-y-2 rounded-lg border p-3 text-sm',
        pending ? 'border-warning-border bg-warning' : 'bg-card',
      )}
    >
      <p className={cn('flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase', pending ? 'text-warning-foreground' : 'text-muted-foreground')}>
        <Icon className="size-4" weight="bold" aria-hidden />
        {title}
      </p>
      {permission ? (
        <>
          <p className="font-medium">{t('permissionAsk', { tool: prompt.tool ?? '?' })}</p>
          <code className="block overflow-x-auto rounded border bg-card px-2 py-1.5 font-mono text-xs whitespace-pre-wrap break-all">
            {prompt.message}
          </code>
        </>
      ) : batch && pending ? null : (
        // Una tanda pendiente pinta cada pregunta en su formulario.
        <p className="font-medium whitespace-pre-wrap break-words">{prompt.message}</p>
      )}
      {sending ? (
        <p className="text-xs text-muted-foreground">{t('sent')}</p>
      ) : pending ? (
        <>
          {permission ? (
            <Permission prompt={prompt} />
          ) : prompt.kind === 'skill_check' ? (
            <SkillCheckForm prompt={prompt} compact />
          ) : (
            <QuestionForm key={prompt.id} prompt={prompt} showQuestion={false} />
          )}
          <p role="timer" aria-live="off" className="tabular text-xs text-muted-foreground">
            {permission ? t('permissionExpires', { time: clock(prompt.seconds_left) }) : t('expires', { time: clock(prompt.seconds_left) })}
          </p>
        </>
      ) : (
        <Answered prompt={prompt} />
      )}
    </li>
  )
}
