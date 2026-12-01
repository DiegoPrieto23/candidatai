import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { AgentRunView } from '@/api/client'
import { mockApi, renderApp, status } from '@/test/utils'

function run(changes: Partial<AgentRunView> = {}): AgentRunView {
  return {
    id: 7,
    action: 'process-jobs',
    label: 'Valorar las ofertas nuevas',
    job_id: null,
    milestone_id: null,
    agent: 'claude',
    model: null,
    status: 'running',
    prompt: 'Usa el skill process-jobs…',
    allowed_tools: [],
    progress: [],
    result: null,
    questions: [],
    error: null,
    usage: null,
    cancel_requested: false,
    can_resume: false,
    asks_permissions: false,
    created_at: '2026-12-01T10:00:00Z',
    started_at: '2026-12-01T10:00:00Z',
    finished_at: null,
    ...changes,
  }
}

/** Inicio, con la lista de ejecuciones que diga `runs` en cada momento. */
function home(runs: () => AgentRunView[], extra: Record<string, unknown> = {}) {
  return mockApi({
    'GET /status': status(),
    'GET /followups': { days_without_reply: 7, followups: [] },
    'GET /upcoming': { days: 7, items: [] },
    'GET /jobs': { items: [], total: 0, limit: 50, offset: 0 },
    'GET /agent/runs': () => {
      const list = runs()
      return { active: list.filter((r) => r.status === 'running' || r.status === 'queued').length, runs: list }
    },
    ...extra,
  })
}

const isCancel = (c: { method: string; path: string }) => c.method === 'POST' && c.path === '/agent/runs/7/cancel'

describe('Aviso de arriba con la X para detener al agente (fase 53.2)', () => {
  it('en curso: la X pide confirmación en el aviso, detiene y pasa a «Deteniendo…» hasta que para', async () => {
    let current = run()
    const calls = home(() => [current], {
      'POST /agent/runs/7/cancel': () => {
        current = run({ cancel_requested: true })
        return current
      },
    })
    renderApp('/')
    expect(await screen.findByText('El agente trabaja en segundo plano: «Valorar las ofertas nuevas».')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Detener el agente' }))
    const confirm = screen.getByRole('group', { name: /¿Detener «Valorar las ofertas nuevas»\?/ })
    // El foco va al botón seguro.
    expect(within(confirm).getByRole('button', { name: 'Seguir' })).toHaveFocus()
    await userEvent.click(within(confirm).getByRole('button', { name: 'Detener' }))
    expect(await screen.findByText('Deteniendo «Valorar las ofertas nuevas»…')).toBeInTheDocument()
    // La X sigue en su sitio, inactiva y con el foco.
    const x = screen.getByRole('button', { name: 'Detener el agente' })
    expect(x).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(x).toHaveFocus())
    expect(calls.filter(isCancel)).toHaveLength(1)
    // Cuando el worker la para, el aviso desaparece.
    current = run({ status: 'cancelled', cancel_requested: true, finished_at: '2026-12-01T10:02:00Z' })
    await waitFor(() => expect(screen.queryByText(/Deteniendo/)).not.toBeInTheDocument(), { timeout: 6000 })
  }, 15_000)

  it('«Seguir» cierra la confirmación sin detener nada y devuelve el foco a la X', async () => {
    const calls = home(() => [run()])
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Detener el agente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Seguir' }))
    expect(screen.queryByRole('group', { name: /¿Detener/ })).not.toBeInTheDocument()
    expect(screen.getByText('El agente trabaja en segundo plano: «Valorar las ofertas nuevas».')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Detener el agente' })).toHaveFocus())
    expect(calls.some(isCancel)).toBe(false)
  })

  it('Escape cierra la confirmación sin detener nada', async () => {
    const calls = home(() => [run()])
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Detener el agente' }))
    expect(screen.getByRole('group', { name: /¿Detener/ })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: /¿Detener/ })).not.toBeInTheDocument()
    expect(calls.some(isCancel)).toBe(false)
  })

  it('con una en curso y otra en cola, el aviso es de la que está en curso', async () => {
    home(() => [run({ id: 8, label: 'Generar el CV', status: 'queued', started_at: null }), run()])
    renderApp('/')
    expect(await screen.findByText('El agente trabaja en segundo plano: «Valorar las ofertas nuevas».')).toBeInTheDocument()
    expect(screen.queryByText(/Generar el CV/)).not.toBeInTheDocument()
  })

  it('en cola: la X la quita de la cola sin preguntar', async () => {
    let current = run({ status: 'queued', started_at: null })
    const calls = home(() => [current], {
      'POST /agent/runs/7/cancel': () => {
        current = run({ status: 'cancelled', started_at: null, finished_at: '2026-12-01T10:01:00Z' })
        return current
      },
    })
    renderApp('/')
    expect(await screen.findByText('En cola en segundo plano: «Valorar las ofertas nuevas».')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar de la cola' }))
    expect(screen.queryByRole('group', { name: /¿Detener/ })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/En cola en segundo plano/)).not.toBeInTheDocument())
    expect(calls.filter(isCancel)).toHaveLength(1)
  })

  it('si no se puede detener, lo dice y deja intentarlo otra vez', async () => {
    home(() => [run()], {
      'POST /agent/runs/7/cancel': {
        status: 500,
        body: { ok: false, error: { type: 'internal', message: 'Fallo', details: [] } },
      },
    })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Detener el agente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Detener' }))
    // Puede haber otro `alert` en la página: se busca por el texto.
    expect(await screen.findByText('No se ha podido detener. Conviene intentarlo otra vez.')).toHaveAttribute('role', 'alert')
    expect(screen.getByRole('button', { name: 'Detener' })).toBeEnabled()
  })
})
