import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { usePendingCountry, usePortalSuggestions, useSavePendingCountry } from '@/api/queries'
import { CountryPicker } from '@/components/profile/CountryPicker'
import type { Preferences } from '@/components/profile/types'
import { DEFAULT_COUNTRY, OTHER_COUNTRY, searchCountryLabel, type SearchCountry } from '@/lib/countries'
import { errorMessage } from '@/lib/errors'

const LINK = 'text-sm text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary'
// Los textos (ciudad, otro país) se guardan al dejar de escribir, no en cada tecla.
const SAVE_DELAY = 600

function toBody(value: SearchCountry) {
  return {
    search_country: value.country,
    search_country_other: value.country === OTHER_COUNTRY && value.other.trim() ? value.other.trim() : null,
    search_region: value.region.trim() || null,
    remote_international: value.remote,
  }
}

function same(a: SearchCountry, b: SearchCountry): boolean {
  return a.country === b.country && a.other.trim() === b.other.trim() && a.region.trim() === b.region.trim() && a.remote === b.remote
}

/** «Para México hay N portales probados» o, en un país sin catálogo, que se añaden a mano. */
function Coverage() {
  const { t } = useTranslation('home', { keyPrefix: 'firstSteps.country' })
  const { t: tp } = useTranslation('profileEditor', { keyPrefix: 'country' })
  const query = usePortalSuggestions()
  if (!query.isSuccess) return null
  const { country, country_other: other, local } = query.data
  const name = searchCountryLabel({ country, other: other ?? '' }, tp('otherName'))
  if (country === OTHER_COUNTRY || local === 0) return <p className="text-xs text-muted-foreground">{t('noPortals', { country: name })}</p>
  return <p className="text-xs text-muted-foreground">{t('portals', { count: local, country: name })}</p>
}

/**
 * Fase 56.3 (variante A): dónde se busca, en el paso del sector de Primeros pasos. Sin perfil se
 * guarda aparte y pasa al perfil al crearlo; con perfil se cambia en «Mi perfil».
 */
export function FirstStepsCountry({ hasProfile, preferences }: { hasProfile: boolean; preferences: Preferences | undefined }) {
  const { t } = useTranslation('home', { keyPrefix: 'firstSteps.country' })
  const { t: tp } = useTranslation('profileEditor', { keyPrefix: 'country' })
  const pending = usePendingCountry(!hasProfile)
  const save = useSavePendingCountry()
  const server: SearchCountry = {
    country: pending.data?.search_country ?? null,
    other: pending.data?.search_country_other ?? '',
    region: pending.data?.search_region ?? '',
    remote: pending.data?.remote_international ?? false,
  }
  const [draft, setDraft] = useState<SearchCountry | null>(null)
  const value = draft ?? server
  const timer = useRef<number | undefined>(undefined)
  // Lo último guardado y lo que falta por guardar, para el temporizador y al salir de la página.
  const latest = useRef({ server, unsaved: null as SearchCountry | null, mutate: save.mutate })
  latest.current.server = server
  latest.current.mutate = save.mutate
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      const { unsaved, mutate } = latest.current
      if (unsaved) mutate(toBody(unsaved))
    },
    [],
  )

  if (hasProfile) {
    const chosen: SearchCountry = {
      country: preferences?.search_country ?? null,
      other: preferences?.search_country_other ?? '',
      region: preferences?.search_region ?? '',
      remote: preferences?.remote_international ?? false,
    }
    const name = searchCountryLabel(chosen, tp('otherName'))
    return (
      <div className="space-y-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{t('current', { place: chosen.region.trim() ? `${name} · ${chosen.region.trim()}` : name })}</span>
          <Link to="/perfil" className={LINK}>
            {t('changeInProfile')}
          </Link>
        </p>
        {chosen.country === null && <p className="text-xs text-muted-foreground">{tp('default')}</p>}
      </div>
    )
  }

  const flush = () => {
    window.clearTimeout(timer.current)
    const next = latest.current.unsaved
    latest.current.unsaved = null
    if (!next || same(next, latest.current.server)) return
    latest.current.mutate(toBody(next), {
      // Solo si no se ha seguido escribiendo mientras se guardaba.
      onSuccess: () => setDraft((current) => (current && same(current, next) ? null : current)),
    })
  }

  const store = (next: SearchCountry, delay: number) => {
    setDraft(next)
    latest.current.unsaved = next
    window.clearTimeout(timer.current)
    if (delay === 0) flush()
    else timer.current = window.setTimeout(flush, delay)
  }

  if (pending.isError) {
    return (
      <p role="alert" className="text-destructive">
        {t('loadError', { error: errorMessage(pending.error) })}
      </p>
    )
  }

  return (
    <div className="space-y-3">
      <p className="font-medium">{t('title')}</p>
      <CountryPicker
        label={t('title')}
        value={value}
        disabled={pending.isPending}
        onBlur={flush}
        onChange={(next) => {
          // Un botón o la casilla se guardan ya; lo que se escribe, al dejar de escribir.
          const typed = next.country === value.country && next.remote === value.remote
          store(next, typed ? SAVE_DELAY : 0)
        }}
      />
      {value.country === null ? (
        <p className="text-xs text-muted-foreground">{t('defaultHint', { country: searchCountryLabel({ country: DEFAULT_COUNTRY, other: '' }, '') })}</p>
      ) : (
        <Coverage />
      )}
      {save.isError && (
        <p role="alert" className="text-destructive">
          {t('saveError', { error: errorMessage(save.error) })}
        </p>
      )}
    </div>
  )
}
