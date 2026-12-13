import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircleIcon, XCircleIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ReadableValue } from '@/components/ReadableValue'
import { fieldLabel, valueText, type Say } from '@/lib/historyText'
import { keysOf, nestedLabel, nounOf, pathOf, type ChangeDecision, type ChangeDecisions, type ProposalChange } from '@/lib/proposalChanges'
import { afterParts, beforeParts, wordDiff, type WordPart } from '@/lib/wordDiff'
import { cn } from '@/lib/utils'

/** Agrupados por sección y elemento, en el orden en que llegan. */
function groups(changes: readonly ProposalChange[]): [string, ProposalChange[]][] {
  const found = new Map<string, ProposalChange[]>()
  for (const change of changes) {
    const key = JSON.stringify([change.section, change.item ?? null])
    found.set(key, [...(found.get(key) ?? []), change])
  }
  return [...found]
}

function Words({ parts, label }: { parts: WordPart[]; label: string }) {
  return (
    <p aria-label={label} className="break-words whitespace-pre-wrap">
      {parts.map((part, index) =>
        part.op === 'add' ? (
          <ins key={index} className="rounded-sm bg-primary/15 text-foreground no-underline">
            {part.text}
          </ins>
        ) : part.op === 'del' ? (
          <del key={index} className="rounded-sm bg-destructive/10 text-destructive">
            {part.text}
          </del>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </p>
  )
}

/** Un texto antes y después, uno debajo del otro, con las palabras cambiadas resaltadas. */
function TextDiff({ before, after }: { before: string; after: string }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const parts = wordDiff(before, after)
  return (
    <div className="space-y-1">
      <div className="rounded-md border border-dashed px-2 py-1 text-muted-foreground">
        <span className="text-[0.7rem] font-semibold tracking-wide uppercase">{t('before')}</span>
        <Words parts={beforeParts(parts)} label={t('before')} />
      </div>
      <div className="rounded-md border bg-card px-2 py-1">
        <span className="text-[0.7rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('after')}</span>
        <Words parts={afterParts(parts)} label={t('after')} />
      </div>
    </div>
  )
}

/** Un elemento entero (una experiencia nueva, un logro que se quita) en palabras, sin JSON. */
function ItemValue({ value, path, say, locale }: { value: unknown; path: string[]; say: Say; locale: string }) {
  return (
    <div className="break-words">
      <ReadableValue value={value} path={path} say={say} locale={locale} />
    </div>
  )
}

type DecideProps = {
  decisions?: ChangeDecisions
  /** Cambia lo elegido sin darlo por contestado (marcar o desmarcar una chip). */
  onDecide?: (id: string, decision: ChangeDecision) => void
  /** Los ya contestados: se quedan en una línea. */
  answered?: ReadonlySet<string>
  /** Contesta uno o, en una lista de chips, todos los suyos a la vez. */
  onAnswer?: (decisions: ChangeDecisions) => void
  /** «Cambiar»: vuelve a dejarlos por contestar. */
  onReopen?: (ids: string[]) => void
}

/** Un cambio ya contestado: qué era, qué se decidió y «Cambiar». */
function AnsweredRow({ label, accepted, note, onReopen }: { label: string; accepted: boolean; note?: string; onReopen: () => void }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const Icon = accepted ? CheckCircleIcon : XCircleIcon
  return (
    <li className="flex items-center gap-1.5 text-xs">
      <Icon className={cn('size-4 shrink-0', accepted ? 'text-primary' : 'text-muted-foreground')} weight="fill" aria-hidden />
      <span className="shrink-0 font-medium">{t(accepted ? 'answeredAccepted' : 'answeredRejected')}</span>
      <span className={cn('min-w-0 flex-1 truncate text-muted-foreground', !accepted && 'line-through')}>{label}</span>
      {note && <span className="shrink-0 text-muted-foreground">{note}</span>}
      <Button type="button" size="xs" variant="ghost" aria-label={t('reopenLabel', { item: label })} onClick={onReopen}>
        {t('reopen')}
      </Button>
    </li>
  )
}

/** «Aceptar» · «Editar» · «Descartar» de un cambio sin contestar. */
function Controls({ canAccept = true, onAccept, onReject, onEdit }: { canAccept?: boolean; onAccept: () => void; onReject: () => void; onEdit?: () => void }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  return (
    <div className="flex flex-wrap gap-1">
      <Button type="button" size="xs" disabled={!canAccept} onClick={onAccept}>
        {t('accept')}
      </Button>
      {onEdit && (
        <Button type="button" size="xs" variant="outline" onClick={onEdit}>
          {t('edit')}
        </Button>
      )}
      <Button type="button" size="xs" variant="outline" onClick={onReject}>
        {t('reject')}
      </Button>
    </div>
  )
}

type RowProps = {
  change: ProposalChange
  say: Say
  locale: string
  decision?: ChangeDecision
  answered?: boolean
  onAnswer?: (d: ChangeDecision) => void
  onReopen?: () => void
}

function ChangeRow({ change, say, locale, decision, answered, onAnswer, onReopen }: RowProps) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const keys = keysOf(change)
  const noun = nounOf(change)
  const label =
    noun === 'achievement'
      ? change.within === 'achievements' && change.field !== 'text'
        ? `${nestedLabel(change, (k, v) => String(t(k as never, v as never)))} · ${fieldLabel(keys.slice(-1), say, (c) => c)}`
        : t('achievement')
      : noun === 'entry'
        ? t(`kind.${change.kind}`)
        : keys.length > 0
          ? fieldLabel(keys, say, (c) => c)
          : change.section === 'headline' || change.section === 'summary' || change.field === 'context'
            ? ''
            : t(`sections.${change.section ?? ''}`, { defaultValue: change.section ?? '' })
  const edited = decision?.value
  const after = edited ?? change.after
  const strings = typeof change.before === 'string' && typeof after === 'string'
  // Fase 53.4: un objeto (un texto bilingüe, por ejemplo) se pinta legible, nunca en JSON.
  const inline = (value: unknown) =>
    value !== null && typeof value === 'object' ? (
      <div className="inline-block align-top">
        <ReadableValue value={value} path={keys} say={say} locale={locale} />
      </div>
    ) : (
      valueText(keys, value, say, locale)
    )
  if (decision && answered && onReopen) {
    // Contestado: en una línea, con lo bastante para reconocerlo (el texto o el campo).
    const shown = change.kind === 'removed' ? change.before : after
    const text = typeof shown === 'string' ? valueText(keys, shown, say, locale) : ''
    return (
      <AnsweredRow
        label={[label, text].filter(Boolean).join(': ') || t(`kind.${change.kind}`)}
        accepted={decision.accept}
        note={edited !== undefined ? t('editedMark') : undefined}
        onReopen={onReopen}
      />
    )
  }
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-xs font-medium">
          {label}
          {noun !== 'entry' && change.kind !== 'modified' && <span className="text-muted-foreground"> · {t(`kind.${change.kind}`)}</span>}
          {edited !== undefined && <span className="text-muted-foreground"> · {t('editedMark')}</span>}
        </p>
        {decision && onAnswer && !editing && (
          <Controls
            onAccept={() => onAnswer({ ...decision, accept: true })}
            onReject={() => onAnswer({ accept: false })}
            onEdit={
              change.editable
                ? () => {
                    setDraft(String(after ?? ''))
                    setEditing(true)
                  }
                : undefined
            }
          />
        )}
      </div>
      {editing && onAnswer ? (
        <form
          className="space-y-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (!draft.trim()) return
            onAnswer({ accept: true, value: draft.trim() === String(change.after ?? '').trim() ? undefined : draft.trim() })
            setEditing(false)
          }}
        >
          <Textarea aria-label={t('editLabel')} value={draft} rows={3} maxLength={5000} autoFocus onChange={(event) => setDraft(event.target.value)} />
          <div className="flex justify-end gap-1">
            <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" size="xs" disabled={!draft.trim()}>
              {t('editDone')}
            </Button>
          </div>
        </form>
      ) : change.kind === 'modified' && strings && !/^\d{4}-\d{2}$/.test(String(after)) && keys.at(-1) !== 'level' ? (
        <TextDiff before={change.before as string} after={after as string} />
      ) : change.kind === 'modified' ? (
        // Un `div` y no un `p`: un valor legible puede traer listas (fase 53.4).
        <div className="break-words">
          <del className="text-destructive">{inline(change.before)}</del>
          {' → '}
          <ins className="bg-primary/15 no-underline">{inline(after)}</ins>
        </div>
      ) : (
        <div className={cn('rounded-md border px-2 py-1', change.kind === 'added' ? 'bg-primary/10' : 'bg-destructive/5 text-muted-foreground line-through')}>
          <ItemValue value={change.kind === 'added' ? after : change.before} path={keys} say={say} locale={locale} />
        </div>
      )}
    </li>
  )
}

