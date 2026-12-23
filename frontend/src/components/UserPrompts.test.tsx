import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PromptView } from '@/api/client'
import { choose, mockApi, renderApp, status } from '@/test/utils'

function prompt(changes: Partial<PromptView> = {}): PromptView {
  return {
    id: 4,
    kind: 'captcha',
    title: 'Completa el captcha',
    message: 'InfoJobs pide un captcha en la página de resultados.',
    url: 'https://www.infojobs.net/ofertas-trabajo',
    source_id: 1,
    source_name: 'InfoJobs',
    attempt_id: null,
    status: 'pending',
    created_at: '2026-10-10T10:00:00Z',
    expires_at: '2026-10-10T10:05:00Z',
    answered_at: null,
    seconds_left: 290,
    options: [],
    answer: null,
    job_id: null,
    skills: [],
    doubts: [],
    skill_targets: [],
    skill_categories: [],
    questions: [],
    ...changes,
  }
}

function routes(prompts: PromptView[]) {
  return {
    'GET /status': status(),
    'GET /jobs': { items: [], total: 0, limit: 50, offset: 0 },
    'GET /prompts/pending': { prompts },
    'POST /prompts/4/answer': { status: 200, body: { ...prompt(), status: 'done' } },
  }
}

describe('Avisos al usuario (captcha)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('sin avisos no aparece nada', async () => {
    const calls = mockApi(routes([]))
    renderApp('/')
    await waitFor(() => expect(calls.some((c) => c.path === '/prompts/pending')).toBe(true))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('pop-up con el aviso, la cuenta atrás y «Ya está»', async () => {
    const calls = mockApi(routes([prompt()]))
    // El reloj, quieto: con la suite cargada, entre la respuesta y la comprobación puede pasar un
    // segundo y la cuenta atrás ya diría 4:49.
    vi.useFakeTimers({ toFake: ['Date'] })
    renderApp('/')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: /Completa el captcha/ })).toBeInTheDocument()
    expect(within(dialog).getByText(/en InfoJobs, en el navegador/)).toBeInTheDocument()
    expect(within(dialog).getByRole('timer')).toHaveTextContent('4:50')
    expect(within(dialog).getByRole('timer')).toHaveTextContent('el agente sigue con lo siguiente')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ya está' }))
    await waitFor(() => {
      const call = calls.find((c) => c.method === 'POST' && c.path === '/prompts/4/answer')
      expect(call?.body).toEqual({ outcome: 'done' })
    })
  })

  it('al cerrarlo queda un botón para volver a abrirlo', async () => {
    mockApi(routes([prompt()]))
    renderApp('/')
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: /close|cerrar/i }))
    await userEvent.click(await screen.findByRole('button', { name: /Completa el captcha · / }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  describe('Preguntas de tu agente', () => {
    const question = prompt({
      kind: 'question',
      title: 'Tu agente te pregunta',
      message: '¿Has trabajado con Airflow?',
      url: null,
      source_id: null,
      source_name: null,
      options: ['Sí', 'No'],
    })

    it('se contesta eligiendo una opción', async () => {
      const calls = mockApi(routes([question]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('¿Has trabajado con Airflow?')).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'No' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({ outcome: 'done', answer: 'No' }),
      )
    })

    it('se contesta escribiendo, y sin texto no se puede enviar', async () => {
      const calls = mockApi(routes([{ ...question, options: [] }]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      const send = within(dialog).getByRole('button', { name: 'Enviar' })
      expect(send).toBeDisabled()
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Respuesta para el agente' }), 'Dos años')
      await userEvent.click(send)
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({ outcome: 'done', answer: 'Dos años' }),
      )
    })

    it('«Contestar en la terminal» se lo devuelve a tu agente', async () => {
      const calls = mockApi(routes([question]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Contestar en la terminal' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({ outcome: 'skipped' }),
      )
    })
  })

  describe('tanda de preguntas del agente (fase 51.1)', () => {
    const batch = prompt({
      kind: 'question',
      title: 'Tu agente te pregunta',
      message: '1. ¿A qué niveles?\n2. ¿Nivel de SQL?\n3. ¿Cuántas personas?',
      url: null,
      source_id: null,
      source_name: null,
      run_id: 11,
      questions: [
        {
          question: '¿A qué niveles se presentaría?',
          header: 'Seniority',
          options: [
            { label: 'Junior', description: 'Hasta 2 años.', recommended: false },
            { label: 'Mid', description: null, recommended: true },
            { label: 'Senior', description: null, recommended: false },
          ],
          multi_select: true,
          ranked: false,
        },
        {
          question: '¿Qué nivel tiene en SQL?',
          header: 'SQL',
          options: [
            { label: 'F', description: 'Fuerte', recommended: false },
            { label: 'C', description: 'Cómodo', recommended: false },
          ],
          multi_select: false,
          ranked: false,
        },
        { question: '¿Cuántas personas había en el equipo?', header: null, options: [], multi_select: false, ranked: false },
      ],
    })

    it('cada pregunta con sus opciones descritas, varias respuestas y texto libre; un solo «Enviar»', async () => {
      const calls = mockApi(routes([batch]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('Hasta 2 años.')).toBeInTheDocument()
      expect(within(dialog).getByText('Recomendada')).toBeInTheDocument()
      // Sin ventana a la que volver, saltar no dice «en la terminal».
      expect(within(dialog).queryByRole('button', { name: 'Contestar en la terminal' })).not.toBeInTheDocument()
      // Saltar es para la tanda entera, y lo dice.
      expect(within(dialog).getByRole('button', { name: 'Saltar todas las preguntas' })).toBeInTheDocument()
      const send = within(dialog).getByRole('button', { name: 'Enviar' })
      expect(send).toBeDisabled()
      expect(within(dialog).getByText('Faltan 3 por contestar')).toBeInTheDocument()

      const levels = within(dialog).getByRole('group', { name: 'Seniority' })
      await userEvent.click(within(levels).getByRole('checkbox', { name: /Senior/ }))
      await userEvent.click(within(levels).getByRole('checkbox', { name: /Mid/ }))
      const sql = within(dialog).getByRole('radiogroup', { name: 'SQL' })
      await userEvent.click(within(sql).getByRole('radio', { name: /^F/ }))
      await userEvent.click(within(sql).getByRole('radio', { name: /^C/ }))
      expect(within(sql).getByRole('radio', { name: /^F/ })).not.toBeChecked()
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Otra respuesta a «SQL»' }), 'a diario')
      expect(send).toBeDisabled()
      // En una respuesta sin opciones, Intro es salto de línea: se envía con Ctrl+Intro.
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Otra respuesta a «3»' }), '6{Control>}{Enter}{/Control}')
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({
          outcome: 'done',
          question_answers: [
            { selected: ['Senior', 'Mid'], text: '' },
            { selected: ['C'], text: 'a diario' },
            { selected: [], text: '6' },
          ],
        }),
      )
    })
    const choices = prompt({
      kind: 'question',
      title: 'Tu agente te pregunta',
      message: '1. ¿Qué puestos?\n2. ¿Historia?\n3. ¿SQL?',
      url: null,
      source_id: null,
      source_name: null,
      run_id: 11,
      questions: [
        {
          question: '¿Qué puestos busca, por orden de preferencia?',
          header: 'Puestos',
          options: [
            { label: 'Data Engineer', description: null, recommended: false },
            { label: 'Data Analyst', description: null, recommended: false },
            { label: 'BI Developer', description: null, recommended: false },
          ],
          multi_select: true,
          ranked: true,
        },
        {
          question: '¿Cómo fue la migración?',
          header: 'Historia',
          options: [{ label: 'Omitir esta historia', description: null, recommended: false }],
          multi_select: false,
          ranked: false,
        },
        {
          question: '¿Qué nivel tiene en SQL?',
          header: 'SQL',
          options: [
            { label: 'F', description: 'Fuerte', recommended: false },
            { label: 'C', description: 'Cómodo', recommended: false },
          ],
          multi_select: false,
          ranked: false,
        },
      ],
    })

    it('por orden: numera en el orden en que se marcan y se renumera al quitar una', async () => {
      const calls = mockApi(routes([choices]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      const roles = within(dialog).getByRole('group', { name: 'Puestos' })
      await userEvent.click(within(roles).getByRole('checkbox', { name: /BI Developer/ }))
      await userEvent.click(within(roles).getByRole('checkbox', { name: /Data Analyst/ }))
      await userEvent.click(within(roles).getByRole('checkbox', { name: /Data Engineer/ }))
      expect(within(roles).getByRole('checkbox', { name: 'Data Engineer (n.º 3)' })).toBeChecked()
      await userEvent.click(within(roles).getByRole('checkbox', { name: /Data Analyst/ }))
      expect(within(roles).getByRole('checkbox', { name: 'Data Engineer (n.º 2)' })).toBeChecked()

      // Una opción suelta es una casilla: se marca y se desmarca.
      const story = within(dialog).getByRole('group', { name: 'Historia' })
      const skip = within(story).getByRole('checkbox', { name: /Omitir/ })
      await userEvent.click(skip)
      expect(skip).toBeChecked()
      await userEvent.click(skip)
      expect(skip).not.toBeChecked()
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Otra respuesta a «Historia»' }), 'Sin cortes')

      // Un radio marcado se desmarca con otro clic.
      const sql = within(dialog).getByRole('radiogroup', { name: 'SQL' })
      await userEvent.click(within(sql).getByRole('radio', { name: /^F/ }))
      await userEvent.click(within(sql).getByRole('radio', { name: /^F/ }))
      expect(within(sql).getByRole('radio', { name: /^F/ })).not.toBeChecked()
      await userEvent.click(within(sql).getByRole('radio', { name: /^C/ }))

      await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({
          outcome: 'done',
          question_answers: [
            { selected: ['BI Developer', 'Data Engineer'], text: '' },
            { selected: [], text: 'Sin cortes' },
            { selected: ['C'], text: '' },
          ],
        }),
      )
    })
  })

  describe('cuadrícula de niveles', () => {
    const grid = prompt({
      kind: 'question',
      title: 'Tu agente te pregunta',
      message: '¿Qué nivel tiene en cada una?',
      url: null,
      source_id: null,
      source_name: null,
      run_id: 11,
      questions: [
        {
          question: '¿Qué nivel tiene en cada una?',
          header: 'Datos',
          items: ['SQL', 'Python'],
          options: [
            { label: 'F', description: 'Fuerte', recommended: false },
            { label: 'C', description: 'Conozco', recommended: false },
          ],
          multi_select: false,
          ranked: false,
        },
      ],
    })

    it('un nivel por fila con un clic, que otro clic quita', async () => {
      const calls = mockApi(routes([grid]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('F: Fuerte · C: Conozco')).toBeInTheDocument()
      const send = within(dialog).getByRole('button', { name: 'Enviar' })
      const sql = within(dialog).getByRole('radiogroup', { name: 'SQL' })
      const python = within(dialog).getByRole('radiogroup', { name: 'Python' })
      await userEvent.click(within(sql).getByRole('radio', { name: 'F (Fuerte)' }))
      await userEvent.click(within(python).getByRole('radio', { name: 'F (Fuerte)' }))
      await userEvent.click(within(python).getByRole('radio', { name: 'F (Fuerte)' }))
      expect(within(python).getByRole('radio', { name: 'F (Fuerte)' })).not.toBeChecked()
      expect(send).toBeDisabled()
      await userEvent.click(within(python).getByRole('radio', { name: 'C (Conozco)' }))
      await userEvent.click(send)
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({
          outcome: 'done',
          question_answers: [{ selected: [], rows: ['F', 'C'], text: '' }],
        }),
      )
    })
  })

  describe('portal propuesto (fase 54.7)', () => {
    const source = prompt({
      kind: 'source_change',
      title: 'Portal propuesto',
      message: 'Tecnoempleo: Mucho empleo de datos.',
      url: null,
      source_id: null,
      source_name: null,
      run_id: 11,
      source_proposal: {
        source: {
          name: 'Tecnoempleo',
          platform: 'tecnoempleo',
          search_urls: ['https://www.tecnoempleo.com/ofertas-trabajo/?te=data'],
          access: 'free',
          priority: null,
          allow_agent_browsing: null,
          max_offers: null,
          notes: null,
        },
        reason: 'Mucho empleo de datos.',
        existing: false,
        host: 'tecnoempleo.com',
        known_site: true,
      },
    })

    it('enseña el portal y sus búsquedas como texto y se guarda con un clic', async () => {
      const calls = mockApi(routes([source]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('Portal nuevo: «Tecnoempleo»')).toBeInTheDocument()
      expect(within(dialog).getByText('https://www.tecnoempleo.com/ofertas-trabajo/?te=data')).toBeInTheDocument()
      // Las búsquedas vienen de lo que leyó el agente: texto, nunca enlaces.
      expect(within(dialog).queryByRole('link', { name: /tecnoempleo\.com/ })).not.toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({ outcome: 'done', answer: 'save' }),
      )
    })
  })

  describe('cambio propuesto en el perfil (fase 51.2)', () => {
    const change = prompt({
      kind: 'profile_change',
      title: 'Cambio propuesto en el perfil',
      message: 'Cambio en el perfil · languages: El CV dice C1.',
      url: null,
      source_id: null,
      source_name: null,
      run_id: 11,
      proposal: {
        target: 'profile',
        section: 'languages',
        reason: 'El CV dice C1.',
        diff: '--- profile.yaml (ahora)\n+++ profile.yaml (con el cambio)\n@@ -100,3 +100,3 @@\n languages:\n-  - {language: Inglés, level: B2}\n+  - {language: Inglés, level: C1}\n',
        generated_ids: [],
        changes: [],
        partial: false,
      },
    })

    it('enseña el antes y el después y se guarda con un clic', async () => {
      const calls = mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('Sección «Idiomas»')).toBeInTheDocument()
      const diff = within(dialog).getByLabelText('Antes y después')
      expect(diff.textContent).toContain('+  - {language: Inglés, level: C1}')
      expect(diff.textContent).not.toContain('+++')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({ outcome: 'done', answer: 'save' }),
      )
    })

    it('«Pedir cambios» manda al agente lo que hay que cambiar', async () => {
      const calls = mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Pedir cambios' }))
      const send = within(dialog).getByRole('button', { name: 'Enviar al agente' })
      expect(send).toBeDisabled()
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Qué hay que cambiar' }), 'Es C2')
      await userEvent.click(send)
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({
          outcome: 'done',
          answer: 'changes',
          comment: 'Es C2',
        }),
      )
    })
  })

  describe('propuesta legible, cambio a cambio (fase 52.4)', () => {
    const base = { section: 'experience', item: 'Norte Consulting · Senior Data Engineer', within: null, detail: null, chip: false, before: null, after: null, editable: false }
    const changes = [
      { ...base, id: '["#exp-norte","role"]', kind: 'modified' as const, field: 'role', before: 'Data Engineer', after: 'Senior Data Engineer', editable: true },
      {
        ...base,
        id: '["#exp-norte","achievements","#a1","text"]',
        kind: 'modified' as const,
        within: 'achievements',
        field: 'text',
        before: 'Migré 40 procesos ETL.',
        after: 'Migré 45 procesos ETL con dbt.',
        editable: true,
      },
      { ...base, id: '["#exp-norte","achievements","#a2","skills","+dbt"]', kind: 'added' as const, within: 'achievements', detail: 'Diseñé el modelo', field: 'skills', chip: true, after: 'dbt' },
      { ...base, id: '["#exp-norte","achievements","#a2","skills","-sql"]', kind: 'removed' as const, within: 'achievements', detail: 'Diseñé el modelo', field: 'skills', chip: true, before: 'SQL' },
    ]
    const change = prompt({
      kind: 'profile_change',
      title: 'Cambio propuesto en el perfil',
      message: 'Cambio en el perfil · experience: Del CV.',
      url: null,
      source_id: null,
      source_name: null,
      run_id: 11,
      seconds_left: 842,
      proposal: {
        target: 'profile',
        section: 'experience',
        reason: 'Del CV.',
        diff: '--- a\n+++ b\n@@ -1 +1 @@\n-    role: Data Engineer\n+    role: Senior Data Engineer\n',
        generated_ids: [],
        changes,
        partial: true,
      },
    })
    const answered = (calls: { path: string; body?: unknown }[]) => calls.find((c) => c.path === '/prompts/4/answer')?.body

    it('se lee sin YAML: resumen, elemento por su nombre, palabras y chips', async () => {
      mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('1 dato cambiado · 1 logro reescrito · 1 habilidad añadida · 1 habilidad quitada')).toBeInTheDocument()
      expect(within(dialog).getByRole('heading', { name: /Experiencia.*Norte Consulting · Senior Data Engineer/ })).toBeInTheDocument()
      expect(within(dialog).getByText('Pendiente de decisión · caduca en 14 min')).toBeInTheDocument()
      // Diff por palabras: «40» quitado y «45» añadido, en el antes y en el después.
      expect(within(dialog).getByText('40', { selector: 'del' })).toBeInTheDocument()
      expect(within(dialog).getByText('45', { selector: 'ins', exact: false })).toBeInTheDocument()
      expect(within(dialog).getByText('Logro «Diseñé el modelo» · Skills')).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: 'No añadir «dbt»' })).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: 'Mantener «SQL»' })).toBeInTheDocument()
      // El YAML, solo plegado.
      expect(within(dialog).queryByLabelText('Antes y después')).not.toBeInTheDocument()
      expect(dialog.textContent).not.toContain('role:')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Ver en detalle' }))
      expect(within(dialog).getByLabelText('Antes y después').textContent).toContain('role: Senior Data Engineer')
    })

    it('guarda solo los cambios aceptados', async () => {
      const calls = mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByRole('button', { name: 'Aceptar los 4 cambios' })).toBeInTheDocument()
      await userEvent.click(within(dialog).getAllByRole('button', { name: 'Descartar' })[0])
      await userEvent.click(within(dialog).getByRole('button', { name: 'No añadir «dbt»' }))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Aceptar los 2 que quedan' }))
      await waitFor(() =>
        expect(answered(calls)).toEqual({
          outcome: 'done',
          answer: 'save',
          selection: {
            [changes[0].id]: { accept: false },
            [changes[1].id]: { accept: true },
            [changes[2].id]: { accept: false },
            [changes[3].id]: { accept: true },
          },
        }),
      )
    })

    it('cada cambio contestado se queda en una línea y, al contestar el último, se guarda solo', async () => {
      const calls = mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('Quedan 4 por contestar. Al contestar el último, se guarda.')).toBeInTheDocument()
      const accept = () => within(dialog).getAllByRole('button', { name: 'Aceptar' })
      expect(accept()).toHaveLength(3) // dos textos y una lista de skills
      await userEvent.click(accept()[0])
      // El cambio contestado ya no enseña sus botones ni su antes y después.
      expect(accept()).toHaveLength(2)
      expect(within(dialog).getByText('Aceptado')).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: 'Aceptar los 3 que quedan' })).toBeInTheDocument()
      // «Cambiar» lo vuelve a abrir.
      await userEvent.click(within(dialog).getByRole('button', { name: /^Cambiar la decisión/ }))
      expect(accept()).toHaveLength(3)
      await userEvent.click(within(dialog).getAllByRole('button', { name: 'Descartar' })[0])
      expect(within(dialog).getByText('Descartado')).toBeInTheDocument()
      await userEvent.click(accept()[0])
      expect(answered(calls)).toBeUndefined()
      await userEvent.click(accept()[0])
      await waitFor(() =>
        expect(answered(calls)).toEqual({
          outcome: 'done',
          answer: 'save',
          selection: {
            [changes[0].id]: { accept: false },
            [changes[1].id]: { accept: true },
            [changes[2].id]: { accept: true },
            [changes[3].id]: { accept: true },
          },
        }),
      )
    })

    it('descartarlos todos uno a uno es descartar la propuesta', async () => {
      const calls = mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      for (let i = 0; i < 3; i++) await userEvent.click(within(dialog).getAllByRole('button', { name: 'Descartar' })[0])
      await waitFor(() => expect(answered(calls)).toEqual({ outcome: 'done', answer: 'discard' }))
    })

    it('un texto se corrige antes de guardarlo y, sin tocar nada, se guarda entera', async () => {
      const calls = mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getAllByRole('button', { name: 'Editar' })[1])
      const box = within(dialog).getByRole('textbox', { name: 'Texto corregido' })
      expect(box).toHaveValue('Migré 45 procesos ETL con dbt.')
      await userEvent.clear(box)
      await userEvent.type(box, 'Migré 45 procesos ETL.')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Usar este texto' }))
      expect(within(dialog).getByText(/texto corregido/)).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Aceptar los 3 que quedan' }))
      await waitFor(() => expect((answered(calls) as { selection: Record<string, unknown> }).selection[changes[1].id]).toEqual({ accept: true, value: 'Migré 45 procesos ETL.' }))
    })

    it('«Descartar todo» descarta la propuesta', async () => {
      const calls = mockApi(routes([change]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Descartar todo' }))
      await waitFor(() => expect(answered(calls)).toEqual({ outcome: 'done', answer: 'discard' }))
    })
  })

  describe('tanda de skills antes del CV (fase 49.2)', () => {
    const check = prompt({
      kind: 'skill_check',
      title: 'Antes de redactar el CV',
      message: 'Antes de redactar el CV',
      url: null,
      source_id: null,
      source_name: null,
      job_id: 7,
      skills: [
        { skill: 'event streaming', key: 'event streaming', kind: 'basic', requirement: 'Experience with event streaming', have_marked: false },
        { skill: 'Scala', key: 'scala', kind: 'preferred', requirement: null, have_marked: false },
      ],
      doubts: ['¿Se usó ADF en el proyecto de Brétema?'],
    })

    it('cada skill se contesta y hasta entonces no se envía', async () => {
      const calls = mockApi(routes([check]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('Del requisito: Experience with event streaming')).toBeInTheDocument()
      expect(within(dialog).getByText('Obligatoria')).toBeInTheDocument()
      const send = within(dialog).getByRole('button', { name: 'Enviar respuestas' })
      expect(send).toBeDisabled()
      const streaming = within(dialog).getByRole('radiogroup', { name: 'event streaming' })
      await userEvent.click(within(streaming).getByRole('radio', { name: 'No' }))
      expect(within(dialog).getByText('Falta 1 por contestar')).toBeInTheDocument()
      const scala = within(dialog).getByRole('radiogroup', { name: 'Scala' })
      await userEvent.click(within(scala).getByRole('radio', { name: 'Por encima' }))
      await userEvent.type(within(dialog).getByRole('textbox'), 'No, fue Fabric')
      await userEvent.click(send)
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({
          outcome: 'done',
          skill_answers: { 'event streaming': { answer: 'no' }, scala: { answer: 'basic' } },
          doubt_answers: ['No, fue Fabric'],
        }),
      )
    })

    it('con «Sí» pide el nivel en la misma tarjeta y envía la categoría y dónde se usó (fase 54.3)', async () => {
      const withProfile = prompt({
        ...check,
        doubts: [],
        skills: [{ skill: 'Scala', key: 'scala', kind: 'basic', requirement: null, have_marked: false, category: 'Datos' }],
        skill_targets: [
          { id: 'exp-norte/a1', label: 'NorteConsulting · Migración a la nube', kind: 'achievement' },
          { id: 'prj-tfg', label: 'TFG', kind: 'project' },
        ],
        skill_categories: ['Datos', 'Lenguajes'],
      })
      const calls = mockApi(routes([withProfile]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).queryByRole('radiogroup', { name: 'Nivel' })).not.toBeInTheDocument()
      await userEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Scala' })).getByRole('radio', { name: 'Sí' }))
      const send = within(dialog).getByRole('button', { name: 'Enviar respuestas' })
      expect(send).toBeDisabled()
      expect(within(dialog).getByText('Falta 1 por contestar')).toBeInTheDocument()
      expect(within(dialog).getByRole('combobox', { name: 'Categoría' })).toHaveValue('Datos')
      await userEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Nivel' })).getByRole('radio', { name: 'C+: usada en proyectos reales' }))
      await userEvent.clear(within(dialog).getByRole('combobox', { name: 'Categoría' }))
      await userEvent.type(within(dialog).getByRole('combobox', { name: 'Categoría' }), 'Lenguajes')
      await choose(within(dialog).getByRole('button', { name: 'Dónde se usó (opcional)' }), 'exp-norte/a1')
      await userEvent.click(send)
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({
          outcome: 'done',
          skill_answers: { scala: { answer: 'yes', level: 'C+', category: 'Lenguajes', used_in: 'exp-norte/a1' } },
          doubt_answers: [],
        }),
      )
    })

    it('«Dónde se usó» se filtra por palabras cuando la lista es larga', async () => {
      const withTargets = prompt({
        ...check,
        doubts: [],
        skills: [{ skill: 'Scala', key: 'scala', kind: 'basic', requirement: null, have_marked: false, category: 'Datos' }],
        skill_targets: [
          ...Array.from({ length: 9 }, (_, i) => ({ id: `exp-norte/a${i}`, label: `NorteConsulting · Informe ${i}`, kind: 'achievement' as const })),
          { id: 'exp-sur/a1', label: 'Sur Datos · Migración a la nube', kind: 'achievement' },
        ],
      })
      mockApi(routes([withTargets]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Scala' })).getByRole('radio', { name: 'Sí' }))
      const field = within(dialog).getByRole('button', { name: 'Dónde se usó (opcional)' })
      await userEvent.click(field)
      await userEvent.type(await screen.findByRole('combobox', { name: 'Buscar por empresa, logro o proyecto' }), 'migracion sur')
      const options = screen.getAllByRole('option')
      expect(options).toHaveLength(1)
      await userEvent.click(options[0])
      expect(field).toHaveTextContent('Sur Datos · Migración a la nube')
    })

    it('una skill marcada «La tengo» que falta en el perfil solo pide su nivel', async () => {
      const marked = prompt({
        ...check,
        doubts: [],
        skills: [{ skill: 'Lakehouse', key: 'lakehouse', kind: 'basic', requirement: null, have_marked: true, category: null }],
      })
      const calls = mockApi(routes([marked]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('Marcada como «La tengo», pero aún no está en el perfil: falta su nivel.')).toBeInTheDocument()
      expect(within(dialog).queryByRole('radiogroup', { name: 'Lakehouse' })).not.toBeInTheDocument()
      await userEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Nivel' })).getByRole('radio', { name: 'B: básica' }))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar respuestas' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({
          outcome: 'done',
          skill_answers: { lakehouse: { answer: 'yes', level: 'B' } },
          doubt_answers: [],
        }),
      )
    })

    it('«Contestar en la terminal» la salta', async () => {
      const calls = mockApi(routes([check]))
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Contestar en la terminal' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({ outcome: 'skipped' }),
      )
    })
  })

  describe('se cierra al contestar (fase 52.3)', () => {
    /**
     * El servidor de verdad: tras contestar, el aviso ya no está pendiente. La respuesta del POST
     * espera a `release()`, para ver que el pop-up se cierra antes de que llegue.
     */
    function server(pending: PromptView, failWith?: string) {
      let answered = false
      let release = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const calls = mockApi({
        ...routes([]),
        'GET /prompts/pending': () => ({ prompts: answered ? [] : [pending] }),
        'POST /prompts/4/answer': async () => {
          await gate
          if (failWith) return { status: 409, body: { ok: false, error: { type: 'conflict', message: failWith, details: [] } } }
          answered = true
          return { status: 200, body: { ...pending, status: 'done' } }
        },
      })
      return { calls, release: () => release() }
    }

    const question = prompt({
      kind: 'question',
      title: 'Tu agente te pregunta',
      message: '¿El perfil ya está importado?',
      url: null,
      source_id: null,
      source_name: null,
      run_id: 11,
      options: ['Ya está importado, continuar', 'Empezar de cero'],
    })

    it('al elegir una opción se cierra al momento, dice «Respuesta enviada» y no vuelve', async () => {
      const { calls, release } = server(question)
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Ya está importado, continuar' }))
      // Sin esperar al servidor.
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.getByRole('status')).toHaveTextContent('Respuesta enviada')
      release()
      await waitFor(() => expect(calls.filter((c) => c.path === '/prompts/pending').length).toBeGreaterThan(1))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Tu agente te pregunta · / })).not.toBeInTheDocument()
    })

    it('«Enviar» con texto también lo cierra', async () => {
      const { release } = server({ ...question, options: [] })
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.type(within(dialog).getByRole('textbox'), 'Sí')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      release()
    })

    it('«Saltar la pregunta» lo cierra', async () => {
      const { calls, release } = server(question)
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Saltar la pregunta' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      release()
      await waitFor(() => expect(calls.find((c) => c.path === '/prompts/4/answer')?.body).toEqual({ outcome: 'skipped' }))
    })

    it('«Saltar» un captcha lo cierra', async () => {
      const { release } = server(prompt())
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Saltar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      release()
    })

    it('un permiso se cierra al concederlo', async () => {
      const permission = prompt({
        kind: 'permission',
        title: 'Tu agente pide permiso',
        message: 'mkdir -p tmp/x',
        url: null,
        source_id: null,
        source_name: null,
        run_id: 11,
        tool: 'Bash',
        options: ['once', 'deny'],
      })
      const { release } = server(permission)
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Permitir una vez' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      release()
    })

    it('una propuesta del perfil se cierra al guardarla', async () => {
      const change = prompt({
        kind: 'profile_change',
        title: 'Cambio propuesto en el perfil',
        message: 'Cambio en el perfil · languages',
        url: null,
        source_id: null,
        source_name: null,
        run_id: 11,
        proposal: { target: 'profile', section: 'languages', reason: 'El CV dice C1.', diff: '-a\n+b\n', generated_ids: [], changes: [], partial: false },
      })
      const { release } = server(change)
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      release()
    })

    it('si el envío falla, vuelve a abrirse con el error', async () => {
      const { release } = server(question, 'Este aviso ya no está pendiente («expired»).')
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Empezar de cero' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      release()
      const again = await screen.findByRole('dialog')
      expect(within(again).getByRole('alert')).toHaveTextContent('Este aviso ya no está pendiente')
      expect(screen.queryByText('Respuesta enviada')).not.toBeInTheDocument()
    })

    it('si el envío falla, lo escrito sigue ahí para no repetirlo', async () => {
      const { release } = server({ ...question, options: [] }, 'No se ha podido guardar.')
      renderApp('/')
      const dialog = await screen.findByRole('dialog')
      await userEvent.type(within(dialog).getByRole('textbox'), 'Dos años con Airflow')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      release()
      const again = await screen.findByRole('dialog')
      expect(within(again).getByRole('alert')).toHaveTextContent('No se ha podido guardar.')
      expect(within(again).getByRole('textbox')).toHaveValue('Dos años con Airflow')
    })
  })
})
