/**
 * Con la app recién instalada (sin perfil o sin portales), sin Google Chrome en el equipo
 * (`chrome_installed` de `GET /agent`) y abierta en un navegador que no es de la familia de Chrome
 * (Safari, Firefox…): se recomienda instalar Chrome. La búsqueda con el navegador del agente y el
 * botón «Enviar a CandidatAI» solo funcionan en Chrome y en otros navegadores basados en Chromium
 * (Edge, Brave…; en Opera, la búsqueda del agente puede fallar). Con Chrome instalado, `cai start` abre la app con él.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAgentLauncher } from '@/api/queries'
import chromeLogo from '@/assets/browsers/chrome.svg'
import { Button } from '@/components/ui/button'
import { detectBrowser, supportsExtension } from '@/lib/browser'
import { desktopOs } from '@/lib/extension'
import { useFirstStepsLeft } from '@/lib/firstSteps'

export const CHROME_DOWNLOAD_URL = 'https://www.google.com/chrome/'
const STORAGE_KEY = 'candidatai.chromeNotice.later'

function postponed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function postpone() {
  try {
    localStorage.setItem(STORAGE_KEY, '1')
  } catch {
    // Sin almacenamiento, el aviso vuelve al recargar: nada se pierde.
  }
}

export function GetChrome() {
  const { t } = useTranslation('home', { keyPrefix: 'getChrome' })
  const launcher = useAgentLauncher()
  const stepsLeft = useFirstStepsLeft()
  const [later, setLater] = useState(postponed)
  // Opera, Vivaldi y demás Chromium se detectan como Chrome: si la búsqueda falla en ellos, lo explica
  // el aviso de la búsqueda.
  const chromium = supportsExtension(detectBrowser())
  if (later || chromium || !stepsLeft || launcher.data?.chrome_installed !== false) return null
  const os = desktopOs()

  return (
    <section
      aria-labelledby="get-chrome"
      className="flex items-start gap-4 rounded-xl border border-warning-border bg-warning/40 p-5 text-sm animate-in fade-in duration-200 sm:p-6"
    >
      <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-xl bg-white shadow-[inset_0_0_0_1px_rgb(13_27_26/0.1)]">
        <img src={chromeLogo} alt="" className="size-8" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="get-chrome" className="text-lg font-semibold tracking-tight">
          {t('title')}
        </h2>
        <p className="mt-2 max-w-prose text-pretty text-muted-foreground">{t('why')}</p>
        <p className="mt-2 max-w-prose text-pretty text-muted-foreground">{t(os === 'mac' ? 'others.mac' : 'others.other')}</p>
        <p className="mt-2 max-w-prose text-pretty text-muted-foreground">{t('opensInChrome')}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button asChild>
            <a href={CHROME_DOWNLOAD_URL} target="_blank" rel="noreferrer">
              {t('download')}
              <ArrowSquareOutIcon aria-hidden />
            </a>
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              postpone()
              setLater(true)
            }}
          >
            {t('later')}
          </Button>
        </div>
      </div>
    </section>
  )
}
