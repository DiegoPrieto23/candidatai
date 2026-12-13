import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import type { PromptView } from '@/api/client'
import { useAnswerPrompt, useAnsweringPromptIds, usePromptAnswerFailure } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ProposalChanges } from '@/components/ProposalChanges'
import { changesSummary, type ChangeDecisions } from '@/lib/proposalChanges'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type Proposal = NonNullable<PromptView['proposal']>
type Decision = 'save' | 'changes' | 'discard'

/** Desde cuántas líneas cambiadas el antes y el después empieza plegado. */
const FOLD_LINES = 40

/**
 * El cambio como diff del fichero: lo que se quita en rojo y lo que se añade en verde. Desde la
 * fase 52.4, solo en «Ver en detalle» (o en las propuestas de antes, sin los cambios sueltos).
 */
function Diff({ diff, startOpen, technical = false }: { diff: string; startOpen: boolean; technical?: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const lines = diff.split('\n').filter((line) => line && !line.startsWith('---') && !line.startsWith('+++'))
  const changed = lines.filter((line) => line.startsWith('+') || line.startsWith('-')).length
  const [open, setOpen] = useState(!technical && startOpen && changed <= FOLD_LINES)
  if (technical) {
    const Icon = open ? CaretDownIcon : CaretRightIcon
    return (
      <div className="space-y-1">
        <Button type="button" size="xs" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon aria-hidden />
          {t(open ? 'hideDetail' : 'showDetail')}
        </Button>
        {open && <DiffLines lines={lines} />}
      </div>
    )
  }
  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CaretRightIcon aria-hidden />
        {t('showDiff', { count: changed })}
      </Button>
    )
  }
  return <DiffLines lines={lines} />
}

function DiffLines({ lines }: { lines: string[] }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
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

/**
 * «Guardar» (si se puede elegir, «Aceptar los N cambios» que quedan por contestar o, con todo
 * contestado, «Guardar los aceptados»), «Pedir cambios» (con lo que hay que cambiar) o «Descartar»
 * (todo).
 */
export function Decide({
  prompt,
  partial,
  accepted,
  remaining = 0,
  untouched = false,
  onSave,
}: {
  prompt: PromptView
  partial: boolean
  accepted: number
  /** Los que aún no se han contestado y se aceptarían. */
  remaining?: number
  /** Aún no se ha contestado ninguno. */
  untouched?: boolean
  onSave: () => ChangeDecisions | undefined
}) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const answer = useAnswerPrompt()
  const failure = usePromptAnswerFailure(prompt.id)
  // Si «Pedir cambios» falló, lo escrito sigue ahí (fase 52.3).
  const [asking, setAsking] = useState(() => Boolean(failure?.variables?.comment))
  const [comment, setComment] = useState(() => failure?.variables?.comment ?? '')
  const pending = answer.isPending
  const send = (decision: Decision, text?: string) =>
    answer.mutate({
      promptId: prompt.id,
      outcome: 'done',
      answer: decision,
      comment: text,
      selection: decision === 'save' ? onSave() : undefined,
    })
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
          <Button size="sm" disabled={pending || (partial && accepted === 0)} onClick={() => send('save')}>
            {!partial ? t('save') : remaining === 0 ? t('saveAccepted', { count: accepted }) : t(untouched ? 'acceptAll' : 'acceptRest', { count: remaining })}
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsking(true)}>
            {t('askChanges')}
          </Button>
          <Button size="sm" variant="outline" className="text-destructive" disabled={pending} onClick={() => send('discard')}>
            {partial ? t('discardAll') : t('discard')}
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
export function Sent() {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  return <p className="text-xs text-muted-foreground">{t('sent')}</p>
}

/** Qué se decidió. Guardado: dónde verlo y, si fue en parte, cuánto entró. */
function Decided({ prompt, proposal }: { prompt: PromptView; proposal: Proposal }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  if (prompt.status === 'expired') return <p className="text-xs text-muted-foreground">{t('expired')}</p>
  const outcome = proposal.outcome ?? 'discarded'
  const partly = outcome === 'saved' && (proposal.discarded?.length ?? 0) > 0
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p>{partly ? t('outcome.savedPart', { count: proposal.accepted?.length ?? 0, total: proposal.changes.length }) : t(`outcome.${outcome}`)}</p>
      {(outcome === 'changes' || outcome === 'invalid') && proposal.comment && <p className="break-words whitespace-pre-wrap text-foreground">«{proposal.comment}»</p>}
      {outcome === 'saved' && (
        <Link to="/perfil" className="text-primary underline underline-offset-2">
          {t('seeProfile')}
        </Link>
      )}
    </div>
  )
}

