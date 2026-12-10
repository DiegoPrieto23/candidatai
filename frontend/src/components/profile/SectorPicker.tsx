import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SECTOR_ICONS } from '@/lib/sectorIcons'
import { cn } from '@/lib/utils'
import { SECTORS, type Sector } from './types'

/**
 * Los sectores como tarjetas con icono (fase 55.3, variante elegida). En grande, con ejemplos de
 * puestos (Primeros pasos); `compact`, solo el nombre (Mi perfil). Con «Otro», un campo para decir
 * cuál.
 */
export function SectorPicker({
  value,
  other,
  onChange,
  onOtherChange,
  compact = false,
  disabled = false,
  label,
}: {
  value: Sector | null | undefined
  other?: string | null
  onChange: (sector: Sector) => void
  onOtherChange?: (text: string) => void
  compact?: boolean
  disabled?: boolean
  label: string
}) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'sector' })
  const otherId = useId()
  return (
    <div className="grid gap-3">
      <div role="group" aria-label={label} className={cn('grid gap-2', compact ? 'grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]')}>
        {SECTORS.map((sector) => {
          const SectorIcon = SECTOR_ICONS[sector]
          const on = value === sector
          return (
            <button
              key={sector}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onChange(sector)}
              className={cn(
                'flex rounded-lg border bg-card text-left outline-none transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                compact ? 'items-center gap-2 px-2.5 py-2' : 'flex-col gap-1.5 px-3 py-2.5',
                on && 'border-primary bg-accent text-accent-foreground shadow-[inset_0_0_0_1px_var(--primary)]',
              )}
            >
              <SectorIcon className="size-[1.125rem] shrink-0 text-primary" aria-hidden />
              <span className="text-sm leading-tight font-medium">{t(`names.${sector}`)}</span>
              {!compact && <span className="text-xs leading-snug text-muted-foreground">{t(`examples.${sector}`)}</span>}
            </button>
          )
        })}
      </div>
      {value === 'other' && onOtherChange && (
        <div className="grid max-w-sm gap-1.5">
          <Label htmlFor={otherId}>{t('otherLabel')}</Label>
          <Input
            id={otherId}
            maxLength={80}
            disabled={disabled}
            placeholder={t('otherPlaceholder')}
            value={other ?? ''}
            onChange={(e) => onOtherChange(e.target.value)}
          />
        </div>
      )}
    </div>
  )
}
