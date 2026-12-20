import { useId, useState } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { COMMON_COUNTRIES, countryName, moreCountries, OTHER_COUNTRY, type SearchCountry } from '@/lib/countries'
import { cn } from '@/lib/utils'

function Code({ code }: { code: string }) {
  return (
    <span aria-hidden className="rounded-sm bg-muted px-1 text-[0.66rem] leading-relaxed font-bold tracking-wide text-muted-foreground group-aria-pressed:bg-primary group-aria-pressed:text-primary-foreground group-data-chosen:bg-primary group-data-chosen:text-primary-foreground">
      {code}
    </span>
  )
}

const CHIP =
  'group inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-sm outline-none transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:shadow-[inset_0_0_0_1px_var(--primary)] data-chosen:border-primary data-chosen:bg-accent data-chosen:text-accent-foreground data-chosen:shadow-[inset_0_0_0_1px_var(--primary)]'

/**
 * Fase 56.3 (variante A): el país donde se busca. Los más habituales como botones; «Otro país…»
 * abre la lista entera, con «No está en la lista» para escribirlo. Elegido uno, la ciudad o región y
 * si también se quieren ofertas en remoto de cualquier país.
 */
export function CountryPicker({
  value,
  onChange,
  disabled = false,
  label,
  onBlur,
}: {
  value: SearchCountry
  onChange: (next: SearchCountry) => void
  disabled?: boolean
  label: string
  /** Al salir de un campo de texto (para guardar lo escrito sin esperar). */
  onBlur?: () => void
}) {
  const { t } = useTranslation('profileEditor', { keyPrefix: 'country' })
  const regionId = useId()
  const otherId = useId()
  const remoteId = useId()
  const listed = value.country !== null && !(COMMON_COUNTRIES as readonly string[]).includes(value.country)
  const [openMore, setOpenMore] = useState(false)
  const showMore = openMore || listed
  const set = (changes: Partial<SearchCountry>) => onChange({ ...value, ...changes })
  return (
    <div className="grid gap-3">
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {COMMON_COUNTRIES.map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={value.country === code}
            disabled={disabled}
            onClick={() => {
              setOpenMore(false)
              set({ country: code })
            }}
            className={CHIP}
          >
            <Code code={code} />
            {countryName(code)}
          </button>
        ))}
        <button type="button" aria-expanded={showMore} data-chosen={listed || undefined} disabled={disabled} onClick={() => setOpenMore(!showMore)} className={CHIP}>
          {listed && value.country !== OTHER_COUNTRY ? (
            <>
              <Code code={value.country as string} />
              {countryName(value.country as string)}
            </>
          ) : (
            t('more')
          )}
          <CaretDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
        </button>
      </div>
      {showMore && (
        <div className="flex flex-wrap items-end gap-3">
          <Select
            value={listed ? (value.country as string) : undefined}
            onValueChange={(code) => set({ country: code })}
            disabled={disabled}
          >
            <SelectTrigger aria-label={t('moreLabel')} className="h-9 w-64 bg-card">
              <SelectValue placeholder={t('morePlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {moreCountries().map((code) => (
                <SelectItem key={code} value={code}>
                  {countryName(code)}
                </SelectItem>
              ))}
              <SelectItem value={OTHER_COUNTRY}>{t('notListed')}</SelectItem>
            </SelectContent>
          </Select>
          {value.country === OTHER_COUNTRY && (
            <div className="grid w-64 gap-1.5">
              <Label htmlFor={otherId}>{t('otherLabel')}</Label>
              <Input
                id={otherId}
                maxLength={80}
                disabled={disabled}
                placeholder={t('otherPlaceholder')}
                value={value.other}
                onChange={(e) => set({ other: e.target.value })}
                onBlur={onBlur}
              />
            </div>
          )}
        </div>
      )}
      {value.country !== null && (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="grid w-72 gap-1.5">
            <Label htmlFor={regionId}>{t('regionLabel')}</Label>
            <Input
              id={regionId}
              maxLength={100}
              disabled={disabled}
              placeholder={t('regionPlaceholder')}
              value={value.region}
              onChange={(e) => set({ region: e.target.value })}
              onBlur={onBlur}
            />
          </div>
          <label htmlFor={remoteId} className={cn('flex items-center gap-2 pb-2 text-sm', disabled && 'opacity-60')}>
            <input
              id={remoteId}
              type="checkbox"
              checked={value.remote}
              disabled={disabled}
              onChange={(e) => set({ remote: e.target.checked })}
              className="size-4 accent-primary"
            />
            {t('remote')}
          </label>
        </div>
      )}
    </div>
  )
}
