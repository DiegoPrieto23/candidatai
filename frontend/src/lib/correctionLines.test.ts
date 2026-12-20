import { describe, expect, it } from 'vitest'
import { hasLine, toggleLine } from '@/lib/correctionLines'

describe('Líneas de «Qué corregir»', () => {
  it('añade al final, en su propia línea, y sin línea vacía al principio', () => {
    expect(toggleLine('', 'Más corta')).toBe('Más corta')
    expect(toggleLine('Empezar por la migración  \n', 'Más corta')).toBe('Empezar por la migración\nMás corta')
  })

  it('reconoce la línea aunque lleve espacios y la quita, también si está repetida', () => {
    expect(hasLine('  Más corta \nMás formal', 'Más corta')).toBe(true)
    expect(hasLine('Más cortas', 'Más corta')).toBe(false)
    expect(toggleLine('Más corta\nMás formal\n Más corta', 'Más corta')).toBe('Más formal')
  })

  it('no toca el texto propio', () => {
    expect(toggleLine('Más formal\nY sin el último párrafo', 'Más formal')).toBe('Y sin el último párrafo')
  })
})