/** Lo elegido, en la forma que espera la API; sin nada distinto de lo propuesto, nada (se guarda entera). */
function selectionOf(decisions: ChangeDecisions): ChangeDecisions | undefined {
  const changed = Object.values(decisions).some((d) => !d.accept || d.value !== undefined)
  return changed ? decisions : undefined
}

/** Lo que se propuso, plegado cuando ya está decidido: la tarjeta se queda en el resultado. */
function Proposed({ open: always, children }: { open: boolean; children: ReactNode }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const [open, setOpen] = useState(false)
  if (always) return <>{children}</>
  const Icon = open ? CaretDownIcon : CaretRightIcon
  return (
    <>
      <Button type="button" size="xs" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon aria-hidden />
        {t(open ? 'hideProposed' : 'showProposed')}
      </Button>
      {open && children}
    </>
  )
}

/**
 * Lo que el agente propone para el perfil o el contexto (fase 51.2), dentro de su conversación. El
 * agente no escribe el perfil: se guarda aquí, con el clic, por el mismo camino que «Mi perfil».
 * Desde la fase 52.4 se lee cambio a cambio, sin YAML, y de una sección se guarda solo lo aceptado.
 * Cada cambio contestado se queda en una línea y, al contestar el último, se guarda.
 */
export function ProfileProposal({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const proposal = prompt.proposal
  const sending = useAnsweringPromptIds().has(prompt.id)
  const failure = usePromptAnswerFailure(prompt.id)
  // Lo elegido sigue ahí si el envío falló y el aviso se volvió a abrir (fase 52.3).
  const [decisions, setDecisions] = useState<ChangeDecisions>(() => {
    const chosen = (failure?.variables?.selection ?? {}) as ChangeDecisions
    return Object.fromEntries((proposal?.changes ?? []).map((change) => [change.id, chosen[change.id] ?? { accept: true }]))
  })
  // Los contestados uno a uno. Si un «Guardar» falló, todos: se cambia el que haga falta.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(
    () => new Set(failure?.variables?.answer === 'save' ? (proposal?.changes ?? []).map((change) => change.id) : []),
  )
  const answer = useAnswerPrompt()
  if (!proposal) return null
  const pending = prompt.status === 'pending'
  const changes = proposal.changes
  const readable = changes.length > 0
  const partial = pending && proposal.partial
  const accepted = Object.values(decisions).filter((d) => d.accept).length
  const remaining = changes.filter((change) => !answered.has(change.id) && decisions[change.id]?.accept).length
  const answerSome = (some: ChangeDecisions) => {
    const next = { ...decisions, ...some }
    const done = new Set([...answered, ...Object.keys(some)])
    setDecisions(next)
    setAnswered(done)
    if (answer.isPending || !changes.every((change) => done.has(change.id))) return
    // Era el último: se envía, sin otro botón que pulsar. Sin nada aceptado, es descartarla.
    const any = Object.values(next).some((d) => d.accept)
    answer.mutate({ promptId: prompt.id, outcome: 'done', answer: any ? 'save' : 'discard', selection: any ? selectionOf(next) : undefined })
  }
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
      {readable ? (
        <Proposed open={pending}>
          <p className="text-xs font-medium">{changesSummary(changes, (key, values) => String(t(key as never, values as never)))}</p>
          <div className="max-h-[50vh] overflow-y-auto pr-1">
            <ProposalChanges
              changes={changes}
              decisions={partial ? decisions : undefined}
              onDecide={partial ? (id, decision) => setDecisions((current) => ({ ...current, [id]: decision })) : undefined}
              answered={partial ? answered : undefined}
              onAnswer={partial ? answerSome : undefined}
              onReopen={partial ? (ids) => setAnswered((current) => new Set([...current].filter((id) => !ids.includes(id)))) : undefined}
            />
          </div>
          {proposal.diff && <Diff diff={proposal.diff} startOpen={false} technical />}
        </Proposed>
      ) : (
        <Diff diff={proposal.diff} startOpen={pending} />
      )}
      {sending ? (
        <Sent />
      ) : pending ? (
        <>
          {partial && changes.length > 1 && answered.size < changes.length && (
            <p className="text-xs text-muted-foreground">{t('answerEach', { count: changes.length - answered.size })}</p>
          )}
          <Decide
            prompt={prompt}
            partial={partial}
            accepted={accepted}
            remaining={remaining}
            untouched={answered.size === 0}
            onSave={() => (partial ? selectionOf(decisions) : undefined)}
          />
        </>
      ) : (
        <Decided prompt={prompt} proposal={proposal} />
      )}
    </div>
  )
}
