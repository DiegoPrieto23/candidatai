import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { CheckCircleIcon, PlugsConnectedIcon } from '@phosphor-icons/react'
import { ConnectBrowserDialog } from '@/components/search/ConnectBrowserDialog'
import { Button } from '@/components/ui/button'
import { useBrowserSetup, type BrowserSetup } from '@/lib/browserSetup'

const LINK = 'text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary'

/**
 * Qué hace falta para que el agente use el navegador: con una extensión conocida, los pasos para
 * conectarla; sin ella, que no está comprobado (o que no puede) y qué otras entradas hay sin navegador.
 */
export function BrowserSetupBody({ setup }: { setup: BrowserSetup }) {
  const { t } = useTranslation('search', { keyPrefix: 'browserSetup' })
  const { browser, confirm } = setup
  const { extension } = browser
  const agent = browser.agent_name
  return (
    <>
      <p className="text-pretty text-muted-foreground">
        {extension
          ? t('extension', { agent, name: extension.name })
          : t(browser.supported === null ? 'unchecked' : browser.supported ? 'supported' : 'unsupported', { agent })}
      </p>
      {!extension && (
        <p className="text-pretty text-muted-foreground">
          <Trans
            t={t}
            i18nKey="alternatives"
            components={{
              mail: <Link to="/fuentes/correo" className={LINK} />,
              companies: <Link to="/fuentes/empresas" className={LINK} />,
              button: <Link to="/fuentes/extension" className={LINK} />,
            }}
          />
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {extension && <ConnectBrowserDialog extension={extension} setup />}
        <Button type="button" size="sm" variant={extension ? 'ghost' : 'outline'} onClick={confirm}>
          <CheckCircleIcon />
          {t(extension ? 'connected' : 'understood')}
        </Button>
      </div>
    </>
  )
}

/** Lo mismo en «Buscar ofertas», antes de la primera búsqueda que funcione. */
export function BrowserSetupNotice() {
  const { t } = useTranslation('search', { keyPrefix: 'browserSetup' })
  const setup = useBrowserSetup()
  if (!setup || setup.done) return null
  return (
    <section
      aria-labelledby="browser-setup"
      className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning/40 p-4 text-sm sm:p-5"
    >
      <PlugsConnectedIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-warning-foreground" />
      <div className="min-w-0 flex-1 space-y-2.5">
        <h3 id="browser-setup" className="font-semibold">
          {t('title')}
        </h3>
        <BrowserSetupBody setup={setup} />
      </div>
    </section>
  )
}
