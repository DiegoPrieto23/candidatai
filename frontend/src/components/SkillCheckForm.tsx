import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PromptView, Schemas } from '@/api/client'
import { useAnswerPrompt, usePromptAnswerFailure } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Combobox, type ComboboxOption } from '@/components/ui/combobox'
import { SuggestInput } from '@/components/ui/suggest-input'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type SkillAnswer = 'yes' | 'basic' | 'no'
type SkillLevel = 'F' | 'C+' | 'C' | 'B'
const ANSWERS: SkillAnswer[] = ['yes', 'basic', 'no']
const LEVELS: SkillLevel[] = ['F', 'C+', 'C', 'B']

// Fase 54.3: con «Sí», el nivel (obligatorio), la categoría y dónde se usó; se guardan en el perfil.
type SkillReply = Schemas['SkillAnswerIn']
type Skill = NonNullable<PromptView['skills']>[number]

function initial(skills: Skill[], saved?: Record<string, SkillReply>): Record<string, SkillReply> {
  const start: Record<string, SkillReply> = {}
  for (const skill of skills) {
    // Marcada «La tengo»: ya se sabe que es un «Sí», solo falta su nivel.
    if (skill.have_marked) start[skill.key] = { answer: 'yes', category: skill.category ?? undefined }
  }
  return { ...start, ...saved }
}

function complete(reply: SkillReply | undefined): boolean {
  return reply !== undefined && (reply.answer !== 'yes' || Boolean(reply.level))
}

/** Lo que va al servidor: sin campos vacíos ni detalle fuera del «Sí». */
function payload(picked: Record<string, SkillReply>): Record<string, SkillReply> {
  return Object.fromEntries(
    Object.entries(picked).map(([key, reply]) => [
      key,
      reply.answer === 'yes'
        ? {
            answer: 'yes',
            level: reply.level,
            ...(reply.category?.trim() ? { category: reply.category.trim() } : {}),
            ...(reply.used_in ? { used_in: reply.used_in } : {}),
          }
        : { answer: reply.answer },
    ]),
  )
}

/** «Empresa · logro» en dos líneas; un proyecto, solo su nombre. */
function targetOption(target: NonNullable<PromptView['skill_targets']>[number]): ComboboxOption {
  const cut = target.kind === 'achievement' ? target.label.indexOf(' · ') : -1
  if (cut < 0) return { value: target.id, label: target.label }
  return { value: target.id, label: target.label.slice(0, cut), description: target.label.slice(cut + 3) }
}

/** Nivel, categoría y dónde se usó, en la misma tarjeta, al contestar «Sí». */
function YesDetails({
  skill,
  reply,
  prompt,
  disabled,
  onChange,
}: {
  skill: Skill
  reply: SkillReply
  prompt: PromptView
  disabled: boolean
  onChange: (change: Partial<SkillReply>) => void
}) {
  const { t } = useTranslation('prompts', { keyPrefix: 'skillCheck' })
  const listId = `skill-categories-${prompt.id}`
  const usedInId = `${listId}-${skill.key}-used-in`
  return (
    <div className="grid gap-2 rounded-md bg-muted/40 p-2">
      <div className="grid gap-1">
        <span id={`${listId}-${skill.key}-level`} className="text-xs font-medium">
          {t('level')}
        </span>
        <div role="radiogroup" aria-labelledby={`${listId}-${skill.key}-level`} className="grid grid-cols-4 gap-1.5">
          {LEVELS.map((level) => (
            <Button
              key={level}
              type="button"
              size="sm"
              role="radio"
              aria-checked={reply.level === level}
              aria-label={t(`levels.${level}`)}
              title={t(`levels.${level}`)}
              variant={reply.level === level ? 'default' : 'outline'}
              disabled={disabled}
              onClick={() => onChange({ level })}
            >
              {level}
            </Button>
          ))}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1">
          <span className="text-xs font-medium">{t('category')}</span>
          <SuggestInput
            className="h-8"
            maxLength={60}
            value={reply.category ?? ''}
            suggestions={prompt.skill_categories ?? []}
            disabled={disabled}
            onValueChange={(category) => onChange({ category })}
          />
        </label>
        <div className="grid gap-1">
          <label htmlFor={usedInId} className="text-xs font-medium">
            {t('usedIn')}
          </label>
          <Combobox
            id={usedInId}
            className="h-8 bg-background"
            wide
            label={t('usedIn')}
            placeholder={t('usedInNone')}
            searchLabel={t('usedInSearch')}
            noMatch={(query) => t('usedInNoMatch', { query })}
            value={reply.used_in ?? ''}
            disabled={disabled}
            onChange={(value) => onChange({ used_in: value || undefined })}
            options={[
              { value: '', label: t('usedInNone') },
              ...(prompt.skill_targets ?? []).map(targetOption),
            ]}
          />
        </div>
      </div>
    </div>
  )
}

/**
 * La tanda de antes del CV (`ask_skills`, fase 49.2): cada skill que pide la oferta y el perfil no
 * respalda, con «Sí» / «Por encima» / «No», y las dudas del agente, con texto. La app guarda la
 * marca de «Habilidades por desarrollar» y, con «Sí» o «Por encima», el perfil (fase 54.3). Los nombres y requisitos salen de la
 * oferta: se pintan como texto plano.
 */
export function SkillCheckForm({ prompt, compact = false }: { prompt: PromptView; compact?: boolean }) {
  const { t } = useTranslation('prompts', { keyPrefix: 'skillCheck' })
  const answer = useAnswerPrompt()
  const failure = usePromptAnswerFailure(prompt.id)
  const skills = prompt.skills ?? []
  const doubts = prompt.doubts ?? []
  // Si el envío anterior falló, lo contestado sigue ahí (fase 52.3).
  const [picked, setPicked] = useState<Record<string, SkillReply>>(() => initial(skills, failure?.variables?.skillAnswers))
  const [texts, setTexts] = useState<string[]>(() => doubts.map((_, index) => failure?.variables?.doubtAnswers?.[index] ?? ''))
  const missing = skills.filter((skill) => !complete(picked[skill.key])).length
  const change = (key: string, update: Partial<SkillReply>) =>
    setPicked((current) => ({ ...current, [key]: { ...current[key], ...update } as SkillReply }))
  const choose = (skill: Skill, value: SkillAnswer) =>
    change(skill.key, value === 'yes' && !picked[skill.key]?.category ? { answer: value, category: skill.category ?? undefined } : { answer: value })
  const send = () =>
    answer.mutate({ promptId: prompt.id, outcome: 'done', skillAnswers: payload(picked), doubtAnswers: texts })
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
              {skill.have_marked ? (
                <p className="text-xs text-muted-foreground">{t('haveMarked')}</p>
              ) : (
                <div role="radiogroup" aria-label={skill.skill} className="flex flex-wrap gap-1.5">
                  {ANSWERS.map((value) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      role="radio"
                      aria-checked={picked[skill.key]?.answer === value}
                      variant={picked[skill.key]?.answer === value ? 'default' : 'outline'}
                      disabled={answer.isPending}
                      onClick={() => choose(skill, value)}
                    >
                      {t(`answers.${value}`)}
                    </Button>
                  ))}
                </div>
              )}
              {picked[skill.key]?.answer === 'yes' && (
                <YesDetails
                  skill={skill}
                  reply={picked[skill.key]}
                  prompt={prompt}
                  disabled={answer.isPending}
                  onChange={(update) => change(skill.key, update)}
                />
              )}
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
          {item.level ? ` · ${item.level}` : ''}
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
