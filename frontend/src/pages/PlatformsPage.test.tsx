import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AgentBrowseSource, LinkedInPublicView, SourceView } from '@/api/client'
import { mockApi, renderApp, status } from '@/test/utils'

/** «Dónde buscar»: la sección de «Buscar ofertas» donde está la lista de portales. */
const where = () => within(screen.getByRole('region', { name: 'Dónde buscar' }))

const LIMITS = { max_result_pages: 5, delay_seconds: 5, default_max_offers: 15, stop_after_known: 5 }

function platform(id: number, browse: Partial<AgentBrowseSource>, overrides: Partial<SourceView> = {}): SourceView {
  const full: AgentBrowseSource = {
    name: 'Tecnoempleo',
    platform: 'tecnoempleo',
    search_urls: ['https://www.tecnoempleo.com/ofertas-trabajo/?te=data'],
    priority: 2,
    access: 'free',
    allow_agent_browsing: true,
    max_offers: 10,
    notes: null,
    ...browse,
  }
  const { name, ...config } = full
  return {
    id,
    kind: 'agent_browse',
    kind_label: 'Búsqueda con navegador',
    name,
    active: true,
    config,
    keys_missing: false,
    browse: { tested: false, ...full, last_seen: [] },
    last_run_at: null,
    last_run: null,
    ...overrides,
  }
}

const tecno = platform(1, {}, {
  last_run_at: '2026-10-02T09:04:00Z',
  last_run: {
    id: 7,
    actor: 'agent',
    started_at: '2026-10-02T09:00:00Z',
    finished_at: '2026-10-02T09:04:00Z',
    found: 12,
    after_filters: 4,
    created: 3,
    existing: 0, skipped_known: 0, filtered_out: 0, left_by_limit: 0, reopened: 0, known: 1,
    errors: [{ code: 'captcha', message: 'Captcha en la página 2: se para.', item: null }],
  },
})
const linkedin = platform(2, {
  name: 'LinkedIn',
  platform: 'linkedin',
  search_urls: ['https://www.linkedin.com/jobs/search/?keywords=data'],
  priority: 1,
  allow_agent_browsing: false,
})

function publicView(overrides: Partial<LinkedInPublicView> = {}): LinkedInPublicView {
  return {
    source_id: null,
    enabled: false,
    fetch_detail: false,
    enabled_at: null,
    platform_source_id: 2,
    searches: [
      {
        url: 'https://www.linkedin.com/jobs/search/?keywords=data',
        keywords: 'data',
        location: null,
        params: { keywords: 'data', f_TPR: 'r86400' },
      },
    ],
    ignored: [],
    blocked_at: null,
    next_run_at: null,
    last_run: null,
    limits: {
      max_searches_per_run: 5,
      max_pages_per_search: 2,
      delay_seconds: 10,
      min_hours_between_runs: 20,
      block_cooldown_days: 3,
      max_details_per_run: 10,
    },
    ...overrides,
  }
}

/** Los ajustes, las búsquedas y el registro de cada plataforma van plegados. */
async function openSettings() {
  for (const button of await screen.findAllByRole('button', { name: 'Ajustes y registro' })) {
    if (button.getAttribute('aria-expanded') === 'false') await userEvent.click(button)
  }
}

