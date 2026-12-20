import { useState } from 'react'
import { GlobeIcon } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { usePortalSuggestions } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { DEFAULT_COUNTRY, OTHER_COUNTRY, searchCountryLabel, type SearchCountry } from '@/lib/countries'
import { Block, BlockActions } from './fields'
import { useBlockEditor } from './editor'
import { CountryPicker } from './CountryPicker'
import type { Preferences, ProfileData } from './types'

const read = (p: ProfileData): SearchCountry => ({
  country: p.preferences?.search_country ?? null,
  other: p.preferences?.search_country_other ?? '',
  region: p.preferences?.search_region ?? '',
  remote: p.preferences?.remote_international ?? false,
})

const write = (d: SearchCountry, p: ProfileData) => {
  if (!p.preferences) return {}
  // Sin elegir, nada en el fichero (como un perfil de antes, que busca en España).
  const {
    search_country: _country,
    search_country_other: _other,
    search_region: _region,
    remote_international: _remote,
    ...rest
  } = p.preferences
  const other = d.other.trim()
  const region = d.region.trim()
  const next: Preferences = {
    ...rest,
    ...(d.country ? { search_country: d.country } : {}),
    ...(d.country === OTHER_COUNTRY && other ? { search_country_other: other } : {}),
    ...(d.country && region ? { search_region: region } : {}),
    ...(d.country && d.remote ? { remote_international: true } : {}),
  }
  return { preferences: next }
}

/** Fase 56.3 (variante A): dónde se busca; decide qué portales se recomiendan. */
export function SearchCountryBlock() {
  const { t } = useTranslation('profileEditor')
  const block = useBlockEditor('searchCountry', read, write)
  const suggestions = usePortalSuggestions()
  const [open, setOpen] = useState(false)
  // Se cierra al guardar o al descartar los cambios (cuando deja de haber algo sin guardar).
  const [wasDirty, setWasDirty] = useState(block.dirty)
  if (block.dirty !== wasDirty) {
    setWasDirty(block.dirty)
    if (!block.dirty) setOpen(false)
  }
  const draft = block.draft
  const picking = open || block.dirty
  const shown = draft.country ?? DEFAULT_COUNTRY
  const name = searchCountryLabel(draft, t('country.otherName'))
  const changed = suggestions.data?.country_changed ?? false
  return (
    <Block id="search-country" title={t('blocks.searchCountry.title')} hint={t('blocks.searchCountry.hint')}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
          {shown !== OTHER_COUNTRY && <span className="text-[0.66rem] font-bold tracking-wide">{shown}</span>}
          {draft.region.trim() ? `${name} · ${draft.region.trim()}` : name}
        </span>
        {draft.country === null && <span className="text-sm text-muted-foreground">{t('country.default')}</span>}
        {draft.remote && (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
            <GlobeIcon className="size-3.5" aria-hidden />
            {t('country.remoteBadge')}
          </span>
        )}
        {!block.dirty && (
          <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('sector.cancelChange') : t('sector.change')}
          </Button>
        )}
      </div>
      {picking && (
        <CountryPicker
          label={t('country.choose')}
          value={draft}
          disabled={block.saving}
          onChange={(next) => block.update(() => next)}
        />
      )}
      {changed && !picking && (
        <p className="text-sm">
          <Link to="/fuentes/plataformas" className="text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary">
            {t('country.seePortals', { country: name })}
          </Link>
        </p>
      )}
      <BlockActions block={block} />
    </Block>
  )
}
