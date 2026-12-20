/**
 * Sugerencias de «Qué corregir» (fase 57.6), agrupadas por tipo de cambio. Solo rellenan la caja:
 * cada una añade su línea y, pulsada otra vez, la quita. Se pueden combinar y añadir texto propio;
 * lo envía quien las usa.
 */
import { CheckIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { hasLine, toggleLine } from '@/lib/correctionLines'

export interface SuggestionGroup {
  label: string
  items: string[]
}

export function CorrectionSuggestions({
  groups,
  text,
  onChange,
}: {
  groups: SuggestionGroup[]
  text: string
  onChange: (text: string) => void
}) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2">
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <div key={group.label} role="group" aria-label={group.label} className="contents">
            <span className="text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase" aria-hidden>
              {group.label}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {group.items.map((item) => {
                const on = hasLine(text, item)
                return (
                  <Button
                    key={item}
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-pressed={on}
                    className={
                      on
                        ? 'h-auto rounded-full border-primary/40 bg-accent py-1 text-left whitespace-normal text-accent-foreground'
                        : 'h-auto rounded-full py-1 text-left whitespace-normal'
                    }
                    onClick={() => onChange(toggleLine(text, item))}
                  >
                    {on && <CheckIcon aria-hidden />}
                    {item}
                  </Button>
                )
              })}
            </div>
          </div>
        ))}
    </div>
  )
}
