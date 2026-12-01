/**
 * «Mi perfil › Historial»: una fila por acción (una importación desde un CV, una ejecución del
 * agente, unos guardados seguidos, deshacer…), con cuándo, qué fue y qué bloques cambió. Se despliega
 * con los cambios en texto normal, «Antes → Ahora», agrupados con los títulos del editor. Se puede
 * volver a como quedó el perfil tras la acción, entero o solo una sección (como una versión nueva, que
 * se deshace), y el diff de texto de siempre queda plegado al final, para quien lo quiera.
 */
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowCounterClockwiseIcon, ArrowsDownUpIcon, CaretRightIcon, MinusIcon, PencilSimpleIcon, PlusIcon } from '@phosphor-icons/react'
import { useProfileActionChanges, useProfileHistory, useRestoreProfileAction, useUndoProfile } from '@/api/queries'
import type { Schemas } from '@/api/client'
import { Hint } from '@/components/Hint'
import { ReadableValue } from '@/components/ReadableValue'
import { ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { codeName } from '@/lib/codes'
import { errorMessage } from '@/lib/errors'
import { blockTitle, byBlock, fieldLabel, valueText, versionSummary, versionWhen, type FieldChange, type ItemChange, type Say } from '@/lib/historyText'
import { intlLocale } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useProfileState } from './editor'

type ActionEntry = Schemas['ActionEntry']
type Block = ItemChange['block']
type RestoreTarget = { entry: ActionEntry; when: string; blocks: string[]; only?: Block }

/** Más elementos que estos en un bloque, y el resto se pliega. */
const SHOWN = 5

const ADDED = 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
const REMOVED = 'bg-red-50 text-red-800 line-through decoration-1 dark:bg-red-950/50 dark:text-red-300'

function useSay(): { say: Say; locale: string } {
  const { t } = useTranslation('profileEditor')
  // Las claves se arman en `historyText` (`history.fields.${key}`): sin el tipo estricto de i18next.
  const translate = t as unknown as (key: string, values?: Record<string, unknown>) => string
  return { say: (key, values) => String(translate(key, values)), locale: intlLocale() }
}

function KindTag({ kind }: { kind: ItemChange['kind'] }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history.kinds' })
  const Icon = { added: PlusIcon, removed: MinusIcon, changed: PencilSimpleIcon, moved: ArrowsDownUpIcon }[kind]
  const tone = kind === 'added' ? ADDED : kind === 'removed' ? 'bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-300' : 'bg-muted text-muted-foreground'
  return (
    <span className={cn('inline-flex items-center gap-1 rounded px-1.5 text-[11px] font-semibold', tone)}>
      <Icon className="size-3" weight="bold" aria-hidden />
      {t(kind)}
    </span>
  )
}

function Before({ children }: { children: ReactNode }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  return (
    <del className="text-red-700 decoration-1 dark:text-red-400">
      <span className="sr-only">{t('before')} </span>
      {children}
    </del>
  )
}

function After({ children }: { children: ReactNode }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  return (
    <ins className="text-emerald-700 no-underline dark:text-emerald-400">
      <span className="sr-only">{t('after')} </span>
      {children}
    </ins>
  )
}

function Chip({ text, added }: { text: string; added: boolean }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  const Icon = added ? PlusIcon : MinusIcon
  const Tag = added ? 'ins' : 'del'
  return (
    <Tag className={cn('mr-1 mb-1 inline-flex items-center gap-1 rounded px-1.5 text-[12.5px] no-underline', added ? ADDED : REMOVED)}>
      <Icon className="size-3" weight="bold" aria-hidden />
      <span className="sr-only">{t(added ? 'kinds.added' : 'kinds.removed')}: </span>
      {text}
    </Tag>
  )
}

