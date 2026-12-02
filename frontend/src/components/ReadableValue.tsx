/**
 * Un valor del perfil en palabras, para las propuestas de cambio y el historial (fase 53.4): nunca
 * JSON ni YAML (eso solo va en «Ver en detalle»).
 *
 * - Un texto bilingüe `{es, en}`: el del idioma del portal y, debajo, en gris y más pequeño, el otro
 *   (solo si existe).
 * - Una sección con título y elementos («Otras secciones»): el título como encabezado y los
 *   elementos en lista, con su fecha («oct 2022»).
 * - Cualquier otro objeto: «Campo: valor», con las etiquetas de siempre, sin ids y recursivo.
 * - Una lista de objetos: en viñetas.
 */
import { bilingual, fieldLabel, isRecord, isTitledList, monthText, shownEntries, valueText, type Say } from '@/lib/historyText'

type Props = { value: unknown; path: readonly string[]; say: Say; locale: string }

export function ReadableValue({ value, path, say, locale }: Props) {
  const both = bilingual(value, locale)
  if (both) {
    return (
      <span className="block">
        <span className="block break-words whitespace-pre-wrap">{both.main}</span>
        {both.other && <span className="block text-xs break-words whitespace-pre-wrap text-muted-foreground">{both.other}</span>}
      </span>
    )
  }
  if (Array.isArray(value)) {
    if (!value.some((v) => isRecord(v) || Array.isArray(v))) {
      return <span className="break-words whitespace-pre-wrap">{valueText(path, value, say, locale)}</span>
    }
    return (
      <ul className="list-disc space-y-0.5 pl-4">
        {value.map((item, index) => (
          <li key={index}>
            <ReadableValue value={item} path={path} say={say} locale={locale} />
          </li>
        ))}
      </ul>
    )
  }
  if (!isRecord(value)) {
    return <span className="break-words whitespace-pre-wrap">{valueText(path, value, say, locale)}</span>
  }
  // Nada que leer (`{id}`, un bilingüe vacío): «(vacío)», no una lista en blanco.
  if (shownEntries(value).length === 0) {
    return <span className="break-words">{valueText(path, value, say, locale)}</span>
  }
  if (isTitledList(value)) return <TitledList value={value} say={say} locale={locale} />
  // Un elemento de una lista con su texto y su fecha: en una línea.
  if ('text' in value && shownEntries(value).every(([key]) => key === 'text' || key === 'date')) {
    return <DatedText text={value.text} date={value.date} say={say} locale={locale} />
  }
  return (
    <dl className="space-y-0.5">
      {shownEntries(value).map(([key, v]) => (
        <div key={key} className="flex flex-wrap gap-x-1.5">
          <dt className="text-muted-foreground">{fieldLabel([key], say, (code) => code)}:</dt>
          <dd className="min-w-0 break-words">
            <ReadableValue value={v} path={[...path, key]} say={say} locale={locale} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

function DatedText({ text, date, say, locale }: { text: unknown; date: unknown; say: Say; locale: string }) {
  const when = typeof date === 'string' && date ? (monthText(date, locale, true) ?? date) : null
  const hasText = text !== null && text !== undefined && text !== ''
  return (
    <span className="block">
      {hasText && <ReadableValue value={text} path={['text']} say={say} locale={locale} />}
      {when && <span className="block text-xs text-muted-foreground">{when}</span>}
    </span>
  )
}

function TitledList({ value, say, locale }: { value: Record<string, unknown> & { items: unknown[] }; say: Say; locale: string }) {
  const rest = shownEntries(value).filter(([key]) => key !== 'title' && key !== 'items')
  return (
    <div className="space-y-1">
      <div className="font-medium">
        <ReadableValue value={value.title} path={['title']} say={say} locale={locale} />
      </div>
      {value.items.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4">
          {value.items.map((item, index) => (
            <li key={index}>
              <ReadableValue value={item} path={['items']} say={say} locale={locale} />
            </li>
          ))}
        </ul>
      )}
      {rest.length > 0 && <ReadableValue value={Object.fromEntries(rest)} path={[]} say={say} locale={locale} />}
    </div>
  )
}
