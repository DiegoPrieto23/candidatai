/** «Importar información desde un CV», en «Mi perfil» con perfil: subir un CV y que tu agente traiga
 * a tu perfil lo que le falte. Es lo mismo que «Crear mi perfil desde mi CV» (`StartFromCv`), pero
 * sobre un perfil que ya existe: no cambia ni borra nada sin preguntar. No tiene que ver con
 * «Subir nueva plantilla» (Plantillas), que usa un CV solo como ejemplo de diseño. */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Popover } from 'radix-ui'
import { FileArrowUpIcon } from '@phosphor-icons/react'
import { useSourceDocuments } from '@/api/queries'
import { AgentButton, LaunchFailure } from '@/components/AgentButton'
import { UploadCv } from '@/components/profile/StartFromCv'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Lo que dura a la vista el aviso de debajo del botón al cerrarse el pop-up. */
const NOTICE_MS = 10_000

/** `example`: el perfil actual es el de ejemplo (fase 52.2): se empieza uno nuevo desde el CV, que
 * al guardarse sustituye al de ejemplo, en vez de mezclarlo con la candidata ficticia.
 *
 * Fase 53.1: el pop-up se cierra en cuanto se pulsa el botón del agente, sin esperar a la app. Un
 * aviso breve bajo el botón dice que el agente está leyendo el CV (el progreso, en el aviso de
 * arriba; la propuesta, en su pop-up). Si no se pudo lanzar, el pop-up vuelve con el error y con el
 * CV subido. */
export function ImportFromCv({ example = false }: { example?: boolean }) {
  const { t } = useTranslation('profile', { keyPrefix: 'import' })
  const { t: tAgent } = useTranslation('agent')
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // Solo cuenta lo que diga el último lanzamiento: uno anterior que falle tarde no reabre el pop-up.
  const lastLaunch = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const latest = useSourceDocuments('cv').data?.[0]

  const showNotice = (text: string | null) => {
    setNotice(text)
    clearTimeout(timer.current)
    if (text) timer.current = setTimeout(() => setNotice(null), NOTICE_MS)
  }

  const onLaunch = (launched: Promise<string>) => {
    const launch = ++lastLaunch.current
    setFailure(null)
    setOpen(false)
    showNotice(t('reading'))
    launched.then(
      (text) => {
        if (launch === lastLaunch.current) showNotice(`${t('reading')} ${text}`)
      },
      (error: unknown) => {
        if (launch !== lastLaunch.current) return
        showNotice(null)
        setFailure(error)
        setOpen(true)
      },
    )
  }

  return (
    <Popover.Root
      open={notice !== null}
      onOpenChange={(next) => {
        if (!next) showNotice(null)
      }}
    >
      <Popover.Anchor asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setFailure(null)
            showNotice(null)
            setOpen(true)
          }}
        >
          <FileArrowUpIcon />
          {t('button')}
        </Button>
      </Popover.Anchor>
      {/* Flota bajo el botón, como el aviso de los botones del agente: no mueve lo de alrededor. */}
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={16}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          // Un aviso, no un diálogo: lo leen los lectores de pantalla sin mover el foco.
          role="status"
          className="z-50 max-w-sm rounded-lg border bg-popover px-3 py-2 text-xs leading-snug text-muted-foreground shadow-md outline-none animate-in fade-in-0 duration-150"
        >
          {notice}
        </Popover.Content>
      </Popover.Portal>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{example ? t('exampleIntro') : t('intro')}</DialogDescription>
          </DialogHeader>
          <ol className="grid gap-5 text-sm">
            <li className="space-y-3">
              <p className="font-medium">{t('stepUpload')}</p>
              <UploadCv />
            </li>
            <li className="space-y-3">
              <p className="font-medium">{t('stepAgent')}</p>
              <AgentButton
                action={example ? 'create-profile' : 'import-profile-from-cv'}
                primary={Boolean(latest)}
                onLaunch={onLaunch}
              >
                {tAgent(example ? 'actions.create-profile' : 'actions.import-profile-from-cv')}
              </AgentButton>
              {failure !== null && <LaunchFailure error={failure} />}
            </li>
          </ol>
        </DialogContent>
      </Dialog>
    </Popover.Root>
  )
}