function FieldRow({ field }: { field: FieldChange }) {
  const { say, locale } = useSay()
  const label = fieldLabel(field.path, say, (code) => codeName('region', code, locale))
  const text = (value: unknown) => valueText(field.path, value, say, locale)
  // Fase 53.4: un objeto (un texto bilingüe, una sección con elementos) se pinta legible, sin JSON.
  const shown = (value: unknown) =>
    value !== null && typeof value === 'object' && !(Array.isArray(value) && !value.some((v) => v !== null && typeof v === 'object')) ? (
      <div className="inline-block align-top">
        <ReadableValue value={value} path={field.path} say={say} locale={locale} />
      </div>
    ) : (
      text(value)
    )
  const chips = (field.added?.length ?? 0) + (field.removed?.length ?? 0) > 0
  const hasBefore = field.before !== null && field.before !== undefined
  const hasAfter = field.after !== null && field.after !== undefined
  return (
    <div className="grid gap-x-3 text-sm sm:grid-cols-[11rem_1fr]">
      <span className="text-muted-foreground">{label}</span>
      {/* Un `div`: un valor legible puede traer listas (fase 53.4). */}
      <div className="min-w-0 break-words">
        {chips ? (
          <>
            {field.added?.map((item) => <Chip key={`+${item}`} text={text(item)} added />)}
            {field.removed?.map((item) => <Chip key={`-${item}`} text={text(item)} added={false} />)}
          </>
        ) : (
          <>
            {hasBefore && <Before>{shown(field.before)}</Before>}
            {hasBefore && hasAfter && (
              <span className="mx-1.5 text-muted-foreground" aria-hidden>
                →
              </span>
            )}
            {hasAfter && <After>{shown(field.after)}</After>}
          </>
        )}
      </div>
    </div>
  )
}

function ChangeCard({ change }: { change: ItemChange }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  const title = change.within
    ? t(`within.${change.within}`, { parent: change.parent ?? '', defaultValue: t('withinOther', { parent: change.parent ?? '' }) })
    : change.label
  return (
    <div className="grid gap-1.5 rounded-lg border bg-card px-3 py-2">
      {(title || change.kind !== 'changed') && (
        <div className="flex flex-wrap items-baseline gap-2">
          {title && <span className="font-medium">{title}</span>}
          {/* Los logros se nombran por su experiencia: su texto va como etiqueta, si cabe. */}
          {change.within && change.label && change.kind === 'moved' && <span className="text-sm text-muted-foreground">{change.label}</span>}
          <KindTag kind={change.kind} />
        </div>
      )}
      {change.hidden && <p className="text-sm text-muted-foreground">{t('privateHidden')}</p>}
      {change.kind === 'moved' && change.position && (
        <div className="grid gap-x-3 text-sm sm:grid-cols-[11rem_1fr]">
          <span className="text-muted-foreground">{t('position')}</span>
          <span>
            <Before>{t('ordinal', { n: change.position[0] })}</Before>
            <span className="mx-1.5 text-muted-foreground" aria-hidden>
              →
            </span>
            <After>{t('ordinal', { n: change.position[1] })}</After>
          </span>
        </div>
      )}
      {change.fields?.map((field, i) => <FieldRow key={i} field={field} />)}
    </div>
  )
}

function BlockGroup({ title, changes, onRestore, blocked }: { title: string; changes: ItemChange[]; onRestore?: () => void; blocked: boolean }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  const [all, setAll] = useState(false)
  const shown = all ? changes : changes.slice(0, SHOWN)
  const rest = changes.length - SHOWN
  return (
    <section aria-label={title} className="grid gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {onRestore && (
          <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" disabled={blocked} aria-label={t('restoreBlockLabel', { block: title })} onClick={onRestore}>
            <ArrowCounterClockwiseIcon aria-hidden /> {t('restoreBlock')}
          </Button>
        )}
      </div>
      {shown.map((change, i) => (
        <ChangeCard key={i} change={change} />
      ))}
      {rest > 0 && (
        <button type="button" className="justify-self-start text-sm text-primary hover:underline" onClick={() => setAll((v) => !v)}>
          {all ? t('less') : t('more', { count: rest })}
        </button>
      )}
    </section>
  )
}

