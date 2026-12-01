import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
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

const MAIN_FIELDS = ['text', 'name', 'title', 'language']

/** Un elemento entero (una experiencia nueva, un logro que se quita) en palabras. */
function ItemValue({ value, path, say, locale }: { value: unknown; path: string[]; say: Say; locale: string }) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return <p className="break-words whitespace-pre-wrap">{valueText(path, value, say, locale)}</p>
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([key, v]) => key !== 'id' && v !== null && v !== '' && v !== false && !(Array.isArray(v) && v.length === 0),
  )
  const text = (v: unknown): string => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const record = v as Record<string, unknown>
      const main = MAIN_FIELDS.map((key) => record[key]).find((x) => x)
      if (main !== undefined) return text(main)
      return Object.values(record).filter(Boolean).map(String).join(' / ')
    }
    return String(v)
  }
  return (
    <dl className="space-y-0.5">
      {entries.map(([key, v]) => (
        <div key={key} className="flex flex-wrap gap-x-1.5">
          <dt className="text-muted-foreground">{fieldLabel([key], say, (code) => code)}:</dt>
          <dd className="min-w-0 break-words whitespace-pre-wrap">
            {Array.isArray(v) && v.some((x) => x && typeof x === 'object') ? (
              <ul className="list-disc pl-4">
                {v.map((x, index) => (
                  <li key={index}>{text(x)}</li>
                ))}
              </ul>
            ) : typeof v === 'object' && !Array.isArray(v) ? (
              text(v)
            ) : (
              valueText([key], v, say, locale)
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

type DecideProps = {
  decisions?: ChangeDecisions
  onDecide?: (id: string, decision: ChangeDecision) => void
}

/** «Aceptar» · «Editar» · «Descartar» de un cambio. */
function Controls({ change, decision, onDecide, onEdit }: { change: ProposalChange; decision: ChangeDecision; onDecide: (d: ChangeDecision) => void; onEdit: () => void }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.proposal' })
  return (
    <div className="flex flex-wrap gap-1">
      <Button type="button" size="xs" variant={decision.accept ? 'default' : 'outline'} aria-pressed={decision.accept} onClick={() => onDecide({ ...decision, accept: true })}>
        {t('accept')}
      </Button>
      {change.editable && (
        <Button type="button" size="xs" variant="outline" onClick={onEdit}>
          {t('edit')}
        </Button>
      )}
      <Button type="button" size="xs" variant={decision.accept ? 'outline' : 'default'} aria-pressed={!decision.accept} onClick={() => onDecide({ accept: false })}>
        {t('reject')}
      </Button>
    </div>
  )
}

function ChangeRow({ change, say, locale, decision, onDecide }: { change: ProposalChange; say: Say; locale: string; decision?: ChangeDecision; onDecide?: (d: ChangeDecision) => void }) {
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
  const discarded = decision ? !decision.accept : false
  return (
    <li className={cn('space-y-1', discarded && 'opacity-60')}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-xs font-medium">
          {label}
          {noun !== 'entry' && change.kind !== 'modified' && <span className="text-muted-foreground"> · {t(`kind.${change.kind}`)}</span>}
          {edited !== undefined && <span className="text-muted-foreground"> · {t('editedMark')}</span>}
        </p>
        {decision && onDecide && !editing && (
          <Controls
            change={change}
            decision={decision}
            onDecide={onDecide}
            onEdit={() => {
              setDraft(String(after ?? ''))
              setEditing(true)
            }}
          />
        )}
      </div>
      {editing && onDecide ? (
        <form
          className="space-y-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (!draft.trim()) return
            onDecide({ accept: true, value: draft.trim() === String(change.after ?? '').trim() ? undefined : draft.trim() })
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
        <p className="break-words">
          <del className="text-destructive">{valueText(keys, change.before, say, locale)}</del>
          {' → '}
          <ins className="bg-primary/15 no-underline">{valueText(keys, after, say, locale)}</ins>
        </p>
      ) : (
        <div className={cn('rounded-md border px-2 py-1', change.kind === 'added' ? 'bg-primary/10' : 'bg-destructive/5 text-muted-foreground line-through')}>
          <ItemValue value={change.kind === 'added' ? after : change.before} path={keys} say={say} locale={locale} />
        </div>
      )}
    </li>
  )
}

/** Las skills y los valores de una lista, como chips: añadidas en verde, quitadas tachadas. */
function Chips({ changes, say, locale, decisions, onDecide }: { changes: ProposalChange[]; say: Say; locale: string } & DecideProps) {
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
  return (
    <li className="space-y-1">
      <p className="text-xs font-medium">{label}</p>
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
 * sin ids ni YAML. Con `decisions` y `onDecide`, cada uno se acepta, se edita o se descarta.
 */
export function ProposalChanges({ changes, decisions, onDecide }: { changes: readonly ProposalChange[] } & DecideProps) {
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
                  <Chips key={row[0].id} changes={row} say={say} locale={locale} decisions={decisions} onDecide={onDecide} />
                ) : (
                  <ChangeRow
                    key={row.id}
                    change={row}
                    say={say}
                    locale={locale}
                    decision={decisions?.[row.id]}
                    onDecide={onDecide ? (decision) => onDecide(row.id, decision) : undefined}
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
