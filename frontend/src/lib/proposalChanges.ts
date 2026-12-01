/**
 * Los cambios de una propuesta del perfil (fase 52.4): de qué tipo es cada uno y el resumen en una
 * línea («3 logros reescritos · 2 habilidades añadidas»).
 */
import type { Schemas } from '@/api/client'
import type { Say } from '@/lib/historyText'

export type ProposalChange = Schemas['ProposalChange']
/** Lo que se decide de cada cambio: aceptado o no y, en un texto, el corregido. */
export type ChangeDecision = { accept: boolean; value?: string }
export type ChangeDecisions = Record<string, ChangeDecision>

export type Noun = 'achievement' | 'skill' | 'entry' | 'field'

export function pathOf(change: ProposalChange): string[] {
  try {
    const path = JSON.parse(change.id) as unknown
    return Array.isArray(path) ? path.map(String) : []
  } catch {
    return []
  }
}

/** Las claves de la ruta del cambio, sin los elementos de lista (`#id`, `+nuevo`, `-quitado`). */
export function keysOf(change: ProposalChange): string[] {
  return pathOf(change).filter((segment) => !/^[#+-]/.test(segment))
}

/** «Logro «Migré 40 procesos…»»: el elemento anidado al que toca un cambio. */
export function nestedLabel(change: ProposalChange, t: Say): string {
  const noun = t(change.within === 'achievements' ? 'achievement' : 'nestedItem')
  return change.detail ? t('nested', { noun, detail: change.detail }) : noun
}

export function nounOf(change: ProposalChange): Noun {
  if (change.chip) return change.field === 'skills' || change.field === 'basic_skills' || change.section === 'skills' ? 'skill' : 'field'
  if (change.within === 'achievements' || (change.field === 'achievements' && change.kind !== 'modified')) return 'achievement'
  if (change.kind !== 'modified' && keysOf(change).length === 0 && change.field === change.section) return 'entry'
  return 'field'
}

/** «3 logros reescritos · 2 skills añadidas»: cuántos cambios de cada tipo. */
export function changesSummary(changes: readonly ProposalChange[], t: Say): string {
  const counts = new Map<string, number>()
  for (const change of changes) {
    const key = `${nounOf(change)}.${change.kind}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts].map(([key, count]) => t(`summary.${key}`, { count })).join(' · ')
}
