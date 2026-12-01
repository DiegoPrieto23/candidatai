/**
 * Textos del historial de «Mi perfil»: cuándo se hizo cada versión, el nombre de cada campo y cómo
 * se lee cada valor, sin claves del YAML a la vista.
 */
import type { Schemas } from '@/api/client'

// La posición llega como tupla en el esquema y como lista tras `unwrap`: vale cualquiera de las dos.
export type ItemChange = Omit<Schemas['ItemChange'], 'position'> & { position?: readonly number[] | null }
export type FieldChange = Schemas['FieldChange']
export type HistoryBlock = ItemChange['block']

/** `t` de `profileEditor` (o uno de prueba que devuelva la clave). */
export type Say = (key: string, values?: Record<string, unknown>) => string

const LANGS = new Set(['es', 'en'])
const MONTH = /^(\d{4})-(\d{2})$/

/** «Hoy, 18:05», «Ayer, 20:15», «12 nov, 09:31» y, de otro año, «12 nov 2025, 09:31». `inline`,
 * para dentro de una frase: «hoy, 18:05». */
export function versionWhen(iso: string, say: Say, locale: string, { now = new Date(), inline = false }: { now?: Date; inline?: boolean } = {}): string {
  const date = new Date(iso)
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000)
  const suffix = inline ? 'Inline' : ''
  if (days === 0) return say(`history.when.today${suffix}`, { time })
  if (days === 1) return say(`history.when.yesterday${suffix}`, { time })
  const sameYear = date.getFullYear() === now.getFullYear()
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(date)
  return say('history.when.other', { date: day, time })
}

/** El título de un bloque: el mismo que en el editor. */
export function blockTitle(block: HistoryBlock, say: Say): string {
  return block === 'search' || block === 'private' ? say(`history.blocks.${block}`) : say(`blocks.${block}.title`)
}

