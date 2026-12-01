import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { CircleNotchIcon, XIcon } from '@phosphor-icons/react'
import type { AgentRunView } from '@/api/client'
import { keys, useAgentRuns, useCancelAgentRun } from '@/api/queries'
import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * En segundo plano (fase 19): aviso mientras tu agente trabaja sin ventana. Cuando termina una
 * ejecución, refresca todo: el agente ha podido extraer ofertas, valorarlas o generar un CV.
 *
 * Fase 53.2: una X a la derecha lo detiene. En curso, tras una confirmación en el propio aviso (y
 * el aviso pasa a «Deteniendo…» hasta que para); en cola, la quita sin preguntar. Si era una
 * petición del Asistente, su conversación queda como cancelada, que sigue a la ejecución.
 */
export function BackgroundRunNotice() {
  const { data } = useAgentRuns()
  const client = useQueryClient()
  // La última que terminó (no un recuento: la lista solo trae las 20 más recientes).
  const lastFinished = (data?.runs ?? []).reduce(
    (last, r) => (r.finished_at && r.finished_at > last ? r.finished_at : last),
    '',
  )
  const previous = useRef<string | null>(null)
  useEffect(() => {
    if (previous.current !== null && lastFinished > previous.current) {
      void client.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== keys.agent[0],
      })
    }
    previous.current = lastFinished
  }, [lastFinished, client])

  const current = data?.runs.find((r) => r.status === 'running') ?? data?.runs.find((r) => r.status === 'queued')
  if (!current) return null
  // Por ejecución: la confirmación de una no pasa a la siguiente.
  return <RunNotice key={current.id} run={current} />
}

function RunNotice({ run }: { run: AgentRunView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'reminders' })
  const cancel = useCancelAgentRun()
  const [confirming, setConfirming] = useState(false)
  // Se quitó de la cola: si el worker la reclama antes de refrescar la lista, no es «Deteniendo…».
  const [dequeued, setDequeued] = useState(false)
  const stopButton = useRef<HTMLButtonElement>(null)
  const queued = run.status === 'queued'
  // Pedida la parada (aquí o en el panel), hasta que el worker para el proceso.
  const stopping = run.cancel_requested || (cancel.isSuccess && !dequeued)
  // La X no se deshabilita: un `disabled` no recibe el foco ni saca el globo (`Hint`).
  const inert = stopping || cancel.isPending
  const focusX = () => requestAnimationFrame(() => stopButton.current?.focus())

  const stop = () =>
    cancel.mutate(run.id, {
      onSuccess: () => {
        setConfirming(false)
        focusX()
      },
    })
  const keepGoing = () => {
    // Con la parada ya pedida, «Seguir» no la puede deshacer: no se cierra.
    if (cancel.isPending) return
    setConfirming(false)
    cancel.reset()
    focusX()
  }

  const label = run.label
  return (
    <div
      className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-xl border px-4 py-2.5 text-sm text-muted-foreground animate-in fade-in"
      onKeyDown={(e) => {
        if (confirming && e.key === 'Escape') keepGoing()
      }}
    >
      <CircleNotchIcon
        className={cn('mt-0.5 size-4 shrink-0', !queued && 'animate-spin')}
        weight="bold"
        aria-hidden
      />
      {confirming ? (
        <div role="group" aria-labelledby={`stop-${run.id}`} className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-2">
          <p id={`stop-${run.id}`} className="text-foreground">
            {t('stopConfirm', { label })}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" disabled={cancel.isPending} onClick={stop}>
              {t('stopYes')}
            </Button>
            {/* El botón seguro recibe el foco al abrirse la confirmación. */}
            <Button size="sm" variant="outline" autoFocus disabled={cancel.isPending} onClick={keepGoing}>
              {t('stopNo')}
            </Button>
          </div>
        </div>
      ) : (
        <p role="status" className="flex-1">
          {stopping
            ? t('stopping', { label })
            : t(queued ? 'queued' : 'running', { label })}
        </p>
      )}
      {/* Siempre en el mismo sitio (39c): durante la confirmación guarda su hueco, sin verse. */}
      <span className={cn('-my-1 -mr-2 shrink-0', confirming && 'invisible')}>
        <Hint text={queued ? t('dequeue') : t('stop')}>
          <Button
            ref={stopButton}
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={queued ? t('dequeue') : t('stop')}
            aria-disabled={inert || undefined}
            tabIndex={confirming ? -1 : undefined}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (inert || confirming) return
              cancel.reset()
              if (queued) {
                setDequeued(true)
                stop()
              } else setConfirming(true)
            }}
          >
            <XIcon />
          </Button>
        </Hint>
      </span>
      {cancel.isError && (
        <p role="alert" className="basis-full pl-7 text-xs text-destructive">
          {t('stopFailed')}
        </p>
      )}
    </div>
  )
}
