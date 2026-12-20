import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jobRow, mockApi, renderApp, status } from '@/test/utils'

const page = (items: unknown[]) => ({ items, total: items.length, limit: 50, offset: 0 })
const noFollowups = { days_without_reply: 7, followups: [] }
const noUpcoming = { days: 7, items: [] }

function withStages(stages: Partial<ReturnType<typeof status>['by_stage']>) {
  const base = status()
  return { ...base, by_stage: { ...base.by_stage, ...stages } }
}

describe('Inicio', () => {
  it('resume lo que te toca hoy con enlaces a cada lista', async () => {
    mockApi({
      'GET /status': withStages({ pending_triage: 28, cv_ready: 1, pending_extraction: 3 }),
      'GET /followups': { days_without_reply: 7, followups: [{ job_id: 9, title: 'BI', company: 'Acme', url: null, channel: null, applied_at: '2026-10-01T10:00:00Z', last_followup_at: null, days_waiting: 10 }] },
      'GET /upcoming': noUpcoming,
      'GET /jobs': page([]),
    })
    renderApp('/')
    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Por hacer: 28 ofertas por revisar, 1 CV listo para enviar y 1 seguimiento pendiente.',
    })
    expect(within(heading).getByRole('link', { name: '28 ofertas por revisar' })).toHaveAttribute('href', '/bandeja/revision')
    expect(within(heading).getByRole('link', { name: '1 CV listo para enviar' })).toHaveAttribute(
      'href',
      '/bandeja?stage=cv_ready',
    )
    expect(screen.getByText(/Para el agente: 3 por leer/)).toBeInTheDocument()
  })

  it('con portales en los que buscar, «Buscar ofertas» lanza la búsqueda con lo guardado', async () => {
    const portal = {
      id: 1, kind: 'agent_browse', kind_label: 'Portal', name: 'InfoJobs', active: true, config: {}, keys_missing: false,
      browse: { allow_agent_browsing: true, search_urls: [], priority: 1, access: 'free', max_offers: 10, notes: '' },
      website: null, last_run_at: null, last_run: null,
    }
    mockApi({
      'GET /status': status(),
      'GET /followups': noFollowups,
      'GET /upcoming': noUpcoming,
      'GET /jobs': page([]),
      'GET /sources': { sources: [portal], agent_browse: { max_result_pages: 5, delay_seconds: 5, default_max_offers: 15, stop_after_known: 5 } },
    })
    renderApp('/')
    expect(await screen.findByRole('button', { name: 'Buscar ofertas' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ir a buscar ofertas' })).not.toBeInTheDocument()
  })

  it('las contraseñas sin cifrar salen en una banda de Inicio, no flotando en la esquina', async () => {
    mockApi({
      'GET /status': status(),
      'GET /followups': noFollowups,
      'GET /upcoming': noUpcoming,
      'GET /jobs': page([]),
      'GET /secrets/plaintext': {
        keyring: true,
        secrets: [{ name: 'IMAP_PASSWORD_PRINCIPAL', kind: 'mailbox', label: 'Principal' }],
      },
    })
    renderApp('/')
    const band = await screen.findByRole('region', { name: 'Guardar las contraseñas en el llavero del sistema' })
    expect(screen.getByRole('main')).toContainElement(band)
    expect(within(band).getByText('Buzón «Principal»')).toBeInTheDocument()
    await userEvent.click(within(band).getByRole('button', { name: 'Ahora no' }))
    expect(band).not.toBeInTheDocument()
  })

  it('sin nada pendiente lo dice', async () => {
    mockApi({ 'GET /status': status(), 'GET /followups': noFollowups, 'GET /upcoming': noUpcoming, 'GET /jobs': page([]) })
    renderApp('/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Nada pendiente.' })).toBeInTheDocument()
    expect(await screen.findByText(/No hay ofertas por revisar/)).toBeInTheDocument()
  })

  it('el recorrido enlaza cada etapa y marca las que te tocan', async () => {
    mockApi({
      'GET /status': withStages({ pending_triage: 4, applied: 2 }),
      'GET /followups': noFollowups,
      'GET /upcoming': noUpcoming,
      'GET /jobs': page([]),
    })
    renderApp('/')
    const triage = await screen.findByRole('link', { name: /Por hacer\s*4\s*Por revisar/ })
    expect(triage).toHaveAttribute('href', '/bandeja/revision')
    expect(screen.getByRole('link', { name: /Empresa\s*2\s*Enviada/ })).toHaveAttribute('href', '/bandeja?stage=applied')
    // En Inicio no sale la fila de recuentos de la cabecera.
    expect(screen.queryByRole('navigation', { name: 'Ofertas por etapa' })).not.toBeInTheDocument()
  })

  it('cada etapa del recorrido explica qué es y quién actúa, también con el teclado', async () => {
    mockApi({
      'GET /status': withStages({ pending_triage: 4 }),
      'GET /followups': noFollowups,
      'GET /upcoming': noUpcoming,
      'GET /jobs': page([]),
    })
    renderApp('/')
    const triage = await screen.findByRole('link', { name: /Por hacer\s*4\s*Por revisar/ })
    triage.focus()
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent(/a la espera de una decisión/)
    expect(tooltip).toHaveTextContent('Quién actúa: quien busca empleo.')
    expect(triage).toHaveAccessibleDescription(/a la espera de una decisión/)
  })

  it('lista las ofertas por revisar con más encaje primero', async () => {
    const calls = mockApi({
      'GET /status': withStages({ pending_triage: 1 }),
      'GET /followups': noFollowups,
      'GET /upcoming': noUpcoming,
      'GET /jobs': page([jobRow({ id: 7, title: 'Data Engineer', company: 'Acme', score: 81 })]),
    })
    renderApp('/')
    expect(await screen.findAllByRole('link', { name: /Data Engineer/ })).not.toHaveLength(0)
    const search = calls.find((c) => c.path === '/jobs' && c.search.get('stage') === 'pending_triage')?.search
    expect(search?.get('sort')).toBe('score')
    expect(search?.get('dir')).toBe('desc')
  })

})

