/**
 * Inicio con la app recién instalada: qué hace la app y qué es tu agente, y los pasos para empezar,
 * con su botón. El agente con el que trabajar (opcional: sin elegir, el primero instalado), el sector (fase 55.3, opcional: decide qué filtros y ayudas se enseñan; sin perfil se
 * guarda aparte y pasa al perfil al crearlo) y el país donde se busca (fase 56.3, igual), tu perfil (sube tu CV y tu agente lo crea, o empiézalo
 * a mano en «Mi perfil») y dónde buscar (tu agente configura los portales con los puestos de tu
 * perfil) y, con un agente que pueda lanzarse, conectarlo con el navegador, que hace falta para buscar.
 * Cada paso se marca al hacerlo y la tarjeta desaparece con el perfil, los portales y el navegador.
 */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Trans, useTranslation } from 'react-i18next'
import { CheckCircleIcon } from '@phosphor-icons/react'
import { useEditableProfile, usePendingSector, usePlatforms, useSavePendingSector, useSourceDocuments } from '@/api/queries'
import { AgentButton } from '@/components/AgentButton'
import { AgentPicker, useChosenAgent } from '@/components/AgentPicker'
import { FirstStepsCountry } from '@/components/FirstStepsCountry'
import { SectorPicker } from '@/components/profile/SectorPicker'
import { BrowserSetupBody } from '@/components/search/BrowserSetup'
import { UploadCv } from '@/components/profile/StartFromCv'
import type { Preferences, Sector } from '@/components/profile/types'
import { Button } from '@/components/ui/button'
import { useBrowserSetup } from '@/lib/browserSetup'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      {done ? (
        <CheckCircleIcon className="size-6 shrink-0 text-emerald-600 dark:text-emerald-400" weight="fill" aria-hidden />
      ) : (
        <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border bg-background text-xs font-semibold">
          {n}
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-3 pt-0.5">
        <h3 className={cn('font-medium', done && 'text-muted-foreground line-through decoration-muted-foreground/40')}>{title}</h3>
        {children}
      </div>
    </li>
  )
}

const LINK = 'text-sm text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary'

/** El paso del sector. Sin perfil, las tarjetas guardan la elección aparte; con perfil, se cambia en «Mi perfil». */
function SectorStep({ hasProfile, profileSector, preferences }: { hasProfile: boolean; profileSector: Sector | null; preferences: Preferences | undefined }) {
  const { t } = useTranslation('home', { keyPrefix: 'firstSteps.sector' })
  const { t: tp } = useTranslation('profileEditor', { keyPrefix: 'sector' })
  const pending = usePendingSector(!hasProfile)
  const save = useSavePendingSector()
  const [changing, setChanging] = useState(false)
  const [other, setOther] = useState<string | null>(null)
  const chosen = hasProfile ? profileSector : (pending.data?.sector ?? null)
  const otherText = other ?? pending.data?.sector_other ?? ''
  const name = chosen ? (chosen === 'other' && otherText.trim() ? `${tp('names.other')} · ${otherText.trim()}` : tp(`names.${chosen}`)) : null
  const store = (sector: Sector, text: string | null = null) =>
    save.mutate({ sector, sector_other: sector === 'other' && text?.trim() ? text.trim() : null }, { onSuccess: () => setChanging(sector === 'other') })
  return (
    <Step n={2} done={chosen !== null} title={t('title')}>
      {chosen !== null && name && !changing ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{tp('current', { name })}</span>
          {hasProfile ? (
            <Link to="/perfil" className={LINK}>
              {t('doneLink')}
            </Link>
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setChanging(true)}>
              {tp('change')}
            </Button>
          )}
        </p>
      ) : hasProfile ? (
        <>
          <p className="text-muted-foreground">{t('body')}</p>
          <Link to="/perfil" className={LINK}>
            {t('pickInProfile')}
          </Link>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">{t('body')}</p>
          <SectorPicker
            label={t('pickLabel')}
            value={chosen}
            other={otherText}
            disabled={save.isPending || pending.isPending}
            onChange={(sector) => store(sector, sector === 'other' ? otherText : null)}
            onOtherChange={setOther}
          />
          {chosen === 'other' && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={save.isPending} onClick={() => store('other', otherText)}>
                {tp('saveOther')}
              </Button>
            </div>
          )}
          {save.isError && (
            <p role="alert" className="text-destructive">
              {t('saveError', { error: errorMessage(save.error) })}
            </p>
          )}
        </>
      )}
      <FirstStepsCountry hasProfile={hasProfile} preferences={preferences} />
    </Step>
  )
}