describe('Plataformas', () => {
  it('lista por prioridad con búsquedas, límites y resultados', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [tecno, linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView(),
    })
    renderApp('/plataformas')

    const headings = await where().findAllByRole('heading', { level: 4 })
    expect(headings.map((h) => h.textContent)).toEqual(['LinkedIn', 'Tecnoempleo'])
    expect(calls.some((c) => c.path === '/sources' && c.search.get('kind') === 'agent_browse')).toBe(true)
    // Cada una, en una línea: su último recorrido; lo demás, plegado.
    expect(screen.getByText(/12 vistas,\s+3 nuevas$/)).toBeInTheDocument()
    expect(screen.getByText(/· 1 problema/)).toBeInTheDocument()
    // Plegados aunque haya problemas: la línea del recorrido ya los cuenta.
    expect(screen.queryByText('Captcha en la página 2: se para.')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Prioridad de LinkedIn' })).not.toBeInTheDocument()
    await openSettings()
    expect(screen.getAllByText(/5 páginas de resultados por búsqueda \(para antes al llegar a lo de la búsqueda anterior\), 5 s/)[0]).toBeInTheDocument()
    const search = screen
      .getAllByRole('link', { name: 'data' })
      .find((link) => link.getAttribute('href') === tecno.browse!.search_urls[0])
    expect(search).toBeDefined()
    expect(search).toHaveAttribute('rel', 'noopener noreferrer')
    // El dominio, tal cual lo usa el portal: con `www.`.
    expect(screen.getByRole('link', { name: 'www.tecnoempleo.com' })).toHaveAttribute('href', 'https://www.tecnoempleo.com')
    // La URL completa, solo al desplegar.
    expect(screen.queryByText(tecno.browse!.search_urls[0])).not.toBeInTheDocument()
    for (const button of screen.getAllByRole('button', { name: 'Ver las URLs' })) await userEvent.click(button)
    expect(screen.getByText(tecno.browse!.search_urls[0])).toBeInTheDocument()
    expect(screen.getByText('12 vistas · 4 pasan los filtros · 1 ya estaba · 3 nuevas')).toBeInTheDocument()
    expect(screen.getByText('Captcha en la página 2: se para.')).toBeInTheDocument()
    expect(screen.getByText('El agente aún no la ha recorrido')).toBeInTheDocument()
  })

  it('los iconos los sirve la app: el navegador no pide nada a los portales', async () => {
    mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [tecno, linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView(),
    })
    const { container } = renderApp('/plataformas')
    await where().findAllByRole('heading', { level: 4 })
    // Solo está montada la pestaña «Dónde buscar»: los logos de la página son los de sus portales.
    const icons = [...container.querySelectorAll('main img')].map((img) => img.getAttribute('src'))
    expect(icons).toEqual([
      `http://127.0.0.1:8000/sources/${linkedin.id}/icon?v=linkedin.com`,
      `http://127.0.0.1:8000/sources/${tecno.id}/icon?v=tecnoempleo.com`,
    ])
  })

  it('«Ampliar búsqueda» abre el agente con su skill', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [tecno], agent_browse: LIMITS },
      'GET /agent': { available: true, agent: 'claude', reason: null, actions: [] },
      'POST /agent/launch': { ok: true, agent: 'claude', prompt: 'Usa el skill broaden-search…', message: 'ok' },
    })
    renderApp('/plataformas')
    await userEvent.click(await screen.findByRole('button', { name: 'Ampliar búsqueda' }))
    expect(await screen.findByText('Abierto en claude, en una ventana aparte detrás del navegador: si pide un permiso o una respuesta, está en la barra de tareas.')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/agent/launch')?.body).toEqual({ lang: 'es', action: 'broaden-search' })
  })

  it('activar LinkedIn pide confirmar el riesgo y manda confirm_risk', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView(),
      'POST /sources/2/browse': { status: 200, body: platform(2, { ...linkedin.browse, allow_agent_browsing: true }) },
    })
    renderApp('/plataformas')

    await userEvent.click(await screen.findByRole('switch', { name: 'Búsqueda con navegador en LinkedIn' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/puede restringir o cerrar la\s+cuenta/)).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(calls.some((c) => c.path === '/sources/2/browse')).toBe(false)

    await userEvent.click(screen.getByRole('switch', { name: 'Búsqueda con navegador en LinkedIn' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Activar bajo mi responsabilidad' }))
    expect(calls.find((c) => c.path === '/sources/2/browse')?.body).toEqual({
      confirm_risk: true,
      allow_agent_browsing: true,
    })
  })

  it('otra plataforma se desactiva sin diálogo', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [tecno], agent_browse: LIMITS },
      'POST /sources/1/browse': { status: 200, body: platform(1, { allow_agent_browsing: false }) },
    })
    renderApp('/plataformas')

    await userEvent.click(await screen.findByRole('switch', { name: /Tecnoempleo/ }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.find((c) => c.path === '/sources/1/browse')?.body).toEqual({
      confirm_risk: false,
      allow_agent_browsing: false,
    })
  })

  it('cambia las ofertas que abre en cada recorrido', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [tecno], agent_browse: LIMITS },
      'POST /sources/1/browse': { status: 200, body: platform(1, { max_offers: 40 }) },
    })
    renderApp('/plataformas')

    await openSettings()
    await userEvent.click(await screen.findByRole('combobox', { name: 'Ofertas por recorrido en Tecnoempleo' }))
    await userEvent.click(screen.getByRole('option', { name: '40' }))
    expect(calls.find((c) => c.path === '/sources/1/browse')?.body).toEqual({ confirm_risk: false, max_offers: 40 })
  })

  it('el selector de prioridad dice quién ocupa cada puesto y avisa del intercambio (fase 27.3)', async () => {
    const indeed = platform(3, { name: 'Indeed', platform: 'indeed', priority: 3, search_urls: ['https://es.indeed.com/jobs?q=data'] })
    let sources = [tecno, linkedin, indeed]
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': () => ({ sources, agent_browse: LIMITS }),
      'GET /sources/linkedin-public': publicView(),
      'POST /sources/1/browse': () => {
        // Tecnoempleo (2) pasa a la 3 e Indeed se queda con su 2.
        sources = [platform(1, { priority: 3 }), linkedin, platform(3, { ...indeed.browse, priority: 2 })]
        return { status: 200, body: sources[0] }
      },
    })
    renderApp('/plataformas')

    await openSettings()
    await userEvent.click(await screen.findByRole('combobox', { name: 'Prioridad de Tecnoempleo' }))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '1 · LinkedIn(pasará al puesto 2)',
      '2 · Tecnoempleo(actual)',
      '3 · Indeed(pasará al puesto 2)',
    ])
    await userEvent.click(screen.getByRole('option', { name: /3 · Indeed/ }))
    expect(calls.find((c) => c.path === '/sources/1/browse')?.body).toEqual({
      confirm_risk: false,
      priority: 3,
      expected_priority: 2,
    })
    // Tras guardar, la lista se vuelve a pedir y se reordena.
    await vi.waitFor(() =>
      expect(where().getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
        'LinkedIn',
        'Indeed',
        'Tecnoempleo',
      ]),
    )
  })

  it('si otra pestaña cambió el orden (409), lo dice y vuelve a cargar la lista', async () => {
    let gets = 0
    mockApi({
      'GET /status': status(),
      'GET /sources': () => {
        gets += 1
        return { sources: [tecno, linkedin], agent_browse: LIMITS }
      },
      'GET /sources/linkedin-public': publicView(),
      'POST /sources/1/browse': {
        status: 409,
        body: {
          ok: false,
          error: { type: 'conflict', message: 'El orden ha cambiado desde que lo cargaste.', details: [] },
        },
      },
    })
    renderApp('/plataformas')

    await openSettings()
    await userEvent.click(await screen.findByRole('combobox', { name: 'Prioridad de Tecnoempleo' }))
    const before = gets
    await userEvent.click(screen.getByRole('option', { name: /1 · LinkedIn/ }))
    expect(await where().findByRole('alert')).toHaveTextContent('El orden ha cambiado')
    await vi.waitFor(() => expect(gets).toBeGreaterThan(before))
  })

  it('prioridad, acceso y ofertas por recorrido se explican en un globo (fase 27.1)', async () => {
    mockApi({ 'GET /status': status(), 'GET /sources': { sources: [tecno], agent_browse: LIMITS } })
    renderApp('/plataformas')

    await openSettings()
    ;(await screen.findByRole('button', { name: 'Qué es la prioridad' })).focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/El orden en que el agente recorre las plataformas/)
    await userEvent.keyboard('{Escape}')
    screen.getByRole('button', { name: 'Qué es el acceso' }).focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/Cómo entra el agente/)
    await userEvent.keyboard('{Escape}')
    screen.getByRole('button', { name: 'Qué son las ofertas por recorrido' }).focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/Cuántas ofertas nuevas da de alta/)
  })

  it('sin plataformas, propone configurarlas con tu agente o añadir una', async () => {
    mockApi({ 'GET /status': status(), 'GET /sources': { sources: [], agent_browse: LIMITS } })
    renderApp('/plataformas')
    expect(await screen.findByText('Aún no se busca en ningún portal')).toBeInTheDocument()
    // Sin plataformas, lo destacado es configurarlas; buscar no tiene sentido aún.
    expect(screen.getByRole('button', { name: 'Configurar con el agente' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Dónde buscar' })).getByRole('button', { name: 'Añadir portal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Buscar ofertas' })).not.toBeInTheDocument()
    expect(screen.getByText(/El agente puede configurarlo/)).toBeInTheDocument()
  })

  it('sin plataformas, sugiere los portales del sector y abre «Añadir» ya relleno', async () => {
    const suggestion = (id: string, name: string, agent: boolean, extra: object = {}) => ({
      id, name, home: `https://${id}.example`, why: '', general: false, agent,
      use: agent ? [] : ['capture'], search_urls: agent ? [`https://${id}.example/empleo?q=enfermera`] : [],
      added: false, checked: '2026-12-10', ...extra,
    })
    mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [], agent_browse: LIMITS },
      'GET /sources/platforms/suggestions': {
        sector: 'health',
        countries: ['ES'],
        suggestions: [
          suggestion('portalesmedicos', 'PortalesMedicos', true),
          suggestion('infoempleo', 'Infoempleo', true, { general: true, added: true }),
          suggestion('domestika', 'Domestika', false),
        ],
      },
    })
    renderApp('/plataformas')
    const own = await screen.findByRole('list', { name: 'Portales sugeridos que recorre el agente' })
    expect(screen.getByText('Sugeridos para Salud y psicología: los recorre el agente')).toBeInTheDocument()
    // Lo que ya está guardado no se sugiere.
    expect(within(own).queryByText('Infoempleo')).not.toBeInTheDocument()
    const without = screen.getByRole('list', { name: 'Portales sugeridos que se usan sin el agente' })
    expect(within(without).getByText(/Con el botón «Enviar a CandidatAI»/)).toBeInTheDocument()
    expect(within(without).getByRole('link', { name: 'Cómo' })).toHaveAttribute('href', '/fuentes/extension')

    await userEvent.click(within(own).getByRole('button', { name: 'Añadir PortalesMedicos' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Nombre')).toHaveValue('PortalesMedicos')
    expect(within(dialog).getByLabelText('Búsquedas')).toHaveValue('https://portalesmedicos.example/empleo?q=enfermera')
  })

  it('tras cambiar de país, avisa con los portales probados y no toca las plataformas', async () => {
    let changed = true
    const suggestions = () => ({
      sector: 'technology', country: 'MX', country_other: null, remote_international: false, countries: ['MX'], local: 3,
      country_changed: changed,
      suggestions: [{ id: 'occ', name: 'OCC Mundial', home: 'https://www.occ.com.mx', why: '', general: true, agent: true, use: [], search_urls: [], added: false, checked: '2026-12-10' }],
    })
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [platform(1, {}, { browse: { ...tecno.browse!, tested: true } }), platform(2, { name: 'Bolsa local', platform: 'bolsa' }, { name: 'Bolsa local' })], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView(),
      'GET /sources/platforms/suggestions': suggestions,
      'POST /sources/platforms/suggestions/ack-country': () => {
        changed = false
        return suggestions()
      },
    })
    renderApp('/plataformas')
    // Cada plataforma dice si es un portal probado o si el agente la recorre de forma genérica.
    expect(await screen.findByText('Probado')).toBeInTheDocument()
    expect(screen.getByText('Genérico')).toHaveAttribute('title', 'No está entre los portales comprobados: el agente lo recorre de forma genérica.')

    const notice = await screen.findByRole('status', { name: '' })
    expect(within(notice).getByText('Ahora se busca en México.')).toBeInTheDocument()
    expect(within(notice).getByText(/Hay 3 portales probados para México y el sector/)).toBeInTheDocument()
    await userEvent.click(within(notice).getByRole('button', { name: 'Ver los portales de México' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/sources/platforms/suggestions/ack-country')).toBe(true))
    expect(await screen.findByRole('list', { name: 'Portales sugeridos que recorre el agente' })).toBeInTheDocument()
    expect(screen.queryByText('Ahora se busca en México.')).not.toBeInTheDocument()
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  })

  it('con un país sin catálogo, explica que los portales se añaden a mano', async () => {
    mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [], agent_browse: LIMITS },
      'GET /sources/platforms/suggestions': {
        sector: null, country: 'other', country_other: 'Bolivia', remote_international: false, countries: [], local: 0, country_changed: false, suggestions: [],
      },
    })
    renderApp('/plataformas')
    expect(
      await screen.findByText('Para Bolivia aún no hay portales probados. Los que se usen se añaden con «Añadir plataforma»: el agente los recorre igual, de forma genérica.'),
    ).toBeInTheDocument()
  })
})

