import { useEffect } from 'react'
import { useEditableProfile, usePendingCountry } from '@/api/queries'
import type { Preferences } from '@/components/profile/types'
import { setSearchRegion } from '@/lib/i18n'

/**
 * Fase 56.3: fechas y números con el formato del país donde se busca (`es-MX`, `en-US`). Se fija
 * al pintar el marco de la app, antes que las páginas; sin país elegido, el de siempre.
 */
export function useSearchRegion(): void {
  const profile = useEditableProfile()
  const hasProfile = profile.isSuccess && Boolean(profile.data.profile)
  const pending = usePendingCountry(profile.isSuccess && !hasProfile)
  const preferences = (profile.data?.profile as { preferences?: Preferences } | null | undefined)?.preferences
  const country = hasProfile ? preferences?.search_country : pending.data?.search_country
  useEffect(() => setSearchRegion(country === 'other' ? null : country), [country])
}
