/**
 * Una caja de texto con sugerencias de la app, en lugar de un `<datalist>` del navegador (que abre
 * una lista con el aspecto del sistema). Se puede escribir lo que se quiera; mientras se escribe,
 * debajo salen las sugerencias que casan (sin distinguir mayúsculas ni tildes), con el mismo borde y
 * sombra que el resto de menús.
 *
 * Teclado: flechas para recorrerlas, Intro para elegir la marcada y Esc para cerrar. Sin ninguna
 * marcada, Intro sigue a quien usa la caja (p. ej. «Añadir» en una lista de etiquetas).
 */

import * as React from 'react'
import { Popover } from 'radix-ui'
import { Input } from '@/components/ui/input'
import { fold, matchesQuery } from '@/lib/text'
import { cn } from '@/lib/utils'

const MAX_SHOWN = 8

export function SuggestInput({
  value,
  onValueChange,
  suggestions,
  onKeyDown,
  onFocus,
  onBlur,
  wrapperClassName,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'list'> & {
  value: string
  onValueChange: (value: string) => void
  suggestions: readonly string[]
  wrapperClassName?: string
}) {
  const listId = React.useId()
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(-1)
  const query = value.trim()
  const shown = React.useMemo(
    () =>
      (query ? suggestions.filter((s) => matchesQuery(s, query) && fold(s) !== fold(query)) : suggestions).slice(0, MAX_SHOWN),
    [suggestions, query],
  )
  const visible = open && shown.length > 0
  // Si la lista cambia con una marcada (llegan otras sugerencias), no se marca ninguna fuera de ella.
  const current = active < shown.length ? active : -1
  const optionId = (i: number) => `${listId}-${i}`
  // Sin sugerencias es una caja de texto normal, y así se anuncia.
  const combobox =
    suggestions.length > 0
      ? {
          role: 'combobox' as const,
          'aria-autocomplete': 'list' as const,
          'aria-expanded': visible,
          'aria-controls': visible ? listId : undefined,
          'aria-activedescendant': visible && current >= 0 ? optionId(current) : undefined,
        }
      : {}

  const pick = (text: string) => {
    onValueChange(text)
    setOpen(false)
    setActive(-1)
  }

  return (
    <Popover.Root open={visible} onOpenChange={(next) => !next && setOpen(false)}>
      <Popover.Anchor asChild>
        <div className={cn('min-w-0', wrapperClassName)}>
          <Input
            {...props}
            {...combobox}
            autoComplete="off"
            value={value}
            onChange={(event) => {
              onValueChange(event.target.value)
              setOpen(true)
              setActive(-1)
            }}
            onFocus={(event) => {
              // Con la caja vacía no se abre sola (p. ej. al abrir un diálogo que la enfoca): con
              // la flecha abajo, sí.
              if (value.trim()) setOpen(true)
              onFocus?.(event)
            }}
            onBlur={(event) => {
              setOpen(false)
              setActive(-1)
              onBlur?.(event)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                if (shown.length === 0) return
                event.preventDefault()
                setOpen(true)
                const step = event.key === 'ArrowDown' ? 1 : -1
                setActive((current + step + shown.length) % shown.length)
                return
              }
              if (event.key === 'Enter' && visible && current >= 0) {
                event.preventDefault()
                pick(shown[current])
                return
              }
              if (event.key === 'Escape' && visible) {
                event.preventDefault()
                // Radix ya da el Esc a la capa de arriba; esto lo asegura también si la caja no está
                // en una capa de Radix pero sí dentro de algo que escucha Esc.
                event.stopPropagation()
                setOpen(false)
                return
              }
              onKeyDown?.(event)
            }}
          />
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={12}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="z-[70] w-[var(--radix-popper-anchor-width)] min-w-[12rem] overflow-hidden rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none"
        >
          <ul id={listId} role="listbox" className="max-h-60 overflow-y-auto">
            {shown.map((text, i) => (
              <li
                key={text}
                id={optionId(i)}
                role="option"
                aria-selected={i === current}
                // Antes de que la caja pierda el foco: así el clic elige.
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(text)
                }}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  'cursor-default rounded-sm px-2 py-1.5 select-none',
                  i === current && 'bg-accent text-accent-foreground',
                )}
              >
                {text}
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
