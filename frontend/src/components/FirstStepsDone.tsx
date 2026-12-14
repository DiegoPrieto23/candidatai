/**
 * «¡Todo listo!»: sale una vez, en cualquier página, al completar los primeros pasos que se han visto
 * pendientes en este navegador. Espera a que el agente acabe con el perfil o los portales: el primero
 * guardado no significa que haya terminado.
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { ConfettiIcon } from '@phosphor-icons/react'
import { useAgentTasks } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useFirstStepsLeft } from '@/lib/firstSteps'

const STORAGE_KEY = 'candidatai.firstSteps.pending'
const SETUP_ACTIONS = ['create-profile', 'import-profile-from-cv', 'configure-platforms']

function wasPending(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function remember(pending: boolean) {
  try {
    if (pending) localStorage.setItem(STORAGE_KEY, '1')
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Sin almacenamiento no hay aviso: mejor eso que repetirlo.
  }
}

export function FirstStepsDone() {
  const { t } = useTranslation('home', { keyPrefix: 'firstSteps.ready' })
  const left = useFirstStepsLeft()
  const tasks = useAgentTasks()
  const navigate = useNavigate()
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    if (left !== null && left > 0) remember(true)
  }, [left])
  const busy = !tasks.isSuccess || tasks.data.tasks.some((task) => task.status === 'running' && SETUP_ACTIONS.includes(task.action))
  const open = left === 0 && !busy && !closed && wasPending()
  const close = () => {
    remember(false)
    setClosed(true)
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <ConfettiIcon className="size-9 text-primary" weight="duotone" aria-hidden />
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('body')}</DialogDescription>
        </DialogHeader>
        <p className="text-sm font-medium">{t('enjoy')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>
            {t('later')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              close()
              void navigate('/buscar')
            }}
          >
            {t('search')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
