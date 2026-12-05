/**
 * Un desplegable de la app con la misma forma de usar que un `<select>` nativo: un valor, una lista
 * de opciones y `onChange` con el valor elegido. Por dentro es el `Select` de la app (mismo borde,
 * sombra y animación que el resto de menús), así que ningún desplegable se ve con el aspecto del
 * sistema.
 *
 * Una opción con valor vacío («Sin elegir», «Cualquiera») se admite: el `Select` no deja usar `''`
 * como valor y aquí se traduce por dentro. Con `value=''` y sin esa opción, se ve `placeholder`.
 */

import type { ComponentProps } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export interface ChoiceOption {
  value: string
  label: string
  disabled?: boolean
  /** Lo que se ve al pasar el ratón por la opción (p. ej. qué significa un nivel abreviado). */
  title?: string
}

// El `Select` no admite `''` como valor: la opción vacía va con este (ninguna opción real lo usa).
const EMPTY = '__empty__'
const inner = (value: string) => (value === '' ? EMPTY : value)
const outer = (value: string) => (value === EMPTY ? '' : value)

export function Choice({
  id,
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className,
  size = 'default',
  title,
  ...aria
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  options: readonly ChoiceOption[]
  placeholder?: string
  disabled?: boolean
  className?: string
  size?: ComponentProps<typeof SelectTrigger>['size']
  /** Lo que se ve al pasar el ratón por el desplegable cerrado. */
  title?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) {
  const hasEmpty = options.some((o) => o.value === '')
  return (
    <Select
      value={value === '' && !hasEmpty ? '' : inner(value)}
      onValueChange={(next) => onChange(outer(next))}
      disabled={disabled}
    >
      <SelectTrigger id={id} size={size} title={title} className={cn('w-full bg-background', className)} {...aria}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={inner(o.value)} disabled={o.disabled} title={o.title} data-value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
