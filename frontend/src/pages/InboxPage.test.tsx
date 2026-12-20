import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { jobRow, jobView, mockApi, renderApp, status } from '@/test/utils'

const page = (items = [jobRow()]) => ({ items, total: items.length, limit: 50, offset: 0 })
const moved = (ids: number[], target: string) => ({ change_id: 'c1', target, moved: ids, skipped: [], adjusted: [] })
const undone = (ids: number[]) => ({ change_id: 'c1', restored: ids, kept: [] })

describe('Bandeja', () => {
  it('lista las ofertas con empresa, modalidad y etapa', async () => {
    mockApi({
      'GET /status': status(1, 1),
      'GET /jobs': page([
        jobRow(),
        jobRow({ id: 2, title: 'BI Developer', company: 'Faro Logística', stage: 'pending_extraction', remote_mode: null, risk_flags: ['injection_phrase'] }),
      ]),
    })
    renderApp('/bandeja')

    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3) // cabecera + 2
    expect(within(rows[1]).getByText('Data Engineer')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Híbrido')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Por revisar')).toBeInTheDocument()
    expect(within(rows[1]).getByText('vista hoy')).toBeInTheDocument() // sin fecha de publicación
    expect(within(rows[2]).getByText('Sin leer')).toBeInTheDocument()
    expect(within(rows[2]).getByLabelText('Posible contenido dirigido a una IA')).toBeInTheDocument()
    expect(within(rows[1]).getByRole('link', { name: 'Data Engineer' })).toHaveAttribute('href', '/jobs/1')
    expect(within(rows[1]).getByText('Sin encaje')).toBeInTheDocument()
  })

  it('con ?ids (un grupo del resumen de una valoración) pide solo esas ofertas y se quita', async () => {
    const calls = mockApi({ 'GET /status': status(1, 1), 'GET /jobs': page() })
    renderApp('/bandeja?ids=3,7,x,3')
    await screen.findByRole('table')
    const last = () => calls.filter((c) => c.path === '/jobs').at(-1)!.search
    expect(last().getAll('ids')).toEqual(['3', '7'])
    expect(screen.getByText('Se muestran las 2 ofertas del resumen de una valoración.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar el filtro' }))
    await waitFor(() => expect(last().getAll('ids')).toEqual([]))
    expect(screen.queryByText(/resumen de una valoración/)).not.toBeInTheDocument()
  })

  it('filtra por modalidad, salario y encaje, y los guarda en la URL', async () => {
    const calls = mockApi({ 'GET /status': status(1, 1), 'GET /jobs': page() })
    renderApp('/bandeja')
    await screen.findByRole('table')
    const last = () => calls.filter((c) => c.path === '/jobs').at(-1)!.search
    expect(last().get('remote_mode')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Limpiar filtros' })).not.toBeInTheDocument()

    const pick = async (filter: string, option: string) => {
      await userEvent.click(screen.getByRole('combobox', { name: filter }))
      await userEvent.click(await screen.findByRole('option', { name: option }))
    }
    await pick('Modalidad', 'Remoto')
    await waitFor(() => expect(last().get('remote_mode')).toBe('remote'))
    await pick('Salario', 'Con salario')
    await waitFor(() => expect(last().get('has_salary')).toBe('true'))
    await pick('Encaje', 'Encaje de 70 o más')
    await waitFor(() => expect(last().get('min_score')).toBe('70'))
    expect(last().get('has_score')).toBeNull()
    await pick('Encaje', 'Sin encaje')
    await waitFor(() => expect(last().get('has_score')).toBe('false'))
    expect(last().get('min_score')).toBeNull()
    await pick('Salario', 'Sin salario')
    await waitFor(() => expect(last().get('has_salary')).toBe('false'))

    await userEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    await waitFor(() => expect(last().get('remote_mode')).toBeNull())
    expect(last().get('has_salary')).toBeNull()
    expect(last().get('has_score')).toBeNull()
  })

  it('arranca con los filtros de la URL y los ignora si no valen', async () => {
    const calls = mockApi({ 'GET /status': status(1, 1), 'GET /jobs': page() })
    renderApp('/bandeja?mode=hybrid&salary=yes&fit=85')
    await screen.findByRole('table')
    const search = calls.find((c) => c.path === '/jobs')!.search
    expect(search.get('remote_mode')).toBe('hybrid')
    expect(search.get('has_salary')).toBe('true')
    expect(search.get('min_score')).toBe('85')
    expect(screen.getByRole('combobox', { name: 'Modalidad' })).toHaveTextContent('Híbrido')
    expect(screen.getByRole('button', { name: 'Limpiar filtros' })).toBeInTheDocument()
  })

  it('enseña el score del último match', async () => {
    mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page([jobRow({ score: 81 })]) })
    renderApp('/bandeja')
    const table = await screen.findByRole('table')
    expect(within(table).getByLabelText(/Encaje de 81 sobre 100/)).toBeInTheDocument()
  })

  it('«Sin encaje» dice por qué al pasar el ratón: sin perfil o sin leer', async () => {
    const noProfile = { exists: false, file_hash: null, profile: null, issues: [], profile_version_id: null, undo_available: 0 }
    const rows = page([
      jobRow({ score: null }),
      jobRow({ id: 2, title: 'BI Developer', stage: 'pending_extraction', remote_mode: null, score: null }),
    ])
    mockApi({ 'GET /status': status(1, 1), 'GET /jobs': rows, 'GET /profile/editable': { ...noProfile, exists: true } })
    const { unmount } = renderApp('/bandeja')
    let table = await screen.findByRole('table')
    const unread = within(table).getAllByRole('row')[2]
    expect(within(unread).getByText('Sin encaje calculado: el agente aún no ha leído la oferta.')).toBeInTheDocument()
    await userEvent.hover(within(unread).getByText('Sin encaje'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('el agente aún no ha leído la oferta')
    unmount()

    mockApi({ 'GET /status': status(1, 1), 'GET /jobs': rows, 'GET /profile/editable': noProfile })
    renderApp('/bandeja')
    table = await screen.findByRole('table')
    expect(await within(table).findAllByText('Sin encaje calculado: falta el perfil. Se crea en «Mi perfil».')).toHaveLength(2)
  })

  it('filtra por la etapa de la URL y busca con retardo', async () => {
    const calls = mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page() })
    renderApp('/bandeja?stage=pending_triage')

    expect(await screen.findByRole('heading', { level: 1, name: 'Por revisar' })).toBeInTheDocument()
    const first = calls.find((c) => c.path === '/jobs')!
    expect(first.search.get('stage')).toBe('pending_triage')

    await userEvent.type(screen.getByRole('searchbox'), 'bretema')
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/jobs' && c.search.get('q') === 'bretema')).toBe(true),
    )
    // No una consulta por tecla.
    expect(calls.filter((c) => c.path === '/jobs' && c.search.get('q')?.startsWith('b')).length).toBeLessThan(3)
  })

  it('enseña el salario y ordena por salario, encaje y fecha desde la cabecera', async () => {
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /jobs': page([
        jobRow({ salary: { min: 40000, max: 50000, currency: 'EUR', period: 'year' } }),
        jobRow({ id: 2, title: 'BI Developer' }),
      ]),
    })
    renderApp('/bandeja?stage=approved')

    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByText(/40\.000\s€ - 50\.000\s€ \/ año/)).toBeInTheDocument()
    expect(within(rows[2]).getByText('No lo indica')).toBeInTheDocument()
    const lastJobsCall = () => calls.filter((c) => c.path === '/jobs').at(-1)!
    expect(lastJobsCall().search.get('sort')).toBe('posted') // por defecto: las publicadas hace menos
    expect(lastJobsCall().search.get('dir')).toBe('desc')

    await userEvent.click(within(table).getByRole('button', { name: 'Salario' }))
    await waitFor(() => expect(lastJobsCall().search.get('sort')).toBe('salary'))
    expect(lastJobsCall().search.get('dir')).toBe('desc')
    expect(lastJobsCall().search.get('stage')).toBe('approved')
    expect(within(table).getByRole('columnheader', { name: 'Salario' })).toHaveAttribute('aria-sort', 'descending')

    await userEvent.click(within(table).getByRole('button', { name: 'Salario' }))
    await waitFor(() => expect(lastJobsCall().search.get('dir')).toBe('asc'))

    await userEvent.click(within(table).getByRole('button', { name: 'Encaje' }))
    await waitFor(() => expect(lastJobsCall().search.get('sort')).toBe('score'))
    expect(lastJobsCall().search.get('dir')).toBe('desc')
  })

  it('muestra un estado vacío que invita a dar de alta', async () => {
    mockApi({ 'GET /status': status(), 'GET /jobs': page([]) })
    renderApp('/bandeja')
    expect(await screen.findByText('La bandeja está vacía')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Añadir la primera/ })).toHaveAttribute('href', '/nueva')
  })

  it('explica cómo arrancar la API si no responde', async () => {
    mockApi({})
    globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
    renderApp('/bandeja')
    expect(await screen.findByText('CandidatAI no responde')).toBeInTheDocument()
    expect(screen.getByText(/Hay que abrirla desde su acceso directo/)).toBeInTheDocument()
  })
})

