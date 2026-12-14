import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { mockApi, renderApp, status } from '@/test/utils'

function run(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    status: 'running',
    outcome: null,
    portals_total: 3,
    portals_done: 1,
    companies_total: 0,
    companies_done: 0,
    portals_finished: false,
    found: 12,
    passed: 9,
    known: 5,
    left_by_limit: 0,
    reopened: 0,
    created: 4,
    problems: 0,
    started_at: '2026-11-03T10:00:00Z',
    finished_at: null,
    ...overrides,
  }
}

function routes(current: unknown, extra: Record<string, unknown> = {}) {
  return { 'GET /status': status(), 'GET /agent/search-run': { run: current }, ...extra }
}

describe('Aviso de la búsqueda', () => {
  it('no sale sin búsqueda', async () => {
    const calls = mockApi(routes(null))
    renderApp('/como-funciona')
    await waitFor(() => expect(calls.some((c) => c.path === '/agent/search-run')).toBe(true))
    expect(screen.queryByText('Buscando ofertas…')).not.toBeInTheDocument()
  })

  it('dice que sigue buscando y cuánto lleva, en cualquier página', async () => {
    mockApi(routes(run()))
    renderApp('/como-funciona')
    expect(await screen.findByText('Buscando ofertas…')).toBeInTheDocument()
    expect(screen.getByText('1 de 3 portales · 4 ofertas nuevas')).toBeInTheDocument()
  })

  it('al terminar lleva a la Bandeja, y cuenta solo los problemas de verdad', async () => {
    mockApi(routes(run({ status: 'finished', outcome: 'done', portals_done: 3, problems: 1, finished_at: '2026-11-03T10:30:00Z' })))
    renderApp('/como-funciona')
    expect(await screen.findByText('Búsqueda terminada')).toBeInTheDocument()
    expect(screen.getByText('12 vistas · 9 pasan los filtros · 5 ya estaban · 4 nuevas.')).toBeInTheDocument()
    expect(screen.getByText(/^1 problema en los portales/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver en la Bandeja' })).toHaveAttribute('href', '/bandeja')
  })

  it('dice si tu agente no ha podido buscar, y no finge que hay resultado', async () => {
    mockApi(routes(run({ status: 'finished', outcome: 'no_browser', portals_done: 0, created: 0, found: 0 })))
    renderApp('/como-funciona')
    expect(await screen.findByText('El agente no ha podido buscar')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ver en la Bandeja' })).not.toBeInTheDocument()
    // Un agente sin extensión conocida: sin pasos que no le sirven.
    expect(screen.queryByRole('button', { name: 'Cómo solucionarlo' })).not.toBeInTheDocument()
  })

  it('si al agente le falta su extensión, la enlaza y explica cómo conectarla y volver a buscar', async () => {
    const url = 'https://example.com/extension'
    mockApi(
      routes(run({ status: 'finished', outcome: 'no_browser', portals_done: 0, created: 0, found: 0 }), {
        'GET /agent': {
          available: true,
          agent: 'claude',
          reason: null,
          background: { available: true, agent: 'claude', reason: null },
          actions: [],
          browser: {
            agent: 'claude',
            agent_name: 'Claude Code',
            supported: true,
            worked: true,
            extension: {
              name: 'Claude in Chrome',
              url,
              help_url: 'https://example.com/ayuda',
              connect_command: '/chrome',
              reconnect_option: 'Reconnect extension',
            },
          },
        },
      }),
    )
    renderApp('/como-funciona')
    expect(await screen.findByRole('link', { name: 'Claude in Chrome' })).toHaveAttribute('href', url)
    await userEvent.click(screen.getByRole('button', { name: 'Cómo solucionarlo' }))
    const dialog = await screen.findByRole('dialog', { name: 'Conectar el agente con el navegador' })
    const steps = within(dialog).getAllByRole('listitem')
    expect(steps).toHaveLength(6)
    // Conectarla a mano va al final, solo por si falla, y dice en qué ventana.
    expect(steps[4]).toHaveTextContent('Volver a buscar')
    expect(steps[5]).toHaveTextContent('En la ventana de terminal de Claude Code')
    expect(within(dialog).getByRole('link', { name: 'Abrir la página de la extensión' })).toHaveAttribute('href', url)
    expect(within(dialog).getByText('/chrome')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('link', { name: 'Ir a «Buscar ofertas»' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByRole('heading', { level: 1, name: 'Buscar ofertas' })).toBeInTheDocument()
  })

  it('si se queda sin noticias, lo dice en vez de seguir «buscando»', async () => {
    mockApi(routes(run({ status: 'stale' })))
    renderApp('/como-funciona')
    expect(await screen.findByText('Sin noticias del agente')).toBeInTheDocument()
    expect(screen.queryByText('Buscando ofertas…')).not.toBeInTheDocument()
  })

  it('se minimiza y se vuelve a abrir, sin dejar de seguir la búsqueda', async () => {
    const calls = mockApi(routes(run()))
    renderApp('/como-funciona')
    await userEvent.click(await screen.findByRole('button', { name: 'Minimizar el aviso' }))
    expect(screen.queryByText('El agente sigue trabajando en su ventana.')).not.toBeInTheDocument()
    expect(screen.getByText('1/3')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Buscando ofertas…: abrir el aviso' }))
    expect(screen.getByText('El agente sigue trabajando en su ventana.')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('minimizado, se abre solo al terminar: que no se te pase', async () => {
    let current = run()
    mockApi(routes(null, { 'GET /agent/search-run': () => ({ run: current }) }))
    renderApp('/como-funciona')
    await userEvent.click(await screen.findByRole('button', { name: 'Minimizar el aviso' }))
    current = run({ status: 'finished', outcome: 'done', portals_done: 3 })
    await waitFor(() => expect(screen.getByText('Búsqueda terminada')).toBeInTheDocument(), { timeout: 6000 })
    expect(screen.getByText('12 vistas · 9 pasan los filtros · 5 ya estaban · 4 nuevas.')).toBeInTheDocument()
  }, 10_000)

  it('mientras busca también se puede cerrar con la X', async () => {
    const calls = mockApi(routes(run(), { 'POST /agent/search-run/7/dismiss': { run: null } }))
    renderApp('/como-funciona')
    await userEvent.click(await screen.findByRole('button', { name: 'Cerrar el aviso' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/agent/search-run/7/dismiss')).toBe(true))
  })

  it('se cierra y no vuelve a salir', async () => {
    let current: unknown = run({ status: 'finished', outcome: 'done', portals_done: 3 })
    const calls = mockApi(
      routes(null, {
        'GET /agent/search-run': () => ({ run: current }),
        'POST /agent/search-run/7/dismiss': () => {
          current = null
          return { run: null }
        },
      }),
    )
    renderApp('/como-funciona')
    await userEvent.click(await screen.findByRole('button', { name: 'Cerrar el aviso' }))
    await waitFor(() => expect(screen.queryByText('Búsqueda terminada')).not.toBeInTheDocument())
    expect(calls.some((c) => c.method === 'POST' && c.path === '/agent/search-run/7/dismiss')).toBe(true)
  })

  it('espera a las empresas después de tu agente y cuenta las reabiertas (fase 45)', async () => {
    mockApi(routes(run({ outcome: 'done', portals_finished: true, portals_done: 3, companies_total: 2, companies_done: 1 })))
    renderApp('/')
    expect(await screen.findByText('Buscando ofertas…')).toBeInTheDocument()
    expect(screen.getByText('La app está revisando las webs de empleo de las empresas seguidas.')).toBeInTheDocument()
    expect(screen.getByText('3 de 3 portales · 1 de 2 empresas · 4 ofertas nuevas')).toBeInTheDocument()
  })

  it('al terminar dice cuántas son reaperturas y cuántas quedan por el límite', async () => {
    mockApi(
      routes(run({ status: 'finished', outcome: 'done', portals_done: 3, reopened: 2, left_by_limit: 3, finished_at: '2026-11-03T10:30:00Z' })),
    )
    renderApp('/')
    expect(
      await screen.findByText(
        '12 vistas · 9 pasan los filtros · 5 ya estaban · 4 nuevas (de ellas, 2 reabiertas). Alcanzó el límite: quedan 3 sin abrir.',
      ),
    ).toBeInTheDocument()
  })
})
