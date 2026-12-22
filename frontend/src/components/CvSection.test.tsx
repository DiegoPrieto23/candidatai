import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import {
  assistedApplication,
  jobCoverLetter,
  isUserPost,
  jobCv,
  jobPackage,
  jobView,
  mockApi,
  processView,
  renderApp,
  renderResult,
  status,
  templateList,
} from '@/test/utils'

const approved = jobView({ stage: 'approved' })
const cvReady = jobView({ stage: 'cv_ready' })

describe('Sección CV de la ficha', () => {
  it('no aparece ni se pide antes de aprobar la oferta', async () => {
    const calls = mockApi({ 'GET /status': status(), 'GET /jobs/1': jobView(), 'GET /templates': templateList() })
    renderApp('/jobs/1?tab=application')
    await screen.findByRole('heading', { level: 1, name: 'Data Engineer' })
    expect(screen.queryByRole('region', { name: 'CV' })).not.toBeInTheDocument()
    expect(calls.some((c) => c.path === '/jobs/1/cv')).toBe(false)
  })

  it('en una oferta cerrada solo aparece si llegó a tener CV', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': jobView({ stage: 'closed' }),
      'GET /jobs/1/cv': { job_id: 1, stage: 'closed', can_render: false, cv: null },
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    await screen.findByRole('heading', { level: 1, name: 'Data Engineer' })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'CV' })).not.toBeInTheDocument())
  })

  it('recuerda ejecutar generate-cv si la oferta aprobada aún no tiene CV', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': approved,
      'GET /jobs/1/cv': { job_id: 1, stage: 'approved', can_render: true, cv: null },
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const section = await screen.findByRole('region', { name: 'CV' })
    expect(await within(section).findByText('Aún sin CV')).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'Generar CV' })).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: 'Generar' })).not.toBeInTheDocument()
  })

  it('propone volver a leer la oferta si su extracción no trae los requisitos uno a uno (fase 49)', async () => {
    const counts = { supported: 0, partial: 0, gap: 0 }
    const coverage = (needs: boolean) => ({
      job_id: 1,
      extraction_id: 3,
      needs_reextraction: needs,
      requirements: needs ? null : [],
      basic: counts,
      preferred: counts,
    })
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': approved,
      'GET /jobs/1/cv': { job_id: 1, stage: 'approved', can_render: true, cv: null },
      'GET /jobs/1/requirements': coverage(true),
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const section = await screen.findByRole('region', { name: 'CV' })
    expect(await within(section).findByText('Requisitos sin leer uno a uno')).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'Volver a leer la oferta' })).toBeInTheDocument()
  })

  it('no propone volver a leer la oferta si ya tiene los requisitos', async () => {
    const counts = { supported: 1, partial: 0, gap: 0 }
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': approved,
      'GET /jobs/1/cv': { job_id: 1, stage: 'approved', can_render: true, cv: null },
      'GET /jobs/1/requirements': {
        job_id: 1,
        extraction_id: 3,
        needs_reextraction: false,
        requirements: [],
        basic: counts,
        preferred: counts,
      },
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const section = await screen.findByRole('region', { name: 'CV' })
    expect(await within(section).findByText('Aún sin CV')).toBeInTheDocument()
    expect(within(section).queryByText('Requisitos sin leer uno a uno')).not.toBeInTheDocument()
  })

  it('junto a «Generar CV», indicaciones para ese CV que se guardan al salir de la caja', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /jobs/1': approved,
      'GET /jobs/1/cv': { job_id: 1, stage: 'approved', can_render: true, cv: null },
      'GET /jobs/1/cv/brief': { job_id: 1, instructions: '', updated_at: null },
      'POST /jobs/1/cv/brief': { status: 200, body: { job_id: 1, instructions: 'Destaca Airflow.', updated_at: '2026-10-28T10:00:00Z' } },
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const section = await screen.findByRole('region', { name: 'CV' })
    const box = await within(section).findByLabelText('Indicaciones para este CV (opcional)')
    await userEvent.type(box, 'Destaca Airflow.')
    await userEvent.tab()
    expect(await within(section).findByText(/Guardadas: el agente las usará/)).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST' && c.path === '/jobs/1/cv/brief')?.body).toEqual({ instructions: 'Destaca Airflow.' })
  })

  it('los avisos de maquetación dicen la página y cómo arreglarlo (fase 25.5)', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': jobCv([
        renderResult(1, {
          selected: true,
          warnings: [
            { code: 'large_gap', message: 'Hay un hueco de un 20 % de la página 1 en medio del documento.', page: 1, fix: 'template' },
            { code: 'orphan_heading', message: '«Formación» queda al pie de la página 1.', page: 1, fix: 'content' },
            { code: 'pdf_only', message: 'Solo hay PDF.' },
            { code: 'underfilled', message: 'La última página ocupa un 62 % y caben unas 18 líneas más.', fix: 'content' },
          ],
        }),
      ]),
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const section = await screen.findByRole('region', { name: 'CV' })
    const render = await within(section).findByRole('listitem', { name: 'Diseño 1' })
    expect(within(render).getByText('Página 1 · Otra plantilla en «Diseño», sin agente.')).toBeInTheDocument()
    expect(within(render).getByText(/Página 1 · Hay que recortar contenido/)).toBeInTheDocument()
    expect(within(render).getAllByText(/^Página \d/)).toHaveLength(2) // `pdf_only` no lleva página
    // `underfilled` también es `content`, pero se arregla ampliando, no recortando.
    expect(within(render).getByText(/^Cabe más: «Volver a redactar» con el agente amplía/)).toBeInTheDocument()
    expect(within(render).getAllByText(/Hay que recortar contenido/)).toHaveLength(1)
    expect(within(render).getByText('Para enviar')).toBeInTheDocument() // no bloquea la selección
  })

  it('muestra la verificación y los renders con avisos, páginas y cobertura', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': jobCv([
        renderResult(1, { selected: true }),
        renderResult(2, {
          template_id: 'ats-simple',
          options: { photo: false, accent_color: null, hidden_sections: ['projects'] },
          pages: 2,
          template_changed: true,
          warnings: [{ code: 'too_long', message: 'El CV ocupa 2 páginas y el máximo es 1.' }],
        }),
      ]),
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const section = await screen.findByRole('region', { name: 'CV' })
    expect(await within(section).findByText('Verificado: nada inventado ni exagerado')).toBeInTheDocument()

    const first = within(section).getByRole('listitem', { name: 'Diseño 1' })
    expect(within(first).getByText('Clásica con foto')).toBeInTheDocument()
    expect(within(first).getByText('Para enviar')).toBeInTheDocument()
    expect(within(first).getByText('2 de 3')).toBeInTheDocument()
    expect(within(first).getByText(/Con foto · Azul/)).toBeInTheDocument()
    expect(within(first).queryByRole('button', { name: /Usar este para enviar/ })).not.toBeInTheDocument()
    expect(within(first).getByRole('link', { name: /Ver PDF/ })).toHaveAttribute(
      'href',
      'http://127.0.0.1:8000/renders/1/pdf',
    )

    // A la vista, el que se envía, a tamaño de lectura; los demás, en «Diseño».
    expect(within(section).getByRole('img', { name: 'Página 1 de 1 del CV' })).toHaveAttribute(
      'src',
      'http://127.0.0.1:8000/renders/1/pages/1.png',
    )
    expect(within(section).queryByRole('listitem', { name: 'Diseño 2' })).not.toBeInTheDocument()
    await userEvent.click(within(section).getByRole('tab', { name: 'Diseño' }))
    const second = within(section).getByRole('listitem', { name: 'Diseño 2' })
    expect(within(second).getByText('ATS sencilla')).toBeInTheDocument()
    expect(within(second).getByText('2/1')).toBeInTheDocument()
    expect(within(second).getByText('El CV ocupa 2 páginas y el máximo es 1.')).toBeInTheDocument()
    expect(within(second).getByText('Plantilla cambiada')).toBeInTheDocument()
    expect(within(second).getByText(/sin proyectos/)).toBeInTheDocument()
    const items = within(section).getAllByRole('listitem', { name: /^Diseño/ })
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual(['Diseño 1', 'Diseño 2'])
  })

  it('con la plantilla cambiada, la aplica ahí mismo con las mismas opciones y sin agente', async () => {
    let renders = [
      renderResult(1, {
        selected: true,
        template_changed: true,
        options: { photo: true, accent_color: '#7A2E39', hidden_sections: ['projects'] },
        warnings: [{ code: 'underfilled', message: 'Caben unas 14 líneas más.', fix: 'content' }],
      }),
    ]
    const calls = mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': () => jobCv(renders),
      'GET /templates': templateList(),
      'POST /documents/1/renders': () => {
        const created = renderResult(2)
        renders = [...renders, created]
        return created
      },
    })
    renderApp('/jobs/1?tab=application')
    const card = await screen.findByRole('listitem', { name: 'Diseño 1' })
    // Lo que pide cambiar el texto, con su botón al lado del aviso.
    expect(within(card).getByRole('button', { name: /Volver a redactar/ })).toBeInTheDocument()
    await userEvent.click(await within(card).findByRole('button', { name: 'Aplicar la plantilla actual' }))
    expect(await screen.findByRole('listitem', { name: 'Diseño 2' })).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST' && c.path === '/documents/1/renders')?.body).toMatchObject({
      photo: 'include',
      accent_color: '#7A2E39',
      hidden_sections: ['projects'],
    })
  })

  it('renderiza con otra plantilla, sin foto, otro color y secciones ocultas', async () => {
    let renders = [renderResult(1, { template_id: 'ats-simple', options: { photo: false, accent_color: null }, selected: true })]
    const calls = mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': () => jobCv(renders),
      'GET /templates': templateList(),
      'POST /documents/1/renders': () => {
        const created = renderResult(2, { options: { photo: false, accent_color: '#7A2E39', hidden_sections: ['projects'] } })
        renders = [...renders, created]
        return created
      },
    })
    renderApp('/jobs/1?tab=application')
    // Las opciones de diseño van plegadas.
    expect(await screen.findByRole('tab', { name: 'Diseño' })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Generar el CV' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Diseño' }))
    const form = await screen.findByRole('form', { name: 'Generar el CV' })

    // Parte de la plantilla del render seleccionado: ats-simple no lleva foto ni color.
    expect(within(form).getByRole('radio', { name: /ATS sencilla/ })).toBeChecked()
    expect(within(form).getByRole('radio', { name: 'Con foto' })).toBeDisabled()
    expect(within(form).queryByRole('radio', { name: 'Granate' })).not.toBeInTheDocument()

    await userEvent.click(within(form).getByRole('radio', { name: /Clásica con foto/ }))
    expect(within(form).getByRole('radio', { name: 'Azul' })).toBeChecked()
    await userEvent.click(within(form).getByRole('radio', { name: 'Granate' }))
    await userEvent.click(within(form).getByRole('radio', { name: 'Sin foto' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Proyectos' }))
    expect(within(form).queryByRole('group', { name: 'Enlaces de los proyectos' })).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Generar' }))

    await waitFor(() => expect(calls.some(isUserPost)).toBe(true))
    const post = calls.find(isUserPost)
    expect(post?.path).toBe('/documents/1/renders')
    expect(post?.body).toEqual({
      template_id: 'clasica-foto',
      photo: 'exclude',
      accent_color: '#7A2E39',
      hidden_sections: ['projects'],
      project_links: 'url',
    })
    // El nuevo pasa a verse para decidir, pero no se envía hasta que lo eliges.
    await waitFor(() =>
      expect(screen.getByRole('img', { name: 'Página 1 de 1 del CV' }).getAttribute('src')).toMatch(/renders\/2\/pages\/1\.png$/),
    )
    expect(within(screen.getByRole('listitem', { name: 'Diseño 2' })).getByRole('button', { name: /Usar este para enviar/ })).toBeInTheDocument()
  })

  it('enseña el error de la API al renderizar', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': jobCv([renderResult(1, { selected: true })]),
      'GET /jobs/1/process': processView({ stage: 'cv_ready' }),
      'GET /jobs/1/package': jobPackage(),
      'GET /jobs/1/cover-letter': jobCoverLetter(),
      'GET /jobs/1/apply': assistedApplication(),
      'GET /templates': templateList(),
      'POST /documents/1/renders': {
        status: 503,
        body: { ok: false, error: { type: 'pdf_unavailable', message: 'No hay LibreOffice ni Word.', details: [] } },
      },
    })
    renderApp('/jobs/1?tab=application')
    await userEvent.click(await screen.findByRole('tab', { name: 'Diseño' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Generar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay LibreOffice ni Word.')
  })

  it('marca otro render para enviar', async () => {
    let selected = 1
    const calls = mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': () =>
        jobCv([renderResult(1, { selected: selected === 1 }), renderResult(2, { selected: selected === 2 })]),
      'GET /templates': templateList(),
      'POST /renders/2/select': () => {
        selected = 2
        return { status: 200, body: renderResult(2, { selected: true }) }
      },
    })
    renderApp('/jobs/1?tab=application')
    await userEvent.click(await screen.findByRole('tab', { name: 'Diseño' }))
    const second = screen.getByRole('listitem', { name: 'Diseño 2' })
    await userEvent.click(within(second).getByRole('button', { name: /Usar este para enviar/ }))

    // El elegido pasa arriba.
    await waitFor(() =>
      expect(within(screen.getByRole('listitem', { name: 'Diseño 2' })).getByText('Para enviar')).toBeInTheDocument(),
    )
    expect(calls.filter(isUserPost).map((c) => c.path)).toEqual(['/renders/2/select'])
    const first = screen.getByRole('listitem', { name: 'Diseño 1' })
    expect(within(first).getByRole('button', { name: /Usar este para enviar/ })).toBeInTheDocument()
  })

  it('compara dos renders lado a lado', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': jobCv([renderResult(1, { selected: true }), renderResult(2), renderResult(3)]),
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const box = (id: number) =>
      within(screen.getByRole('listitem', { name: `Diseño ${id}` })).getByRole('checkbox', { name: 'Comparar' })

    await screen.findByRole('listitem', { name: 'Diseño 1' })
    await userEvent.click(screen.getByRole('tab', { name: 'Diseño' }))
    await userEvent.click(box(1))
    expect(screen.getByText('Al marcar otro diseño, se ven lado a lado.')).toBeInTheDocument()
    await userEvent.click(box(3))
    const compare = screen.getByRole('region', { name: 'Comparar diseños' })
    expect(within(compare).getByTitle('PDF del diseño 1')).toHaveAttribute(
      'src',
      'http://127.0.0.1:8000/renders/1/pdf#view=FitH',
    )
    expect(within(compare).getByTitle('PDF del diseño 3')).toBeInTheDocument()

    // Un tercero sustituye al más antiguo de la comparación.
    await userEvent.click(box(2))
    expect(within(compare).queryByTitle('PDF del diseño 1')).not.toBeInTheDocument()
    expect(within(compare).getByTitle('PDF del diseño 2')).toBeInTheDocument()

    await userEvent.click(within(compare).getByRole('button', { name: 'Cerrar comparación' }))
    expect(screen.queryByRole('region', { name: 'Comparar diseños' })).not.toBeInTheDocument()
  })

  it('los enlaces de los proyectos pueden ir en el nombre', async () => {
    const base = jobCv([renderResult(1, { selected: true })])
    const projects = [{ project_id: 'prj-1', bullets: [{ text: 'Algo.', evidence: ['prj-1'] }] }]
    const calls = mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': { ...base, cv: { ...base.cv!, content: { ...base.cv!.content, projects } } },
      'GET /templates': templateList(),
      'POST /documents/1/renders': renderResult(2, { options: { project_links: 'name' } }),
    })
    renderApp('/jobs/1?tab=application')
    await userEvent.click(await screen.findByRole('tab', { name: 'Diseño' }))
    const form = await screen.findByRole('form', { name: 'Generar el CV' })
    expect(within(form).getByRole('radio', { name: 'Con la dirección escrita' })).toBeChecked()
    await userEvent.click(within(form).getByRole('radio', { name: 'En el nombre del proyecto' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Generar' }))
    await waitFor(() => expect(calls.find(isUserPost)?.body).toMatchObject({ project_links: 'name' }))
  })

  it('separa los errores del verificador de las sugerencias y del recuento de requisitos', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': approved,
      'GET /jobs/1/cv': jobCv([renderResult(1, { selected: true })], {
        verification: {
          passed: false,
          issues: [
            {
              severity: 'blocker',
              location: 'experience[0].bullets[1]',
              problem: 'Cifra que no está en el perfil.',
              suggestion: 'Quítala.',
              area: 'content',
            },
            {
              severity: 'warning',
              location: 'subtitle',
              problem: 'Podría destacar otra tecnología.',
              suggestion: '',
              area: 'content',
            },
            {
              severity: 'warning',
              location: 'coverage > «Inglés C1»',
              problem: 'Sale como hueco.',
              suggestion: 'Marcarlo como cubierto.',
              area: 'coverage',
            },
          ],
        },
      }),
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    const section = await screen.findByRole('region', { name: 'CV' })
    expect(await within(section).findByText('Queda 1 error por corregir antes de enviar este CV')).toBeInTheDocument()
    expect(within(section).getByText('Error · Experiencia «Data Engineer · Acme», logro 2')).toBeInTheDocument()
    expect(within(section).getByText('Cifra que no está en el perfil.')).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: /Corregir con el agente/ })).toBeInTheDocument()

    // Las sugerencias y los ajustes del recuento salen plegados, no como errores.
    expect(within(section).queryByText('Podría destacar otra tecnología.')).not.toBeInTheDocument()
    expect(within(section).queryByText('Sale como hueco.')).not.toBeInTheDocument()
    await userEvent.click(within(section).getByRole('button', { name: 'Ver 1 sugerencia del verificador' }))
    expect(within(section).getByText('Sugerencia · Subtítulo')).toBeInTheDocument()
    await userEvent.click(within(section).getByRole('button', { name: 'Ver 1 nota sobre la lista de requisitos' }))
    expect(within(section).getByText('Lista de requisitos · «Inglés C1»')).toBeInTheDocument()
  })
  it('enseña la matriz de cobertura del CV: cubiertos, huecos y «No la tengo» (fase 49)', async () => {
    const base = jobCv([renderResult(1, { selected: true })]).cv!
    const coverage = [
      {
        requirement: 'Python y SQL avanzados',
        kind: 'basic' as const,
        status: 'covered' as const,
        evidence: ['exp-1/a1'],
        where: ['experience' as const, 'skills' as const],
      },
      { requirement: 'Kafka', kind: 'preferred' as const, status: 'gap' as const, evidence: [], where: [] },
      { requirement: 'Inglés  C1', kind: 'basic' as const, status: 'gap' as const, evidence: [], where: [] },
      { requirement: 'Docker', kind: 'preferred' as const, status: 'declined' as const, evidence: [], where: [] },
    ]
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': jobCv([renderResult(1, { selected: true })], { content: { ...base.content, coverage } }),
      // El cruce de la app: el perfil sí respalda el inglés, aunque el CV lo dé como hueco.
      'GET /jobs/1/requirements': {
        job_id: 1,
        extraction_id: 3,
        needs_reextraction: false,
        requirements: [
          {
            text: 'Inglés C1',
            kind: 'basic',
            keywords: ['Inglés'],
            status: 'supported',
            evidence: [{ kind: 'language', ref: 'Inglés (C1)', keyword: 'Inglés', via: 'text' }],
            missing_keywords: [],
            marks: [],
            evidence_truncated: false,
          },
        ],
        basic: { supported: 1, partial: 0, gap: 0 },
        preferred: { supported: 0, partial: 0, gap: 0 },
      },
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    await userEvent.click(await screen.findByRole('tab', { name: 'Diseño' }))
    const matrix = await screen.findByLabelText('Requisitos de la oferta')
    expect(within(matrix).getByText(/Cubre 1 de 4 requisitos/)).toBeInTheDocument()
    expect(within(matrix).getByText('Sin prueba en el perfil: Kafka')).toBeInTheDocument()
    expect(
      await within(matrix).findByText('El perfil lo respalda, pero el CV no lo cuenta como cubierto: Inglés C1'),
    ).toBeInTheDocument()
    expect(within(matrix).getByText('Marcados como «No la tengo»: Docker')).toBeInTheDocument()
    await userEvent.click(within(matrix).getByRole('button', { name: 'Ver los requisitos uno a uno' }))
    expect(within(matrix).getByText('Python y SQL avanzados')).toBeInTheDocument()
    expect(within(matrix).getByText(/Dónde sale: Experiencia, Habilidades/)).toBeInTheDocument()
  })

  it('no enseña la matriz en un CV anterior a ella', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': cvReady,
      'GET /jobs/1/cv': jobCv([renderResult(1, { selected: true })]),
      'GET /templates': templateList(),
    })
    renderApp('/jobs/1?tab=application')
    await userEvent.click(await screen.findByRole('tab', { name: 'Diseño' }))
    await screen.findByRole('listitem', { name: /Diseño 1/ })
    expect(screen.queryByLabelText('Requisitos de la oferta')).not.toBeInTheDocument()
  })
})