function humanize(key: string): string {
  const text = key.replace(/_/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** El nombre de un campo: «Nivel», «Resumen (inglés)», «Foto en Francia». */
export function fieldLabel(path: readonly string[], say: Say, country: (code: string) => string): string {
  if (path.length === 0) return ''
  const last = path[path.length - 1]
  if (path.length > 1 && LANGS.has(last)) {
    return say('history.inLanguage', { label: fieldLabel(path.slice(0, -1), say, country), language: say(`history.languages.${last}`) })
  }
  if (path.length === 3 && path[0] === 'photo_policy' && path[1] === 'by_country') {
    return say('history.fields.photo_in', { country: country(last) })
  }
  for (const key of [path.join('_'), last]) {
    const label = say(`history.fields.${key}`)
    if (label !== `history.fields.${key}`) return label
  }
  return humanize(last)
}

/** Un mes «2022-10» en palabras: «octubre de 2022» o, `short`, «oct 2022». `null` si no lo es. */
export function monthText(text: string, locale: string, short = false): string | null {
  const month = MONTH.exec(text)
  if (!month) return null
  const date = new Date(Number(month[1]), Number(month[2]) - 1, 1)
  return new Intl.DateTimeFormat(locale, { month: short ? 'short' : 'long', year: 'numeric' }).format(date)
}

/** Un texto bilingüe `{es, en}` (fase 53.4): el del idioma del portal y, si también está, el otro.
 * `null` si el valor no lo es. */
export function bilingual(value: unknown, locale: string): { main: string; other: string | null } | null {
  if (!isRecord(value)) return null
  const entries = Object.entries(value)
  if (entries.length === 0 || !entries.every(([k, v]) => LANGS.has(k) && (typeof v === 'string' || v === null || v === undefined))) return null
  const lang = locale.slice(0, 2).toLowerCase() === 'en' ? 'en' : 'es'
  const rest = lang === 'es' ? 'en' : 'es'
  const own = (value[lang] as string | null | undefined)?.trim() || ''
  const second = (value[rest] as string | null | undefined)?.trim() || ''
  if (!own && !second) return null
  return own ? { main: own, other: second || null } : { main: second, other: null }
}

/** Un objeto sin arrays: un elemento, unos campos. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Lo que no se enseña de un elemento: su id y lo vacío (nada que leer). */
export function shownEntries(value: Record<string, unknown>): [string, unknown][] {
  return Object.entries(value).filter(
    ([key, v]) => key !== 'id' && v !== null && v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && v.length === 0),
  )
}

/** Una sección con título y elementos (las «Otras secciones»): `{title, items: [{text, date}]}`. */
export function isTitledList(value: unknown): value is Record<string, unknown> & { items: unknown[] } {
  return isRecord(value) && Array.isArray(value.items) && 'title' in value
}

/** Un valor como se lee: «Sí», «marzo 2026», «F · fuerte», «Actualidad»… Nunca JSON (fase 53.4):
 * un texto bilingüe, en el idioma del portal; un objeto, «Campo: valor · Campo: valor», sin ids. */
export function valueText(path: readonly string[], value: unknown, say: Say, locale: string): string {
  const key = path[path.length - 1] ?? ''
  if (value === null || value === undefined || value === '') return say('history.empty')
  if (typeof value === 'boolean') return say(value ? 'history.yes' : 'history.no')
  if (Array.isArray(value)) return value.map((v) => valueText(path, v, say, locale)).join(value.some(isRecord) ? '; ' : ', ')
  if (typeof value === 'object') {
    const both = bilingual(value, locale)
    if (both) return both.main
    const record = value as Record<string, unknown>
    if (isTitledList(record)) {
      const items = record.items.map((item) => itemText(item, say, locale)).join('; ')
      return `${valueText(['title'], record.title, say, locale)}: ${items}`
    }
    const entries = shownEntries(record)
    // Nada que leer (`{id}`, un bilingüe vacío): como un valor vacío.
    if (entries.length === 0) return say('history.empty')
    return entries
      .map(([k, v]) => `${fieldLabel([k], say, (code) => code)}: ${valueText([k], v, say, locale)}`)
      .join(' · ')
  }
  const text = String(value)
  if (key === 'end' && text === 'present') return say('fields.present')
  const month = monthText(text, locale)
  if (month) return month
  const coded: Record<string, string> = { level: 'levels', seniority_target: 'seniority', remote_modes: 'remote' }
  if (coded[key]) {
    const label = say(`${coded[key]}.${text}`)
    if (label !== `${coded[key]}.${text}`) return label
  }
  return text
}

/** Un elemento de una lista con título: «Prácticas en ABANCA (oct 2022)». */
export function itemText(item: unknown, say: Say, locale: string): string {
  if (!isRecord(item) || !('text' in item)) return valueText([], item, say, locale)
  const text = valueText(['text'], item.text, say, locale)
  const date = typeof item.date === 'string' ? (monthText(item.date, locale, true) ?? item.date) : null
  return date ? `${text} (${date})` : text
}

/** El resumen de una versión: «Experiencia (2 cambios) · Skills (1 cambio)». */
export function versionSummary(
  entry: { first: boolean; summary: readonly { block: HistoryBlock; changes: number }[] },
  say: Say,
): string {
  if (entry.first) return say('history.first')
  if (entry.summary.length === 0) return say('history.noChanges')
  return entry.summary
    .map(({ block, changes }) =>
      block === 'private' ? say('history.privateChanged', { block: blockTitle(block, say) }) : say('history.count', { block: blockTitle(block, say), count: changes }),
    )
    .join(' · ')
}

/** Los cambios agrupados por bloque, en el orden en que llegan (el del editor). */
export function byBlock(changes: readonly ItemChange[]): [HistoryBlock, ItemChange[]][] {
  const groups = new Map<HistoryBlock, ItemChange[]>()
  for (const change of changes) {
    const list = groups.get(change.block) ?? []
    list.push(change)
    groups.set(change.block, list)
  }
  return [...groups]
}