export function FirstSteps() {
  const { t } = useTranslation('home', { keyPrefix: 'firstSteps' })
  const { t: tAgent } = useTranslation('agent')
  const profile = useEditableProfile()
  const platforms = usePlatforms()
  const cvs = useSourceDocuments('cv')
  const setup = useBrowserSetup()
  const agent = useChosenAgent()
  const { t: tSector } = useTranslation('profileEditor', { keyPrefix: 'sector.names' })
  const pending = usePendingSector(profile.data?.exists === false)
  // Sin saberlo aún (o si falla), no se enseña: mejor nada que un aviso que no toca.
  if (!profile.isSuccess || !platforms.isSuccess) return null
  const hasProfile = profile.data.exists
  const hasPlatforms = platforms.data.sources.length > 0
  if (hasProfile && hasPlatforms && (!setup || setup.done)) return null
  const hasCv = (cvs.data?.length ?? 0) > 0
  const preferences = (profile.data.profile as { preferences?: Preferences } | null | undefined)?.preferences
  const sector = (preferences?.sector ?? null) as Sector | null
  // El sector elegido decide qué portales recomienda el agente, también antes de tener perfil.
  const known = hasProfile ? sector : (pending.data?.sector ?? null)
  const sectorName = known && known !== 'other' ? tSector(known) : null
  const agentLink = <Link to="/agente" className={LINK} />

  return (
    <section aria-labelledby="first-steps" className="rounded-xl border bg-card p-5 sm:p-6">
      <h2 id="first-steps" className="text-lg font-semibold tracking-tight">
        {t('title')}
      </h2>
      <p className="mt-2 text-sm text-pretty text-muted-foreground">
        <Trans t={t} i18nKey="whatItDoes" components={{ agent: agentLink }} />
      </p>
      <p className="mt-2">
        <Link to="/como-funciona" className={LINK}>
          {t('howItWorks')}
        </Link>
      </p>
      <p className="mt-4 text-sm font-medium">{t('intro')}</p>
      <ol className="mt-5 grid gap-6 text-sm">
        <Step n={1} done={agent !== null} title={t('agent.title')}>
          <AgentPicker />
        </Step>
        <SectorStep hasProfile={hasProfile} profileSector={sector} preferences={preferences} />
        <Step n={3} done={hasProfile} title={t('profile.title')}>
          {hasProfile ? (
            <Link to="/perfil" className={LINK}>
              {t('profile.done')}
            </Link>
          ) : (
            <>
              <p className="text-muted-foreground">{t('profile.body')}</p>
              <UploadCv />
              <AgentButton action="create-profile" primary={hasCv}>
                {tAgent('actions.create-profile')}
              </AgentButton>
              <p>
                <Link to="/perfil" className={LINK}>
                  {t('profile.byHand')}
                </Link>
              </p>
            </>
          )}
        </Step>
        <Step n={4} done={hasPlatforms} title={t('search.title')}>
          {hasPlatforms ? (
            <Link to="/fuentes/plataformas" className={LINK}>
              {t('search.done')}
            </Link>
          ) : (
            <>
              <p className="text-muted-foreground">{sectorName ? t('search.bodySector', { sector: sectorName }) : t('search.body')}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <AgentButton action="configure-platforms" primary={hasProfile}>
                  {tAgent('actions.configure-platforms')}
                </AgentButton>
                <Link to="/fuentes/plataformas" className={LINK}>
                  {t('search.manual')}
                </Link>
              </div>
            </>
          )}
        </Step>
        {setup && (
          <Step n={5} done={setup.done} title={t('browser.title')}>
            {setup.done ? (
              <Link to="/buscar" className={LINK}>
                {t('browser.done')}
              </Link>
            ) : (
              <BrowserSetupBody setup={setup} />
            )}
          </Step>
        )}
      </ol>
    </section>
  )
}
