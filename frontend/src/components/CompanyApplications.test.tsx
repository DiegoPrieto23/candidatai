import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Schemas } from '@/api/client'
import { jobView, mockApi, processView, renderApp, status, triageItem, triageQueue } from '@/test/utils'

/** Fase 57.2: otras candidaturas en la misma empresa, con datos ficticios. */
function apps(changes: Partial<Schemas['CompanyApplications']> = {}): Schemas['CompanyApplications'] {
  return {
    company: 'Brétema Analytics',
    active: [
      { job_id: 7, title: 'Data Engineer', stage: 'applied', applied_at: '2026-12-06T10:00:00Z', closed_by: null },
      { job_id: 8, title: 'BI Developer', stage: 'in_process', applied_at: '2026-11-15T10:00:00Z', closed_by: null },
    ],
    closed: [{ job_id: 9, title: 'Data Analyst', stage: 'closed', applied_at: '2026-03-02T10:00:00Z', closed_by: 'rejected' }],
    ...changes,
  }
}

describe('Ya hay candidaturas en esta empresa', () => {
  it('en la revisión rápida: número junto a la empresa y la línea con enlaces, etapas y las cerradas plegadas', async () => {
    const item = triageItem(1, 80)
    mockApi({
      'GET /status': status(0, 1),
      'GET /triage': triageQueue([{ ...item, job: { ...item.job, company_active: 2 } }]),
      'GET /jobs/1/company-applications': apps(),
    })
    renderApp('/triaje')
    expect(await screen.findByLabelText(/2 candidaturas en curso en/)).toBeInTheDocument()
    const detail = await screen.findByRole('article', { name: 'Oferta seleccionada' })
    const note = await within(detail).findByRole('note')
    expect(within(note).getByText('Ya hay 2 candidaturas en Brétema Analytics:')).toBeInTheDocument()
    expect(within(note).getByRole('link', { name: 'Data Engineer' })).toHaveAttribute('href', '/jobs/7')
    expect(within(note).getByText('Enviada')).toBeInTheDocument()
    expect(within(note).getByText('En proceso')).toBeInTheDocument()
    expect(within(note).queryByRole('link', { name: 'Data Analyst' })).not.toBeInTheDocument()

    await userEvent.click(within(note).getByRole('button', { name: 'y 1 cerrada' }))
    expect(within(note).getByRole('link', { name: 'Data Analyst' })).toHaveAttribute('href', '/jobs/9')
    expect(within(note).getByText('Rechazada')).toBeInTheDocument()
  })

  it('sin candidaturas en curso no hay aviso ni consulta', async () => {
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /triage': triageQueue([{ ...triageItem(1, 80), job: { ...triageItem(1, 80).job, company_active: 0 } }]),
    })
    renderApp('/triaje')
    const detail = await screen.findByRole('article', { name: 'Oferta seleccionada' })
    expect(within(detail).queryByRole('note')).not.toBeInTheDocument()
    expect(calls.some((c) => c.path === '/jobs/1/company-applications')).toBe(false)
  })

  it('en la ficha, solo con cerradas no se avisa', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': jobView({ stage: 'pending_triage' }),
      'GET /jobs/1/process': processView({ stage: 'pending_triage' }),
      'GET /jobs/1/company-applications': apps({ active: [] }),
    })
    renderApp('/jobs/1')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText(/Ya hay/)).not.toBeInTheDocument()
  })

  it('en la ficha, la línea sale bajo la cabecera', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': jobView({ stage: 'pending_triage' }),
      'GET /jobs/1/process': processView({ stage: 'pending_triage' }),
      'GET /jobs/1/company-applications': apps({ closed: [] }),
    })
    renderApp('/jobs/1')
    expect(await screen.findByText('Ya hay 2 candidaturas en Brétema Analytics:')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /cerrada/ })).not.toBeInTheDocument()
  })
})