describe('Cabecera', () => {
  it('las etapas son filtros de la Bandeja, con su recuento', async () => {
    const calls = mockApi({ 'GET /status': status(3, 2), 'GET /jobs': page() })
    renderApp('/bandeja')

    const filters = await screen.findByRole('radiogroup', { name: 'Filtrar por etapa' })
    await waitFor(() => expect(within(filters).getByRole('radio', { name: /Por leer\s*3/ })).toBeInTheDocument())
    expect(within(filters).getByRole('radio', { name: /Todas\s*5/ })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(within(filters).getByRole('radio', { name: /Por revisar\s*2/ }))
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs' && c.search.get('stage') === 'pending_triage')).toBe(true))
    // De 25 en 25.
    expect(calls.find((c) => c.path === '/jobs')?.search.get('limit')).toBe('25')
    // Sin avisos fijos arriba: lo que espera se cuenta en Inicio y en la barra lateral.
    expect(screen.queryByText(/por leer\./)).not.toBeInTheDocument()
  })

  it('los filtros de etapa son una sola parada de Tab y se recorren con flechas', async () => {
    const calls = mockApi({ 'GET /status': status(3, 2), 'GET /jobs': page() })
    renderApp('/bandeja')
    const filters = await screen.findByRole('radiogroup', { name: 'Filtrar por etapa' })
    const all = within(filters).getByRole('radio', { name: /Todas/ })
    const radios = within(filters).getAllByRole('radio')
    expect(radios).toHaveLength(9)
    // Solo la elegida entra en el orden de Tab.
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([all])

    all.focus()
    await userEvent.keyboard('{ArrowRight}')
    const next = radios[1]!
    await waitFor(() => expect(next).toHaveAttribute('aria-checked', 'true'))
    expect(next).toHaveFocus()
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs' && c.search.get('stage') === 'pending_detail')).toBe(true))
    await userEvent.keyboard('{End}')
    await waitFor(() => expect(radios[8]).toHaveAttribute('aria-checked', 'true'))
    await userEvent.keyboard('{ArrowRight}') // vuelve al principio
    await waitFor(() => expect(all).toHaveAttribute('aria-checked', 'true'))
    // Un Tab sale del grupo.
    await userEvent.tab()
    expect(filters).not.toContainElement(document.activeElement as HTMLElement)
  })

  it('cambia entre tema del sistema, claro y oscuro', async () => {
    mockApi({ 'GET /status': status(), 'GET /jobs': page() })
    renderApp('/bandeja')
    const toggle = screen.getByRole('button', { name: 'Tema: el del sistema' })
    await userEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Tema: claro' })).toBeInTheDocument()
    expect(document.documentElement).not.toHaveClass('dark')
    await userEvent.click(screen.getByRole('button', { name: 'Tema: claro' }))
    expect(document.documentElement).toHaveClass('dark')
  })
})

describe('Qué es cada etapa y cómo avanzar', () => {
  const guide = () => screen.findByRole('region', { name: 'Qué es esta etapa y cómo avanzar' })

  it('en «Todas», el recorrido entero', async () => {
    mockApi({ 'GET /status': status(), 'GET /jobs': page() })
    renderApp('/bandeja')
    expect(await guide()).toHaveTextContent('Por completar → Por leer → Por revisar')
  })

  it('en «Por completar», los pasos con la extensión y el enlace a su guía', async () => {
    mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page() })
    renderApp('/bandeja?stage=pending_detail')
    const box = await guide()
    expect(box).toHaveTextContent('el agente no entra en LinkedIn')
    expect(within(box).getAllByRole('listitem')).toHaveLength(3)
    expect(within(box).getByRole('link', { name: 'Se instala en unos minutos' })).toHaveAttribute('href', '/fuentes/extension')
    expect(within(box).getByRole('link', { name: 'Por completar' })).toHaveAttribute('href', '/bandeja/por-completar')
  })

  it('en «Por leer» ofrece «Valorar las ofertas nuevas» y en «Por revisar», solo ir a revisarlas (ya no hay botón aparte para valorarlas)', async () => {
    mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page() })
    const { unmount } = renderApp('/bandeja?stage=pending_extraction')
    let box = await guide()
    expect(within(box).getByRole('button', { name: 'Valorar las ofertas nuevas' })).toBeInTheDocument()
    expect(box).toHaveTextContent('calcula su encaje (de 0 a 100)')
    unmount()

    renderApp('/bandeja?stage=pending_triage')
    box = await guide()
    expect(within(box).getByRole('link', { name: 'Abrir la revisión rápida' })).toHaveAttribute('href', '/bandeja/revision')
    expect(within(box).queryByRole('button', { name: 'Valorar las que están por revisar' })).not.toBeInTheDocument()
    expect(box).toHaveTextContent('Ninguna cambia de etapa sin una decisión manual')
  })

  it('en «Por leer», junto a «Valorar las ofertas nuevas», dice si está la comparación por significado y para qué sirve', async () => {
    const extra = { installed: true, wanted: true, disabled: false, in_docker: false, installing: false, error: null }
    mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page(), 'GET /matching/semantic': extra })
    renderApp('/bandeja?stage=pending_extraction')
    const box = await guide()
    await userEvent.click(await within(box).findByRole('button', { name: /Comparación por significado: activada/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('aunque usen palabras distintas')
    expect(within(dialog).getByText(/Funciona entre idiomas/)).toBeInTheDocument()
    expect(within(dialog).getByRole('status')).toHaveTextContent('Comparación por significado: activada')
    expect(within(dialog).queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument()
  })

  it('sin la comparación por significado, el mismo botón lleva a instalarla', async () => {
    const extra = { installed: false, wanted: false, disabled: false, in_docker: false, installing: false, error: null }
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /jobs': page(),
      'GET /matching/semantic': extra,
      'POST /matching/semantic/install': { ...extra, wanted: true, installing: true },
    })
    renderApp('/bandeja?stage=pending_extraction')
    const box = await guide()
    await userEvent.click(await within(box).findByRole('button', { name: /Comparación por significado: sin activar/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Instalar' }))
    expect(calls.some((c) => c.method === 'POST' && c.path === '/matching/semantic/install')).toBe(true)
  })
})

describe('Volver a la Bandeja desde una oferta', () => {
  it('«Bandeja de ofertas» vuelve a la misma etapa y filtros desde los que se abrió', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs': page([jobRow({ id: 1, title: 'Data Engineer', stage: 'approved' })]),
      'GET /jobs/1': jobView(),
    })
    renderApp('/bandeja?stage=approved&remote=remote')
    await userEvent.click(await screen.findByRole('link', { name: 'Data Engineer' }))
    const back = await within(screen.getByRole('main')).findByRole('link', { name: 'Bandeja de ofertas' })
    expect(back).toHaveAttribute('href', '/bandeja?stage=approved&remote=remote')
  })

  it('sin pasar antes por la Bandeja, vuelve a la Bandeja entera', async () => {
    mockApi({ 'GET /status': status(), 'GET /jobs/1': jobView() })
    renderApp('/jobs/1')
    expect(await within(screen.getByRole('main')).findByRole('link', { name: 'Bandeja de ofertas' })).toHaveAttribute(
      'href',
      '/bandeja',
    )
  })
})

