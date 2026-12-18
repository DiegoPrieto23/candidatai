import { intlLocale } from '@/lib/i18n'

/** Fase 56.3: un país sin catálogo de portales, que se escribe a mano. */
export const OTHER_COUNTRY = 'other'
/** Sin país en el perfil, se busca en España (como antes de poder elegirlo). */
export const DEFAULT_COUNTRY = 'ES'

/** Los países más habituales, como botones (variante A); el resto, en «Otro país…». */
export const COMMON_COUNTRIES = ['ES', 'MX', 'AR', 'CO', 'CL', 'PE', 'US', 'GB'] as const

/**
 * El resto de la lista: Latinoamérica, Europa, Norteamérica y otros con muchos hispanohablantes.
 * En minúsculas aquí (`de` es un código, no la preposición) y en mayúsculas al usarlos.
 */
export const MORE_COUNTRIES: readonly string[] = [
  'ec', 'uy', 'py', 'bo', 've', 'cr', 'pa', 'gt', 'hn', 'sv', 'ni', 'do', 'pr', 'cu', 'br',
  'pt', 'fr', 'de', 'it', 'ie', 'nl', 'be', 'lu', 'ch', 'at', 'dk', 'se', 'no', 'fi', 'pl',
  'ca', 'au', 'nz', 'ae',
].map((code) => code.toUpperCase())

const names = new Map<string, Intl.DisplayNames>()

/** El nombre del país en el idioma de la UI («México», «Mexico»), sin textos escritos a mano. */
export function countryName(code: string): string {
  const locale = intlLocale()
  let display = names.get(locale)
  if (!display) {
    display = new Intl.DisplayNames([locale], { type: 'region' })
    names.set(locale, display)
  }
  return display.of(code) ?? code
}

/** Los países de «Otro país…», por su nombre en el idioma de la UI. */
export function moreCountries(): string[] {
  return [...MORE_COUNTRIES].sort((a, b) => countryName(a).localeCompare(countryName(b), intlLocale()))
}

/** Monedas del sueldo mínimo: las de los países donde se busca, con las más comunes primero. */
export const SALARY_CURRENCIES = [
  'EUR', 'USD', 'GBP', 'MXN', 'ARS', 'COP', 'CLP', 'PEN', 'UYU', 'PYG', 'BOB', 'VES', 'CRC', 'GTQ',
  'HNL', 'NIO', 'DOP', 'CUP', 'BRL', 'CHF', 'CAD', 'AUD', 'NZD', 'DKK', 'SEK', 'NOK', 'PLN', 'AED',
] as const

export interface SearchCountry {
  /** ISO de 2 letras, `other` o, sin elegir, `null`. */
  country: string | null
  other: string
  region: string
  remote: boolean
}

/** Cómo se dice el país elegido: «México»; uno escrito a mano, tal cual («Bolivia»); sin él, «Otro país». */
export function searchCountryLabel(value: Pick<SearchCountry, 'country' | 'other'>, otherLabel: string): string {
  const country = value.country ?? DEFAULT_COUNTRY
  if (country !== OTHER_COUNTRY) return countryName(country)
  return value.other.trim() || otherLabel
}
