import { act, renderHook } from '@testing-library/react'
import { useTranslation } from 'react-i18next'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n, intlLocale, setSearchRegion } from '@/lib/i18n'

describe('locale por país de búsqueda', () => {
  afterEach(async () => {
    setSearchRegion(null)
    await i18n.changeLanguage('es')
  })

  it('sin país, el de siempre', () => {
    expect(intlLocale()).toBe('es-ES')
  })

  it('con país, el idioma de la UI con su región', async () => {
    setSearchRegion('MX')
    expect(intlLocale()).toBe('es-MX')
    await i18n.changeLanguage('en')
    setSearchRegion('US')
    expect(intlLocale()).toBe('en-US')
    // Mes antes que día, como en Estados Unidos.
    expect(new Intl.DateTimeFormat(intlLocale()).format(new Date(2026, 11, 3))).toBe('12/3/2026')
  })

  it('lo ya pintado se vuelve a pintar al cambiar el país', () => {
    const { result } = renderHook(() => {
      useTranslation()
      return intlLocale()
    })
    expect(result.current).toBe('es-ES')
    act(() => setSearchRegion('MX'))
    expect(result.current).toBe('es-MX')
  })

  it('«otro país» o un valor raro no cambian nada', () => {
    setSearchRegion('other')
    expect(intlLocale()).toBe('es-ES')
    setSearchRegion(undefined)
    expect(intlLocale()).toBe('es-ES')
  })
})
