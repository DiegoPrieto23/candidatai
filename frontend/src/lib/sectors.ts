import type { Sector } from '@/components/profile/types'

/**
 * Qué cambia con el sector (fase 55.3). Sin sector o con «otro», todo como antes: la app enseña lo
 * de todos los sectores.
 */

/** Donde es habitual que una consultora ceda a su personal a un cliente. */
const CONSULTANCY_SECTORS: ReadonlySet<Sector> = new Set(['technology', 'engineering', 'business'])

/** El sector que decide lo que se enseña: `null` sin sector o con «otro». */
export function effectiveSector(sector: Sector | null | undefined): Exclude<Sector, 'other'> | null {
  return sector && sector !== 'other' ? sector : null
}

/** Si «Excluir consultoras que asignan a su personal» tiene sentido en el sector. */
export function showsConsultancy(sector: Sector | null | undefined): boolean {
  const effective = effectiveSector(sector)
  return effective === null || CONSULTANCY_SECTORS.has(effective)
}

/**
 * Si «Descartar si falta una colegiación o un carné» tiene sentido (fase 55.5): en tecnología casi
 * ninguna oferta los pide.
 */
export function showsRequireCredentials(sector: Sector | null | undefined): boolean {
  return effectiveSector(sector) !== 'technology'
}

/** Las palabras sugeridas que no están ya entre las que descartan (sin mayúsculas ni espacios de más). */
export function freshSuggestions(text: string, current: readonly string[]): string[] {
  const have = new Set(current.map((word) => word.trim().toLocaleLowerCase()))
  return text
    .split(',')
    .map((word) => word.trim())
    .filter((word) => word && !have.has(word.toLocaleLowerCase()))
}
