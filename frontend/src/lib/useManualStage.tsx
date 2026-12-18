import { useCallback, useState } from 'react'
import type { ManualMoveResult, ManualTarget, Schemas } from '@/api/client'
import { useMoveJobs } from '@/api/queries'
import { MoveNotice, SentDialog } from '@/components/ManualStage'
import { errorMessage } from '@/lib/errors'
import { type MoveOptions, type MoveScope, type Notice, SENDS } from '@/lib/manualStage'

/**
 * Lo que necesita una pantalla para mover ofertas a mano: `move` (pide la fecha si es un envío),
 * y los dos elementos que hay que pintar, el diálogo y el aviso.
 */
export function useManualStage({ onMoved, onUndone }: { onMoved?: (result: ManualMoveResult) => void; onUndone?: (ids: number[]) => void } = {}) {
  const moveJobs = useMoveJobs()
  const [pending, setPending] = useState<{ target: ManualTarget; scope: MoveScope; reopen?: boolean } | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [error, setError] = useState<string | null>(null)
  const close = useCallback(() => {
    setNotice(null)
    setError(null)
  }, [])

  const send = async (
    target: ManualTarget,
    scope: MoveScope,
    extra: Partial<Schemas['MoveJobsBody']> = {},
  ): Promise<boolean> => {
    setError(null)
    try {
      // `reopen` tiene valor por defecto en el servidor: solo se manda cuando es `true`.
      const body = {
        target,
        ...extra,
        ...('jobIds' in scope ? { job_ids: scope.jobIds } : { filter: scope.filter }),
      } as Schemas['MoveJobsBody']
      const result = await moveJobs.mutateAsync(body)
      setNotice({ result, count: result.moved.length, title: 'title' in scope ? scope.title : undefined })
      onMoved?.(result)
      return true
    } catch (err) {
      setError(errorMessage(err))
      return false
    }
  }

  const move = (target: ManualTarget, scope: MoveScope, options: MoveOptions = {}) => {
    if (SENDS.includes(target)) {
      setPending({ target, scope, reopen: options.reopen })
      return
    }
    const reopen = options.reopen ? { reopen: true } : {}
    void send(target, scope, target === 'discarded' ? { reason: options.reason, note: options.note, ...reopen } : reopen)
  }

  const dialog = (
    <SentDialog
      pending={pending}
      busy={moveJobs.isPending}
      error={pending ? error : null}
      onCancel={() => {
        setPending(null)
        setError(null)
      }}
      onConfirm={async (sentOn, channel) => {
        if (!pending) return
        const ok = await send(pending.target, pending.scope, {
          sent_on: sentOn,
          channel: channel ?? undefined,
          ...(pending.reopen ? { reopen: true } : {}),
        })
        if (ok) setPending(null)
      }}
    />
  )

  const noticeElement = (
    <MoveNotice
      key={notice?.result.change_id}
      notice={notice}
      error={pending ? null : error}
      onClose={close}
      onUndone={(ids) => {
        setNotice((prev) => (prev ? { ...prev, undone: true } : prev))
        onUndone?.(ids)
      }}
    />
  )

  return { move, busy: moveJobs.isPending, dialog, notice: noticeElement }
}

