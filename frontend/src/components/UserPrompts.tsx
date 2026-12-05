import { useEffect, useRef, useState } from 'react'
import { ArrowSquareOutIcon, BellRingingIcon, CheckCircleIcon, RobotIcon, ShieldWarningIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { PromptView } from '@/api/client'
import { useAgentTasks, useAnswerPrompt, useLastAnswerSent, usePendingPrompts, usePromptAnswerFailure } from '@/api/queries'
import { PromptCard } from '@/components/PromptCard'
import { QuestionForm } from '@/components/QuestionForm'
import { SkillCheckForm } from '@/components/SkillCheckForm'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/errors'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

function clock(seconds: number): string {
  const s = Math.max(0, seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Segundos que quedan: desde lo que dijo el servidor en la última consulta, contados aquí. */
function useCountdown(prompt: PromptView | undefined): number {
  const [now, setNow] = useState(() => Date.now())
  const [anchor, setAnchor] = useState<{ key: string; end: number } | null>(null)
  const key = prompt ? `${prompt.id}:${prompt.seconds_left}` : ''
  if (prompt && anchor?.key !== key) {
    // Nueva lectura del servidor: se ancla aquí (patrón de «estado derivado» de React).
    setAnchor({ key, end: Date.now() + prompt.seconds_left * 1000 })
  }
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  if (!prompt) return 0
  const end = anchor?.key === key ? anchor.end : now + prompt.seconds_left * 1000
  return Math.max(0, Math.round((end - now) / 1000))
}

function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

/** Notificación del sistema (en Windows, la del centro de actividades) para un aviso nuevo. */
function notify(prompt: PromptView) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  try {
    const where = prompt.source_name ? ` · ${prompt.source_name}` : ''
    const n = new Notification(`CandidatAI: ${prompt.title}${where}`, {
      body: prompt.message,
      tag: `cai-prompt-${prompt.id}`,
      requireInteraction: true,
    })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    // Algunos navegadores no dejan crear notificaciones fuera de un service worker: queda el pop-up.
  }
}

function EnableNotifications() {
  const { t } = useTranslation('prompts')
  const [permission, setPermission] = useState(() =>
    notificationsSupported() ? Notification.permission : 'denied',
  )
  if (permission !== 'default') return null
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => void Notification.requestPermission().then(setPermission)}
    >
      <BellRingingIcon />
      {t('enableNotifications')}
    </Button>
  )
}

/**
 * Una pregunta de tu agente (`ask_user`), para contestar sin ir a su ventana. Si la cierras, se queda
 * en una pastilla; «Contestar en la terminal» o que se acabe el tiempo hacen que te la pregunte allí.
 */
function QuestionPrompt({ prompt, left }: { prompt: PromptView; left: number }) {
  const { t } = useTranslation('prompts', { keyPrefix: 'question' })
  const [open, setOpen] = useState(true)
  const batch = (prompt.questions ?? []).length > 0
  // Fase 51.1: de una ejecución sin ventana no hay terminal a la que volver.
  const noWindow = prompt.run_id != null
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={batch ? 'sm:max-w-xl' : undefined}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RobotIcon className="size-5 text-primary" weight="duotone" />
              {prompt.title}
            </DialogTitle>
            <DialogDescription>{noWindow ? t('descriptionNoWindow') : t('description')}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto">
            {!batch && <p className="text-sm break-words whitespace-pre-line">{prompt.message}</p>}
            <QuestionForm key={prompt.id} prompt={prompt} showQuestion={false} skipLabel={noWindow ? undefined : t('inTerminal')} />
          </div>
          <p role="timer" aria-live="off" className="text-sm text-muted-foreground">
            {left > 0
              ? t(noWindow ? 'expiresNoWindow' : 'expires', { time: clock(left) })
              : t(noWindow ? 'timeUpNoWindow' : 'timeUp')}
          </p>
        </DialogContent>
      </Dialog>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg"
        >
          <RobotIcon className="size-4 text-primary" weight="duotone" />
          {prompt.title} · {clock(left)}
        </button>
      )}
    </>
  )
}

/** La tanda de skills antes del CV (fase 49.2), en un pop-up como las preguntas. */
function SkillCheckPrompt({ prompt, left }: { prompt: PromptView; left: number }) {
  const { t } = useTranslation('prompts')
  const [open, setOpen] = useState(true)
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RobotIcon className="size-5 text-primary" weight="duotone" />
              {t('skillCheck.title')}
            </DialogTitle>
            <DialogDescription>{t('skillCheck.description')}</DialogDescription>
          </DialogHeader>
          <SkillCheckForm prompt={prompt} />
          <p role="timer" aria-live="off" className="text-sm text-muted-foreground">
            {left > 0 ? t('question.expires', { time: clock(left) }) : t('question.timeUp')}
          </p>
        </DialogContent>
      </Dialog>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg"
        >
          <RobotIcon className="size-4 text-primary" weight="duotone" />
          {t('skillCheck.title')} · {clock(left)}
        </button>
      )}
    </>
  )
}

/**
 * Pop-up de los avisos que te pide el agente o el worker: «Completa el captcha en InfoJobs»,
 * «Inicia sesión…». Lo resuelves tú en el navegador y contestas «Ya está» o «Saltar». Si no
 * contestas a tiempo, el agente sigue sin ello. Nunca se resuelve un captcha por ti.
 */
