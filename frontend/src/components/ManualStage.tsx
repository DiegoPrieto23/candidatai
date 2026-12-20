import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRightIcon, CaretDownIcon, ProhibitIcon, XIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { ApplicationChannel, ManualTarget, Stage } from '@/api/client'
import { useUndoMoveJobs } from '@/api/queries'
import { StageBadge } from '@/components/StageBadge'
import { BusyLabel } from '@/components/StableLabel'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import { DatePicker } from '@/components/ui/date-time-picker'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { errorMessage } from '@/lib/errors'
import { CHANNEL_LABEL } from '@/lib/labels'
import { type MoveScope, type Notice, SENDS, scopeCount, targetsFor, useTargetLabel } from '@/lib/manualStage'
import { toLocalDateInput } from '@/lib/time'
import { cn } from '@/lib/utils'

/**
 * Cambio manual de etapa (fase 56), sin el agente: la etiqueta de etapa como selector, el diálogo
 * de la fecha de envío y el aviso con «Deshacer». El estado y la llamada, en `useManualStage`.
 */

/** Destinos que cierran después de enviarla y destinos que piden la fecha de envío. */
export type CloseTarget = 'rejected' | 'withdrawn'
type SendTarget = 'applied' | 'in_process'
const CHANNELS: readonly ApplicationChannel[] = ['portal_manual', 'linkedin_manual', 'email', 'ats_form']

