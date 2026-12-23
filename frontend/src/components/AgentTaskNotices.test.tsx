import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { AgentTaskView } from '@/api/client'
import { mockApi, renderApp, status } from '@/test/utils'

function task(overrides: Partial<AgentTaskView> = {}): AgentTaskView {
  return {
    id: 3,
    action: 'process-jobs',
    job_id: null,
    milestone_id: null,
    subject: null,
    background: false,
    run_id: null,
    stopping: false,
    stopped_by_user: false,
    interrupted: false,
    status: 'running',
    outcome: null,
    done: 2,
    total: 5,
    questions: 0,
    steps: [],
    last_tool: null,
    agent: null,
    asks_permissions: false,
    started_at: '2026-11-03T10:00:00Z',
    finished_at: null,
    ...overrides,
  }
}

function routes(tasks: AgentTaskView[], extra: Record<string, unknown> = {}) {
  return { 'GET /status': status(), 'GET /agent/tasks': { tasks }, ...extra }
}

describe('Avisos de lo que lanzan los botones', () => {
  it('no sale nada si no hay nada en marcha', async () => {
    const calls = mockApi(routes([]))
    renderApp('/como-funciona')
    await waitFor(() => expect(calls.some((c) => c.path === '/agent/tasks')).toBe(true))
    expect(screen.queryByText(/Leyendo/)).not.toBeInTheDocument()
  })

  it('dice qué hace y cuánto lleva, en cualquier página', async () => {
    mockApi(routes([task()]))
    renderApp('/como-funciona')
    expect(await screen.findByText('Leyendo y valorando las ofertas nuevas…')).toBeInTheDocument()
    expect(screen.getByText('2 de 5')).toBeInTheDocument()
    expect(screen.getByText(/Si pide permiso, se contesta allí/)).toBeInTheDocument()
  })

  it('al terminar la investigación lleva a la pestaña de la empresa', async () => {
    mockApi(
      routes([
        task({
          action: 'research-company',
          job_id: 42,
          subject: 'Data Engineer · Acme',
          total: 0,
          done: 1,
          status: 'finished',
          outcome: 'done',
        }),
      ]),
    )
    renderApp('/como-funciona')
    expect(await screen.findByText('Dosier listo')).toBeInTheDocument()
    expect(screen.getByText('Data Engineer · Acme')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver' })).toHaveAttribute('href', '/jobs/42?tab=company')
  })

  it('el CV terminado pasa el testigo al aviso «Tu CV está listo»', async () => {
    const calls = mockApi(
      routes([task({ action: 'generate-cv', job_id: 42, total: 0, done: 1, status: 'finished', outcome: 'done' })], {
        'POST /agent/tasks/3/dismiss': { tasks: [] },
      }),
    )
    renderApp('/como-funciona')
    await waitFor(() => expect(calls.some((c) => c.path === '/agent/tasks/3/dismiss')).toBe(true))
    expect(screen.queryByText('CV generado')).not.toBeInTheDocument()
  })

  it('la valoración con preguntas de ofertas ha terminado: lo dice sin aviso de problema', async () => {
    const user = userEvent.setup()
    mockApi(routes([task({ total: 4, done: 4, status: 'finished', outcome: 'done', questions: 2 })]))
    renderApp('/como-funciona')
    expect(await screen.findByText('Ofertas valoradas')).toBeInTheDocument()
    expect(screen.getByText('2 ofertas con preguntas pendientes: se contestan en la ficha de cada una.')).toBeInTheDocument()
    expect(screen.queryByText('El agente necesita un dato')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Minimizar el aviso' }))
    const chip = screen.getByRole('button', { name: 'Abrir el aviso: Ofertas valoradas' })
    expect(chip).toHaveTextContent('Ofertas valoradas· 2 con preguntas pendientes')
    expect(chip.querySelector('.text-warning-foreground')).toBeNull()
  })

  it('si tu agente para antes de acabar, lo dice', async () => {
    mockApi(routes([task({ action: 'correct-cv', job_id: 42, total: 0, done: 0, status: 'finished', outcome: 'stopped' })]))
    renderApp('/como-funciona')
    expect(await screen.findByText('El agente ha parado')).toBeInTheDocument()
  })

  it('si no hay noticias, no sigue diciendo que trabaja como si nada', async () => {
    mockApi(routes([task({ status: 'stale' })]))
    renderApp('/como-funciona')
    expect(await screen.findByText(/Sin noticias desde hace 30 minutos/)).toBeInTheDocument()
  })

  it('en segundo plano no te manda a ninguna ventana ni, si falla, a «Agente»', async () => {
    mockApi(routes([task({ background: true, status: 'finished', outcome: 'failed' })]))
    renderApp('/como-funciona')
    const notice = (await screen.findByText('No ha salido bien')).closest('[role="status"]') as HTMLElement
    expect(within(notice).queryByRole('link')).not.toBeInTheDocument()
  })

  it('lo que se quedó a medias al cerrarse la app lo dice y se lanza de nuevo', async () => {
    const cut = task({ action: 'generate-cv', job_id: 7, subject: 'Data Engineer · Acme', total: 0, done: 0, background: true, run_id: 11, status: 'finished', outcome: 'failed', interrupted: true })
    const calls = mockApi(
      routes([cut], {
        'POST /agent/runs': { status: 202, body: { id: 12 } },
        'POST /agent/tasks/3/dismiss': { tasks: [] },
      }),
    )
    renderApp('/como-funciona')
    const notice = (await screen.findByText('Se quedó a medias al cerrarse la app')).closest('[role="status"]') as HTMLElement
    expect(within(notice).getByText('Data Engineer · Acme')).toBeInTheDocument()
    await userEvent.click(within(notice).getByRole('button', { name: 'Lanzar de nuevo' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/agent/tasks/3/dismiss')).toBe(true))
    expect(calls.find((c) => c.method === 'POST' && c.path === '/agent/runs')?.body).toMatchObject({ action: 'generate-cv', job_id: 7 })
  })

  it('se minimiza y se vuelve a abrir, y cerrarlo avisa a la app', async () => {
    const calls = mockApi(routes([task()], { 'POST /agent/tasks/3/dismiss': { tasks: [] } }))
    renderApp('/como-funciona')
    await screen.findByText('2 de 5')

    await userEvent.click(screen.getByRole('button', { name: 'Minimizar el aviso' }))
    expect(screen.queryByText('2 de 5')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Abrir el aviso/ }))
    expect(screen.getByText('2 de 5')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar el aviso' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/agent/tasks/3/dismiss')).toBe(true))
  })

  describe('Detener (fase 47.4)', () => {
    const background = (overrides: Partial<AgentTaskView> = {}) =>
      task({ action: 'generate-cv', job_id: 7, subject: 'Data Engineer · Acme', total: 0, done: 0, background: true, run_id: 11, ...overrides })

    it('en segundo plano, «Detener» pide confirmación y cancela su ejecución', async () => {
      const calls = mockApi(routes([background()], { 'POST /agent/runs/11/cancel': { status: 200, body: {} } }))
      renderApp('/como-funciona')
      const notice = (await screen.findByText('Data Engineer · Acme')).closest('[role="status"]') as HTMLElement
      await userEvent.click(within(notice).getByRole('button', { name: 'Detener' }))
      const confirm = within(notice).getByRole('group', { name: /¿Detenerla\?/ })
      expect(within(confirm).getByRole('button', { name: 'Seguir' })).toHaveFocus()
      expect(calls.some((c) => c.path.endsWith('/cancel'))).toBe(false)

      await userEvent.click(within(confirm).getByRole('button', { name: 'Seguir' }))
      expect(within(notice).queryByRole('group')).not.toBeInTheDocument()

      await userEvent.click(within(notice).getByRole('button', { name: 'Detener' }))
      await userEvent.click(within(notice).getByRole('button', { name: 'Sí, detener' }))
      await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/agent/runs/11/cancel')).toBe(true))
    })

    it('mientras para dice «Deteniendo…» y al final «Detenida»', async () => {
      mockApi(routes([background({ stopping: true })]))
      renderApp('/como-funciona')
      expect(await screen.findByText('Deteniendo…')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Detener' })).not.toBeInTheDocument()
    })

    it('detenida por el usuario no dice que el agente haya parado solo', async () => {
      mockApi(routes([background({ status: 'finished', outcome: 'stopped', stopped_by_user: true, finished_at: '2026-11-03T10:05:00Z' })]))
      renderApp('/como-funciona')
      expect(await screen.findByText('Detenida')).toBeInTheDocument()
      expect(screen.getByText(/Lo que el agente ya había guardado se queda/)).toBeInTheDocument()
      expect(screen.queryByText('El agente ha parado')).not.toBeInTheDocument()
    })

    it('en una terminal explica cómo pararla y deja marcarla como terminada', async () => {
      const calls = mockApi(routes([task({ total: 0, done: 0 })], { 'POST /agent/tasks/3/dismiss': { tasks: [] } }))
      renderApp('/como-funciona')
      expect(await screen.findByText('Para pararla, se cierra la ventana del agente.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Detener' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Marcar como terminada' }))
      await waitFor(() => expect(calls.some((c) => c.path === '/agent/tasks/3/dismiss')).toBe(true))
    })
  })

  describe('La ventana, siempre a mano (fase 48.1d)', () => {
    const windowed = (overrides: Partial<AgentTaskView> = {}) =>
      task({
        total: 0,
        done: 0,
        window: { style: 'minimized', title: 'CandidatAI · Valorar', can_show: true },
        ...overrides,
      })

    it('dice dónde está la ventana y la trae con un clic', async () => {
      const calls = mockApi(routes([windowed()], { 'POST /agent/tasks/3/show-window': { shown: true, foreground: true } }))
      renderApp('/como-funciona')
      expect(await screen.findByText(/En la ventana «CandidatAI · Valorar» \(minimizada en la barra de tareas\)/)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Mostrar la ventana' }))
      await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/agent/tasks/3/show-window')).toBe(true))
      expect(screen.queryByText(/parpadea en la barra de tareas/)).not.toBeInTheDocument()
    })

    it('si Windows no deja ponerla delante, lo dice', async () => {
      mockApi(routes([windowed()], { 'POST /agent/tasks/3/show-window': { shown: true, foreground: false } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Mostrar la ventana' }))
      expect(await screen.findByText(/parpadea en la barra de tareas/)).toBeInTheDocument()
    })

    it('en Windows Terminal no ofrece traerla', async () => {
      mockApi(routes([windowed({ window: { style: 'wt', title: 'CandidatAI · Valorar', can_show: false } })]))
      renderApp('/como-funciona')
      expect(await screen.findByText(/En una pestaña de Windows Terminal/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Mostrar la ventana' })).not.toBeInTheDocument()
    })

    it('sin señales: lo dice y deja mostrarla, lanzarla de nuevo o marcarla como terminada', async () => {
      const calls = mockApi(
        routes([windowed({ status: 'silent', action: 'research-company', job_id: 42 })], {
          'POST /agent/launch': { agent: 'claude', prompt: 'x', message: 'ok' },
        }),
      )
      renderApp('/como-funciona')
      expect(await screen.findByText('El agente no ha empezado')).toBeInTheDocument()
      expect(screen.getByText(/Puede estar esperando una respuesta en su ventana/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Mostrar la ventana' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Marcar como terminada' })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Lanzar de nuevo' }))
      await waitFor(() => {
        const launched = calls.find((c) => c.method === 'POST' && c.path === '/agent/launch')
        expect(launched?.body).toMatchObject({ action: 'research-company', job_id: 42 })
      })
    })

    it('ventana cerrada: lo dice, sin «Mostrar la ventana»', async () => {
      mockApi(routes([windowed({ status: 'closed', window: { style: 'minimized', title: 'CandidatAI · Valorar', can_show: false } })]))
      renderApp('/como-funciona')
      expect(await screen.findByText('La ventana se cerró')).toBeInTheDocument()
      expect(screen.getByText(/Lo que ya había guardado se queda/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Mostrar la ventana' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Lanzar de nuevo' })).toBeInTheDocument()
    })

    it('sin ventana y sin salida: lo dice y se puede detener', async () => {
      mockApi(routes([task({ status: 'silent', background: true, run_id: 11, agent: 'claude', total: 0, done: 0 })]))
      renderApp('/como-funciona')
      expect(await screen.findByText('En 3 minutos no ha dado ninguna señal.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Detener' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Lanzar de nuevo' })).not.toBeInTheDocument()
    })
  })

  describe('Sin ventana: el avance y la conversación en el portal (fase 48.1a)', () => {
    const steps = (current: number): AgentTaskView['steps'] =>
      ['job', 'profile', 'write', 'pdf', 'verify', 'done'].map((id, index) => ({
        id,
        state: index < current ? 'done' : index === current ? 'current' : 'pending',
      }))
    const cv = (overrides: Partial<AgentTaskView> = {}) =>
      task({
        action: 'generate-cv',
        job_id: 7,
        subject: 'Data Engineer · Acme',
        total: 0,
        done: 0,
        background: true,
        run_id: 11,
        agent: 'claude',
        steps: steps(2),
        last_tool: 'get_profile',
        ...overrides,
      })
    let seq = 0
    const event = (kind: string, more: Record<string, unknown> = {}) => ({
      seq: ++seq,
      at: '2026-11-03T10:00:00Z',
      kind,
      tool: null,
      text: null,
      ok: null,
      sub: false,
      ...more,
    })
    const conversation = (status = 'running') => {
      seq = 0
      return {
        run_id: 11,
        status,
        last_seq: 6,
        events: [
          event('system', { text: 'started' }),
          event('tool_start', { tool: 'get_profile' }),
          event('tool_result', { tool: 'get_profile', ok: true }),
          event('text', { text: 'El perfil cubre dbt.\n<b>no es HTML</b>' }),
          event('tool_start', { tool: 'Agent', text: 'writer' }),
          event('tool_start', { tool: 'save_cv_content', sub: true }),
        ],
      }
    }

    it('dice el paso en curso con la barra de pasos y el tiempo', async () => {
      mockApi(routes([cv()]))
      renderApp('/como-funciona')
      const notice = (await screen.findByText('Data Engineer · Acme')).closest('[role="status"]') as HTMLElement
      expect(within(notice).getByText('3/6 · Redactar')).toBeInTheDocument()
      expect(within(notice).getByText(/^(\d+:)?\d\d:\d\d$/)).toBeInTheDocument()
      expect(within(notice).queryByText(/ventana del agente/)).not.toBeInTheDocument()
    })

    it('sin pasos, dice la última herramienta que ha usado', async () => {
      mockApi(routes([cv({ action: 'assess-fit-job', steps: [], last_tool: 'save_fit_assessment' })]))
      renderApp('/como-funciona')
      expect(await screen.findByText('Guardando la valoración')).toBeInTheDocument()
    })

    it('la lista de tareas del agente y el detalle de cada herramienta, como en la terminal (fase 51.1)', async () => {
      seq = 0
      const todos = (statuses: string[]) =>
        JSON.stringify(['Leer el CV', 'Preguntar', 'Guardar'].map((text, i) => ({ text, status: statuses[i] })))
      const events = {
        run_id: 11,
        status: 'running',
        last_seq: 4,
        events: [
          event('system', { text: 'started' }),
          event('todo', { text: todos(['in_progress', 'pending', 'pending']) }),
          event('tool_start', { tool: 'Read', text: 'docs/POLICIES.md' }),
          event('todo', { text: todos(['completed', 'in_progress', 'pending']) }),
        ],
      }
      mockApi(routes([cv()], { 'GET /agent/runs/11/events': events, 'GET /agent/agents': { agents: [] } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      const panel = await screen.findByRole('complementary', { name: 'Generando el CV…' })
      // La anterior, en una línea; la última, entera.
      expect(await within(panel).findByText('Tareas actualizadas: 0 de 3 hechas')).toBeInTheDocument()
      const list = within(panel).getByRole('listitem', { name: 'Tareas del agente' })
      expect(within(list).getByText('1/3')).toBeInTheDocument()
      expect(within(list).getByLabelText('Hecha')).toBeInTheDocument()
      expect(within(list).getByLabelText('En curso')).toBeInTheDocument()
      // El detalle técnico, con «Ver detalles» (fase 54.6).
      expect(within(panel).queryByText('Read(docs/POLICIES.md)')).not.toBeInTheDocument()
      await userEvent.click(within(panel).getByRole('button', { name: 'Ver detalles' }))
      expect(within(panel).getByText('Read(docs/POLICIES.md)')).toBeInTheDocument()
    })

    it('fase 54.6: sin reintentos ni nombres técnicos, con la rueda mientras trabaja', async () => {
      seq = 0
      const events = {
        run_id: 11,
        status: 'running',
        last_seq: 9,
        events: [
          event('system', { text: 'started' }),
          event('tool_start', { tool: 'get_policies' }),
          event('tool_result', { tool: 'get_policies', ok: true }),
          event('tool_start', { tool: 'Agent', text: 'writer' }),
          event('tool_start', { tool: 'check_cv_fit', sub: true }),
          event('tool_result', { tool: 'check_cv_fit', ok: false, sub: true }),
          event('tool_start', { tool: 'check_cv_fit', sub: true }),
          event('tool_result', { tool: 'check_cv_fit', ok: true, sub: true }),
          event('tool_result', { tool: 'Agent', ok: true }),
        ],
      }
      mockApi(routes([cv()], { 'GET /agent/runs/11/events': events, 'GET /agent/agents': { agents: [] } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      const panel = await screen.findByRole('complementary', { name: 'Generando el CV…' })
      expect(await within(panel).findByText('Leyendo las reglas de la app')).toBeInTheDocument()
      // Los pasos del subagente, dentro de su línea; el fallo que se reintentó bien, fuera.
      expect(within(panel).getByText('Redactando el CV')).toBeInTheDocument()
      expect(within(panel).getAllByText('Midiendo el CV')).toHaveLength(1)
      expect(within(panel).queryByText('Ha fallado.')).not.toBeInTheDocument()
      expect(within(panel).getByText('El agente está trabajando…')).toBeInTheDocument()
      // Con «Ver detalles», todo: el fallo y el reintento.
      await userEvent.click(within(panel).getByRole('button', { name: 'Ver detalles' }))
      expect(within(panel).getAllByText('Midiendo el CV')).toHaveLength(2)
      expect(within(panel).getByText('Corregido y repetido.')).toBeInTheDocument()
    })

    it('varios fallos seguidos y un acierto no se enseñan; el de otra sección, sí', async () => {
      seq = 0
      const propose = (section: string, ok: boolean) => [
        event('tool_start', { tool: 'propose_profile_change', text: section }),
        event('tool_result', { tool: 'propose_profile_change', ok }),
      ]
      const events = {
        run_id: 11,
        status: 'done',
        last_seq: 9,
        events: [...propose('experience', false), ...propose('experience', false), ...propose('experience', true)],
      }
      mockApi(routes([cv()], { 'GET /agent/runs/11/events': events, 'GET /agent/agents': { agents: [] } }))
      const view = renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      expect(await screen.findAllByText('Proponiendo un cambio del perfil')).toHaveLength(1)
      expect(screen.queryByText('Ha fallado.')).not.toBeInTheDocument()
      view.unmount()

      events.events = [...propose('languages', false), ...propose('skills', true)]
      mockApi(routes([cv({ status: 'finished', outcome: 'stopped' })], { 'GET /agent/runs/11/events': events, 'GET /agent/agents': { agents: [] } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      expect(await screen.findByText('Ha fallado.')).toBeInTheDocument()
    })

    it('al abrir la conversación, el aviso se minimiza solo y se puede desplegar', async () => {
      mockApi(routes([cv()], { 'GET /agent/runs/11/events': conversation(), 'GET /agent/agents': { agents: [] } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      await screen.findByRole('complementary', { name: 'Generando el CV…' })
      expect(screen.queryByRole('button', { name: 'Ver conversación' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: /^Abrir el aviso/ }))
      expect(screen.getByRole('button', { name: 'Ver conversación' })).toBeInTheDocument()
    })

    it('fase 54.6: sin rueda al terminar', async () => {
      mockApi(routes([cv()], { 'GET /agent/runs/11/events': conversation('done'), 'GET /agent/agents': { agents: [] } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      const panel = await screen.findByRole('complementary', { name: /CV/ })
      await within(panel).findByText('Leyendo el perfil')
      expect(within(panel).queryByText('El agente está trabajando…')).not.toBeInTheDocument()
    })

    it('«Ver conversación» abre el panel con lo que hace y escribe el agente, como texto plano', async () => {
      const calls = mockApi(routes([cv()], { 'GET /agent/runs/11/events': conversation(), 'GET /agent/agents': { agents: [] } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      const panel = await screen.findByRole('complementary', { name: 'Generando el CV…' })
      expect(within(panel).getByText('Leyendo el perfil')).toBeInTheDocument()
      // Fase 54.6: el subagente en una línea con lo que hace, sin nombres técnicos.
      expect(within(panel).getByText('Redactando el CV')).toBeInTheDocument()
      expect(within(panel).queryByText('(subagente)')).not.toBeInTheDocument()
      expect(within(panel).queryByText('get_profile')).not.toBeInTheDocument()
      // El texto del agente sale con su markdown, pero nunca como HTML, y con sus saltos de línea.
      const said = within(panel).getByText(/El perfil cubre dbt\./)
      expect(said.textContent).toBe('El perfil cubre dbt.<b>no es HTML</b>')
      expect(said.querySelector('b')).toBeNull()
      expect(said.querySelector('br')).not.toBeNull()
      expect(within(panel).getByRole('list', { name: 'Pasos' })).toBeInTheDocument()
      expect(calls.find((c) => c.path === '/agent/runs/11/events')?.search.get('after')).toBe('0')

      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('complementary', { name: 'Generando el CV…' })).not.toBeInTheDocument()
    })

    it('el panel se ensancha o se estrecha desde su borde, y se recuerda', async () => {
      localStorage.removeItem('cai-agent-panel-width')
      mockApi(routes([cv()], { 'GET /agent/runs/11/events': conversation(), 'GET /agent/agents': { agents: [] } }))
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      const panel = await screen.findByRole('complementary', { name: 'Generando el CV…' })
      const edge = within(panel).getByRole('separator', { name: 'Anchura del panel' })
      expect(edge).toHaveAttribute('aria-valuenow', '440')
      edge.focus()
      await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
      expect(edge).toHaveAttribute('aria-valuenow', '504')
      expect(panel.style.width).toBe('504px')
      expect(document.documentElement.style.getPropertyValue('--agent-panel-width')).toBe('504px')
      expect(localStorage.getItem('cai-agent-panel-width')).toBe('504')
      // Nunca más estrecho que el mínimo.
      await userEvent.keyboard('{Home}{ArrowRight}')
      expect(edge).toHaveAttribute('aria-valuenow', '360')
      localStorage.removeItem('cai-agent-panel-width')
    })

    it('al terminar, el resultado con el enlace y la conversación se siguen viendo', async () => {
      const done = conversation('done')
      done.events.push(event('tool_result', { tool: 'save_cv_content', ok: true, sub: true }), event('result', { ok: true }))
      mockApi(
        // «Verificar CV»: «Generar» y «Corregir» pasan el relevo al aviso «Tu CV está listo».
        routes([cv({ action: 'verify-cv', status: 'finished', outcome: 'done', steps: steps(3), finished_at: '2026-11-03T10:03:00Z' })], {
          'GET /agent/runs/11/events': done,
          'GET /agent/agents': { agents: [] },
        }),
      )
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
      const panel = await screen.findByRole('complementary', { name: 'CV verificado' })
      expect(within(panel).getByText('Terminado')).toBeInTheDocument()
      expect(within(panel).getByRole('link', { name: 'Ver' })).toHaveAttribute('href', '/jobs/7')
    })

    describe('Preguntas y permisos en el panel (fase 48.1b)', () => {
      const prompt = (overrides: Record<string, unknown>) => ({
        id: 5,
        kind: 'permission',
        title: 'Tu agente pide permiso',
        message: 'mkdir -p tmp/x',
        url: null,
        source_id: null,
        source_name: null,
        attempt_id: null,
        status: 'pending',
        created_at: '2026-11-03T10:00:30Z',
        expires_at: '2026-11-03T10:05:30Z',
        answered_at: null,
        seconds_left: 240,
        options: ['once', 'always', 'deny'],
        answer: null,
        job_id: 7,
        run_id: 11,
        tool: 'Bash',
        ...overrides,
      })

      it('el aviso se pone ámbar con «Responder» y el permiso se concede desde el panel', async () => {
        const permission = prompt({})
        const conv = { ...conversation(), prompts: [permission] }
        const calls = mockApi(
          routes([cv({ asks_permissions: true })], {
            'GET /prompts/pending': { prompts: [permission] },
            'GET /agent/runs/11/events': conv,
            'GET /agent/agents': { agents: [] },
            'POST /prompts/5/answer': { ...permission, status: 'done', answer: 'once' },
          }),
        )
        renderApp('/como-funciona')
        expect(await screen.findByText('El agente pide permiso para seguir.')).toBeInTheDocument()
        // El pop-up de avisos no lo repite: se contesta en el panel.
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        await userEvent.click(screen.getByRole('button', { name: 'Responder' }))
        const card = await screen.findByRole('listitem', { name: 'Permiso' })
        expect(within(card).getByText('Quiere usar Bash:')).toBeInTheDocument()
        expect(within(card).getByText('mkdir -p tmp/x')).toBeInTheDocument()
        expect(within(card).getByText(/Se deniega solo en 4:00/)).toBeInTheDocument()
        expect(within(card).getByRole('button', { name: 'Permitir siempre en este proyecto' })).toBeInTheDocument()
        expect(screen.queryByText(/no pide permisos al portal/)).not.toBeInTheDocument()
        await userEvent.click(within(card).getByRole('button', { name: 'Permitir una vez' }))
        await waitFor(() =>
          expect(calls.find((c) => c.path === '/prompts/5/answer')?.body).toEqual({ outcome: 'done', answer: 'once' }),
        )
      })

      it('una petición nueva baja la conversación, aunque se hubiera subido a leer', async () => {
        const question = prompt({ kind: 'question', title: 'Tu agente te pregunta', message: '¿Con foto?', options: ['Sí', 'No'], tool: null })
        let asked = false
        let first = true
        mockApi(
          routes([cv()], {
            'GET /prompts/pending': () => ({ prompts: asked ? [question] : [] }),
            'GET /agent/runs/11/events': () => {
              // Los eventos, una vez (se piden desde el último); la pregunta, cuando llega.
              const page = { ...conversation(), prompts: asked ? [question] : [] }
              const events = first ? page.events : []
              first = false
              return { ...page, events }
            },
            'GET /agent/agents': { agents: [] },
          }),
        )
        renderApp('/como-funciona')
        await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
        const panel = await screen.findByRole('complementary', { name: 'Generando el CV…' })
        const body = within(panel).getByRole('tabpanel')
        Object.defineProperty(body, 'scrollHeight', { configurable: true, get: () => (asked ? 2000 : 1000) })
        Object.defineProperty(body, 'clientHeight', { configurable: true, get: () => 300 })
        // Sube a leer algo anterior: lo que llega ya no la arrastra hacia abajo.
        body.scrollTop = 0
        fireEvent.scroll(body)
        asked = true
        await within(panel).findByRole('listitem', { name: 'Pregunta del agente' }, { timeout: 4000 })
        await waitFor(() => expect(body.scrollTop).toBe(2000))
      })

      it('fase 54.6: si se ha subido a leer, lo nuevo no baja y sale «Ir a lo último» con cuánto hay', async () => {
        let page = 0
        mockApi(
          routes([cv()], {
            'GET /agent/runs/11/events': () => {
              page += 1
              const base = conversation()
              if (page === 1) return base
              if (page === 2) return { ...base, events: [{ seq: 7, at: base.events[0].at, kind: 'text', tool: null, text: 'Sigo con el resumen.', ok: null, sub: false }], last_seq: 7 }
              return { ...base, events: [], last_seq: 7 }
            },
            'GET /agent/agents': { agents: [] },
          }),
        )
        renderApp('/como-funciona')
        await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
        const panel = await screen.findByRole('complementary', { name: 'Generando el CV…' })
        const body = within(panel).getByRole('tabpanel')
        Object.defineProperty(body, 'scrollHeight', { configurable: true, get: () => 1000 })
        Object.defineProperty(body, 'clientHeight', { configurable: true, get: () => 300 })
        body.scrollTop = 0
        fireEvent.scroll(body)
        await within(panel).findByText('Sigo con el resumen.', {}, { timeout: 4000 })
        expect(body.scrollTop).toBe(0)
        const jump = within(panel).getByRole('button', { name: /Ir a lo último/ })
        expect(jump).toHaveTextContent('1 nuevo')
        // «Ver detalles» cambia lo que se ve, no cuánto ha llegado.
        await userEvent.click(within(panel).getByRole('button', { name: 'Ver detalles' }))
        expect(within(panel).getByRole('button', { name: /Ir a lo último/ })).toHaveTextContent('1 nuevo')
        await userEvent.click(within(panel).getByRole('button', { name: /Ir a lo último/ }))
        expect(body.scrollTop).toBe(1000)
        expect(within(panel).queryByRole('button', { name: /Ir a lo último/ })).not.toBeInTheDocument()
      })

      it('una pregunta se contesta en su tarjeta, con opciones o escrita', async () => {
        const question = prompt({ kind: 'question', title: 'Tu agente te pregunta', message: '¿Con foto?', options: ['Sí', 'No'], tool: null })
        const calls = mockApi(
          routes([cv()], {
            'GET /prompts/pending': { prompts: [question] },
            'GET /agent/runs/11/events': { ...conversation(), prompts: [question] },
            'GET /agent/agents': { agents: [] },
            'POST /prompts/5/answer': { ...question, status: 'done', answer: 'Sí' },
          }),
        )
        renderApp('/como-funciona')
        expect(await screen.findByText('El agente espera una respuesta.')).toBeInTheDocument()
        await userEvent.click(screen.getByRole('button', { name: 'Responder' }))
        const card = await screen.findByRole('listitem', { name: 'Pregunta del agente' })
        expect(within(card).getByText('¿Con foto?')).toBeInTheDocument()
        await userEvent.click(within(card).getByRole('button', { name: 'Sí' }))
        await waitFor(() =>
          expect(calls.find((c) => c.path === '/prompts/5/answer')?.body).toEqual({ outcome: 'done', answer: 'Sí' }),
        )
        // Sin permisos al portal (Codex, OpenCode), el panel lo explica.
        expect(screen.getByText(/no pide permisos al portal/)).toBeInTheDocument()
      })

      it('al contestar, la tarjeta deja de pedir respuesta y el aviso deja de esperarla (fase 52.3)', async () => {
        const question = prompt({ kind: 'question', title: 'Tu agente te pregunta', message: '¿Con foto?', options: ['Sí', 'No'], tool: null })
        // La respuesta del servidor no llega hasta el final: lo de antes pasa sin esperarla.
        let release = () => {}
        const gate = new Promise<void>((resolve) => {
          release = resolve
        })
        mockApi(
          routes([cv()], {
            'GET /prompts/pending': { prompts: [question] },
            'GET /agent/runs/11/events': { ...conversation(), prompts: [question] },
            'GET /agent/agents': { agents: [] },
            'POST /prompts/5/answer': async () => {
              await gate
              return { status: 200, body: { ...question, status: 'done', answer: 'Sí' } }
            },
          }),
        )
        renderApp('/como-funciona')
        expect(await screen.findByText('El agente espera una respuesta.')).toBeInTheDocument()
        await userEvent.click(screen.getByRole('button', { name: 'Responder' }))
        const card = await screen.findByRole('listitem', { name: 'Pregunta del agente' })
        await userEvent.click(within(card).getByRole('button', { name: 'Sí' }))
        await waitFor(() => expect(within(card).getByText('Respuesta enviada')).toBeInTheDocument())
        expect(within(card).queryByRole('button', { name: 'No' })).not.toBeInTheDocument()
        expect(screen.queryByText('El agente espera una respuesta.')).not.toBeInTheDocument()
        release()
      })

      it('la tanda de skills antes del CV se contesta en su tarjeta y queda resumida', async () => {
        const check = prompt({
          kind: 'skill_check',
          title: 'Antes de redactar el CV',
          message: 'Antes de redactar el CV',
          options: [],
          tool: null,
          skills: [{ skill: 'Kafka', key: 'apache kafka', kind: 'basic', requirement: null }],
          doubts: [],
        })
        const answered = {
          ...check,
          status: 'done' as const,
          seconds_left: 0,
          skill_answers: [{ skill: 'Kafka', key: 'apache kafka', answer: 'no' as const }],
          doubt_answers: [],
        }
        const calls = mockApi(
          routes([cv()], {
            'GET /prompts/pending': { prompts: [check] },
            'GET /agent/runs/11/events': { ...conversation(), prompts: [check] },
            'GET /agent/agents': { agents: [] },
            'POST /prompts/5/answer': answered,
          }),
        )
        renderApp('/como-funciona')
        await userEvent.click(await screen.findByRole('button', { name: 'Responder' }))
        const card = await screen.findByRole('listitem', { name: 'Pregunta del agente' })
        await userEvent.click(within(card).getByRole('radio', { name: 'No' }))
        await userEvent.click(within(card).getByRole('button', { name: 'Enviar respuestas' }))
        await waitFor(() =>
          expect(calls.find((c) => c.path === '/prompts/5/answer')?.body).toEqual({
            outcome: 'done',
            skill_answers: { 'apache kafka': { answer: 'no' } },
            doubt_answers: [],
          }),
        )
      })

      it('sin «siempre» donde la app no lo ofrece', async () => {
        const once = prompt({ options: ['once', 'deny'] })
        mockApi(
          routes([cv({ asks_permissions: true })], {
            'GET /prompts/pending': { prompts: [once] },
            'GET /agent/runs/11/events': { ...conversation(), prompts: [once] },
            'GET /agent/agents': { agents: [] },
          }),
        )
        renderApp('/como-funciona')
        await userEvent.click(await screen.findByRole('button', { name: 'Responder' }))
        const card = await screen.findByRole('listitem', { name: 'Permiso' })
        expect(within(card).getByRole('button', { name: 'Permitir una vez' })).toBeInTheDocument()
        expect(within(card).queryByRole('button', { name: /siempre/ })).not.toBeInTheDocument()
      })

      it('al abrir una página, «siempre» dice que vale solo para ella', async () => {
        const page = prompt({ tool: 'WebFetch', message: 'https://acme.example/about' })
        const answered = { ...page, id: 6, status: 'done', answer: 'always', seconds_left: 0 }
        mockApi(
          routes([cv({ asks_permissions: true })], {
            'GET /prompts/pending': { prompts: [page] },
            'GET /agent/runs/11/events': { ...conversation(), prompts: [answered, page] },
            'GET /agent/agents': { agents: [] },
          }),
        )
        renderApp('/como-funciona')
        await userEvent.click(await screen.findByRole('button', { name: 'Responder' }))
        const [done, pending] = await screen.findAllByRole('listitem', { name: 'Permiso' })
        expect(within(done).getByText(/Permitida siempre esta página/)).toBeInTheDocument()
        expect(within(pending).getByRole('button', { name: 'Permitir siempre esta página' })).toBeInTheDocument()
      })

      it('lo ya contestado se queda en la conversación', async () => {
        const answered = prompt({ status: 'done', answer: 'always', seconds_left: 0, answered_at: '2026-11-03T10:01:00Z' })
        mockApi(
          routes([cv({ asks_permissions: true })], {
            'GET /agent/runs/11/events': { ...conversation(), prompts: [answered] },
            'GET /agent/agents': { agents: [] },
          }),
        )
        renderApp('/como-funciona')
        await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
        const card = await screen.findByRole('listitem', { name: 'Permiso' })
        expect(within(card).getByText(/Permitido siempre en este proyecto/)).toBeInTheDocument()
        expect(within(card).queryByRole('button')).not.toBeInTheDocument()
      })
    })

    describe('Escribirle al agente y la pestaña «Terminal» (fase 48.1c)', () => {
      const open = async () => {
        await userEvent.click(await screen.findByRole('button', { name: 'Ver conversación' }))
        return screen.findByRole('complementary', { name: /CV/ })
      }

      it('mientras trabaja, el mensaje se envía y sale en la conversación', async () => {
        const conv = { ...conversation(), reply: 'live' }
        const sent = { ...conv, events: [...conv.events, event('user', { text: 'En inglés, por favor.' })] }
        const calls = mockApi(
          routes([cv()], {
            'GET /agent/runs/11/events': conv,
            'GET /agent/agents': { agents: [] },
            'POST /agent/runs/11/messages': sent,
          }),
        )
        renderApp('/como-funciona')
        const panel = await open()
        expect(within(panel).getByText('Se le pasa con su siguiente paso.')).toBeInTheDocument()
        await userEvent.type(within(panel).getByRole('textbox', { name: 'Mensaje para el agente' }), 'En inglés, por favor.{Enter}')
        await waitFor(() =>
          expect(calls.find((c) => c.path === '/agent/runs/11/messages')?.body).toEqual({ text: 'En inglés, por favor.' }),
        )
        expect(await within(panel).findByText('En inglés, por favor.')).toBeInTheDocument()
        expect(within(panel).getByRole('textbox', { name: 'Mensaje para el agente' })).toHaveValue('')
      })

      it('al terminar, retoma la misma conversación; la segunda vez dice que se retoma', async () => {
        const base = conversation('done')
        const conv = {
          ...base,
          reply: 'resume',
          events: [...base.events, event('result', { ok: true }), event('user', { text: 'Acorta el resumen.' }), event('system', { text: 'started' })],
        }
        mockApi(routes([cv({ action: 'verify-cv', status: 'finished', outcome: 'done', finished_at: '2026-11-03T10:03:00Z' })], { 'GET /agent/runs/11/events': conv, 'GET /agent/agents': { agents: [] } }))
        renderApp('/como-funciona')
        const panel = await open()
        expect(within(panel).getByText('Retoma la misma conversación: no empieza de cero.')).toBeInTheDocument()
        expect(within(panel).getByText('El agente ha empezado')).toBeInTheDocument()
        expect(within(panel).getByText('Se retoma la conversación')).toBeInTheDocument()
        expect(within(panel).getByText('Acorta el resumen.')).toBeInTheDocument()
      })

      it('si su agente no retoma sin ventana, ofrece abrirla en una ventana', async () => {
        const conv = { ...conversation('done'), reply: 'window' }
        const calls = mockApi(
          routes([cv({ action: 'verify-cv', status: 'finished', outcome: 'done', finished_at: '2026-11-03T10:03:00Z' })], {
            'GET /agent/runs/11/events': conv,
            'GET /agent/agents': { agents: [] },
            'POST /agent/runs/11/open': { status: 202, body: { ok: true, agent: 'codex', message: '' } },
          }),
        )
        renderApp('/como-funciona')
        const panel = await open()
        expect(within(panel).queryByRole('textbox', { name: 'Mensaje para el agente' })).not.toBeInTheDocument()
        await userEvent.click(within(panel).getByRole('button', { name: 'Abrir en una ventana' }))
        await waitFor(() => expect(calls.some((c) => c.path === '/agent/runs/11/open')).toBe(true))
      })

      it('la pestaña «Terminal» enseña lo mismo como en una consola', async () => {
        mockApi(routes([cv()], { 'GET /agent/runs/11/events': { ...conversation(), reply: 'live' }, 'GET /agent/agents': { agents: [] } }))
        renderApp('/como-funciona')
        const panel = await open()
        await userEvent.click(within(panel).getByRole('tab', { name: 'Terminal' }))
        const terminal = within(panel).getByRole('tabpanel', { name: 'Terminal' })
        expect(terminal).toHaveTextContent('· El agente ha empezado')
        expect(terminal).toHaveTextContent('● get_profile')
        expect(terminal).toHaveTextContent('⎿ hecho')
        expect(terminal).toHaveTextContent('● Agent(writer)')
        expect(terminal).toHaveTextContent('↳ ● save_cv_content')
        expect(terminal.querySelector('b')).toBeNull() // el texto del agente, tal cual
      })
    })

    it('si falla, deja abrirla en una ventana', async () => {
      const calls = mockApi(
        routes([cv({ status: 'finished', outcome: 'failed', finished_at: '2026-11-03T10:03:00Z' })], {
          'POST /agent/runs/11/open': { status: 202, body: { ok: true, agent: 'claude', message: '' } },
        }),
      )
      renderApp('/como-funciona')
      await userEvent.click(await screen.findByRole('button', { name: 'Abrir en una ventana' }))
      await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/agent/runs/11/open')).toBe(true))
    })
  })
})
