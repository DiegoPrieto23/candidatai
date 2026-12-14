import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import type { Schemas } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

const STEPS = ['browser', 'install', 'account', 'restart', 'search', 'reconnect'] as const

/**
 * Los pasos para instalar la extensión del agente y buscar y, al final, conectarla a mano si el agente
 * no la detecta: «Cómo solucionarlo» en el aviso de una búsqueda que no pudo empezar y, con `setup`,
 * «Cómo conectarla» antes de la primera. Cuál es y cómo se conecta sale del manifiesto.
 */
export function ConnectBrowserDialog({ agent, extension, setup = false }: { agent: string; extension: Schemas['BrowserExtension']; setup?: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'searchRun' })
  const values = { agent, name: extension.name, command: extension.connect_command, option: extension.reconnect_option }
  const extra: Partial<Record<(typeof STEPS)[number], ReactNode>> = {
    install: (
      <Button asChild size="sm" variant="outline" className="mt-2">
        <a href={extension.url} target="_blank" rel="noreferrer">
          {t('connect.install.link')}
          <ArrowSquareOutIcon aria-hidden />
        </a>
      </Button>
    ),
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          {setup ? t('connect.open') : t('no_browser.fix')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('connect.title')}</DialogTitle>
          <DialogDescription>{t(setup ? 'connect.introSetup' : 'connect.intro', values)}</DialogDescription>
        </DialogHeader>
        <ol className="space-y-4 text-sm">
          {STEPS.map((step, index) => (
            <li key={step} className="flex gap-3">
              <span aria-hidden className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{setup && step === 'search' ? t('connect.search.first') : t(`connect.${step}.title`, values)}</p>
                <p className="mt-0.5 text-pretty text-muted-foreground">
                  <Trans
                    t={t}
                    i18nKey={`connect.${step}.body`}
                    values={values}
                    components={{ code: <code className="rounded bg-foreground/[0.06] px-1 py-0.5 text-xs text-foreground" /> }}
                  />
                </p>
                {extra[step]}
              </div>
            </li>
          ))}
        </ol>
        <DialogFooter className="sm:items-center sm:justify-between">
          <a href={extension.help_url} target="_blank" rel="noreferrer" className="text-sm text-primary underline-offset-4 hover:underline">
            {t('connect.help')}
          </a>
          <DialogClose asChild>
            <Button asChild>
              <Link to="/buscar">{t('connect.goSearch')}</Link>
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
