import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckIcon } from '@phosphor-icons/react'
import type { PromptView } from '@/api/client'
import { useAnswerPrompt } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type Question = Omit<NonNullable<PromptView['questions']>[number], 'options'> & {
  options: NonNullable<NonNullable<PromptView['questions']>[number]['options']>
}
type Reply = { selected: string[]; text: string }

/** Una tanda (`questions`) o, si es la forma antigua, la pregunta con sus opciones de un clic. */
function questionsOf(prompt: PromptView): { questions: Question[]; batch: boolean } {
  if (prompt.questions && prompt.questions.length > 0)
    return { questions: prompt.questions.map((question) => ({ ...question, options: question.options ?? [] })), batch: true }
  return {
    questions: [
      {
        question: prompt.message,
        header: null,
        options: prompt.options.map((label) => ({ label, description: null, recommended: false })),
        multi_select: false,
      },
    ],
    batch: false,
  }
}

function done(reply: Reply): boolean {
  return reply.selected.length > 0 || reply.text.trim().length > 0
}

/** Las opciones de una pregunta como filas: radio o casilla, con su descripción y la recomendada. */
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
  const multi = question.multi_select
  return (
    <div role={multi ? 'group' : 'radiogroup'} aria-label={question.header ?? question.question} className="space-y-1">
      {question.options.map((option) => {
        const checked = reply.selected.includes(option.label)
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
              type={multi ? 'checkbox' : 'radio'}
              name={name}
              value={option.label}
              checked={checked}
              disabled={disabled}
              className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
              onChange={() =>
                onChange(
                  multi
                    ? checked
                      ? reply.selected.filter((label) => label !== option.label)
                      : [...reply.selected, option.label]
                    : [option.label],
                )
              }
            />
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
  const id = useId()
  const { questions, batch } = questionsOf(prompt)
  const [replies, setReplies] = useState<Reply[]>(() => questions.map(() => ({ selected: [], text: '' })))
  const missing = replies.filter((reply) => !done(reply)).length
  const pending = answer.isPending
  const update = (index: number, change: Partial<Reply>) =>
    setReplies((current) => current.map((reply, i) => (i === index ? { ...reply, ...change } : reply)))
  const submit = () => {
    if (missing > 0 || pending) return
    if (batch) {
      answer.mutate({
        promptId: prompt.id,
        outcome: 'done',
        questionAnswers: replies.map((reply) => ({ selected: reply.selected, text: reply.text.trim() })),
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
                    {batch && questions.length > 1 && done(reply) && <CheckIcon className="size-3.5 text-primary" weight="bold" aria-hidden />}
                    {question.header}
                  </span>
                )}
                <span className="block font-medium break-words whitespace-pre-wrap">{question.question}</span>
                {question.multi_select && <span className="block text-xs text-muted-foreground">{t('multi')}</span>}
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
              placeholder={question.options.length > 0 ? t('placeholderOther') : t('placeholder')}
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
      {answer.error && (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage(answer.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => answer.mutate({ promptId: prompt.id, outcome: 'skipped' })}>
          {skipLabel ?? t('skip')}
        </Button>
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
            {[...(item.selected ?? []), item.text].filter(Boolean).join(' · ') || t('noAnswer')}
          </dd>
        </div>
      ))}
    </dl>
  )
}
