import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Block, BlockActions } from './fields'
import { useBlockEditor } from './editor'
import { SECTOR_ICONS } from '@/lib/sectorIcons'
import { SectorPicker } from './SectorPicker'
import type { Preferences, ProfileData, Sector } from './types'

interface Draft {
  sector: Sector | null
  other: string
}

const read = (p: ProfileData): Draft => ({ sector: p.preferences?.sector ?? null, other: p.preferences?.sector_other ?? '' })

const write = (d: Draft, p: ProfileData) => {
  if (!p.preferences) return {}
  // Sin sector, ni `sector` ni `sector_other` en el fichero (como un perfil de antes).
  const { sector: _sector, sector_other: _other, ...rest } = p.preferences
  const text = d.other.trim()
  const next: Preferences = {
    ...rest,
    ...(d.sector ? { sector: d.sector } : {}),
    ...(d.sector === 'other' && text ? { sector_other: text } : {}),
  }
  return { preferences: next }
}

/** El sector (fase 55.3): la tarjeta elegida y «Cambiar», que abre las tarjetas compactas. */
export function SectorBlock() {
  const { t } = useTranslation('profileEditor')
  const block = useBlockEditor('sector', read, write)
  const [open, setOpen] = useState(false)
  // Guardado, las tarjetas se pliegan (ajuste durante el render).
  const [wasSaved, setWasSaved] = useState(block.saved)
  if (block.saved !== wasSaved) {
    setWasSaved(block.saved)
    if (block.saved) setOpen(false)
  }
  const { sector, other } = block.draft
  const picking = open || sector === null || block.dirty
  const SectorIcon = sector ? SECTOR_ICONS[sector] : null
  return (
    <Block id="sector" title={t('blocks.sector.title')} hint={t('blocks.sector.hint')}>
      <div className="flex flex-wrap items-center gap-3">
        {sector && SectorIcon ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">
            <SectorIcon className="size-4" aria-hidden />
            {sector === 'other' && other.trim() ? `${t('sector.names.other')} · ${other.trim()}` : t(`sector.names.${sector}`)}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">{t('sector.none')}</span>
        )}
        {sector && !block.dirty && (
          <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('sector.cancelChange') : t('sector.change')}
          </Button>
        )}
      </div>
      {picking && (
        <SectorPicker
          compact
          label={t('sector.choose')}
          value={sector}
          other={other}
          disabled={block.saving}
          onChange={(next) => block.update((d) => ({ ...d, sector: next }))}
          onOtherChange={(text) => block.update((d) => ({ ...d, other: text }))}
        />
      )}
      <BlockActions block={block} />
    </Block>
  )
}
