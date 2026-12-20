import { describe, expect, it } from 'vitest'
import { buildFileName, unknownVariables } from './fileName'

// Los mismos casos que `backend/tests/test_file_names.py`: las dos copias tienen que coincidir.
const base = {
  fullName: 'Lucía Varela Otero',
  company: 'Acme Analytics, S.L.',
  title: 'Data Engineer (Sr.)',
  day: '2026-12-18',
  kind: 'cv' as const,
  language: 'es' as const,
}

describe('buildFileName', () => {
  it('usa el patrón por defecto si está vacío o tiene una variable desconocida', () => {
    expect(buildFileName(null, base)).toBe('Lucia_Varela_Otero_CV_Acme_Analytics.pdf')
    expect(buildFileName('  ', base)).toBe('Lucia_Varela_Otero_CV_Acme_Analytics.pdf')
    expect(buildFileName('{edad}', base)).toBe('Lucia_Varela_Otero_CV_Acme_Analytics.pdf')
  })

  it('el documento sale del tipo y del idioma', () => {
    expect(buildFileName('{documento}', { ...base, language: 'en' })).toBe('Resume.pdf')
    expect(buildFileName('{document}', { ...base, kind: 'cover_letter' })).toBe('Carta.pdf')
    expect(buildFileName('{documento}', { ...base, kind: 'cover_letter', language: 'en' }, 'txt')).toBe('Cover_Letter.txt')
  })

  it('todas las variables, también en inglés', () => {
    const spanish = buildFileName('{fecha}-{nombre}-{apellido}-{documento}-{empresa}-{puesto}', base)
    expect(spanish).toBe('2026-12-18-Lucia-Varela_Otero-CV-Acme_Analytics-Data_Engineer_Sr.pdf')
    expect(buildFileName('{date}-{name}-{surname}-{document}-{company}-{title}', base)).toBe(spanish)
  })

  it('translitera y quita lo que Windows no admite', () => {
    expect(buildFileName('{nombre}_{apellido}', { ...base, fullName: 'Zoë 🚀 Ångström' })).toBe('Zoe_Angstrom.pdf')
    expect(buildFileName('{empresa} <x>:"/\\|?* {puesto}', { ...base, company: 'A/B: C*D', title: 'E?"F' })).toBe('A_B_C_D_x_E_F.pdf')
  })

  it('un dato que falta no deja separadores dobles', () => {
    expect(buildFileName(null, { ...base, company: null })).toBe('Lucia_Varela_Otero_CV.pdf')
    expect(buildFileName('{nombre}-{puesto}-{empresa}', { ...base, title: null })).toBe('Lucia-Acme_Analytics.pdf')
    expect(buildFileName('{empresa}', { ...base, company: 'ACME, S.A.U.' })).toBe('ACME.pdf')
  })

  it('evita los nombres que Windows reserva', () => {
    expect(buildFileName('{empresa}', { ...base, company: 'CON' })).toBe('_CON.pdf')
    expect(buildFileName('{empresa}', { ...base, company: 'Console' })).toBe('Console.pdf')
  })

  it('limita la longitud', () => {
    const name = buildFileName('{nombre}_{empresa}_{puesto}_{empresa}', { ...base, company: 'Empresa '.repeat(30), title: 'X'.repeat(200) })
    expect(name.length).toBeLessThanOrEqual(104)
  })
})

describe('unknownVariables', () => {
  it('lista las que no existen', () => {
    expect(unknownVariables('{nombre}_{edad}_{ }')).toEqual(['edad', ' '])
  })
})