/** Las skills y los valores de una lista, como chips: añadidas en verde, quitadas tachadas. */
function Chips({ changes, say, locale, decisions, onDecide, answered, onAnswer, onReopen }: { changes: ProposalChange[]; say: Say; locale: string } & DecideProps) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const keys = keysOf(changes[0])
  const field = keys.length > 0 ? fieldLabel(keys, say, (c) => c) : t(`sections.${changes[0].section ?? ''}`, { defaultValue: '' })
  const label = changes[0].within ? `${nestedLabel(changes[0], (k, v) => String(t(k as never, v as never)))} · ${field}` : field
  const chipText = (change: ProposalChange) => {
    const value = change.kind === 'added' ? change.after : change.before
    if (value && typeof value === 'object') {
      const skill = value as { name?: string; level?: string }
      return skill.level ? `${skill.name ?? ''} · ${valueText(['level'], skill.level, say, locale)}` : String(skill.name ?? '')
    }
    return valueText(keys, value, say, locale)
  }
  const chosen = changes.filter((change) => decisions?.[change.id]?.accept)
  if (decisions && onReopen && changes.every((change) => answered?.has(change.id))) {
    const shown = chosen.length > 0 ? chosen : changes
    const items = shown.map((change) => `${change.kind === 'added' ? '+' : '−'} ${chipText(change)}`)
    return (
      <AnsweredRow
        label={[label, items.join(', ')].filter(Boolean).join(': ')}
        accepted={chosen.length > 0}
        note={chosen.length > 0 && chosen.length < changes.length ? t('answeredSome', { count: chosen.length, total: changes.length }) : undefined}
        onReopen={() => onReopen(changes.map((change) => change.id))}
      />
    )
  }
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-xs font-medium">{label}</p>
        {decisions && onAnswer && (
          <Controls
            canAccept={chosen.length > 0}
            onAccept={() => onAnswer(Object.fromEntries(changes.map((change) => [change.id, decisions[change.id]])))}
            onReject={() => onAnswer(Object.fromEntries(changes.map((change) => [change.id, { accept: false }])))}
          />
        )}
      </div>
      <ul className="flex flex-wrap gap-1">
        {changes.map((change) => {
          const decision = decisions?.[change.id]
          const text = chipText(change)
          const className = cn(
            'inline-flex items-center rounded-full border px-2 py-0.5 text-xs',
            change.kind === 'added' ? 'border-primary/40 bg-primary/10' : 'border-destructive/40 bg-destructive/5 text-destructive line-through',
            decision && !decision.accept && 'opacity-50',
          )
          return (
            <li key={change.id}>
              {decision && onDecide ? (
                <button
                  type="button"
                  className={className}
                  aria-pressed={decision.accept}
                  aria-label={String(t((decision.accept ? `chip.reject.${change.kind}` : `chip.accept.${change.kind}`) as never, { item: text } as never))}
                  title={t(decision.accept ? 'chip.titleReject' : 'chip.titleAccept')}
                  onClick={() => onDecide(change.id, { accept: !decision.accept })}
                >
                  {change.kind === 'added' ? '+ ' : '− '}
                  {text}
                </button>
              ) : (
                <span className={className}>
                  {change.kind === 'added' ? '+ ' : '− '}
                  {text}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </li>
  )
}

/**
 * Los cambios de una propuesta del perfil (fase 52.4) en lenguaje normal: por sección y elemento,
 * sin ids ni YAML. Con `decisions` y lo que los contesta, cada uno se acepta, se edita o se descarta
 * y, contestado, se queda en una línea con «Cambiar».
 */
export function ProposalChanges({ changes, decisions, onDecide, answered, onAnswer, onReopen }: { changes: readonly ProposalChange[] } & DecideProps) {
  const { t, i18n } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  const { t: tEditor } = useTranslation('profileEditor')
  const say: Say = (key, values) => String(tEditor(key as never, values as never))
  const locale = i18n.language
  return (
    <div className="space-y-2">
      {groups(changes).map(([key, list]) => {
        const first = list[0]
        const section = t(`sections.${first.section ?? ''}`, { defaultValue: first.section ?? '' })
        // Las chips de una misma lista, juntas.
        const chipGroups = new Map<string, ProposalChange[]>()
        const rows: (ProposalChange | ProposalChange[])[] = []
        for (const change of list) {
          if (!change.chip) {
            rows.push(change)
            continue
          }
          const chipKey = JSON.stringify(pathOf(change).slice(0, -1))
          const existing = chipGroups.get(chipKey)
          if (existing) existing.push(change)
          else {
            const group = [change]
            chipGroups.set(chipKey, group)
            rows.push(group)
          }
        }
        return (
          <section key={key} className="space-y-1.5 rounded-md border bg-card/60 p-2">
            <h4 className="text-xs font-semibold">
              {section}
              {first.item && <span className="font-normal text-muted-foreground"> › {first.item}</span>}
            </h4>
            <ul className="space-y-2 text-sm">
              {rows.map((row) =>
                Array.isArray(row) ? (
                  <Chips key={row[0].id} changes={row} say={say} locale={locale} decisions={decisions} onDecide={onDecide} answered={answered} onAnswer={onAnswer} onReopen={onReopen} />
                ) : (
                  <ChangeRow
                    key={row.id}
                    change={row}
                    say={say}
                    locale={locale}
                    decision={decisions?.[row.id]}
                    answered={answered?.has(row.id)}
                    onAnswer={onAnswer ? (decision) => onAnswer({ [row.id]: decision }) : undefined}
                    onReopen={onReopen ? () => onReopen([row.id]) : undefined}
                  />
                ),
              )}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
