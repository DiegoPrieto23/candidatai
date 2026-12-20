import { useTranslation } from 'react-i18next'
import type { DiscardReason, InboxFilter, ManualMoveResult, ManualTarget, Stage } from '@/api/client'
import { STAGE_LABEL } from '@/lib/labels'

/**
 * Cambio manual de etapa (fase 56), sin el agente. Las reglas de qué se puede mover a dónde son
 * las del servidor; aquí solo se ofrece lo que tiene sentido, para no enseñar opciones que se
 * saltarían.
 */

const BEFORE_SENT: readonly Stage[] = ['pending_detail', 'pending_extraction', 'pending_triage', 'approved', 'cv_ready']
const UNREAD: readonly Stage[] = ['pending_detail', 'pending_extraction', 'pending_triage']
const WORKING: readonly Stage[] = ['pending_extraction', 'pending_triage', 'approved', 'cv_ready', 'applied', 'in_process']
/** Destinos que piden la fecha de envío. */
export const SENDS: readonly ManualTarget[] = ['applied', 'in_process']

/** Los destinos que se ofrecen desde una etapa: avanzar (saltándose pasos) y cerrar. */
export function targetsFor(stage: Stage | null): { forward: ManualTarget[]; closing: ManualTarget[] } {
  if (!stage) return { forward: [], closing: [] }
  if (stage === 'closed') return { forward: ['approved', 'applied', 'in_process'], closing: [] }
  const forward: ManualTarget[] = []
  if (UNREAD.includes(stage)) forward.push('approved')
  if (BEFORE_SENT.includes(stage)) forward.push('applied')
  if (BEFORE_SENT.includes(stage) || stage === 'applied') forward.push('in_process')
  const closing: ManualTarget[] = []
  if (BEFORE_SENT.includes(stage)) closing.push('discarded')
  if (WORKING.includes(stage)) closing.push('rejected', 'withdrawn')
  return { forward, closing }
}

export function useTargetLabel() {
  const { t } = useTranslation('inbox')
  return (target: ManualTarget): string =>
    target === 'approved' || target === 'applied' || target === 'in_process'
      ? STAGE_LABEL[target]
      : t(`closeReason.${target}`)
}

/** A quién se aplica: unas ofertas concretas o todas las que cumplen el filtro de la Bandeja. */
export type MoveScope = { jobIds: number[]; title?: string } | { filter: InboxFilter; count: number }

export interface MoveOptions {
  reason?: DiscardReason
  note?: string
  /** Reabrir una cerrada para moverla: solo desde su propio menú, nunca en un lote. */
  reopen?: boolean
}

export interface Notice {
  result: ManualMoveResult
  count: number
  title?: string
  undone?: boolean
}

export function scopeCount(scope: MoveScope): number {
  return 'jobIds' in scope ? scope.jobIds.length : scope.count
}

