import { useTranslation } from 'react-i18next'
import type { JobMethod } from '@/api/client'

/** Fase 56.2: el portal de las ofertas de la web de la empresa o de su ATS. */
export const COMPANY_PORTAL = 'company'
export const METHODS: readonly JobMethod[] = ['agent', 'email', 'manual', 'company', 'connector']
export const AGE_OPTIONS = [7, 14, 30, 60, 90] as const
export const DEFAULT_AGE = 30

export function usePortalLabel() {
  const { t } = useTranslation('inbox')
  return (portal: string) => (portal === COMPANY_PORTAL ? t('origin.company') : portal)
}

const AGE_KEY = 'cai-inbox-max-age'

/** Los días de «Ocultar las de más de N días» que se eligieron la última vez. */
export function rememberedAge(): number {
  const stored = Number(localStorage.getItem(AGE_KEY))
  return (AGE_OPTIONS as readonly number[]).includes(stored) ? stored : DEFAULT_AGE
}

export function rememberAge(days: number) {
  localStorage.setItem(AGE_KEY, String(days))
}

/** `?age=30`: solo los valores del selector; lo demás se ignora. */
export function parseAge(raw: string | null): number | undefined {
  const value = Number(raw)
  return (AGE_OPTIONS as readonly number[]).includes(value) ? value : undefined
}