/** La etiqueta de etapa con su menú de destinos. El clic no sube a la fila (que abre la ficha). */
export function StageMenu({
  stage,
  title,
  onMove,
  className,
}: {
  stage: Stage | null
  title: string
  onMove: (target: ManualTarget) => void
  className?: string
}) {
  const { t } = useTranslation('inbox')
  const label = useTargetLabel()
  const { forward, closing } = targetsFor(stage)
  if (!forward.length && !closing.length) return <StageBadge stage={stage} className={className} />
  return (
    <span onClick={(e) => e.stopPropagation()} className={cn('inline-flex', className)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('manual.changeStage', { title })}
            className="group/stage inline-flex items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <StageBadge
              stage={stage}
              className="gap-1 pr-1.5 transition-colors group-hover/stage:border-foreground/30"
              trailing={<CaretDownIcon aria-hidden className="size-3 opacity-70" />}
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56" onClick={(e) => e.stopPropagation()}>
          {forward.length > 0 && <DropdownMenuLabel className="text-xs text-muted-foreground">{t('manual.moveTo')}</DropdownMenuLabel>}
          {forward.map((target) => (
            <DropdownMenuItem key={target} onSelect={() => onMove(target)}>
              <ArrowRightIcon className="text-muted-foreground" />
              {label(target)}
              {SENDS.includes(target) && <span className="ml-auto text-xs text-muted-foreground">{t('manual.asksDate')}</span>}
            </DropdownMenuItem>
          ))}
          {forward.length > 0 && closing.length > 0 && <DropdownMenuSeparator />}
          {closing.map((target) => (
            <DropdownMenuItem key={target} onSelect={() => onMove(target)}>
              <ProhibitIcon className="text-muted-foreground" />
              {target === 'discarded' ? t('quick.discard') : t(`manual.close.${target as CloseTarget}`)}
            </DropdownMenuItem>
          ))}
          {stage !== 'closed' && (
            <p className="max-w-64 px-2 pt-2 pb-1 text-xs leading-snug text-muted-foreground">{t('manual.agentStages')}</p>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

export function SentDialog({
  pending,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  pending: { target: ManualTarget; scope: MoveScope } | null
  busy: boolean
  error: string | null
  onCancel: () => void
  onConfirm: (sentOn: string, channel: ApplicationChannel | null) => void
}) {
  return (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-md">
        {pending && <SentForm pending={pending} busy={busy} error={error} onCancel={onCancel} onConfirm={onConfirm} />}
      </DialogContent>
    </Dialog>
  )
}

function SentForm({
  pending,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  pending: { target: ManualTarget; scope: MoveScope }
  busy: boolean
  error: string | null
  onCancel: () => void
  onConfirm: (sentOn: string, channel: ApplicationChannel | null) => void
}) {
  const { t } = useTranslation('inbox')
  const [today] = useState(() => toLocalDateInput(new Date()))
  const [sentOn, setSentOn] = useState(today)
  const [channel, setChannel] = useState<string>('')
  const count = scopeCount(pending.scope)
  const future = sentOn > today
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!sentOn || future) return
    onConfirm(sentOn, (channel || null) as ApplicationChannel | null)
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t(`manual.sent.title.${pending.target as SendTarget}`)}</DialogTitle>
        <DialogDescription>{t('manual.sent.body', { count })}</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="manual-sent-on">{t('manual.sent.date')}</Label>
        <DatePicker
          id="manual-sent-on"
          value={sentOn}
          onChange={setSentOn}
          required
          aria-invalid={future || undefined}
          aria-describedby={future ? 'manual-sent-future' : undefined}
        />
        {future && (
          <p id="manual-sent-future" className="text-xs text-destructive">
            {t('manual.sent.future')}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="manual-channel">
          {t('manual.sent.channel')} <span className="font-normal text-muted-foreground">{t('manual.sent.optional')}</span>
        </Label>
        <Choice
          id="manual-channel"
          value={channel}
          onChange={setChannel}
          placeholder={t('manual.sent.noChannel')}
          options={[{ value: '', label: t('manual.sent.noChannel') }, ...CHANNELS.map((value) => ({ value, label: CHANNEL_LABEL[value] }))]}
        />
      </div>
      <p className="rounded-lg bg-accent px-3 py-2 text-xs leading-relaxed text-accent-foreground">{t('manual.sent.outside')}</p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('manual.sent.cancel')}
        </Button>
        <Button type="submit" disabled={busy || !sentOn || future}>
          <BusyLabel busy={busy} busyText={t('manual.sent.saving')} text={t('manual.sent.confirm', { count })} />
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Cuánto se queda el aviso a la vista si no se toca. */
const NOTICE_MS = 10_000

export function MoveNotice({
  notice,
  error,
  onClose,
  onUndone,
}: {
  notice: Notice | null
  error: string | null
  onClose: () => void
  onUndone: (ids: number[]) => void
}) {
  const { t } = useTranslation('inbox')
  const label = useTargetLabel()
  const undo = useUndoMoveJobs()
  const [expanded, setExpanded] = useState(false)
  const [undoError, setUndoError] = useState<string | null>(null)
  const [kept, setKept] = useState<number>(0)
  const [hovered, setHovered] = useState(false)
  // Se cierra solo, salvo con el ratón encima, desplegado o con un error a la vista.
  const sticky = expanded || hovered || Boolean(undoError) || Boolean(error)
  useEffect(() => {
    if (!notice || sticky) return
    const id = setTimeout(onClose, NOTICE_MS)
    return () => clearTimeout(id)
  }, [notice, sticky, onClose])

  if (!notice && !error) return null

  const doUndo = async () => {
    if (!notice) return
    setUndoError(null)
    try {
      const result = await undo.mutateAsync(notice.result.change_id)
      setKept(result.kept.length)
      onUndone(result.restored)
    } catch (err) {
      setUndoError(errorMessage(err))
    }
  }

  let text: ReactNode = null
  if (notice) {
    const target = label(notice.result.target)
    if (notice.undone) text = kept ? t('manual.notice.undonePartly', { count: kept }) : t('manual.notice.undone')
    else if (notice.count === 1 && notice.title)
      text = (
        <>
          <span className="font-medium">{notice.title}</span> {t('manual.notice.movedOne', { target })}
        </>
      )
    else if (notice.count === 0) text = t('manual.notice.none')
    else text = t('manual.notice.moved', { count: notice.count, target })
  }
  const skipped = notice?.result.skipped ?? []
  const adjusted = notice?.result.adjusted.length ?? 0

  return (
    <div
      role="status"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="fixed bottom-6 left-6 z-50 w-[min(28rem,calc(100vw-3rem))] rounded-xl border bg-card px-4 py-3 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          {text && <p>{text}</p>}
          {notice && !notice.undone && skipped.length > 0 && (
            <p className="text-muted-foreground">
              {t('manual.notice.skipped', { count: skipped.length })}{' '}
              <button type="button" className="font-medium text-primary underline-offset-4 hover:underline" onClick={() => setExpanded((v) => !v)}>
                {expanded ? t('manual.notice.hideWhy') : t('manual.notice.why')}
              </button>
            </p>
          )}
          {notice && !notice.undone && adjusted > 0 && (
            <p className="text-xs text-muted-foreground">{t('manual.notice.adjusted', { count: adjusted })}</p>
          )}
          {error && <p className="text-destructive">{t('quick.failed', { error })}</p>}
          {undoError && <p className="text-destructive">{t('quick.failed', { error: undoError })}</p>}
        </div>
        {notice && !notice.undone && notice.count > 0 && (
          <Button variant="ghost" size="xs" disabled={undo.isPending} onClick={() => void doUndo()}>
            {t('quick.undo')}
          </Button>
        )}
        <button type="button" onClick={onClose} className="mt-0.5 text-muted-foreground hover:text-foreground" aria-label={t('quick.closeNotice')}>
          <XIcon className="size-4" />
        </button>
      </div>
      {expanded && (
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto border-t pt-2 text-xs">
          {skipped.map((item) => (
            <li key={item.job_id} className="flex gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">{item.title ?? `#${item.job_id}`}</span>
              <span className="shrink-0 text-muted-foreground">{t(`manual.skip.${item.reason}`)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
