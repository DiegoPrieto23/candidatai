import { useEffect, useRef, useState } from 'react'
import { ArrowSquareOutIcon, BellRingingIcon, RobotIcon, ShieldWarningIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { PromptView } from '@/api/client'
import { useAgentTasks, useAnswerPrompt, usePendingPrompts } from '@/api/queries'
import { PromptCard } from '@/components/PromptCard'
import { SkillCheckForm } from '@/components/SkillCheckForm'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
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
  const answer = useAnswerPrompt()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(true)
  const send = (value: string) => answer.mutate({ promptId: prompt.id, outcome: 'done', answer: value })
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RobotIcon className="size-5 text-primary" weight="duotone" />
              {prompt.title}
            </DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <p className="max-h-72 overflow-y-auto text-sm break-words whitespace-pre-line">{prompt.message}</p>
          {prompt.options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {prompt.options.map((option) => (
                <Button key={option} type="button" variant="outline" size="sm" disabled={answer.isPending} onClick={() => send(option)}>
                  {option}
                </Button>
              ))}
            </div>
          )}
          <Textarea
            aria-label={t('label')}
            placeholder={prompt.options.length > 0 ? t('placeholderOther') : t('placeholder')}
            value={text}
            maxLength={2000}
            rows={3}
            onChange={(event) => setText(event.target.value)}
          />
          <p role="timer" aria-live="off" className="text-sm text-muted-foreground">
            {left > 0 ? t('expires', { time: clock(left) }) : t('timeUp')}
          </p>
          {answer.error && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(answer.error)}
            </p>
          )}
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <Button type="button" variant="ghost" disabled={answer.isPending} onClick={() => answer.mutate({ promptId: prompt.id, outcome: 'skipped' })}>
              {t('inTerminal')}
            </Button>
            <Button type="button" disabled={answer.isPending || !text.trim()} onClick={() => send(text)}>
              {t('send')}
            </Button>
          </DialogFooter>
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
  if (prompt.kind === 'permission') {
    // Sin su aviso a la vista (se cerró): el mismo permiso, en un pop-up.
    return (
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{prompt.title}</DialogTitle>
            <DialogDescription>{t('permissionDescription')}</DialogDescription>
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
          {answer.error && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(answer.error)}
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
