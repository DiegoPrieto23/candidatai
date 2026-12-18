import { InfoIcon, MapPinIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { useAckPortalCountry, usePortalSuggestions } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { OTHER_COUNTRY, searchCountryLabel } from '@/lib/countries'
import { errorMessage } from '@/lib/errors'

/**
 * Fase 56.3: en «Plataformas», tras cambiar el país de búsqueda, los portales probados del país
 * nuevo (las plataformas guardadas se quedan) y, con un país sin catálogo, que se añaden a mano.
 */
export function CountryNotice({ onShow }: { onShow: () => void }) {
  const { t } = useTranslation('platforms', { keyPrefix: 'country' })
  const { t: tp } = useTranslation('profileEditor', { keyPrefix: 'country' })
  const query = usePortalSuggestions()
  const ack = useAckPortalCountry()
  if (!query.isSuccess) return null
  const { country, country_other: other, local, country_changed: changed } = query.data
  const name = searchCountryLabel({ country, other: other ?? '' }, tp('otherName'))
  const uncovered = country === OTHER_COUNTRY || local === 0
  if (changed) {
    return (
      <div role="status" className="flex max-w-prose gap-2.5 rounded-lg border border-primary/30 bg-accent/50 p-3 text-sm">
        <MapPinIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div className="grid gap-2">
          <p>
            <span className="font-medium">{t('changed', { country: name })}</span>{' '}
            {uncovered ? t('changedNone', { country: name }) : t('changedBody', { count: local, country: name })}
          </p>
          <div className="flex flex-wrap gap-2">
            {!uncovered && (
              <Button
                type="button"
                size="sm"
                disabled={ack.isPending}
                onClick={() => ack.mutate(undefined, { onSuccess: onShow })}
              >
                {t('show', { country: name })}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" disabled={ack.isPending} onClick={() => ack.mutate()}>
              {uncovered ? t('understood') : t('notNow')}
            </Button>
          </div>
          {ack.isError && (
            <p role="alert" className="text-destructive">
              {t('ackError', { error: errorMessage(ack.error) })}
            </p>
          )}
        </div>
      </div>
    )
  }
  if (!uncovered) return null
  return (
    <div className="flex max-w-prose gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
      <p>{t('none', { country: name })}</p>
    </div>
  )
}