describe('Búsqueda pública de LinkedIn', () => {
  const SWITCH = 'Búsqueda pública de LinkedIn sin sesión'

  it('apagada por defecto; encenderla pide confirmar el riesgo y manda confirm_risk', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView(),
      'POST /sources/linkedin-public/settings': { status: 200, body: publicView({ enabled: true }) },
    })
    renderApp('/plataformas')

    // Apagada, va plegada con los ajustes de LinkedIn.
    expect(screen.queryByRole('switch', { name: SWITCH })).not.toBeInTheDocument()
    await openSettings()
    const toggle = await screen.findByRole('switch', { name: SWITCH })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('Qué consultará')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Buscar ahora' })).not.toBeInTheDocument()

    await userEvent.click(toggle)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/prohíben el acceso automatizado/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(calls.some((c) => c.path === '/sources/linkedin-public/settings')).toBe(false)

    await userEvent.click(screen.getByRole('switch', { name: SWITCH }))
    await userEvent.click(await screen.findByRole('button', { name: 'Activar bajo mi responsabilidad' }))
    expect(calls.find((c) => c.path === '/sources/linkedin-public/settings')?.body).toEqual({
      confirm_risk: true,
      enabled: true,
    })
  })

  it('apagarla no pide confirmación', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView({ enabled: true, source_id: 9 }),
      'POST /sources/linkedin-public/settings': { status: 200, body: publicView() },
    })
    renderApp('/plataformas')
    await userEvent.click(await screen.findByRole('switch', { name: SWITCH }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.find((c) => c.path === '/sources/linkedin-public/settings')?.body).toEqual({
      confirm_risk: false,
      enabled: false,
    })
  })

  it('tras un bloqueo lo avisa y no deja buscar', async () => {
    // Una sola referencia: con dos `Date.now()` podía pasar 1 ms entre medias y el bloqueo no cuadraba.
    const now = Date.now()
    const blockedAt = new Date(now - 3_600_000).toISOString()
    const until = new Date(now + 3 * 86_400_000 - 3_600_000).toISOString()
    mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView({
        enabled: true,
        source_id: 9,
        blocked_at: blockedAt,
        next_run_at: until,
        last_run: {
          id: 4,
          actor: 'system',
          started_at: blockedAt,
          finished_at: blockedAt,
          found: 5,
          after_filters: 2,
          created: 2,
          existing: 0, skipped_known: 0, filtered_out: 0, left_by_limit: 0, reopened: 0, known: 0,
          errors: [{ code: 'blocked', message: 'LinkedIn respondió HTTP 429: corta la búsqueda.', item: null }],
        },
      }),
    })
    renderApp('/plataformas')
    expect(await screen.findByText(/LinkedIn cortó la última búsqueda/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buscar ahora' })).toBeDisabled()
    expect(screen.getByText(/2 nuevas que encajan, 0 ya conocidas/)).toBeInTheDocument()
    expect(screen.queryByText(/tras filtros/)).not.toBeInTheDocument()
  })

  it('«Buscar ahora» la ejecuta y enseña el resultado', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /sources': { sources: [linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView({ enabled: true, source_id: 9 }),
      'POST /sources/linkedin-public/run': {
        status: 200,
        body: {
          source_id: 9,
          run_id: 1,
          skipped: null,
          blocked: false,
          requests: 2,
          found: 5,
          after_filters: 3,
          created: 3,
          summaries: 3,
          existing: 0,
          job_ids: [1, 2, 3],
          errors: [],
          message: 'LinkedIn · búsqueda pública: 5 ofertas encontradas, 3 tras filtros, 3 nuevas',
        },
      },
    })
    renderApp('/plataformas')
    await userEvent.click(await screen.findByRole('button', { name: 'Buscar ahora' }))
    expect(await screen.findByText('3 nuevas que encajan')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/sources/linkedin-public/run')?.body).toEqual({})
  })
})

