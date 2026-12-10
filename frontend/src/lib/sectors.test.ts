import { describe, expect, it } from 'vitest'
import { effectiveSector, freshSuggestions, showsConsultancy, showsRequireCredentials } from './sectors'

describe('sectores', () => {
  it('«otro» y sin sector cuentan como sin sector', () => {
    expect(effectiveSector(null)).toBeNull()
    expect(effectiveSector(undefined)).toBeNull()
    expect(effectiveSector('other')).toBeNull()
    expect(effectiveSector('health')).toBe('health')
  })

  it('consultoras solo donde ceden personal, y sin sector como antes', () => {
    expect(showsConsultancy('technology')).toBe(true)
    expect(showsConsultancy('engineering')).toBe(true)
    expect(showsConsultancy('business')).toBe(true)
    expect(showsConsultancy(null)).toBe(true)
    expect(showsConsultancy('other')).toBe(true)
    expect(showsConsultancy('health')).toBe(false)
    expect(showsConsultancy('hospitality')).toBe(false)
  })

  it('el filtro de colegiación y carnés, en todos los sectores salvo tecnología (fase 55.5)', () => {
    expect(showsRequireCredentials('technology')).toBe(false)
    expect(showsRequireCredentials('health')).toBe(true)
    expect(showsRequireCredentials('industry')).toBe(true)
    expect(showsRequireCredentials('other')).toBe(true)
    expect(showsRequireCredentials(null)).toBe(true)
  })

  it('las sugerencias no repiten lo que ya descarta', () => {
    expect(freshSuggestions('prácticas, becario , SAP', ['Prácticas'])).toEqual(['becario', 'SAP'])
    expect(freshSuggestions('', [])).toEqual([])
  })
})