describe('Primeros pasos (app recién instalada)', () => {
  const base = { 'GET /status': status(), 'GET /followups': noFollowups, 'GET /upcoming': noUpcoming, 'GET /jobs': page([]) }
  const noProfile = { exists: false, file_hash: null, profile: null, issues: [], profile_version_id: null, undo_available: 0 }
  const withProfile = { ...noProfile, exists: true, file_hash: 'h', profile: {}, profile_version_id: 1 }
  const limits = { max_result_pages: 5, delay_seconds: 5, default_max_offers: 15, stop_after_known: 5 }

  it('sin perfil ni portales: subir el CV y configurar dónde buscar con tu agente', async () => {
    mockApi({
      ...base,
      'GET /profile/editable': noProfile,
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
    })
    renderApp('/')
    const steps = await screen.findByRole('region', { name: 'Primeros pasos' })
    expect(within(steps).getByRole('button', { name: 'Subir el CV' })).toBeInTheDocument()
    expect(within(steps).getByRole('button', { name: 'Crear el perfil desde un CV' })).toBeInTheDocument()
    expect(within(steps).getByRole('button', { name: 'Configurar con el agente' })).toBeInTheDocument()
    expect(within(steps).getByRole('link', { name: 'o añadir un portal a mano' })).toHaveAttribute('href', '/fuentes/plataformas')
    // Qué hace la app y qué es tu agente, con un enlace a «Agente»; y el perfil sin agente.
    expect(within(steps).getByText(/indica cuáles encajan con el perfil/)).toBeInTheDocument()
    expect(within(steps).getByRole('link', { name: 'Qué es y cómo se instala, en «Agente»' })).toHaveAttribute('href', '/agente')
    expect(within(steps).getByRole('link', { name: /Se puede empezar a mano en «Mi perfil»/ })).toHaveAttribute('href', '/perfil')
    expect(within(steps).getByRole('link', { name: /en «Cómo funciona»/ })).toHaveAttribute('href', '/como-funciona')    // Sin portales, «Buscar ofertas» lleva el mismo punto que «Mi perfil».
    expect(await screen.findByRole('link', { name: 'Buscar ofertas (sin portales configurados)' })).toHaveAttribute('href', '/buscar')
  })

  it('sin perfil, el titular cuenta los primeros pasos y la única acción rellena es la del paso', async () => {
    mockApi({
      ...base,
      'GET /status': withStages({ pending_extraction: 1 }),
      'GET /profile/editable': noProfile,
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
    })
    renderApp('/')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Quedan 2 primeros pasos para empezar.' }),
    ).toBeInTheDocument()
    await screen.findByRole('region', { name: 'Primeros pasos' })
    // En la página: el botón del agente de la esquina es del marco y está en todas.
    const page = within(screen.getByRole('main'))
    const filled = page.getAllByRole('button').filter((b) => b.getAttribute('data-variant') === 'default')
    expect(filled.map((b) => b.textContent)).toEqual(['Subir el CV'])
    // Sin portales, buscar no podría hacer nada: el botón lleva a elegirlos y lo dice.
    const go = screen.getByRole('link', { name: 'Ir a buscar ofertas' })
    expect(go).toHaveAttribute('href', '/buscar')
    expect(go).toHaveAttribute('data-variant', 'outline')
    expect(screen.queryByRole('button', { name: 'Buscar ofertas' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Valorar las ofertas nuevas' })).toHaveAttribute('data-variant', 'outline')
  })

  it('sin ningún agente instalado, avisa y explica cómo instalar uno', async () => {
    const claude = { name: 'claude', installed: false, info: { display_name: 'Claude Code', install: { windows: 'irm https://claude.ai/install.ps1 | iex' } } }
    mockApi({
      ...base,
      'GET /agent': { available: false, agent: null, reason: 'No hay ningún agente instalado.', actions: [], background: { available: false, agent: null, reason: null }, no_agent_installed: true },
      'GET /agent/agents': { agents: [claude], launchable: [], preferences: { default_agent: null, agents: {}, actions: {} }, effective: [] },
      'GET /profile/editable': noProfile,
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
    })
    renderApp('/')
    const notice = await screen.findByRole('region', { name: 'Hace falta un agente de IA' })
    expect(within(notice).getByText(/No es la app de chat de Claude ni claude\.ai/)).toBeInTheDocument()
    expect(await within(notice).findByLabelText('Orden para instalar Claude Code')).toHaveTextContent(
      'irm https://claude.ai/install.ps1 | iex',
    )
    expect(within(notice).getByRole('link', { name: 'La guía paso a paso' })).toHaveAttribute(
      'href',
      expect.stringContaining('EMPEZAR.md#3-instalar-el-agente'),
    )
    expect(within(notice).getByRole('link', { name: 'Otros agentes, en «Agente»' })).toHaveAttribute('href', '/agente')
  })

  it('con un agente instalado, no hay aviso', async () => {
    mockApi({
      ...base,
      'GET /agent': { available: true, agent: 'claude', reason: null, actions: [], background: { available: true, agent: 'claude', reason: null }, no_agent_installed: false },
      'GET /profile/editable': noProfile,
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
    })
    renderApp('/')
    await screen.findByRole('region', { name: 'Primeros pasos' })
    expect(screen.queryByRole('region', { name: 'Hace falta un agente de IA' })).not.toBeInTheDocument()
  })

  describe('aviso de Chrome', () => {
    const SAFARI_MAC =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15'
    const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'
    const CHROME_MAC =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
    const agent = (chrome_installed: boolean) => ({
      available: true, agent: 'claude', reason: null, actions: [], background: { available: true, agent: 'claude', reason: null },
      no_agent_installed: false, chrome_installed,
    })
    const fresh = (chrome_installed: boolean) => ({
      ...base,
      'GET /agent': agent(chrome_installed),
      'GET /profile/editable': noProfile,
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
    })
    const browser = (userAgent: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    afterEach(() => {
      vi.restoreAllMocks()
      localStorage.clear()
    })

    it('en Safari y sin Chrome, recomienda descargarlo y dice qué falta en Safari', async () => {
      browser(SAFARI_MAC)
      mockApi(fresh(false))
      renderApp('/')
      const notice = await screen.findByRole('region', { name: 'CandidatAI funciona mejor en Google Chrome' })
      expect(within(notice).getByText(/Edge o Brave; en Opera.*En Safari, Firefox y los demás/)).toBeInTheDocument()
      expect(within(notice).getByRole('link', { name: 'Descargar Chrome' })).toHaveAttribute('href', 'https://www.google.com/chrome/')
    })

    it('fuera del Mac no habla de Safari', async () => {
      browser(FIREFOX_WINDOWS)
      mockApi(fresh(false))
      renderApp('/')
      const notice = await screen.findByRole('region', { name: 'CandidatAI funciona mejor en Google Chrome' })
      expect(within(notice).getByText(/En Firefox y los demás/)).toBeInTheDocument()
      expect(within(notice).queryByText(/Safari/)).not.toBeInTheDocument()
    })

    it('«Ahora no» lo quita y no vuelve', async () => {
      browser(SAFARI_MAC)
      mockApi(fresh(false))
      const view = renderApp('/')
      const notice = await screen.findByRole('region', { name: 'CandidatAI funciona mejor en Google Chrome' })
      await userEvent.click(within(notice).getByRole('button', { name: 'Ahora no' }))
      expect(screen.queryByRole('region', { name: 'CandidatAI funciona mejor en Google Chrome' })).not.toBeInTheDocument()
      view.unmount()
      renderApp('/')
      await screen.findByRole('region', { name: 'Primeros pasos' })
      expect(screen.queryByRole('region', { name: 'CandidatAI funciona mejor en Google Chrome' })).not.toBeInTheDocument()
    })

    it('con Chrome instalado, en un navegador Chromium o con los primeros pasos hechos, no sale', async () => {
      const gone = async () => {
        await screen.findByRole('heading', { level: 1 })
        expect(screen.queryByRole('region', { name: 'CandidatAI funciona mejor en Google Chrome' })).not.toBeInTheDocument()
      }
      browser(SAFARI_MAC)
      mockApi(fresh(true))
      let view = renderApp('/')
      await screen.findByRole('region', { name: 'Primeros pasos' })
      await gone()
      view.unmount()

      browser(CHROME_MAC)
      mockApi(fresh(false))
      view = renderApp('/')
      await screen.findByRole('region', { name: 'Primeros pasos' })
      await gone()
      view.unmount()

      browser(SAFARI_MAC)
      const source = { id: 1, kind: 'agent_browse', name: 'InfoJobs' }
      mockApi({ ...fresh(false), 'GET /profile/editable': withProfile, 'GET /sources': { sources: [source], agent_browse: limits } })
      renderApp('/')
      await gone()
    })
  })

  it('sin perfil, el sector se elige con las tarjetas y se guarda aparte', async () => {
    let pending: { sector: string | null; sector_other: string | null } = { sector: null, sector_other: null }
    const calls = mockApi({
      ...base,
      'GET /profile/editable': noProfile,
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
      'GET /profile/pending-sector': () => pending,
      'PUT /profile/pending-sector': (request: Request) =>
        request
          .clone()
          .json()
          .then((body: typeof pending) => {
            pending = body
            return body
          }),
    })
    renderApp('/')
    const steps = await screen.findByRole('region', { name: 'Primeros pasos' })
    const cards = await within(steps).findByRole('group', { name: '¿En qué sector se busca trabajo?' })
    expect(within(cards).getAllByRole('button')).toHaveLength(10)
    await userEvent.click(within(cards).getByRole('button', { name: /Salud y psicología/ }))
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT' && c.path === '/profile/pending-sector')?.body).toEqual({ sector: 'health', sector_other: null }),
    )
    // Elegido, el paso queda hecho con el nombre y se puede cambiar.
    expect(await within(steps).findByText('Sector: Salud y psicología')).toBeInTheDocument()
    await userEvent.click(within(steps).getByRole('button', { name: 'Cambiar' }))
    expect(within(steps).getByRole('button', { name: /Salud y psicología/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('sin perfil, el país donde se busca se elige en el mismo paso y se guarda aparte', async () => {
    let pending = { search_country: null as string | null, search_country_other: null, search_region: null, remote_international: false }
    const suggestions = (country: string, local: number) => ({
      sector: null, country, country_other: null, remote_international: false, countries: [country], local, country_changed: false, suggestions: [],
    })
    const calls = mockApi({
      ...base,
      'GET /profile/editable': noProfile,
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
      'GET /profile/pending-sector': { sector: null, sector_other: null },
      'GET /profile/pending-country': () => pending,
      'PUT /profile/pending-country': (request: Request) =>
        request
          .clone()
          .json()
          .then((body: typeof pending) => {
            pending = body
            return body
          }),
      'GET /sources/platforms/suggestions': () => suggestions(pending.search_country ?? 'ES', pending.search_country ? 4 : 9),
    })
    renderApp('/')
    const steps = await screen.findByRole('region', { name: 'Primeros pasos' })
    expect(within(steps).getByText('El sector y dónde se busca trabajo')).toBeInTheDocument()
    const countries = await within(steps).findByRole('group', { name: '¿Dónde se busca?' })
    expect(within(steps).getByText('Sin elegir, se busca en España.')).toBeInTheDocument()
    await userEvent.click(within(countries).getByRole('button', { name: /México/ }))
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT' && c.path === '/profile/pending-country')?.body).toEqual({
        search_country: 'MX', search_country_other: null, search_region: null, remote_international: false,
      }),
    )
    expect(await within(steps).findByText('Para México hay 4 portales probados. Se puede cambiar en «Mi perfil».')).toBeInTheDocument()
    expect(within(countries).getByRole('button', { name: /México/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(steps).getByRole('checkbox', { name: 'También ofertas en remoto de cualquier país' }))
    await waitFor(() => expect(pending.remote_international).toBe(true))
  })

  it('con perfil y sin sector, el paso lleva a elegirlo en Mi perfil', async () => {
    mockApi({ ...base, 'GET /profile/editable': withProfile, 'GET /sources': { sources: [], agent_browse: limits } })
    renderApp('/')
    const steps = await screen.findByRole('region', { name: 'Primeros pasos' })
    expect(within(steps).getByRole('link', { name: 'Elegirlo en «Mi perfil»' })).toHaveAttribute('href', '/perfil')
    expect(within(steps).queryByRole('group', { name: '¿En qué sector se busca trabajo?' })).not.toBeInTheDocument()
  })

  it('con el perfil hecho, ese paso queda marcado; con los dos, desaparece', async () => {
    mockApi({ ...base, 'GET /profile/editable': withProfile, 'GET /sources': { sources: [], agent_browse: limits } })
    const view = renderApp('/')
    const steps = await screen.findByRole('region', { name: 'Primeros pasos' })
    expect(within(steps).getByRole('link', { name: /Perfil creado/ })).toHaveAttribute('href', '/perfil')
    expect(within(steps).queryByRole('button', { name: 'Subir el CV' })).not.toBeInTheDocument()
    view.unmount()

    const source = { id: 1, kind: 'agent_browse', name: 'InfoJobs' }
    mockApi({ ...base, 'GET /profile/editable': withProfile, 'GET /sources': { sources: [source], agent_browse: limits } })
    renderApp('/')
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Primeros pasos' })).not.toBeInTheDocument()
  })

  it('al completar los pasos, avisa una vez de que ya se puede buscar, cuando el agente acaba', async () => {
    localStorage.clear()
    const source = { id: 1, kind: 'agent_browse', name: 'InfoJobs' }
    const done = { ...base, 'GET /profile/editable': withProfile, 'GET /sources': { sources: [source], agent_browse: limits } }
    // Con todo hecho de antes, no sale.
    mockApi({ ...done, 'GET /agent/tasks': { tasks: [] } })
    let view = renderApp('/')
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    view.unmount()

    mockApi({ ...done, 'GET /sources': { sources: [], agent_browse: limits }, 'GET /agent/tasks': { tasks: [] } })
    view = renderApp('/')
    await screen.findByRole('region', { name: 'Primeros pasos' })
    view.unmount()

    mockApi({ ...done, 'GET /agent/tasks': { tasks: [] } })
    view = renderApp('/')
    const dialog = await screen.findByRole('dialog', { name: '¡Todo listo!' })
    expect(within(dialog).getByText('¡A disfrutar de CandidatAI!')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Más tarde' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    view.unmount()

    renderApp('/')
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('se elige el agente entre los instalados, y el sector decide qué portales recomienda', async () => {
    const entry = (name: string, label: string, installed: boolean, caps: Record<string, unknown>) => ({
      name, installed, capabilities: { browser: null, headless: false, ...caps }, info: { display_name: label, install: {} },
    })
    let preferences: Record<string, unknown> = { default_agent: null, agents: { claude: { model: 'opus', preset: null } }, actions: {} }
    const calls = mockApi({
      ...base,
      'GET /agent/agents': () => ({
        agents: [
          entry('claude', 'Claude Code', true, { browser: true, headless: true }),
          entry('codex', 'Codex', true, { headless: true }),
          entry('qwen', 'Qwen Code', false, {}),
          entry('cursor', 'Cursor CLI', true, {}),
        ],
        launchable: ['claude', 'codex', 'qwen'],
        preferences,
        effective: [],
      }),
      'PUT /agent/preferences': (request: Request) =>
        request
          .clone()
          .json()
          .then((body: Record<string, unknown>) => (preferences = body)),
      'GET /profile/editable': noProfile,
      'GET /profile/pending-sector': { sector: 'health', sector_other: null },
      'GET /sources': { sources: [], agent_browse: limits },
      'GET /context/documents/cv': [],
    })
    renderApp('/')
    const steps = await screen.findByRole('region', { name: 'Primeros pasos' })
    const cards = await within(steps).findByRole('group', { name: 'Elegir el agente de IA' })
    // Solo los instalados que la app sabe abrir; los demás, nombrados.
    expect(within(cards).getAllByRole('button')).toHaveLength(2)
    expect(within(cards).getByRole('button', { name: /Claude Code.*Busca en los portales con el navegador/ })).toHaveAttribute('aria-pressed', 'false')
    expect(within(steps).getByText(/sin instalar: Qwen Code\./)).toBeInTheDocument()
    await userEvent.click(within(cards).getByRole('button', { name: /Codex.*una ventana de CandidatAI/ }))
    expect(await within(steps).findByText('Agente: Codex')).toBeInTheDocument()
    // Elegirlo no pierde el modelo de cada agente.
    expect(calls.find((c) => c.path === '/agent/preferences')?.body).toEqual({
      default_agent: 'codex', agents: { claude: { model: 'opus', preset: null } }, actions: {},
    })
    // Los portales, sin lista: los recomienda el agente con ese sector.
    expect(await within(steps).findByText(/el sector elegido \(Salud y psicología\)/)).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/platforms/suggestions')).toBe(false)
  })

  it('tras elegir portales, queda conectar el agente con el navegador hasta que se confirma', async () => {
    localStorage.clear()
    const extension = {
      name: 'Claude in Chrome',
      url: 'https://example.com/extension',
      help_url: 'https://example.com/ayuda',
      connect_command: '/chrome',
      reconnect_option: 'Reconnect extension',
    }
    const agent = (browser: Record<string, unknown>) => ({
      available: true, agent: 'claude', reason: null, actions: [], background: { available: true, agent: 'claude', reason: null }, no_agent_installed: false,
      browser: { agent: 'claude', agent_name: 'Claude Code', supported: true, worked: false, extension, ...browser },
    })
    const routes = {
      ...base,
      'GET /profile/editable': withProfile,
      'GET /sources': { sources: [{ id: 1, kind: 'agent_browse', name: 'InfoJobs' }], agent_browse: limits },
    }
    mockApi({ ...routes, 'GET /agent': agent({}) })
    const view = renderApp('/')
    const steps = await screen.findByRole('region', { name: 'Primeros pasos' })
    expect(screen.getByRole('heading', { level: 1, name: 'Queda un primer paso para empezar.' })).toBeInTheDocument()
    expect(within(steps).getByText(/Google Chrome y la extensión Claude in Chrome/)).toBeInTheDocument()
    await userEvent.click(within(steps).getByRole('button', { name: 'Cómo conectarla' }))
    const dialog = await screen.findByRole('dialog', { name: 'Conectar el agente con el navegador' })
    expect(within(dialog).getByRole('link', { name: 'Abrir la página de la extensión' })).toHaveAttribute('href', extension.url)
    expect(within(dialog).queryByText('Volver a buscar')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(steps).getByRole('button', { name: 'Ya está conectada' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Primeros pasos' })).not.toBeInTheDocument())
    view.unmount()

    // Con otro agente no hay nada que conectar: la app abre los portales en una ventana suya.
    mockApi({ ...routes, 'GET /agent': agent({ agent: 'codex', agent_name: 'Codex CLI', supported: null, extension: null }) })
    const other = renderApp('/')
    await screen.findByRole('heading', { level: 1 })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Primeros pasos' })).not.toBeInTheDocument())
    other.unmount()

    // Si una búsqueda ya trajo ofertas, no hay nada que conectar.
    mockApi({ ...routes, 'GET /agent': agent({ agent: 'codex', supported: null, extension: null, worked: true }) })
    renderApp('/')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('region', { name: 'Primeros pasos' })).not.toBeInTheDocument()
    localStorage.clear()
  })

  it('lleva a las respuestas por revisar y ofrece clasificar las nuevas con tu agente', async () => {
    mockApi({
      'GET /status': status(),
      'GET /followups': noFollowups,
      'GET /upcoming': noUpcoming,
      'GET /jobs': page([]),
      'GET /agent': { available: true, agent: 'claude', reason: null, actions: [] },
      'GET /replies': { replies: [], counts: { new: 3, proposed: 2, accepted: 0, ignored: 0 } },
    })
    renderApp('/')
    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Por hacer: 2 respuestas de empresas por revisar.',
    })
    expect(within(heading).getByRole('link')).toHaveAttribute('href', '/respuestas')
    expect(screen.getByText(/Para el agente: 3 correos sin clasificar/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Revisar respuestas/ })).toBeInTheDocument()
  })
})
