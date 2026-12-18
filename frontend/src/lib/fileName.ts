/**
 * Ejemplo en vivo del nombre del fichero al descargar un CV o una carta. Copia de
 * `backend/app/services/documents/file_names.py`, que es quien decide de verdad (la cabecera de la
 * descarga): si cambia uno, cambia el otro.
 */

export const DEFAULT_PATTERN = '{nombre}_{apellido}_{documento}_{empresa}'
export const DEFAULT_PATTERN_EN = '{name}_{surname}_{document}_{company}'
export const MAX_PATTERN = 120
const MAX_PART = 40
const MAX_STEM = 100

const VARIABLES: Record<string, string> = {
  nombre: 'nombre',
  name: 'nombre',
  apellido: 'apellido',
  surname: 'apellido',
  documento: 'documento',
  document: 'documento',
  empresa: 'empresa',
  company: 'empresa',
  puesto: 'puesto',
  title: 'puesto',
  fecha: 'fecha',
  date: 'fecha',
}

const LABELS = {
  cv: { es: 'CV', en: 'Resume' },
  cover_letter: { es: 'Carta', en: 'Cover_Letter' },
} as const

// Formas jurídicas que se quitan al final del nombre de la empresa (como en el backend).
const LEGAL_FORMS = new Set(
  ('sl slu sll sa sau sc scoop scp cb sal gmbh ag kg ug se inc incorporated llc llp lp ltd limited plc ' +
    'corp corporation co company bv nv sarl sas srl spa oy ab as aps').split(' '),
)

// Nombres que Windows reserva aunque lleven extensión.
const RESERVED = new Set(['con', 'prn', 'aux', 'nul', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((i) => [`com${i}`, `lpt${i}`])])

export type DocKind = keyof typeof LABELS
export type DocLanguage = 'es' | 'en'

const VARIABLE = /\{([^{}]*)\}/g
const ascii = (text: string) => text.normalize('NFKD').replace(/[^ -~]/g, '')
const words = (text: string) => ascii(text).match(/[A-Za-z0-9]+/g) ?? []
const trimSeparators = (text: string) => text.replace(/^[_.-]+|[_.-]+$/g, '')
const part = (list: string[]) => trimSeparators(list.join('_').slice(0, MAX_PART))

/** Las variables del patrón que no existen. */
export function unknownVariables(pattern: string): string[] {
  return [...pattern.matchAll(VARIABLE)].map((m) => m[1]).filter((name) => !(name.trim() in VARIABLES))
}

function companyWords(company: string): string[] {
  const tokens = company.replace(/\./g, '').split(/\s+/).filter(Boolean)
  while (tokens.length > 1 && LEGAL_FORMS.has(ascii(tokens[tokens.length - 1]).toLowerCase().replace(/[^a-z0-9]/g, ''))) {
    tokens.pop()
  }
  return words(tokens.join(' '))
}

export interface FileNameData {
  fullName: string
  company?: string | null
  title?: string | null
  day?: string | null // AAAA-MM-DD
  kind: DocKind
  language: DocLanguage
}

/** El nombre del fichero, con su extensión. */
export function buildFileName(pattern: string | null | undefined, data: FileNameData, extension = 'pdf'): string {
  const label = LABELS[data.kind][data.language]
  const name = words(data.fullName)
  const values: Record<string, string> = {
    nombre: part(name.slice(0, 1)),
    apellido: part(name.slice(1)),
    documento: label,
    empresa: part(companyWords(data.company ?? '')),
    puesto: part(words(data.title ?? '')),
    fecha: data.day ?? '',
  }
  let chosen = (pattern ?? '').trim() || DEFAULT_PATTERN
  if (unknownVariables(chosen).length) chosen = DEFAULT_PATTERN
  let text = ascii(chosen.replace(VARIABLE, (_, key: string) => values[VARIABLES[key.trim()]]))
  text = text.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/([_.-])[_.-]+/g, '$1')
  text = trimSeparators(trimSeparators(text).slice(0, MAX_STEM))
  if (RESERVED.has(text.split('.')[0].toLowerCase())) text = `_${text}`
  return `${text || label}.${extension}`
}
