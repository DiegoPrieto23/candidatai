import { useEffect, useMemo, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ArrowsClockwiseIcon, CaretRightIcon, CheckCircleIcon, EnvelopeSimpleIcon, ShieldWarningIcon, XIcon } from '@phosphor-icons/react'
import type { RepliesPollResult, ReplyInboxItem } from '@/api/client'
import { useMailSources, usePollReplies, useReplies, useReply, useUnignoreReply, type ReplyStatus } from '@/api/queries'
import { AgentButton } from '@/components/AgentButton'
import { MailboxDialog, type MailboxDialogState } from '@/components/Mailboxes'
import { Kbd } from '@/components/Kbd'
import { ReplyProposalCard, type ReplyResolved } from '@/components/ReplyDecision'
import { EmptyState, ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatList, i18n } from '@/lib/i18n'
import { repliesDialog } from '@/lib/mailboxDialog'
import { folderLabel } from '@/lib/mailFolders'
import { formatRelative, STAGE_LABEL } from '@/lib/labels'
import { MATCH_REASON_LABEL, REPLY_EVENT_LABEL } from '@/lib/replies'
import { formatWhen } from '@/lib/time'
import { errorMessage } from '@/lib/errors'
import { isTyping } from '@/lib/keyboard'
import { useRadioGroup } from '@/lib/radioGroup'
import { cn } from '@/lib/utils'
import { BusyLabel } from '@/components/StableLabel'

type Filter = 'pending' | 'accepted' | 'ignored' | 'all'

const FILTERS: { value: Filter; statuses: ReplyStatus[] }[] = [
  { value: 'pending', statuses: ['new', 'proposed'] },
  { value: 'accepted', statuses: ['accepted'] },
  { value: 'ignored', statuses: ['ignored'] },
  { value: 'all', statuses: ['new', 'proposed', 'accepted', 'ignored'] },
]

function riskText(flag: string): string {
  const key = `replies:page.risk.${flag}`
  return i18n.exists(key) ? String(i18n.t(key as never)) : flag
}

function from(item: ReplyInboxItem): string {
  return item.sender_name || item.sender
}

/** «Principal · INBOX» → «Principal · Bandeja de entrada». */
function readPlace(place: string): string {
  const [box, folder] = place.split(' · ')
  return folder === undefined ? place : `${box} · ${folderLabel(folder)}`
}

/** Los buzones de los que se leen las respuestas (sin los del modo demo). */
function useReadingReplies() {
  const { data } = useMailSources()
  const reading = data && !data.demo ? data.sources.filter((s) => s.kind === 'imap' && s.enabled && s.read_replies) : []
  return { sources: data?.sources ?? [], reading, loaded: data !== undefined }
}

/**
 * Fase 48.3: de qué buzones y carpetas se leen las respuestas. «Configurar» (o «Conectar el
 * correo» si no se lee ninguno) abre aquí mismo el buzón con las respuestas a la vista.
 */
function ReadFrom({ onSetUp }: { onSetUp: (state: MailboxDialogState) => void }) {
  const { t } = useTranslation('replies', { keyPrefix: 'page' })
  const { sources, reading, loaded } = useReadingReplies()
  if (!loaded) return null
  const where = formatList(reading.map((s) => `${s.label} · ${formatList(s.replies_folders.map(folderLabel))}`))
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
      <span>{reading.length > 0 ? t('readFrom', { where }) : t('readNothing')}</span>
      <button
        type="button"
        className="font-medium text-foreground underline underline-offset-2 hover:text-primary"
        onClick={() => onSetUp(reading.length > 0 ? { mode: 'edit', source: reading[0], replies: true } : repliesDialog(sources))}
      >
        {reading.length > 0 ? t('setUp') : t('connect')}
      </button>
    </p>
  )
}

