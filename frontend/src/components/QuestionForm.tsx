import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckIcon } from '@phosphor-icons/react'
import type { PromptView } from '@/api/client'
import { useAnswerPrompt, usePromptAnswerFailure } from '@/api/queries'
import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type Question = Omit<NonNullable<PromptView['questions']>[number], 'options' | 'items'> & {
  options: NonNullable<NonNullable<PromptView['questions']>[number]['options']>
  items: string[]
}
/** `rows`: en una cuadrícula (`items`), la opción de cada fila («» sin elegir). */
type Reply = { selected: string[]; rows: string[]; text: string }

/** Una tanda (`questions`) o, si es la forma antigua, la pregunta con sus opciones de un clic. */
function questionsOf(prompt: PromptView): { questions: Question[]; batch: boolean } {
  if (prompt.questions && prompt.questions.length > 0)
    return { questions: prompt.questions.map((question) => ({ ...question, options: question.options ?? [], items: question.items ?? [] })), batch: true }
  return {
    questions: [
      {
        question: prompt.message,
        header: null,
        options: prompt.options.map((label) => ({ label, description: null, recommended: false })),
        multi_select: false,
        items: [],
        ranked: false,
      },
    ],
    batch: false,
  }
}

/** Lo que se envió la vez anterior, si falló; si no, todo en blanco. */
function previousReplies(
  questions: Question[],
  batch: boolean,
  sent: { answer?: string; questionAnswers?: { selected: string[]; rows?: string[]; text: string }[] } | null | undefined,
): Reply[] {
  return questions.map((question, index) => {
    const blankRows = question.items.map(() => '')
    if (batch) {
      const reply = sent?.questionAnswers?.[index]
      return { selected: reply?.selected ?? [], rows: reply?.rows ?? blankRows, text: reply?.text ?? '' }
    }
    // La forma antigua: una opción se elige con un clic; solo lo escrito se recupera.
    const answer = sent?.answer ?? ''
    return { selected: [], rows: blankRows, text: question.options.some((option) => option.label === answer) ? '' : answer }
  })
}

/** Contestada: con alguna opción o texto; una cuadrícula, con todas las filas elegidas o texto. */
function done(question: Question, reply: Reply): boolean {
  if (reply.text.trim().length > 0) return true
  return question.items.length > 0 ? reply.rows.every(Boolean) : reply.selected.length > 0
}

/**
 * Una cuadrícula (`items`): una fila por elemento (cada skill) y, en ella, las opciones como botones
 * (los niveles). Se elige una por fila con un clic y otro clic la quita. Encima, qué significa cada
 * opción, si el agente lo dice.
 */
