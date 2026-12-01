import { useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CaretRightIcon } from '@phosphor-icons/react'
import type { PromptView } from '@/api/client'
import { useAnswerPrompt, useAnsweringPromptIds, usePromptAnswerFailure } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type Proposal = NonNullable<PromptView['proposal']>

/** Desde cuántas líneas cambiadas el antes y el después empieza plegado. */
const FOLD_LINES = 40

/**
 * El antes y el después de una propuesta, como un diff: lo que se quita en rojo y lo que se añade
 * en verde. Las cabeceras del diff no se enseñan (no dicen nada a quien lo lee). Texto plano.
 */
function Diff({ diff, startOpen }: { diff: string; startOpen: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const lines = diff.split('\n').filter((line) => line && !line.startsWith('---') && !line.startsWith('+++'))
  const changed = lines.filter((line) => line.startsWith('+') || line.startsWith('-')).length
  const [open, setOpen] = useState(startOpen && changed <= FOLD_LINES)
  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CaretRightIcon aria-hidden />
        {t('showDiff', { count: changed })}
      </Button>
    )
  }
  return (
    <pre aria-label={t('diffLabel')} className="max-h-80 overflow-auto rounded-md border bg-card py-1.5 font-mono text-xs leading-relaxed">
      {lines.map((line, index) => {
        const sign = line[0]
        const hunk = line.startsWith('@@')
        return (
          <span
            key={index}
            className={cn(
              'block px-2 whitespace-pre-wrap break-words',
              sign === '+' && 'bg-primary/10 text-foreground',
              sign === '-' && 'bg-destructive/10 text-destructive',
              hunk && 'text-muted-foreground',
            )}
          >
            {hunk ? '⋯' : line}
          </span>
        )
      })}
    </pre>
  )
}

/** «Guardar», «Pedir cambios» (con lo que hay que cambiar) o «Descartar». */
function Decide({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const answer = useAnswerPrompt()
  const failure = usePromptAnswerFailure(prompt.id)
  // Si «Pedir cambios» falló, lo escrito sigue ahí (fase 52.3).
  const [asking, setAsking] = useState(() => Boolean(failure?.variables?.comment))
  const [comment, setComment] = useState(() => failure?.variables?.comment ?? '')
  const pending = answer.isPending
  const send = (decision: 'save' | 'changes' | 'discard', text?: string) =>
    answer.mutate({ promptId: prompt.id, outcome: 'done', answer: decision, comment: text })
  return (
    <div className="space-y-2">
      {asking ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (comment.trim()) send('changes', comment.trim())
          }}
        >
          <Textarea
            aria-label={t('changesLabel')}
            placeholder={t('changesPlaceholder')}
            value={comment}
            maxLength={20000}
            rows={2}
            autoFocus
            onChange={(event) => setComment(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                if (comment.trim()) send('changes', comment.trim())
              }
            }}
          />
          <div className="flex flex-wrap justify-end gap-1.5">
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={pending || !comment.trim()}>
              {t('sendChanges')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" disabled={pending} onClick={() => send('save')}>
            {t('save')}
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsking(true)}>
            {t('askChanges')}
          </Button>
          <Button size="sm" variant="outline" className="text-destructive" disabled={pending} onClick={() => send('discard')}>
            {t('discard')}
          </Button>
        </div>
      )}
      {failure && (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage(failure.error)}
        </p>
      )}
    </div>
  )
}

/** Mientras se envía la decisión (fase 52.3): ya no se puede volver a decidir. */
function Sent() {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  return <p className="text-xs text-muted-foreground">{t('sent')}</p>
}

/** Qué se decidió. Guardado: dónde verlo. */
function Decided({ prompt, proposal }: { prompt: PromptView; proposal: Proposal }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  if (prompt.status === 'expired') return <p className="text-xs text-muted-foreground">{t('expired')}</p>
  const outcome = proposal.outcome ?? 'discarded'
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p>{t(`outcome.${outcome}`)}</p>
      {(outcome === 'changes' || outcome === 'invalid') && proposal.comment && <p className="break-words whitespace-pre-wrap text-foreground">«{proposal.comment}»</p>}
      {outcome === 'saved' && (
        <Link to="/perfil" className="text-primary underline underline-offset-2">
          {t('seeProfile')}
        </Link>
      )}
    </div>
  )
}

/**
 * Lo que el agente propone para el perfil o el contexto (fase 51.2), dentro de su conversación. El
 * agente no escribe el perfil: se guarda aquí, con el clic, por el mismo camino que «Mi perfil».
 */
export function ProfileProposal({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const proposal = prompt.proposal
  const sending = useAnsweringPromptIds().has(prompt.id)
  if (!proposal) return null
  const pending = prompt.status === 'pending'
  const where =
    proposal.target === 'profile_create'
      ? t('create')
      : proposal.target === 'context'
        ? t('context', { section: proposal.section ?? '' })
        : t('section', { section: t(`sections.${proposal.section ?? ''}`, { defaultValue: proposal.section ?? '' }) })
  return (
    <div className="space-y-2">
      <p className="font-medium">{where}</p>
      {proposal.reason && <p className="break-words whitespace-pre-wrap text-muted-foreground">{proposal.reason}</p>}
      <Diff diff={proposal.diff} startOpen={pending} />
      {sending ? <Sent /> : pending ? <Decide prompt={prompt} /> : <Decided prompt={prompt} proposal={proposal} />}
    </div>
  )
}