function PollResult({ result, onClose }: { result: RepliesPollResult; onClose: () => void }) {
  const { t } = useTranslation('replies', { keyPrefix: 'page' })
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm animate-in fade-in slide-in-from-top-1"
    >
      <EnvelopeSimpleIcon className="mt-0.5 size-[18px] shrink-0 text-primary" weight="duotone" />
      <div className="min-w-0 flex-1">
        <p>{result.message}</p>
        {(result.read ?? []).length > 0 && (
          <p className="mt-0.5 text-xs text-muted-foreground">{t('readNow', { where: formatList((result.read ?? []).map(readPlace)) })}</p>
        )}
        {result.errors.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            {result.errors.slice(0, 5).map((issue, i) => (
              <li key={i}>{issue.message}</li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label={t('closeNotice')}>
        <XIcon className="size-4" />
      </button>
    </div>
  )
}

/** La oferta a la que va un correo, si se sabe: la propuesta, la asignada o la única candidata. */
function jobOf(item: ReplyInboxItem): number | null {
  return item.proposal?.job_id ?? item.job_id ?? (item.candidates.length === 1 ? item.candidates[0].job_id : null)
}

/**
 * Los correos de una misma candidatura, juntos: el más reciente encabeza el grupo y los anteriores
 * quedan plegados debajo. Llegan ya del más nuevo al más antiguo, y el grupo ocupa el puesto de su
 * correo más nuevo. Sin oferta clara, cada correo va solo.
 */
function groupByJob(items: ReplyInboxItem[]): ReplyInboxItem[][] {
  const groups = new Map<string, ReplyInboxItem[]>()
  for (const item of items) {
    const job = jobOf(item)
    const key = job === null ? `reply-${item.reply_id}` : `job-${job}`
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return [...groups.values()]
}

function ReplyRow({
  item,
  selected,
  onSelect,
  nested = false,
}: {
  item: ReplyInboxItem
  selected: boolean
  onSelect: () => void
  nested?: boolean
}) {
  const { t } = useTranslation('replies', { keyPrefix: 'page' })
  const job = item.candidates.find((c) => c.job_id === (item.proposal?.job_id ?? item.job_id)) ?? item.candidates[0]
  const rejected = item.status === 'proposed' && item.proposal?.event_type === 'rejected'
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className={cn(
          // El foco, un anillo; la selección, el fondo y la barra: con teclado se distinguen.
          'relative flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          nested && 'py-2.5 pl-8',
          selected ? 'bg-accent/70' : 'hover:bg-foreground/[0.03]',
        )}
      >
        {selected && <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary" />}
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
            <span className="truncate">{from(item)}</span>
            {item.risk_flags.length > 0 && (
              <ShieldWarningIcon
                className="size-3.5 shrink-0 text-warning-foreground"
                weight="fill"
                aria-label={t('riskAria')}
              />
            )}
          </span>
          {item.received_at && (
            <span className="tabular shrink-0 text-xs text-muted-foreground">{formatRelative(item.received_at)}</span>
          )}
        </span>
        <span className="truncate text-sm text-foreground/80">{item.subject || t('noSubject')}</span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {/* Dentro de un grupo la oferta ya la dice el primer correo. */}
          <span className="truncate">{nested ? '' : job ? `${job.title} · ${job.company}` : t('noJob')}</span>
          <span
            className={cn(
              'ml-auto shrink-0 rounded-full border px-2 py-0.5 font-medium',
              item.status === 'proposed' && (rejected ? 'border-destructive/30 text-destructive' : 'border-primary/30 text-primary'),
            )}
          >
            {item.status === 'proposed' && item.proposal
              ? REPLY_EVENT_LABEL[item.proposal.event_type]
              : t(`status.${item.status}`)}
          </span>
        </span>
      </button>
    </li>
  )
}

/** Una candidatura: su correo más reciente y, plegados debajo, los anteriores. */
function ReplyGroup({
  items,
  selectedId,
  onSelect,
}: {
  items: ReplyInboxItem[]
  selectedId: number | undefined
  onSelect: (replyId: number) => void
}) {
  const { t } = useTranslation('replies', { keyPrefix: 'page' })
  const [latest, ...older] = items
  const [open, setOpen] = useState(false)
  // Si el seleccionado es uno de los anteriores (con J/K o desde la ficha), el grupo se abre solo.
  const expanded = open || older.some((r) => r.reply_id === selectedId)
  const row = (item: ReplyInboxItem, nested: boolean) => (
    <ReplyRow
      key={item.reply_id}
      item={item}
      nested={nested}
      selected={item.reply_id === selectedId}
      onSelect={() => onSelect(item.reply_id)}
    />
  )
  if (older.length === 0) return row(latest, false)
  const listId = `reply-group-${latest.reply_id}`
  return (
    <>
      {row(latest, false)}
      <li>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setOpen(!expanded)}
          className="flex w-full items-center gap-1.5 px-4 py-1.5 pl-8 text-left text-xs text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.03] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <CaretRightIcon className={cn('size-3 transition-transform', expanded && 'rotate-90')} weight="bold" />
          {t('olderInGroup', { count: older.length })}
        </button>
        {expanded && (
          <ul id={listId} aria-label={t('olderInGroup', { count: older.length })} className="divide-y border-t">
            {older.map((item) => row(item, true))}
          </ul>
        )}
      </li>
    </>
  )
}

/**
 * Lo que se acaba de aceptar o ignorar, antes de pasar al siguiente correo: sin él, el correo
 * desaparece de «Pendientes» y no se ve que haya quedado registrado. «Ignorar» se puede deshacer;
 * aceptar no, porque registra un evento en la oferta.
 */
function ResolvedNotice({
  resolved,
  onUndone,
  onClose,
}: {
  resolved: ReplyResolved
  onUndone: () => void
  onClose: () => void
}) {
  const { t } = useTranslation('replies', { keyPrefix: 'page.resolved' })
  const { t: tPage } = useTranslation('replies', { keyPrefix: 'page' })
  const undo = useUnignoreReply()
  const { job, outcome } = resolved
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm animate-in fade-in slide-in-from-top-1"
    >
      {outcome === 'ignored' ? (
        <XIcon className="mt-0.5 size-[18px] shrink-0 text-muted-foreground" />
      ) : (
        <CheckCircleIcon className="mt-0.5 size-[18px] shrink-0 text-primary" weight="fill" />
      )}
      <div className="min-w-0 flex-1">
        <p>
          {outcome === 'ignored' || !job ? (
            t(outcome === 'ignored' ? 'ignored' : 'acceptedNoJob')
          ) : (
            <Trans
              t={t}
              i18nKey={outcome}
              values={{ job: `${job.title} · ${job.company}` }}
              components={{
                job: <Link to={`/jobs/${job.job_id}`} className="font-medium underline-offset-4 hover:underline" />,
              }}
            />
          )}
        </p>
        {undo.error && (
          <p role="alert" className="mt-1 text-destructive">
            {t('undoFailed', { error: errorMessage(undo.error) })}
          </p>
        )}
      </div>
      {outcome === 'ignored' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7"
          disabled={undo.isPending}
          onClick={() => undo.mutate(resolved.replyId, { onSuccess: onUndone })}
        >
          {t('undo')}
        </Button>
      )}
      <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label={tPage('closeNotice')}>
        <XIcon className="size-4" />
      </button>
    </div>
  )
}

function ReplyDetail({ item, onResolved }: { item: ReplyInboxItem; onResolved: (resolved: ReplyResolved) => void }) {
  const { t } = useTranslation('replies', { keyPrefix: 'page' })
  const { data, isPending, isError, error, refetch } = useReply(item.reply_id)
  return (
    <article aria-label={t('email')} className="space-y-5 rounded-xl border bg-card p-5 sm:p-6">
      <header className="space-y-1">
        <h2 className="text-lg leading-snug font-semibold text-balance">{item.subject || t('noSubject')}</h2>
        <p className="text-sm text-muted-foreground">
          {item.sender_name ? (
            <>
              <span className="text-foreground/90">{item.sender_name}</span> &lt;{item.sender}&gt;
            </>
          ) : (
            item.sender
          )}
          {item.received_at && <> · {formatWhen(item.received_at)}</>}
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
          {item.candidates.map((c) => (
            <li key={c.job_id}>
              <Link to={`/jobs/${c.job_id}`} className="font-medium text-foreground/90 underline-offset-4 hover:underline">
                {c.title} · {c.company}
              </Link>{' '}
              {t('byReason', { stage: STAGE_LABEL[c.stage], reason: MATCH_REASON_LABEL[c.reason] })}
            </li>
          ))}
        </ul>
      </header>

      <section aria-label={t('proposal')} className="rounded-lg border border-primary/30 bg-primary/[0.03] p-4">
        <ReplyProposalCard item={item} onResolved={onResolved} shortcuts />
      </section>

      {item.risk_flags.length > 0 && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning px-3 py-2 text-sm text-warning-foreground">
          <ShieldWarningIcon className="mt-0.5 size-4 shrink-0" weight="fill" />
          <span>
            {t('riskNote', { list: formatList(item.risk_flags.map(riskText)) })}
          </span>
        </p>
      )}

      <section aria-label={t('body')}>
        <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{t('body')}</h3>
        {isPending ? (
          <Skeleton className="h-40" />
        ) : isError ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          // Texto plano: el correo nunca se muestra como HTML.
          <pre className="max-h-[32rem] overflow-auto rounded-lg border bg-background p-4 font-sans text-sm leading-relaxed whitespace-pre-wrap">
            {data.body_text || t('empty')}
          </pre>
        )}
      </section>
    </article>
  )
}