export function UserPrompts() {
  const { t } = useTranslation('prompts')
  const { data } = usePendingPrompts()
  const tasks = useAgentTasks().data?.tasks ?? []
  const answer = useAnswerPrompt()
  // Fase 48.1b: lo que pregunta una ejecución con su aviso a la vista se contesta en su panel.
  const followed = new Set(
    tasks.filter((task) => task.status === 'running' || task.status === 'silent').map((task) => task.run_id).filter((id) => id != null),
  )
  const prompt = data?.prompts.find((p) => p.run_id == null || !followed.has(p.run_id))
  const left = useCountdown(prompt)
  const failure = usePromptAnswerFailure(prompt?.id ?? null)
  const [hidden, setHidden] = useState<number | null>(null)
  const notified = useRef(new Set<number>())

  useEffect(() => {
    for (const p of data?.prompts ?? []) {
      if (notified.current.has(p.id)) continue
      notified.current.add(p.id)
      notify(p)
    }
  }, [data])

  useEffect(() => {
    if (!prompt) return
    const original = document.title
    document.title = `(!) ${original}`
    return () => {
      document.title = original
    }
  }, [prompt?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!prompt) return null
  if (prompt.kind === 'question') {
    return <QuestionPrompt key={prompt.id} prompt={prompt} left={left} />
  }
  if (prompt.kind === 'skill_check') {
    return <SkillCheckPrompt key={prompt.id} prompt={prompt} left={left} />
  }
  if (prompt.kind === 'permission' || prompt.kind === 'profile_change' || prompt.kind === 'source_change') {
    // Sin su aviso a la vista (se cerró): el mismo permiso, en un pop-up.
    return (
      <Dialog open>
        <DialogContent className={cn(prompt.kind === 'profile_change' && 'max-h-[90vh] overflow-y-auto sm:max-w-2xl')}>
          <DialogHeader>
            <DialogTitle>{prompt.title}</DialogTitle>
            <DialogDescription>{t(prompt.kind === 'permission' ? 'permissionDescription' : 'proposalDescription')}</DialogDescription>
          </DialogHeader>
          <ul>
            <PromptCard prompt={prompt} />
          </ul>
        </DialogContent>
      </Dialog>
    )
  }
  const send = (outcome: 'done' | 'skipped') => answer.mutate({ promptId: prompt.id, outcome })
  const open = hidden !== prompt.id
  const where = prompt.attempt_id
    ? t('where.appBrowser')
    : prompt.source_name
      ? t('where.source', { source: prompt.source_name })
      : t('where.browser')

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && setHidden(prompt.id)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldWarningIcon className="size-5 text-amber-600" weight="duotone" />
              {prompt.title}
            </DialogTitle>
            <DialogDescription>{t('description', { where })}</DialogDescription>
          </DialogHeader>
          <p className="text-sm">{prompt.message}</p>
          {prompt.url && !prompt.attempt_id && (
            <a
              href={prompt.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1 text-sm underline underline-offset-4"
            >
              {t('openPage')}
              <ArrowSquareOutIcon className="size-3.5" />
            </a>
          )}
          <p role="timer" aria-live="off" className="text-sm text-muted-foreground">
            {left > 0
              ? t(prompt.attempt_id ? 'expires' : 'agentContinues', { time: clock(left) })
              : t('timeUp')}
          </p>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(failure.error)}
            </p>
          )}
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <EnableNotifications />
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={answer.isPending} onClick={() => send('skipped')}>
                {t('skip')}
              </Button>
              <Button type="button" disabled={answer.isPending} onClick={() => send('done')}>
                {t('done')}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {!open && (
        <button
          type="button"
          onClick={() => setHidden(null)}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-amber-500/60 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 shadow-lg dark:bg-amber-950 dark:text-amber-200"
        >
          <ShieldWarningIcon className="size-4" weight="duotone" />
          {prompt.title} · {clock(left)}
        </button>
      )}
    </>
  )
}

/** Cuánto se ve «Respuesta enviada». */
const SENT_MS = 3000

/**
 * «Respuesta enviada» (fase 52.3): el aviso se cierra al contestar, sin esperar al servidor, y esto
 * lo confirma un momento. Si el envío falla, el aviso vuelve con el error.
 */
export function PromptSentNotice() {
  const { t } = useTranslation('prompts')
  const sentAt = useLastAnswerSent()
  // Lo enviado antes de montarse (una respuesta de hace un rato) no se anuncia.
  const [seen, setSeen] = useState(sentAt)
  const [shown, setShown] = useState<number | null>(null)
  if (sentAt !== seen) {
    // Envío nuevo: se enseña (patrón de «estado derivado» de React).
    setSeen(sentAt)
    setShown(sentAt)
  }
  useEffect(() => {
    if (shown == null) return
    const timer = window.setTimeout(() => setShown(null), SENT_MS)
    return () => window.clearTimeout(timer)
  }, [shown])
  if (shown == null || sentAt == null) return null
  return (
    <p
      role="status"
      className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg"
    >
      <CheckCircleIcon className="size-4 text-primary" weight="duotone" aria-hidden />
      {t('sent')}
    </p>
  )
}
