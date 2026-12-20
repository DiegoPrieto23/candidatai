/**
 * «Qué cambiar en la carta» (fase 57.6), como «Qué corregir» del CV: el texto se guarda al pulsar el
 * botón del agente, que abre `correct-cover-letter` con solo el `job_id`; el agente lo lee después,
 * como dato. Las sugerencias van en el idioma de la carta.
 */
import { useState } from 'react'
import { InfoIcon, XIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useCancelLetterCorrection, useRequestLetterCorrection } from '@/api/queries'
import { AgentButton } from '@/components/AgentButton'
import { CorrectionSuggestions } from '@/components/CorrectionSuggestions'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useDocumentT } from '@/lib/documentLanguage'
import { errorMessage } from '@/lib/errors'

const MAX_INSTRUCTION = 2000

export function LetterCorrection({
  jobId,
  language,
  pending,
  asked = null,
}: {
  jobId: number
  language: string
  /** Los cambios pedidos que el agente aún no ha aplicado. */
  pending: string | null
  /** Los que originaron la carta vigente, si salió de una corrección. */
  asked?: string | null
}) {
  const { t } = useTranslation('letter', { keyPrefix: 'correction' })
  const { t: tDoc, ready: docReady } = useDocumentT(language, 'letter')
  const request = useRequestLetterCorrection(jobId)
  const cancel = useCancelLetterCorrection(jobId)
  const [text, setText] = useState('')
  const id = `letter-correction-${jobId}`
  const instruction = text.trim()

  const s = (key: string) => tDoc(`correction.suggest.${key}`)
  const groups = [
    { label: t('groups.length'), items: [s('shorter'), s('dropRepeated')] },
    { label: t('groups.tone'), items: [s('formal'), s('warmer')] },
    { label: t('groups.content'), items: [s('figures'), s('company')] },
  ]
  const prepare = async () => {
    if (!instruction) return
    await request.mutateAsync(instruction)
    setText('')
  }

  return (
    <div className="grid w-full max-w-2xl gap-3">
      {docReady && <CorrectionSuggestions groups={groups} text={text} onChange={setText} />}
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{t('label')}</Label>
        <Textarea
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_INSTRUCTION}
          rows={3}
          placeholder={t('placeholder')}
        />
        <p className="text-xs text-muted-foreground">{t('hint')}</p>
      </div>
      {pending && (
        <div role="status" className="flex items-start gap-2 rounded-md bg-muted/70 px-3 py-2 text-sm">
          <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 break-words">
            <span className="block font-medium">{t('pending')}</span>
            <span className="block whitespace-pre-line text-foreground/85">{pending}</span>
          </span>
          <Button type="button" variant="ghost" size="xs" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            <XIcon /> {t('cancel')}
          </Button>
        </div>
      )}
      {asked && !pending && (
        <p className="text-xs whitespace-pre-line text-muted-foreground">{t('asked', { text: asked })}</p>
      )}
      {(request.error || cancel.error) && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(request.error ?? cancel.error)}
        </p>
      )}
      <div>
        <AgentButton
          action="correct-cover-letter"
          jobId={jobId}
          prepare={prepare}
          disabled={request.isPending || (!instruction && !pending)}
        >
          {t('submit')}
        </AgentButton>
      </div>
    </div>
  )
}