describe('Descartar desde la Bandeja (fase 27.6)', () => {
  const summaries = () =>
    page([
      jobRow({ id: 1, title: 'Analytics Engineer', stage: 'pending_detail', remote_mode: null, url: 'https://portal.example/1' }),
      jobRow({ id: 2, title: 'BI Developer', stage: 'pending_detail', remote_mode: null }),
    ])

  it('«Abrir» dice en qué web se abre la oferta (fase 48.4)', async () => {
    mockApi({
      'GET /status': status(0, 0, 1),
      'GET /jobs': page([
        jobRow({ id: 1, title: 'Analytics Engineer', stage: 'pending_detail', site: { kind: 'portal', name: 'LinkedIn', host: 'linkedin.com' } }),
      ]),
    })
    renderApp('/bandeja?stage=pending_detail')
    const table = await screen.findByRole('table')
    const link = within(table).getByRole('link', { name: 'Abrir Analytics Engineer en LinkedIn' })
    expect(link).toHaveAttribute('title', 'linkedin.com')
    expect(link).toHaveTextContent('Abrir')
  })

  it('«Por leer» valora las nuevas y «Por revisar», aparte, las que faltan', async () => {
    mockApi({ 'GET /status': status(1, 1), 'GET /jobs': page() })
    const { unmount } = renderApp('/bandeja?stage=pending_extraction')
    expect(await screen.findByRole('button', { name: 'Valorar las ofertas nuevas' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Valorar las que faltan' })).not.toBeInTheDocument()
    unmount()

    mockApi({ 'GET /status': status(1, 1), 'GET /jobs': page() })
    renderApp('/bandeja?stage=pending_triage')
    expect(await screen.findByRole('button', { name: 'Valorar las que faltan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Valorar las ofertas nuevas' })).not.toBeInTheDocument()
  })

  it('solo enseña «Descartar» en la fila en «Por completar» y «Por leer»; las casillas, en todas', async () => {
    mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page() })
    renderApp('/bandeja?stage=pending_triage')
    const table = await screen.findByRole('table')
    expect(within(table).queryByRole('button', { name: /^Descartar/ })).not.toBeInTheDocument()
    expect(within(table).getByRole('checkbox', { name: 'Seleccionar Data Engineer' })).toBeInTheDocument()
  })

  it('descarta en un clic con «No me interesa», sin abrir la ficha, y «Deshacer» la devuelve', async () => {
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /jobs': summaries(),
      'POST /jobs/stage': moved([1], 'discarded'),
      'POST /jobs/stage/undo': undone([1]),
    })
    renderApp('/bandeja?stage=pending_detail')
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('link', { name: 'Abrir Analytics Engineer en su portal' })).toHaveAttribute(
      'href',
      'https://portal.example/1',
    )

    await userEvent.click(within(table).getByRole('button', { name: 'Descartar Analytics Engineer' }))
    expect(await screen.findByText(/pasa a Descartada/)).toBeInTheDocument()
    await waitFor(() => expect(within(table).queryByText('Analytics Engineer')).not.toBeInTheDocument())
    expect(within(table).getByText('BI Developer')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Por completar' })).toBeInTheDocument() // sigue en la Bandeja
    const posts = calls.filter((c) => c.method === 'POST')
    expect(posts.map((c) => c.body)).toEqual([{ target: 'discarded', reason: 'not_interested', job_ids: [1] }])

    await userEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    await waitFor(() => expect(within(table).getByText('Analytics Engineer')).toBeInTheDocument())
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body).toEqual({ change_id: 'c1' })
    expect(await screen.findByText('Cambio deshecho.')).toBeInTheDocument()
  })

  it('si la API falla, la fila sigue y avisa', async () => {
    mockApi({
      'GET /status': status(1, 0),
      'GET /jobs': page([jobRow({ id: 1, title: 'Analytics Engineer', stage: 'pending_extraction' })]),
      'POST /jobs/stage': { status: 400, body: { ok: false, error: { type: 'invalid_request', message: 'No hay ofertas que mover.', details: [] } } },
    })
    renderApp('/bandeja?stage=pending_extraction')
    const table = await screen.findByRole('table')
    expect(within(table).queryByRole('link', { name: /en su portal/ })).not.toBeInTheDocument() // solo en «Por completar»
    await userEvent.click(within(table).getByRole('button', { name: 'Descartar Analytics Engineer' }))
    expect(await screen.findByText(/No hay ofertas que mover/)).toBeInTheDocument()
    expect(within(table).getByText('Analytics Engineer')).toBeInTheDocument()
  })

  it('el ▾ abre el diálogo para dar otro motivo', async () => {
    const calls = mockApi({ 'GET /status': status(0, 1), 'GET /jobs': summaries(), 'POST /jobs/stage': moved([2], 'discarded') })
    renderApp('/bandeja?stage=pending_detail')
    const table = await screen.findByRole('table')
    await userEvent.click(within(table).getByRole('button', { name: 'Descartar BI Developer con otro motivo' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Descartar con otro motivo…' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('radio', { name: /Ubicación/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Descartar' }))
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ target: 'discarded', reason: 'location', job_ids: [2] }),
    )
  })

  it('descarta varias seleccionadas de golpe en una sola llamada y las deshace todas', async () => {
    const calls = mockApi({
      'GET /status': status(0, 2),
      'GET /jobs': summaries(),
      'POST /jobs/stage': moved([1, 2], 'discarded'),
      'POST /jobs/stage/undo': undone([1, 2]),
    })
    renderApp('/bandeja?stage=pending_detail')
    const table = await screen.findByRole('table')
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Seleccionar todas' }))
    await userEvent.click(screen.getByRole('button', { name: 'Descartar 2' }))
    expect(await screen.findByText('2 ofertas pasan a Descartada.')).toBeInTheDocument()
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(1)) // solo la cabecera
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/jobs/stage'])

    await userEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(3))
  })
})

