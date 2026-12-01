import { describe, expect, it } from 'vitest'
import { afterParts, beforeParts, wordDiff } from '@/lib/wordDiff'

describe('diff por palabras (fase 52.4)', () => {
  it('marca solo las palabras que cambian', () => {
    const parts = wordDiff('Migré 40 procesos ETL a Python.', 'Migré 45 procesos ETL a Python y dbt.')
    expect(parts.filter((p) => p.op === 'del').map((p) => p.text.trim())).toEqual(['40', 'Python.'])
    expect(parts.filter((p) => p.op === 'add').map((p) => p.text.trim())).toEqual(['45', 'Python y dbt.'])
  })

  it('el antes y el después se rearman tal cual', () => {
    const before = 'Diseñé el modelo  dimensional de ventas.'
    const after = 'Diseñé y mantuve el modelo dimensional de ventas y stock.'
    const parts = wordDiff(before, after)
    expect(beforeParts(parts).map((p) => p.text).join('').replace(/\s+/g, ' ')).toBe(before.replace(/\s+/g, ' '))
    expect(afterParts(parts).map((p) => p.text).join('')).toContain('mantuve')
    expect(afterParts(parts).map((p) => p.text).join('').replace(/\s+/g, ' ')).toBe(after)
  })

  it('un espacio de más no es un cambio y un texto vacío es todo añadido', () => {
    expect(wordDiff('a  b', 'a b').every((p) => p.op === 'same')).toBe(true)
    expect(wordDiff('', 'Nuevo texto')).toEqual([{ text: 'Nuevo texto', op: 'add' }])
  })
})
