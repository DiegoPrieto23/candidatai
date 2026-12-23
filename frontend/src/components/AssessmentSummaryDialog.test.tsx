import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AgentTaskView, AssessmentSummary } from '@/api/client'
import { markSummaryShown } from '@/lib/assessmentSummary'
import { mockApi, renderApp, status } from '@/test/utils'

function task(overrides: Partial<AgentTaskView> = {}): AgentTaskView {
  return {
    id: 3,
    action: 'process-jobs',
    job_id: null,
    milestone_id: null,
    subject: null,
    background: true,
    run_id: 11,
    stopping: false,
    stopped_by_user: false,
    interrupted: false,
    status: 'finished',
    outcome: 'done',
    done: 6,
    total: 6,
    questions: 0,
    steps: [],
    last_tool: null,
    agent: 'claude',
    asks_permissions: false,
    started_at: '2026-12-04T10:00:00Z',
    finished_at: '2026-12-04T10:05:00Z',
    ...overrides,
  }
}

const SUMMARY: AssessmentSummary = {
  run_id: 11,
  action: 'process-jobs',
  read: 5,
  total: 6,
  groups: [
    { key: 'strong', count: 2, job_ids: [1, 2] },
    { key: 'weak', count: 1, job_ids: [3] },
    { key: 'skipped', count: 2, job_ids: [4, 5] },
    { key: 'filtered', count: 1, job_ids: [6] },
  ],
  injection: { key: 'injection', count: 1, job_ids: [3] },
}

function routes(tasks: () => AgentTaskView[]) {
  return {
    'GET /status': status(),
    'GET /agent/tasks': () => ({ tasks: tasks() }),
    'GET /agent/runs/11/assessment-summary': SUMMARY,
    'GET /agent/runs/11': { id: 11, status: 'done' },
  }
}

describe('Resumen de la valoración', () => {
  beforeEach(() => localStorage.clear())

  it('al terminar con el portal abierto sale una vez, con la gráfica y la tabla', async () => {
    let polls = 0
    mockApi(routes(() => (polls++ === 0 ? [task({ status: 'running', outcome: null, finished_at: null })] : [task()])))
    renderApp('/como-funciona')
    const dialog = await screen.findByRole('dialog', { name: 'Resumen de la valoración' }, { timeout: 8000 })
    expect(await within(dialog).findByText('6 ofertas tratadas, 5 leídas en esta ejecución.')).toBeInTheDocument()
    expect(within(dialog).getByTestId('summary-bars')).toHaveTextContent('Encajan2')
    const table = within(dialog).getByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(6) // cabecera, 4 grupos y la posible inyección
    expect(within(rows[1]).getByRole('link', { name: 'Ver en la Bandeja: Encajan' })).toHaveAttribute('href', '/bandeja?ids=1,2')
    expect(within(rows[5]).getByText('Posible inyección')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // No vuelve a salir sola: se abre con «Ver resumen».
    await userEvent.click(screen.getByRole('button', { name: 'Ver resumen' }))
    expect(await screen.findByRole('dialog', { name: 'Resumen de la valoración' })).toBeInTheDocument()
  }, 15000)

  it('si ya se vio (otra pestaña o antes de recargar), al terminar no vuelve a salir', async () => {
    markSummaryShown(11)
    let polls = 0
    mockApi(routes(() => (polls++ === 0 ? [task({ status: 'running', outcome: null, finished_at: null })] : [task()])))
    renderApp('/como-funciona')
    expect(await screen.findByRole('button', { name: 'Ver resumen' }, { timeout: 8000 })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  }, 15000)

  it('una valoración que ya había terminado no lo abre sola', async () => {
    mockApi(routes(() => [task()]))
    renderApp('/como-funciona')
    expect(await screen.findByRole('button', { name: 'Ver resumen' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('también se abre desde la conversación', async () => {
    mockApi({
      ...routes(() => [task()]),
      'GET /agent/runs/11/events': { run_id: 11, status: 'done', last_seq: 0, events: [] },
      'GET /agent/agents': { agents: [] },
    })
    renderApp('/como-funciona')
    await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
    const panel = await screen.findByRole('complementary', { name: 'Ofertas valoradas' })
    await userEvent.click(within(panel).getByRole('button', { name: 'Ver resumen' }))
    expect(await screen.findByRole('dialog', { name: 'Resumen de la valoración' })).toBeInTheDocument()
  })

  it('otras acciones no tienen resumen', async () => {
    mockApi(routes(() => [task({ action: 'research-company', job_id: 42, total: 0, done: 1 })]))
    renderApp('/como-funciona')
    expect(await screen.findByText('Dosier listo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ver resumen' })).not.toBeInTheDocument()
  })
})