describe('Cambio manual de etapa (fase 56)', () => {
  it('la etiqueta de etapa mueve una oferta de «Por completar» a «Enviada» con la fecha, sin el agente', async () => {
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /jobs': page([jobRow({ id: 1, title: 'Analytics Engineer', stage: 'pending_detail' })]),
      'POST /jobs/stage': moved([1], 'applied'),
    })
    renderApp('/bandeja?stage=pending_detail')
    const table = await screen.findByRole('table')
    await userEvent.click(within(table).getByRole('button', { name: 'Cambiar la etapa de Analytics Engineer' }))
    expect(screen.getByText('«Por leer» y «Por revisar» las pone el agente al leer la oferta.')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('menuitem', { name: /Enviada/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Marcar como enviada' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs/stage')).toBe(true))
    const body = calls.find((c) => c.path === '/jobs/stage')!.body as Record<string, unknown>
    expect(body).toMatchObject({ target: 'applied', job_ids: [1] })
    expect(body.sent_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(await screen.findByText(/pasa a Enviada/)).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/jobs/stage']) // sin el agente
  })

  it('una enviada solo ofrece «En proceso» y cerrarla', async () => {
    mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page([jobRow({ id: 1, stage: 'applied' })]) })
    renderApp('/bandeja')
    const table = await screen.findByRole('table')
    await userEvent.click(within(table).getByRole('button', { name: 'Cambiar la etapa de Data Engineer' }))
    const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent)
    expect(items).toEqual(['En procesopide la fecha', 'Rechazada por la empresa', 'Retirada'])
  })

  it('desde el menú de una cerrada pide reabrirla; el lote nunca lo pide', async () => {
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /jobs': page([jobRow({ id: 1, stage: 'closed' })]),
      'POST /jobs/stage': moved([1], 'approved'),
    })
    renderApp('/bandeja')
    const table = await screen.findByRole('table')
    await userEvent.click(within(table).getByRole('button', { name: 'Cambiar la etapa de Data Engineer' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Aprobada' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs/stage')).toBe(true))
    expect(calls.find((c) => c.path === '/jobs/stage')!.body).toEqual({ target: 'approved', reopen: true, job_ids: [1] })
  })

  it('«Seleccionar las N que cumplen el filtro» manda el filtro y explica las que se saltan', async () => {
    const rows = [jobRow({ id: 1, stage: 'pending_detail' }), jobRow({ id: 2, title: 'BI Developer', stage: 'pending_detail' })]
    const calls = mockApi({
      'GET /status': status(0, 280),
      'GET /jobs': { items: rows, total: 280, limit: 50, offset: 0 },
      'POST /jobs/stage': {
        ...moved([1], 'approved'),
        skipped: [{ job_id: 2, title: 'BI Developer', stage: 'applied', reason: 'backwards', message: 'Ya está más adelante.' }],
      },
    })
    renderApp('/bandeja?stage=pending_detail&mode=remote')
    const table = await screen.findByRole('table')
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Seleccionar todas' }))
    expect(screen.getByText('Las 2 ofertas de esta página están seleccionadas.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Seleccionar las 280 que cumplen el filtro' }))
    expect(screen.getByText('280 seleccionadas')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mover las seleccionadas a otra etapa' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Aprobada' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs/stage')).toBe(true))
    expect(calls.find((c) => c.path === '/jobs/stage')!.body).toEqual({
      target: 'approved',
      filter: { stage: 'pending_detail', remote_mode: 'remote' },
    })
    expect(await screen.findByText('1 no se podía mover.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver por qué' }))
    expect(screen.getByText('Ya está más adelante')).toBeInTheDocument()
  })
})

