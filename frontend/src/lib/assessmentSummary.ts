import type { SummaryGroup } from '@/api/client'

/** Las acciones con resumen al terminar (las que valoran ofertas en tanda). */
export const SUMMARY_ACTIONS: readonly string[] = ['process-jobs', 'assess-fit']

const SHOWN_KEY = 'cai-assessment-summary-shown'

/** El pop-up sale solo una vez por ejecución: después, con «Ver resumen». */
export function summaryShown(runId: number): boolean {
  try {
    return (JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '[]') as number[]).includes(runId)
  } catch {
    return false
  }
}

export function markSummaryShown(runId: number): void {
  let seen: number[] = []
  try {
    seen = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '[]') as number[]
  } catch {
    seen = []
  }
  if (!Array.isArray(seen)) seen = []
  // Las últimas 50 bastan: una ejecución antigua no vuelve a terminar.
  localStorage.setItem(SHOWN_KEY, JSON.stringify([...seen.filter((id) => id !== runId), runId].slice(-50)))
}

/** La Bandeja con solo las ofertas de un grupo. */
// Las mismas que admite la Bandeja (y la API) en `ids`.
const MAX_IDS = 500

export function inboxLink(group: SummaryGroup): string {
  return `/bandeja?ids=${group.job_ids.slice(0, MAX_IDS).join(',')}`
}