function ListSkeleton() {
  const { t } = useTranslation('replies', { keyPrefix: 'page' })
  return (
    <div aria-busy="true" aria-label={t('loading')} className="space-y-2 rounded-xl border bg-card p-3">
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-14" />
      ))}
    </div>
  )
}

export function RepliesPage() {
  const { t } = useTranslation('replies', { keyPrefix: 'page' })
  const { data, isPending, isError, error, refetch } = useReplies()
  const poll = usePollReplies()
  const [filter, setFilter] = useState<Filter>('pending')
  const [params] = useSearchParams()
  // `?correo=ID`: el enlace «Ver el correo» de la ficha de la oferta.
  const [selectedId, setSelectedId] = useState<number | null>(() => Number(params.get('correo')) || null)
  const [resolved, setResolved] = useState<ReplyResolved | null>(null)
  const [mailDialog, setMailDialog] = useState<MailboxDialogState>(null)
  const mail = useReadingReplies()

  const statuses = FILTERS.find((f) => f.value === filter)!.statuses
  // En el orden en que se ven: cada candidatura con sus correos seguidos (J/K los recorren así).
  const groups = useMemo(
    () => groupByJob((data?.replies ?? []).filter((r) => statuses.includes(r.status))),
    [data, statuses],
  )
  const items = useMemo(() => groups.flat(), [groups])
  const selected = items.find((r) => r.reply_id === selectedId) ?? items[0]
  const counts = data?.counts ?? {}
  const unclassified = counts.new ?? 0
  const countFor = (f: (typeof FILTERS)[number]) => f.statuses.reduce((n, s) => n + (counts[s] ?? 0), 0)
  const chooseFilter = (value: Filter) => {
    setFilter(value)
    setSelectedId(null)
    setResolved(null)
  }
  const filters = useRadioGroup(
    FILTERS.map((f) => f.value),
    filter,
    chooseFilter,
  )

  // J/K, de un correo a otro (A e I, en la propuesta), como en «Por revisar». Las flechas no: aquí
  // desplazan el texto del correo.
  const index = selected ? items.indexOf(selected) : -1
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || index < 0) return
      if (document.querySelector('[role="dialog"]')) return // las teclas son del diálogo
      const key = e.key.toLowerCase()
      const step = key === 'j' ? 1 : key === 'k' ? -1 : 0
      const next = items[index + step]
      if (!step || !next) return
      e.preventDefault()
      setSelectedId(next.reply_id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, items])

  return (
    <div className="animate-in fade-in duration-300">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="max-w-prose text-sm text-muted-foreground">
            {t('intro')}
          </p>
          <ReadFrom onSetUp={setMailDialog} />
        </div>
        <div className="flex shrink-0 flex-wrap items-start gap-2">
          {unclassified > 0 && (
            <AgentButton action="review-replies" primary>
              {t('review')}
            </AgentButton>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => poll.mutate()}
            disabled={poll.isPending}
            className="active:translate-y-px"
          >
            <ArrowsClockwiseIcon className={cn(poll.isPending && 'animate-spin')} />
            <BusyLabel busy={poll.isPending} busyText={t('reading')} text={t('poll')} />
          </Button>
        </div>
      </div>

      <div className="mb-4 space-y-3 empty:hidden">
        {resolved && (
          <ResolvedNotice
            key={resolved.replyId}
            resolved={resolved}
            onClose={() => setResolved(null)}
            onUndone={() => {
              setSelectedId(resolved.replyId)
              setResolved(null)
            }}
          />
        )}
        {poll.data && <PollResult result={poll.data} onClose={() => poll.reset()} />}
        {poll.error && (
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm">
            {t('pollFailed', { error: errorMessage(poll.error) })}
          </p>
        )}
        {unclassified > 0 && (
          <p role="status" className="text-sm text-muted-foreground">
            {t('unclassified', { count: unclassified })}
          </p>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div {...filters.group} aria-label={t('filterAria')} className="flex flex-wrap gap-1">
          {FILTERS.map((f, i) => (
            <button
              key={f.value}
              type="button"
              {...filters.item(f.value, i)}
              className={cn(
                'flex items-baseline gap-2 rounded-md px-3 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filter === f.value
                  ? 'bg-foreground/[0.06] text-foreground dark:bg-foreground/10'
                  : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground',
              )}
            >
              {t(`filters.${f.value}`)}
              <span className="tabular text-xs font-medium">{countFor(f)}</span>
            </button>
          ))}
        </div>
        {items.length > 0 && (
          <p role="group" className="hidden items-center gap-3 text-xs text-muted-foreground md:flex" aria-label={t('shortcuts.label')}>
            <span className="flex items-center gap-1"><Kbd>J</Kbd><Kbd>K</Kbd> {t('shortcuts.move')}</span>
            <span className="flex items-center gap-1"><Kbd>A</Kbd> {t('shortcuts.accept')}</span>
            <span className="flex items-center gap-1"><Kbd>I</Kbd> {t('shortcuts.ignore')}</span>
          </p>
        )}
      </div>

      {isPending ? (
        <ListSkeleton />
      ) : isError ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : data.replies.length === 0 ? (
        <section className="rounded-xl border bg-card">
          <EmptyState
            icon={<EnvelopeSimpleIcon className="size-6" weight="duotone" />}
            title={t('noneTitle')}
            action={
              mail.reading.length === 0 && (
                <Button onClick={() => setMailDialog(repliesDialog(mail.sources))}>{t('connect')}</Button>
              )
            }
          >
            {mail.reading.length > 0 ? t('noneBodyReading') : t('noneBody')}
          </EmptyState>
        </section>
      ) : items.length === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">{t('noneFiltered')}</p>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <section className="overflow-hidden rounded-xl border bg-card">
            <ul aria-label={t('list')} className="divide-y">
              {groups.map((group) => (
                <ReplyGroup
                  key={group[0].reply_id}
                  items={group}
                  selectedId={selected?.reply_id}
                  onSelect={setSelectedId}
                />
              ))}
            </ul>
          </section>
          {selected && <ReplyDetail key={selected.reply_id} item={selected} onResolved={setResolved} />}
        </div>
      )}
      <MailboxDialog state={mailDialog} onClose={() => setMailDialog(null)} />
    </div>
  )
}