describe('Bandeja · motivo de cierre y varias etapas', () => {
  const closed = (id: number, title: string, close_reason: string) =>
    jobRow({ id, title, stage: 'closed', closed_at: '2026-11-01T10:00:00Z', closed_by: 'discarded', close_reason } as never)

  it('en «Cerrada» enseña el motivo de cada una y filtra por él', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /jobs': page([closed(1, 'Data Engineer', 'rejected'), closed(2, 'BI Developer', 'duplicate'), closed(3, 'Analista', 'discarded')]),
    })
    renderApp('/bandeja?stage=closed')
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Motivo' })).toBeInTheDocument()
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByText('Rechazada')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Duplicada')).toBeInTheDocument()
    expect(within(rows[3]).getByText('Descartada')).toBeInTheDocument()

    const last = () => calls.filter((c) => c.path === '/jobs').at(-1)!.search
    await userEvent.click(screen.getByRole('combobox', { name: 'Motivo de cierre' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Duplicada' }))
    await waitFor(() => expect(last().get('close_reason')).toBe('duplicate'))
    expect(last().get('stage')).toBe('closed')
    // Ni el selector de etapas ni varias etapas fuera de «Todas».
    expect(screen.queryByRole('button', { name: /^Etapas:/ })).not.toBeInTheDocument()
  })

  it('en una etapa abierta no hay motivo', async () => {
    mockApi({ 'GET /status': status(1, 1), 'GET /jobs': page() })
    renderApp('/bandeja?stage=pending_triage&reason=rejected')
    const table = await screen.findByRole('table')
    expect(within(table).queryByRole('columnheader', { name: 'Motivo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Motivo de cierre' })).not.toBeInTheDocument()
  })

  it('en «Todas» se ven solo las etapas marcadas, guardadas en la URL', async () => {
    const calls = mockApi({ 'GET /status': status(1, 1), 'GET /jobs': page([jobRow(), closed(2, 'BI Developer', 'rejected')]) })
    renderApp('/bandeja')
    const table = await screen.findByRole('table')
    // En «Todas», la columna «Motivo» con un guion en las abiertas.
    expect(within(table).getByRole('columnheader', { name: 'Motivo' })).toBeInTheDocument()
    expect(within(within(table).getAllByRole('row')[2]).getByText('Rechazada')).toBeInTheDocument()
    const jobsCalls = () => calls.filter((c) => c.path === '/jobs')
    expect(jobsCalls().at(-1)!.search.getAll('stages')).toEqual([])

    await userEvent.click(screen.getByRole('button', { name: 'Etapas: Todas las etapas' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitemcheckbox').every((item) => item.getAttribute('aria-checked') === 'true')).toBe(true)
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Ninguna' }))
    // Sin etapas no se pide nada a la API.
    expect(await screen.findByText('Ninguna etapa marcada')).toBeInTheDocument()
    const before = jobsCalls().length
    expect(within(menu).getAllByRole('menuitemcheckbox').some((item) => item.getAttribute('aria-checked') === 'true')).toBe(false)

    // El menú sigue abierto para marcar varias.
    await userEvent.click(within(menu).getByRole('menuitemcheckbox', { name: /CV listo/ }))
    await userEvent.click(within(menu).getByRole('menuitemcheckbox', { name: /Cerrada/ }))
    await waitFor(() => expect(jobsCalls().at(-1)!.search.getAll('stages')).toEqual(['cv_ready', 'closed']))
    expect(jobsCalls().length).toBeGreaterThan(before)
    await userEvent.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: 'Etapas: 2 de 8 etapas' })).toBeInTheDocument()
  })

  it('abre con las etapas de la URL e ignora lo que no es una etapa', async () => {
    const calls = mockApi({ 'GET /status': status(), 'GET /jobs': page() })
    renderApp('/bandeja?stages=closed,cv_ready,limbo')
    await screen.findByRole('table')
    expect(calls.find((c) => c.path === '/jobs')!.search.getAll('stages')).toEqual(['cv_ready', 'closed'])
    expect(screen.getByRole('button', { name: 'Etapas: 2 de 8 etapas' })).toBeInTheDocument()
  })

  it('con solo etapas que no existen, enseña todas', async () => {
    const calls = mockApi({ 'GET /status': status(), 'GET /jobs': page() })
    renderApp('/bandeja?stages=limbo')
    await screen.findByRole('table')
    expect(calls.find((c) => c.path === '/jobs')!.search.getAll('stages')).toEqual([])
    expect(screen.getByRole('button', { name: 'Etapas: Todas las etapas' })).toBeInTheDocument()
  })
})