function Grid({
  question,
  name,
  rows,
  disabled,
  onChange,
}: {
  question: Question
  name: string
  rows: string[]
  disabled: boolean
  onChange: (rows: string[]) => void
}) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  const set = (row: number, value: string) => onChange(rows.map((current, i) => (i === row ? value : current)))
  const legend = question.options.filter((option) => option.description)
  return (
    <div className="space-y-1.5">
      {legend.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {legend.map((option) => t('gridLegend', { label: option.label, description: option.description })).join(' · ')}
        </p>
      )}
      <div className="divide-y rounded-md border bg-card">
        {question.items.map((item, row) => (
          <div
            key={item}
            role="radiogroup"
            aria-label={item}
            className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2.5 py-1.5', disabled && 'pointer-events-none opacity-60')}
          >
            <span className="min-w-0 flex-1 break-words">{item}</span>
            <span className="flex shrink-0 gap-1">
              {question.options.map((option) => {
                const checked = rows[row] === option.label
                return (
                  <label
                    key={option.label}
                    title={option.description ?? undefined}
                    className={cn(
                      'min-w-9 cursor-pointer rounded-md border px-2 py-1 text-center text-xs font-semibold transition-colors',
                      'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                      checked ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent/60',
                    )}
                  >
                    <input
                      type="radio"
                      name={`${name}-r${row}`}
                      value={option.label}
                      checked={checked}
                      disabled={disabled}
                      aria-label={option.description ? `${option.label} (${option.description})` : option.label}
                      className="sr-only"
                      // Otro clic en la elegida la quita (un radio marcado no avisa con `onChange`).
                      onClick={checked ? () => set(row, '') : undefined}
                      onChange={() => set(row, option.label)}
                    />
                    {option.label}
                  </label>
                )
              })}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Las opciones de una pregunta como filas, con su descripción y la recomendada. Una sola: radio, que
 * se desmarca con otro clic (y una opción suelta, «Omitir esta historia», es una casilla). Varias:
 * casillas. Por orden (`ranked`): cada una marcada lleva su número, en el orden en que se marcan; al
 * quitar una, las demás se renumeran.
 */
function Options({
  question,
  name,
  reply,
  disabled,
  onChange,
}: {
  question: Question
  name: string
  reply: Reply
  disabled: boolean
  onChange: (selected: string[]) => void
}) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  const ranked = question.ranked === true
  const multi = question.multi_select || ranked
  // Una opción suelta se marca y se desmarca: una casilla, no un radio.
  const toggle = multi || question.options.length === 1
  const choose = (label: string, checked: boolean) =>
    onChange(
      checked
        ? reply.selected.filter((selected) => selected !== label)
        : multi
          ? [...reply.selected, label]
          : [label],
    )
  return (
    <div role={toggle ? 'group' : 'radiogroup'} aria-label={question.header ?? question.question} className="space-y-1">
      {question.options.map((option) => {
        const checked = reply.selected.includes(option.label)
        const rank = reply.selected.indexOf(option.label) + 1
        return (
          <label
            key={option.label}
            className={cn(
              'flex cursor-pointer items-start gap-2.5 rounded-md border bg-card px-2.5 py-2 transition-colors hover:bg-accent/60',
              'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              checked && 'border-primary bg-primary/5',
              disabled && 'pointer-events-none opacity-60',
            )}
          >
            <input
              type={toggle ? 'checkbox' : 'radio'}
              name={name}
              value={option.label}
              checked={checked}
              disabled={disabled}
              aria-label={ranked && checked ? t('rankedOption', { rank, label: option.label }) : undefined}
              className={cn('mt-0.5 size-4 shrink-0 accent-[var(--primary)]', ranked && 'sr-only')}
              // Un radio marcado no avisa con `onChange` al pulsarlo otra vez: el clic lo desmarca.
              onClick={toggle || !checked ? undefined : () => choose(option.label, true)}
              onChange={() => choose(option.label, checked)}
            />
            {ranked && (
              <span
                aria-hidden
                className={cn(
                  'tabular mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                  checked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40',
                )}
              >
                {checked ? rank : ''}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium break-words">{option.label}</span>
                {option.recommended && (
                  <span className="rounded bg-primary/10 px-1.5 py-px text-[0.6875rem] font-medium text-primary">{t('recommended')}</span>
                )}
              </span>
              {option.description && <span className="block text-xs break-words text-muted-foreground">{option.description}</span>}
            </span>
          </label>
        )
      })}
    </div>
  )
}

/**
 * Las preguntas del agente (`ask_user`), como en la terminal pero con mejor forma (fase 51.1): una
 * tanda de hasta 4, cada una con su etiqueta, opciones descritas (radio o casillas, la recomendada
 * marcada) y siempre un campo para escribir otra cosa; un solo «Enviar» al final. La forma antigua
 * (una pregunta con opciones de un clic) se contesta con un clic. Todo lo que escribe el agente es
 * texto plano.
 */
export function QuestionForm({ prompt, skipLabel, showQuestion }: { prompt: PromptView; skipLabel?: string; showQuestion: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  const answer = useAnswerPrompt()
  const failure = usePromptAnswerFailure(prompt.id)
  const id = useId()
  const { questions, batch } = questionsOf(prompt)
  // Si el envío anterior falló, lo contestado sigue ahí (fase 52.3).
  const [replies, setReplies] = useState<Reply[]>(() => previousReplies(questions, batch, failure?.variables))
  const missing = replies.filter((reply, index) => !done(questions[index], reply)).length
  const pending = answer.isPending
  const update = (index: number, change: Partial<Reply>) =>
    setReplies((current) => current.map((reply, i) => (i === index ? { ...reply, ...change } : reply)))
  const submit = () => {
    if (missing > 0 || pending) return
    if (batch) {
      answer.mutate({
        promptId: prompt.id,
        outcome: 'done',
        questionAnswers: replies.map((reply, index) =>
          questions[index].items.length > 0
            ? { selected: [], rows: reply.rows, text: reply.text.trim() }
            : { selected: reply.selected, text: reply.text.trim() },
        ),
      })
    } else {
      answer.mutate({ promptId: prompt.id, outcome: 'done', answer: replies[0].text.trim() || replies[0].selected[0] })
    }
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {questions.map((question, index) => {
        const reply = replies[index]
        const legacyChoices = !batch && question.options.length > 0
        return (
          <fieldset key={index} className="space-y-1.5">
            {(batch || showQuestion) && (
              <legend className="mb-1.5 w-full">
                {question.header && (
                  <span className="mb-0.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    {batch && questions.length > 1 && done(question, reply) && <CheckIcon className="size-3.5 text-primary" weight="bold" aria-hidden />}
                    {question.header}
                  </span>
                )}
                <span className="block font-medium break-words whitespace-pre-wrap">{question.question}</span>
                {question.items.length > 0 ? (
                  <span className="block text-xs text-muted-foreground">{t('grid')}</span>
                ) : question.ranked ? (
                  <span className="block text-xs text-muted-foreground">{t('ranked')}</span>
                ) : question.multi_select ? (
                  <span className="block text-xs text-muted-foreground">{t('multi')}</span>
                ) : (
                  batch && question.options.length > 1 && <span className="block text-xs text-muted-foreground">{t('single')}</span>
                )}
              </legend>
            )}
            {legacyChoices ? (
              // La forma antigua: un clic contesta.
              <div className="flex flex-wrap gap-1.5">
                {question.options.map((option) => (
                  <Button
                    key={option.label}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => answer.mutate({ promptId: prompt.id, outcome: 'done', answer: option.label })}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            ) : question.items.length > 0 ? (
              <Grid question={question} name={`${id}-q${index}`} rows={reply.rows} disabled={pending} onChange={(rows) => update(index, { rows })} />
            ) : (
              question.options.length > 0 && (
                <Options
                  question={question}
                  name={`${id}-q${index}`}
                  reply={reply}
                  disabled={pending}
                  onChange={(selected) => update(index, { selected })}
                />
              )
            )}
            <Textarea
              aria-label={questions.length > 1 ? t('otherFor', { question: question.header ?? index + 1 }) : t('label')}
              placeholder={question.items.length > 0 ? t('placeholderNote') : question.options.length > 0 ? t('placeholderOther') : t('placeholder')}
              value={reply.text}
              maxLength={20000}
              rows={question.options.length > 0 ? 1 : 4}
              className="min-h-9"
              onChange={(event) => update(index, { text: event.target.value })}
              onKeyDown={(event) => {
                // Con opciones, Intro envía cuando todo está contestado (Mayús+Intro, salto de
                // línea). Sin opciones la respuesta puede ser larga (un simulacro): Intro es salto
                // de línea y se envía con Ctrl+Intro.
                const long = question.options.length === 0
                if (event.key === 'Enter' && (long ? event.ctrlKey || event.metaKey : !event.shiftKey)) {
                  event.preventDefault()
                  submit()
                }
              }}
            />
            {question.options.length === 0 && <p className="text-xs text-muted-foreground">{t('ctrlEnter')}</p>}
          </fieldset>
        )
      })}
      {failure && (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage(failure.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Salta la tanda entera; lo que se quiera saltar de una pregunta se dice en su respuesta. */}
        <Hint text={t('skipHint')}>
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => answer.mutate({ promptId: prompt.id, outcome: 'skipped' })}>
            {skipLabel ?? t('skip', { count: questions.length })}
          </Button>
        </Hint>
        <span className="flex items-center gap-2">
          {batch && questions.length > 1 && missing > 0 && <span className="text-xs text-muted-foreground">{t('missing', { count: missing })}</span>}
          <Button type="submit" size="sm" disabled={pending || missing > 0}>
            {t('send')}
          </Button>
        </span>
      </div>
    </form>
  )
}

/** Lo contestado a una tanda, pregunta a pregunta. */
export function QuestionAnswered({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.prompt' })
  const answers = prompt.question_answers ?? []
  return (
    <dl className="space-y-1 text-xs">
      {answers.map((item, index) => (
        <div key={index}>
          <dt className="text-muted-foreground">{item.header ?? item.question}</dt>
          <dd className="break-words whitespace-pre-wrap">
            {[
              ...(item.rows ?? []).filter((row) => row.selected).map((row) => `${row.item}: ${row.selected}`),
              ...(item.ranked ? (item.selected ?? []).map((label, i) => `${i + 1}. ${label}`) : (item.selected ?? [])), item.text]
              .filter(Boolean)
              .join(' · ') || t('noAnswer')}
          </dd>
        </div>
      ))}
    </dl>
  )
}