function ActionDetail({ entry, when, onRestore, blocked }: { entry: ActionEntry; when: string; onRestore: (blocks: string[], only?: Block) => void; blocked: boolean }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  const { say } = useSay()
  const detail = useProfileActionChanges(entry.id, true)
  const [technical, setTechnical] = useState(false)
  if (detail.isPending) return <Skeleton className="h-24" />
  if (detail.isError) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />
  const data = detail.data
  const restoreLabel = data.current ? t('isCurrent') : !data.restorable ? (data.restore_blocks.length ? t('notRestorable') : t('sameAsCurrent')) : null
  return (
    <div className="grid gap-4">
      {byBlock(data.changes).map(([block, changes]) => (
        <BlockGroup
          key={block}
          title={blockTitle(block, say)}
          changes={changes}
          blocked={blocked}
          // Solo una sección, si con ella cambia algo y no es la única que volvería.
          onRestore={data.restorable && data.restore_blocks.includes(block) && data.restore_blocks.length > 1 ? () => onRestore([block], block) : undefined}
        />
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        {data.technical_diff ? (
          <Button type="button" size="sm" variant="ghost" aria-expanded={technical} onClick={() => setTechnical((v) => !v)}>
            <CaretRightIcon className={cn('transition-transform', technical && 'rotate-90')} aria-hidden />
            {technical ? t('hideTechnical') : t('technical')}
          </Button>
        ) : (
          <span />
        )}
        {restoreLabel ? (
          <span className="text-xs text-muted-foreground">{restoreLabel}</span>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled={blocked} aria-label={`${t('restore')} (${when})`} onClick={() => onRestore(data.restore_blocks)}>
            {t('restore')}
          </Button>
        )}
      </div>
      {technical && (
        <pre aria-label={t('technicalLabel')} className="max-h-96 overflow-auto rounded-md bg-muted/50 p-3 font-mono text-xs leading-relaxed">
          {data.technical_diff}
        </pre>
      )}
    </div>
  )
}

function ActionRow({ entry, open, onToggle, onRestore, blocked }: { entry: ActionEntry; open: boolean; onToggle: () => void; onRestore: (target: RestoreTarget) => void; blocked: boolean }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  const { say, locale } = useSay()
  const when = versionWhen(entry.updated_at, say, locale)
  const inline = versionWhen(entry.updated_at, say, locale, { inline: true })
  const summary = versionSummary(entry, say)
  return (
    <Collapsible open={open} onOpenChange={onToggle} asChild>
      <li className={cn(open && 'bg-muted/30')}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="grid w-full grid-cols-[14px_1fr_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-left sm:grid-cols-[14px_9.5rem_1fr_auto]"
          >
            <CaretRightIcon className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')} weight="bold" aria-hidden />
            <span className="font-medium whitespace-nowrap">
              {when}
              {entry.current && <span className="ml-1.5 text-xs font-semibold text-primary">{t('current')}</span>}
            </span>
            <span className="col-start-2 row-start-2 truncate text-xs text-muted-foreground sm:col-start-3 sm:row-start-1" title={summary}>
              {summary}
            </span>
            {entry.kind !== 'unknown' ? (
              <span className="col-start-3 row-start-1 justify-self-end rounded-full bg-accent px-2 text-[11.5px] whitespace-nowrap text-accent-foreground sm:col-start-4">
                {t(`action.${entry.kind}`)}
              </span>
            ) : (
              <span />
            )}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="px-4 pb-4 sm:pl-11">
          {open && <ActionDetail entry={entry} when={when} blocked={blocked} onRestore={(blocks, only) => onRestore({ entry, when: inline, blocks, only })} />}
        </CollapsibleContent>
      </li>
    </Collapsible>
  )
}

function RestoreDialog({ target, onClose, onDone }: { target: RestoreTarget | null; onClose: () => void; onDone: (message: string) => void }) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  const { say } = useSay()
  const { state } = useProfileState()
  const restore = useRestoreProfileAction()
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    setError(null)
    onClose()
  }
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        {target && (
          <>
            <DialogHeader>
              <DialogTitle>{target.only ? t('confirmBlockTitle', { block: blockTitle(target.only, say), when: target.when }) : t('confirmTitle', { when: target.when })}</DialogTitle>
              <DialogDescription>{target.only ? t('confirmOnly') : t('confirmBlocks')}</DialogDescription>
            </DialogHeader>
            {target.only ? null : target.blocks.length ? (
              <ul className="ml-5 list-disc text-sm">
                {target.blocks.map((block) => (
                  <li key={block}>{blockTitle(block as ItemChange['block'], say)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm">{t('confirmInternal')}</p>
            )}
            {/* El historial no enseña la cifra: que no se cambie sin decirlo. */}
            {target.blocks.includes('private') && <p className="text-sm">{t('confirmPrivate')}</p>}
            <p className="text-xs text-muted-foreground">{t('confirmNote')}</p>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close}>
                {t('cancel')}
              </Button>
              <Button
                type="button"
                disabled={restore.isPending}
                onClick={() => {
                  setError(null)
                  restore.mutate(
                    { id: target.entry.id, fileHash: state.file_hash ?? null, blocks: target.only ? [target.only] : undefined },
                    {
                      onSuccess: () => {
                        onDone(target.only ? t('restoredBlock', { block: blockTitle(target.only, say), when: target.when }) : t('restored', { when: target.when }))
                        close()
                      },
                      onError: (e) => setError(errorMessage(e)),
                    },
                  )
                }}
              >
                {target.only ? t('restoreBlock') : t('restore')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function HistoryTab() {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'history' })
  const { state, dirtyBlocks } = useProfileState()
  const dirty = dirtyBlocks.size > 0
  const history = useProfileHistory()
  const undo = useUndoProfile()
  const [message, setMessage] = useState<string | null>(null)
  // Abiertas a mano; la actual empieza abierta (`toggled` la cierra).
  const [toggled, setToggled] = useState<ReadonlySet<number>>(new Set())
  const [target, setTarget] = useState<RestoreTarget | null>(null)
  const entries = history.data?.pages.flatMap((page) => page.actions) ?? []
  const isOpen = (entry: ActionEntry) => entry.current !== toggled.has(entry.id)
  const toggle = (id: number) =>
    setToggled((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return (
    <section aria-labelledby="profile-history" className="grid gap-3 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="profile-history" className="flex items-center gap-1.5 font-semibold">
          {t('title')}
          <Hint text={t('hint')} label={t('title')} />
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{dirty ? t('saveFirst') : t('copies', { count: state.undo_available })}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={state.undo_available === 0 || undo.isPending || dirty}
            onClick={() => {
              setMessage(null)
              undo.mutate(state.file_hash ?? null, {
                onSuccess: () => setMessage(t('undone')),
                onError: (e) => setMessage(errorMessage(e)),
              })
            }}
          >
            <ArrowCounterClockwiseIcon /> {t('undo')}
          </Button>
        </div>
      </div>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {history.isPending ? (
        <Skeleton className="h-40" />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => history.refetch()} />
      ) : (
        <ul aria-label={t('listLabel')} className="divide-y overflow-hidden rounded-lg border">
          {entries.map((entry) => (
            <ActionRow key={entry.id} entry={entry} open={isOpen(entry)} onToggle={() => toggle(entry.id)} blocked={dirty} onRestore={setTarget} />
          ))}
        </ul>
      )}
      {history.hasNextPage && (
        <Button type="button" size="sm" variant="ghost" className="justify-self-center" disabled={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
          {t('older')}
        </Button>
      )}
      <RestoreDialog
        target={target}
        onClose={() => setTarget(null)}
        onDone={(text) => {
          setMessage(text)
          setToggled(new Set())
        }}
      />
    </section>
  )
}