describe('«Cerrada» con su fecha de cierre', () => {
  it('enseña la columna «Cerrada» y ordena por ella', async () => {
    const closedAt = new Date().toISOString()
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /jobs': page([jobRow({ stage: 'closed', closed_at: closedAt, closed_by: 'duplicate_detected' })]),
    })
    renderApp('/bandeja?stage=closed')
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Publicada' })).toBeInTheDocument()
    const time = within(table).getByText('hoy')
    expect(time.getAttribute('title')).toMatch(/· Duplicado detectado/)
    const lastJobsCall = () => calls.filter((c) => c.path === '/jobs').at(-1)!
    expect(lastJobsCall().search.get('sort')).toBe('posted') // no cambia el orden por defecto

    await userEvent.click(within(table).getByRole('button', { name: 'Cerrada' }))
    await waitFor(() => expect(lastJobsCall().search.get('sort')).toBe('closed'))
    expect(lastJobsCall().search.get('dir')).toBe('desc')
  })

  it('fuera de «Cerrada» no hay columna y un sort=closed se ignora', async () => {
    const calls = mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page() })
    renderApp('/bandeja?stage=approved&sort=closed')
    const table = await screen.findByRole('table')
    expect(within(table).queryByRole('columnheader', { name: 'Cerrada' })).not.toBeInTheDocument()
    expect(calls.find((c) => c.path === '/jobs')!.search.get('sort')).toBe('posted')
  })
})

