import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PromptView } from '@/api/client'
import { useAnswerPrompt, usePromptAnswerFailure } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type SkillAnswer = 'yes' | 'basic' | 'no'
const ANSWERS: SkillAnswer[] = ['yes', 'basic', 'no']

/**
 * La tanda de antes del CV (`ask_skills`, fase 49.2): cada skill que pide la oferta y el perfil no
 * respalda, con «Sí» / «Por encima» / «No», y las dudas del agente, con texto. La app guarda la
 * marca de «Habilidades por desarrollar» con la respuesta. Los nombres y requisitos salen de la
 * oferta: se pintan como texto plano.
 */
export function SkillCheckForm({ prompt, compact = false }: { prompt: PromptView; compact?: boolean }) {
  const { t } = useTranslation('prompts', { keyPrefix: 'skillCheck' })
  const answer = useAnswerPrompt()
  const failure = usePromptAnswerFailure(prompt.id)
  const skills = prompt.skills ?? []
  const doubts = prompt.doubts ?? []
  // Si el envío anterior falló, lo contestado sigue ahí (fase 52.3).
  const [picked, setPicked] = useState<Record<string, SkillAnswer>>(() => failure?.variables?.skillAnswers ?? {})
  const [texts, setTexts] = useState<string[]>(() => doubts.map((_, index) => failure?.variables?.doubtAnswers?.[index] ?? ''))
  const missing = skills.filter((skill) => !picked[skill.key]).length
  const send = () =>
    answer.mutate({ promptId: prompt.id, outcome: 'done', skillAnswers: picked, doubtAnswers: texts })
  const skip = () => answer.mutate({ promptId: prompt.id, outcome: 'skipped' })
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (missing === 0) send()
      }}
    >
      {skills.length > 0 && (
        <ul className={cn('space-y-2 overflow-y-auto', compact ? 'max-h-80' : 'max-h-96')}>
          {skills.map((skill) => (
            <li key={skill.key} className="space-y-1.5 rounded-md border bg-card p-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium break-words">{skill.skill}</span>
                <span className="text-xs text-muted-foreground">{t(`kind.${skill.kind}`)}</span>
              </div>
              {skill.requirement && (
                <p className="text-xs break-words text-muted-foreground">{t('fromRequirement', { text: skill.requirement })}</p>
              )}
              <div role="radiogroup" aria-label={skill.skill} className="flex flex-wrap gap-1.5">
                {ANSWERS.map((value) => (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    role="radio"
                    aria-checked={picked[skill.key] === value}
                    variant={picked[skill.key] === value ? 'default' : 'outline'}
                    disabled={answer.isPending}
                    onClick={() => setPicked((current) => ({ ...current, [skill.key]: value }))}
                  >
                    {t(`answers.${value}`)}
                  </Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {doubts.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t('doubtsTitle')}</p>
          {doubts.map((doubt, index) => (
            <label key={index} className="block space-y-1">
              <span className="block text-sm break-words whitespace-pre-line">{doubt}</span>
              <Textarea
                value={texts[index] ?? ''}
                maxLength={2000}
                rows={2}
                placeholder={t('doubtPlaceholder')}
                onChange={(event) => setTexts((current) => current.map((text, i) => (i === index ? event.target.value : text)))}
              />
            </label>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t('marks')}</p>
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(failure.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={answer.isPending} onClick={skip}>
          {t('inTerminal')}
        </Button>
        <div className="flex items-center gap-2">
          {missing > 0 && <span className="text-xs text-muted-foreground">{t('missing', { count: missing })}</span>}
          <Button type="submit" size="sm" disabled={answer.isPending || missing > 0}>
            {t('send')}
          </Button>
        </div>
      </div>
    </form>
  )
}

/** Lo contestado a la tanda, para la tarjeta ya cerrada. */
export function SkillCheckAnswered({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('prompts', { keyPrefix: 'skillCheck' })
  if (!prompt.skill_answers) return null
  return (
    <ul className="space-y-0.5 text-xs text-muted-foreground">
      {prompt.skill_answers.map((item) => (
        <li key={item.key}>
          {item.skill}: {t(`answered.${item.answer}`)}
        </li>
      ))}
      {(prompt.doubt_answers ?? [])
        .filter((item) => item.answer)
        .map((item) => (
          <li key={item.doubt} className="break-words">
            {item.doubt} → {item.answer}
          </li>
        ))}
    </ul>
  )
}