describe('Añadir portal', () => {
  function routes() {
    return {
      'GET /status': status(),
      'GET /sources': { sources: [tecno], agent_browse: LIMITS },
      'POST /sources/platforms': {
        status: 201,
        body: { source_id: 3, created: true, allow_agent_browsing: false, message: 'ok' },
      },
    }
  }

  it('LinkedIn: avisa de por qué conviene dejarla desactivada y la crea desactivada', async () => {
    const calls = mockApi(routes())
    renderApp('/plataformas')
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Dónde buscar' })).findByRole('button', { name: 'Añadir portal' }))
    const dialog = await screen.findByRole('dialog')
    // Fase 54.9: sin desplegable; LinkedIn se reconoce por la dirección y el nombre sale solo.
    expect(within(dialog).queryByLabelText('Portal')).not.toBeInTheDocument()
    const add = within(dialog).getByRole('button', { name: 'Añadir' })
    expect(add).toBeDisabled()
    await userEvent.type(
      within(dialog).getByLabelText('Búsquedas'),
      'https://www.linkedin.com/jobs/search/?keywords=data',
    )
    expect(within(dialog).getByRole('note')).toHaveTextContent('puede restringir o cerrar la cuenta')
    expect(within(dialog).getByText('Se reconoce como LinkedIn.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Acceso')).toHaveTextContent('Con sesión (iniciada a mano)')
    await userEvent.click(add)
    const call = calls.find((c) => c.method === 'POST' && c.path === '/sources/platforms')
    expect(call?.body).toMatchObject({ name: 'LinkedIn', platform: 'linkedin', access: 'login', allow_agent_browsing: false })
  })

  it('la prioridad de una nueva es por defecto la última; se puede poner delante de otra (fase 27.3)', async () => {
    const calls = mockApi({
      ...routes(),
      'GET /sources': { sources: [tecno, linkedin], agent_browse: LIMITS },
      'GET /sources/linkedin-public': publicView(),
    })
    renderApp('/plataformas')
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Dónde buscar' })).findByRole('button', { name: 'Añadir portal' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Nombre'), 'Indeed')
    const priority = within(dialog).getByLabelText('Prioridad (1 = primero)')
    expect(priority).toHaveTextContent('3 · la última')
    await userEvent.click(priority)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '1 · antes de LinkedIn',
      '2 · antes de Tecnoempleo',
      '3 · la última',
    ])
    await userEvent.click(screen.getByRole('option', { name: '2 · antes de Tecnoempleo' }))
    await userEvent.type(within(dialog).getByLabelText('Búsquedas'), 'https://es.indeed.com/jobs?q=bi')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Añadir' }))
    const call = calls.find((c) => c.method === 'POST' && c.path === '/sources/platforms')
    expect(call?.body).toMatchObject({ name: 'Indeed', priority: 2 })
  })

  it('en un portal conocido, las búsquedas salen solas de los puestos y las ubicaciones de tu perfil', async () => {
    const calls = mockApi({
      ...routes(),
      'GET /profile/editable': {
        exists: true,
        file_hash: 'h',
        profile: { preferences: { roles: ['Data Engineer'], locations: { preferred: ['Vigo'] }, remote_modes: ['remote'] } },
        issues: [],
        profile_version_id: 1,
        undo_available: 0,
      },
    })
    renderApp('/plataformas')
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Dónde buscar' })).findByRole('button', { name: 'Añadir portal' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Nombre'), 'indeed')
    const searches = within(dialog).getByLabelText('Búsquedas')
    await waitFor(() =>
      expect(searches).toHaveValue('https://es.indeed.com/jobs?q=Data%20Engineer&l=Vigo\nhttps://es.indeed.com/jobs?q=Data%20Engineer&l=Remoto'),
    )
    expect(within(dialog).getByText('Data Engineer · Vigo')).toBeInTheDocument()
    expect(within(dialog).getByText('Data Engineer · Remoto')).toBeInTheDocument()
    // Retocadas a mano, «Rellenar desde mi perfil» las vuelve a poner.
    await userEvent.clear(searches)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rellenar desde el perfil' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Añadir' }))
    const call = calls.find((c) => c.method === 'POST' && c.path === '/sources/platforms')
    expect((call?.body as { search_urls: string[] }).search_urls).toHaveLength(2)
  })

  it('una plataforma ya creada se edita: nombre y búsquedas', async () => {
    const calls = mockApi({
      ...routes(),
      'PUT /sources/1/platform': { ...tecno, name: 'Tecnoempleo España' },
    })
    renderApp('/plataformas')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Tecnoempleo' }))
    const dialog = await screen.findByRole('dialog')
    const name = within(dialog).getByLabelText('Nombre')
    await userEvent.clear(name)
    await userEvent.type(name, 'Tecnoempleo España')
    const searches = within(dialog).getByLabelText('Búsquedas')
    await userEvent.clear(searches)
    await userEvent.type(searches, 'https://www.tecnoempleo.com/ofertas-trabajo/?te=bi')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    const call = calls.find((c) => c.method === 'PUT')
    expect(call?.path).toBe('/sources/1/platform')
    expect(call?.body).toEqual({ name: 'Tecnoempleo España', search_urls: ['https://www.tecnoempleo.com/ofertas-trabajo/?te=bi'] })
  })

  it.each([
    ['un nombre conocido con la web de otro sitio no toma su id', 'Indeed', 'https://miportal.example/q', 'Indeed', 'portal-indeed', false],
    ['un nombre que daría el id de un portal conocido', 'InfoJobs (2)', 'https://otro.example/q', 'InfoJobs (2)', 'portal-infojobs-2', false],
    ['solo símbolos: el id sale del sitio', '***', 'https://empleo.example/q', '***', 'empleo-example', false],
    ['un subdominio de Indeed de otro país', 'Indeed UK', 'https://uk.indeed.co.uk/jobs?q=data', 'Indeed UK', 'indeed', true],
    ['sin nombre, el del portal reconocido', '', 'https://www.tecnoempleo.com/ofertas-trabajo/?te=bi', 'Tecnoempleo', 'tecnoempleo', true],
  ])('id corto: %s (fase 54.9)', async (_case, name, url, savedName, platform, recognized) => {
    const calls = mockApi(routes())
    renderApp('/plataformas')
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Dónde buscar' })).findByRole('button', { name: 'Añadir portal' }))
    const dialog = await screen.findByRole('dialog')
    if (name) await userEvent.type(within(dialog).getByLabelText('Nombre'), name.replace(/[[{]/g, '$&$&'))
    await userEvent.type(within(dialog).getByLabelText('Búsquedas'), url)
    expect(within(dialog).queryByText(/^Se reconoce como/) !== null).toBe(recognized)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Añadir' }))
    const call = calls.find((c) => c.method === 'POST' && c.path === '/sources/platforms')
    expect(call?.body).toMatchObject({ name: savedName, platform })
  })

  it('otro portal: basta con el nombre y las búsquedas; el id corto lo pone la app (fase 54.9)', async () => {
    const calls = mockApi(routes())
    renderApp('/plataformas')
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Dónde buscar' })).findByRole('button', { name: 'Añadir portal' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Id corto')).not.toBeInTheDocument()
    // El formato, con dos búsquedas de ejemplo.
    expect(within(dialog).getByText(/Una dirección por línea/)).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Nombre'), 'Empleo Galicia Técnico')
    await userEvent.type(within(dialog).getByLabelText('Búsquedas'), 'https://miportal.example/q{Enter}https://miportal.example/r')
    expect(within(dialog).queryByText(/Una dirección por línea/)).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Añadir' }))
    const call = calls.find((c) => c.method === 'POST' && c.path === '/sources/platforms')
    expect(call?.body).toMatchObject({
      name: 'Empleo Galicia Técnico',
      platform: 'empleo-galicia-tecnico',
      search_urls: ['https://miportal.example/q', 'https://miportal.example/r'],
    })
    expect(call ? (call.body as Record<string, unknown>).allow_agent_browsing : 'sin llamada').toBeUndefined()
    // Sin elegir prioridad no se manda: el servidor la pone al final (fase 27.3).
    expect(call ? (call.body as Record<string, unknown>).priority : 'sin llamada').toBeUndefined()
  })
})