describe('Origen y fecha de publicación (fase 56.2)', () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  const origins = {
    portals: [
      { portal: 'LinkedIn', count: 2 },
      { portal: 'company', count: 1 },
    ],
    methods: [
      { method: 'agent', count: 2 },
      { method: 'company', count: 1 },
    ],
    without_portal: 0,
  }

  it('enseña el portal, cómo llegó y la fecha de publicación, con «~» si es aproximada', async () => {
    mockApi({
      'GET /status': status(0, 2),
      'GET /jobs': page([
        jobRow({ portal: 'LinkedIn', method: 'agent', posted_at: daysAgo(3), posted_approx: true }),
        jobRow({
          id: 2,
          title: 'Analytics Engineer',
          url: 'https://boards.greenhouse.io/acme/jobs/1',
          site: { kind: 'ats', name: 'Greenhouse', host: 'boards.greenhouse.io' },
          portal: 'company',
          method: 'company',
          posted_at: daysAgo(12),
        }),
      ]),
    })
    renderApp('/bandeja')
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('columnheader', { name: /Origen/ })).toBeInTheDocument()
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByText('LinkedIn')).toBeInTheDocument()
    expect(within(rows[1]).getByText('aproximadamente')).toHaveClass('sr-only')
    expect(within(rows[1]).getByText('hace 3 días')).toBeInTheDocument()
    await userEvent.hover(within(rows[1]).getByLabelText('Búsqueda del agente'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Búsqueda del agente')
    expect(within(rows[2]).getByText('Web de la empresa')).toBeInTheDocument()
    expect(within(rows[2]).getByLabelText('Portal de la empresa (Greenhouse)')).toBeInTheDocument()
    expect(within(rows[2]).queryByText('aproximadamente')).not.toBeInTheDocument()
  })

  it('filtra por portal y método desde la cabecera «Origen»', async () => {
    const calls = mockApi({ 'GET /status': status(0, 1), 'GET /jobs': page(), 'GET /jobs/origins': origins })
    renderApp('/bandeja?stage=pending_triage')
    const table = await screen.findByRole('table')
    // No se piden los orígenes hasta abrir el menú.
    expect(calls.some((c) => c.path === '/jobs/origins')).toBe(false)
    await userEvent.click(within(table).getByRole('button', { name: 'Filtrar por origen' }))
    const linkedin = await screen.findByRole('menuitemcheckbox', { name: /LinkedIn/ })
    expect(calls.find((c) => c.path === '/jobs/origins')!.search.get('stage')).toBe('pending_triage')
    await userEvent.click(linkedin)
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Portal de la empresa/ }))
    const last = () => calls.filter((c) => c.path === '/jobs').at(-1)!.search
    await waitFor(() => expect(last().getAll('method')).toEqual(['company']))
    expect(last().getAll('portal')).toEqual(['LinkedIn'])
    expect(screen.getByRole('menuitemcheckbox', { name: /Web de la empresa/ })).toHaveAttribute('aria-checked', 'false')
    await userEvent.keyboard('{Escape}')
    expect(within(table).getByRole('button', { name: 'Filtrar por origen (2 filtros activos)' })).toBeInTheDocument()
  })

  it('oculta las antiguas con el interruptor y dice cuántas quedan fuera', async () => {
    localStorage.removeItem('cai-inbox-max-age')
    const calls = mockApi({
      'GET /status': status(0, 1),
      'GET /jobs': (_req: Request, url: URL) => ({
        ...page(),
        hidden_by_age: url.searchParams.get('max_age_days') ? 37 : 0,
      }),
    })
    renderApp('/bandeja')
    await screen.findByRole('table')
    const last = () => calls.filter((c) => c.path === '/jobs').at(-1)!.search
    expect(last().get('max_age_days')).toBeNull()
    await userEvent.click(screen.getByRole('switch', { name: 'Ocultar las ofertas de más de 30 días' }))
    await waitFor(() => expect(last().get('max_age_days')).toBe('30'))
    expect(await screen.findByText(/Se ocultan 37 ofertas publicadas hace más de 30 días/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver todas' }))
    await waitFor(() => expect(last().get('max_age_days')).toBeNull())
    expect(screen.queryByText(/Se ocultan/)).not.toBeInTheDocument()
  })
})
