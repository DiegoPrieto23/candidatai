import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTemplateName, resetConverting } from '@/lib/convertingUploads'
import { mockApi, renderApp, status, templateInfo, templateList } from '@/test/utils'

/** Abre el menú «···» de una tarjeta y pulsa una de sus opciones (variante B de la fase 57.9a). */
async function openMenuItem(card: HTMLElement, name: string, item: string) {
  await userEvent.click(within(card).getByRole('button', { name: `Más acciones de «${name}»` }))
  await userEvent.click(await screen.findByRole('menuitem', { name: item }))
}

describe('Galería de plantillas', () => {
  it('muestra cada plantilla con su preview y sus etiquetas', async () => {
    mockApi({
      'GET /status': status(),
      'GET /templates': templateList({
        templates: [
          templateInfo(),
          templateInfo({
            id: 'clasica-foto',
            name: 'Clásica con foto',
            ats_friendly: false,
            photo_supported: true,
            accent_colors: { default: '#1F4E79', choices: ['#1F4E79', '#2E5E4E', '#7A2E39', '#3F3F46'], free: false },
          }),
          templateInfo({ id: 'mi-cv', name: 'Mi CV', origin: 'user', columns: 2, has_preview: false }),
        ],
      }),
    })
    renderApp('/plantillas')

    expect(screen.getByRole('heading', { level: 1, name: 'Plantillas de CV' })).toBeInTheDocument()
    const ats = await screen.findByRole('article', { name: 'ATS sencilla' })
    expect(within(ats).getByRole('img', { name: 'Vista previa de ATS sencilla' })).toHaveAttribute(
      'src',
      'http://127.0.0.1:8000/templates/ats-simple/preview.png',
    )
    const atsTags = within(within(ats).getByRole('list', { name: 'Características' })).getAllByRole('listitem')
    expect(atsTags.map((t) => t.textContent)).toEqual(['Apta para ATS', 'Sin foto', '1 columna', 'PDF y Word', 'De la app'])

    const classic = screen.getByRole('article', { name: 'Clásica con foto' })
    expect(within(classic).getByText('No apta para ATS')).toBeInTheDocument()
    expect(within(classic).getByText('Con foto')).toBeInTheDocument()
    expect(within(classic).getByText('4 colores')).toBeInTheDocument()

    const own = screen.getByRole('article', { name: 'Mi CV' })
    expect(within(own).getByText('Sin vista previa')).toBeInTheDocument()
    expect(within(own).getByText('2 columnas')).toBeInTheDocument()
    expect(within(own).getByText('Propia')).toBeInTheDocument()
  })

  it('lista las plantillas que no son válidas y por qué', async () => {
    mockApi({
      'GET /status': status(),
      'GET /templates': templateList({
        invalid: [{ id: 'rota', path: 'data/templates/rota', reason: 'Falta el fichero del motor docx.' }],
      }),
    })
    renderApp('/plantillas')
    const problems = await screen.findByRole('region', { name: 'Plantillas con problemas' })
    expect(within(problems).getByText('rota')).toBeInTheDocument()
    expect(within(problems).getByText(/Falta el fichero del motor docx/)).toBeInTheDocument()
  })

  it('se llega desde la navegación', async () => {
    mockApi({ 'GET /status': status(), 'GET /jobs': { items: [], total: 0 }, 'GET /templates': templateList() })
    renderApp('/')
    await userEvent.click(screen.getByRole('link', { name: 'Mi perfil' }))
    await userEvent.click(await screen.findByRole('link', { name: 'Plantillas de CV' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Plantillas de CV' })).toBeInTheDocument()
  })

  describe('Mi CV', () => {
    afterEach(() => resetConverting())
    const pending = {
      name: 'mi-cv.docx',
      path: 'data/uploads/mi-cv.docx',
      size: 48_000,
      format: 'docx',
      supported: true,
      template_id: null,
      agent_command: 'import-cv-template data/uploads/mi-cv.docx',
      uploaded_at: '2026-10-02T09:00:00Z',
    }
    const mine = templateInfo({
      id: 'mi-cv',
      name: 'Mi CV',
      origin: 'user',
      from_user_cv: true,
      has_source_preview: true,
    })

    it('sin subidas invita a subir el CV', async () => {
      mockApi({
        'GET /status': status(),
        'GET /templates': templateList(),
        'GET /uploads': [],
        'GET /templates/default': { template_id: null },
      })
      renderApp('/plantillas')
      expect(await screen.findByText('Aún no se ha subido ningún CV de ejemplo')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Subir nueva plantilla/ })).toBeInTheDocument()
    })

    it('sube el fichero a la API', async () => {
      // El `FormData` de jsdom no es compatible con el `Request` de Node (en un navegador sí): uno
      // mínimo que se serializa como texto basta para ver que se envía el fichero.
      vi.stubGlobal(
        'FormData',
        class {
          private parts: string[] = []
          append(key: string, value: File | string) {
            this.parts.push(`${key}=${typeof value === 'string' ? value : value.name}`)
          }
          toString() {
            return this.parts.join('&')
          }
        },
      )
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList(),
        'GET /uploads': [],
        'GET /templates/default': { template_id: null },
        'POST /uploads': pending,
      })
      renderApp('/plantillas')
      await screen.findByText('Aún no se ha subido ningún CV de ejemplo')
      const file = new File(['docx'], 'Mi CV.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
      await userEvent.upload(screen.getByLabelText('Fichero con el diseño de la plantilla'), file)
      // Antes de subirlo, el nombre de la plantilla: «Mi CV» ya puesto.
      const step = await screen.findByRole('form', { name: 'Nombre de la plantilla' })
      expect(within(step).getByLabelText('Nombre de la plantilla')).toHaveValue('Mi CV')
      expect(calls.some((c) => c.method === 'POST' && c.path === '/uploads')).toBe(false)
      await userEvent.click(within(step).getByRole('button', { name: 'Continuar con «Mi CV»' }))
      await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/uploads')).toBe(true))
      const upload = calls.find((c) => c.method === 'POST' && c.path === '/uploads')
      expect(String(upload?.body)).toContain('file=Mi CV.docx')
      expect(String(upload?.body)).toContain('template_name=Mi CV')
    })

    it('se puede arrastrar el fichero; con una «Mi CV» ya hecha, propone «Mi CV 2»', async () => {
      mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [templateInfo(), mine] }),
        'GET /uploads': [],
        'GET /templates/default': { template_id: null },
      })
      renderApp('/plantillas')
      await screen.findByText('Aún no se ha subido ningún CV de ejemplo')
      const section = screen.getByRole('region', { name: 'Crear una plantilla desde un CV' })
      const file = new File(['%PDF'], 'canva.pdf', { type: 'application/pdf' })
      fireEvent.dragOver(section, { dataTransfer: { types: ['Files'], files: [file] } })
      expect(screen.getByText('Soltar el fichero para subirlo')).toBeInTheDocument()
      fireEvent.drop(section, { dataTransfer: { types: ['Files'], files: [file] } })
      const step = await screen.findByRole('form', { name: 'Nombre de la plantilla' })
      expect(within(step).getByLabelText('Nombre de la plantilla')).toHaveValue('Mi CV 2')
      // Cambiar el nombre cambia el botón.
      await userEvent.clear(within(step).getByLabelText('Nombre de la plantilla'))
      await userEvent.type(within(step).getByLabelText('Nombre de la plantilla'), 'Canva')
      expect(within(step).getByRole('button', { name: 'Continuar con «Canva»' })).toBeInTheDocument()

      // Un formato que no se admite se dice al soltarlo, sin subir nada.
      fireEvent.drop(section, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'notas.txt')] } })
      expect(await screen.findByRole('alert')).toHaveTextContent('Ese formato no se admite')
    })

    it('elige el primer nombre libre', () => {
      expect(nextTemplateName('Mi CV', [])).toBe('Mi CV')
      expect(nextTemplateName('Mi CV', ['mi cv', 'Mi CV 2'])).toBe('Mi CV 3')
    })

    it('un CV pendiente muestra la petición para el agente; un PDF avisa de que se recrea', async () => {
      mockApi({
        'GET /status': status(),
        'GET /templates': templateList(),
        'GET /uploads': [
          pending,
          { ...pending, name: 'canva.pdf', format: 'pdf', agent_command: 'import-cv-template data/uploads/canva.pdf' },
        ],
        'GET /templates/default': { template_id: null },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('listitem', { name: 'mi-cv.docx' })
      expect(within(card).getByText('Pendiente de importar')).toBeInTheDocument()
      // La orden para copiar, plegada: lo normal es el botón que abre el agente.
      expect(within(card).queryByText('import-cv-template data/uploads/mi-cv.docx')).not.toBeInTheDocument()
      await userEvent.click(within(card).getByRole('button', { name: '¿Pedírselo directamente al agente?' }))
      expect(within(card).getByText('import-cv-template data/uploads/mi-cv.docx')).toBeInTheDocument()
      expect(within(card).queryByText(/recrea el diseño/)).not.toBeInTheDocument()
      const pdf = screen.getByRole('listitem', { name: 'canva.pdf' })
      expect(within(pdf).getByText(/el agente recrea el diseño:/)).toBeInTheDocument()
      expect(screen.queryByText(/08b/)).not.toBeInTheDocument()
    })

    it('«Convertir en plantilla» abre el agente con el CV subido', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList(),
        'GET /uploads': [pending],
        'GET /templates/default': { template_id: null },
        'GET /agent': { available: true, agent: 'claude', reason: null, actions: [] },
        'POST /agent/launch': { ok: true, agent: 'claude', prompt: 'Usa el skill import-cv-template…', message: 'ok' },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('listitem', { name: 'mi-cv.docx' })
      await userEvent.click(within(card).getByRole('button', { name: 'Convertir en plantilla' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/agent/launch')?.body).toEqual({
          lang: 'es',
          action: 'import-cv-template',
          upload: 'mi-cv.docx',
        }),
      )
      // Mientras tu agente lo convierte, la tarjeta lo dice y se puede dejar de esperar.
      expect(await within(card).findByText('Convirtiendo en plantilla…')).toBeInTheDocument()
      expect(within(card).queryByText('Pendiente de importar')).not.toBeInTheDocument()
      await userEvent.click(within(card).getByRole('button', { name: 'Dejar de esperar' }))
      expect(within(card).getByRole('button', { name: 'Convertir en plantilla' })).toBeInTheDocument()
    })

    it('un CV ya convertido no sale en «Mi CV»: es una plantilla más de la lista', async () => {
      const canva = templateInfo({
        id: 'canva',
        name: 'Canva',
        engine: 'html',
        origin: 'user',
        columns: 2,
        from_user_cv: true,
        has_source_preview: true,
        editable: true,
      })
      mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [templateInfo(), canva] }),
        'GET /uploads': [{ ...pending, name: 'canva.pdf', format: 'pdf', template_id: 'canva' }],
        'GET /templates/default': { template_id: null },
      })
      renderApp('/plantillas')
      const gallery = await screen.findByRole('article', { name: 'Canva' })
      expect(screen.queryByRole('listitem', { name: 'canva.pdf' })).not.toBeInTheDocument()
      expect(screen.queryByRole('img', { name: 'Con tu perfil' })).not.toBeInTheDocument()

      // La tarjeta enseña la plantilla; el original, solo al pedir la comparación.
      expect(within(gallery).getByRole('img', { name: 'Vista previa de Canva' })).toBeInTheDocument()
      expect(within(gallery).queryByLabelText('Original y recreación')).not.toBeInTheDocument()
      await userEvent.click(within(gallery).getByRole('button', { name: /Comparar con el original/ }))
      const pair = within(await screen.findByRole('dialog')).getByLabelText('Original y recreación')
      expect(within(pair).getByRole('img', { name: 'Original de Canva' })).toHaveAttribute(
        'src',
        'http://127.0.0.1:8000/templates/canva/source.png',
      )
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      const tags = within(within(gallery).getByRole('list', { name: 'Características' })).getAllByRole('listitem')
      expect(tags.map((t) => t.textContent)).toContain('Solo PDF')
      const builtin = screen.getByRole('article', { name: 'ATS sencilla' })
      expect(within(builtin).queryByText('Solo PDF')).not.toBeInTheDocument()
    })

    it('una plantilla tuya se marca por defecto desde la lista y explica las reglas', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [templateInfo(), { ...mine, editable: true }] }),
        'GET /uploads': [],
        'GET /templates/default': { template_id: 'clasica-foto' },
        'POST /templates/mi-cv/default': {
          template_id: 'mi-cv',
          profile_version_id: 3,
          created: true,
          conflicts: ['Las ofertas con ATS workday seguirán usando «ats-simple» (regla de `template_rules`).'],
        },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Mi CV' })
      expect(within(card).getByText('CV propio')).toBeInTheDocument()
      await userEvent.click(within(card).getByRole('button', { name: /Usar por defecto/ }))
      expect(calls.some((c) => c.method === 'POST' && c.path === '/templates/mi-cv/default')).toBe(true)
      const rules = await within(card).findByRole('list', { name: 'Reglas que eligen otra plantilla' })
      expect(within(rules).getByText(/ATS workday/)).toBeInTheDocument()
    })

    it('una de la app no se renombra, pero se puede usar por defecto', async () => {
      mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [templateInfo()] }),
        'GET /uploads': [],
        'GET /templates/default': { template_id: 'ats-simple' },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'ATS sencilla' })
      expect(within(card).queryByRole('button', { name: /Cambiar el nombre/ })).not.toBeInTheDocument()
      expect(await within(card).findByText('Plantilla por defecto')).toBeInTheDocument()
      // Y las demás, también las de la app, ofrecen «Usar por defecto» y «Eliminar».
      await userEvent.click(within(card).getByRole('button', { name: 'Más acciones de «ATS sencilla»' }))
      expect(await screen.findByRole('menuitem', { name: 'Eliminar' })).toBeInTheDocument()
    })

    it('todas las plantillas, también las de la app, ofrecen «Usar por defecto»', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList(),
        'GET /uploads': [],
        'GET /templates/default': { template_id: 'ats-simple' },
        'POST /templates/clasica-foto/default': { template_id: 'clasica-foto', profile_version_id: 3, created: true, conflicts: [] },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Clásica con foto' })
      await userEvent.click(within(card).getByRole('button', { name: /Usar por defecto/ }))
      expect(calls.some((c) => c.method === 'POST' && c.path === '/templates/clasica-foto/default')).toBe(true)
    })

    it('eliminar una de la app la quita de tu lista, lo dice y se puede restaurar', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList(),
        'GET /uploads': [],
        'GET /templates/default': { template_id: null },
        'GET /templates/hidden': [],
        'DELETE /templates/clasica-foto': { template_id: 'clasica-foto', default_cleared: false, hidden: true },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Clásica con foto' })
      await openMenuItem(card, 'Clásica con foto', 'Eliminar')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('¿Eliminar «Clásica con foto» de la lista?')).toBeInTheDocument()
      expect(within(dialog).getByText(/no se borra del programa y se puede restaurar/)).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }))
      await waitFor(() =>
        expect(calls.some((c) => c.method === 'DELETE' && c.path === '/templates/clasica-foto')).toBe(true),
      )
    })

    it('las eliminadas salen aparte con «Restaurar»', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [templateInfo()] }),
        'GET /uploads': [],
        'GET /templates/default': { template_id: null },
        'GET /templates/hidden': [templateInfo({ id: 'clasica-foto', name: 'Clásica con foto' })],
        'POST /templates/clasica-foto/restore': { template_id: 'clasica-foto', restored: true },
      })
      renderApp('/plantillas')
      const section = await screen.findByRole('region', { name: 'Plantillas eliminadas' })
      expect(within(section).getByText('Plantillas eliminadas (1)')).toBeInTheDocument()
      await userEvent.click(within(section).getByRole('button', { name: 'Restaurar Clásica con foto' }))
      await waitFor(() =>
        expect(calls.some((c) => c.method === 'POST' && c.path === '/templates/clasica-foto/restore')).toBe(true),
      )
    })

    it('renombra una plantilla tuya', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [{ ...mine, editable: true }] }),
        'GET /uploads': [],
        'GET /templates/default': { template_id: null },
        'PATCH /templates/mi-cv': { ...mine, name: 'CV en inglés' },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Mi CV' })
      await userEvent.click(within(card).getByRole('button', { name: 'Cambiar el nombre de Mi CV' }))
      const input = within(card).getByRole('textbox', { name: 'Nombre de la plantilla' })
      await userEvent.clear(input)
      await userEvent.type(input, 'CV en inglés{Enter}')
      await waitFor(() =>
        expect(calls.find((c) => c.method === 'PATCH' && c.path === '/templates/mi-cv')?.body).toEqual({
          name: 'CV en inglés',
        }),
      )
    })

    it('eliminar pide confirmación y dice qué pasa si es la de por defecto', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [{ ...mine, editable: true }] }),
        'GET /uploads': [],
        'GET /templates/default': { template_id: 'mi-cv' },
        'DELETE /templates/mi-cv': { template_id: 'mi-cv', default_cleared: true },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Mi CV' })
      await within(card).findByText('Plantilla por defecto')
      await openMenuItem(card, 'Mi CV', 'Eliminar')
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText(/Es la plantilla por defecto/)).toBeInTheDocument()
      expect(calls.some((c) => c.method === 'DELETE')).toBe(false)

      await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }))
      await waitFor(() =>
        expect(calls.some((c) => c.method === 'DELETE' && c.path === '/templates/mi-cv')).toBe(true),
      )
    })

    it('cancelar no elimina nada', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /templates': templateList({ templates: [{ ...mine, editable: true }] }),
        'GET /uploads': [],
        'GET /templates/default': { template_id: null },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Mi CV' })
      await openMenuItem(card, 'Mi CV', 'Eliminar')
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
      expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    })
  })

  describe('Duplicar, exportar e importar (fase 57.9a)', () => {
    const base = {
      'GET /status': status(),
      'GET /uploads': [],
      'GET /templates/default': { template_id: null },
    }

    it('duplica una plantilla de la app con el nombre traducido y abre su renombrado', async () => {
      let templates = [templateInfo()]
      const calls = mockApi({
        ...base,
        'GET /templates': () => templateList({ templates }),
        'POST /templates/ats-simple/duplicate': () => {
          templates = [
            templateInfo(),
            templateInfo({ id: 'ats-simple-copia', name: 'ATS sencilla (copia)', origin: 'user', editable: true }),
          ]
          return { template_id: 'ats-simple-copia', name: 'ATS sencilla (copia)' }
        },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'ATS sencilla' })
      await openMenuItem(card, 'ATS sencilla', 'Duplicar')
      await waitFor(() =>
        expect(calls.find((c) => c.path === '/templates/ats-simple/duplicate')?.body).toEqual({ name: 'ATS sencilla (copia)' }),
      )
      const copy = await screen.findByRole('article', { name: 'ATS sencilla (copia)' })
      expect(await within(copy).findByRole('textbox', { name: 'Nombre de la plantilla' })).toHaveValue('ATS sencilla (copia)')
    })

    const styleView = (changes: Record<string, unknown> = {}) => ({
      template_id: 'mi-cv',
      name: 'Mi CV',
      engine: 'html',
      editable: true,
      accent_choices: ['#1F4E79', '#2E5E4E'],
      fonts: ['Lato', 'Calibri', 'Georgia'],
      scalable: false,
      photo_slot: true,
      sections: ['summary', 'experience', 'projects'],
      current: {
        accent_color: '#1F4E79',
        font: null,
        font_scale: null,
        margins_mm: null,
        hidden_sections: [],
        photo: true,
        photo_shape: 'circle',
      },
      preview_version: '5',
      ...changes,
    })

    it('ajusta el diseño de una plantilla propia: vista previa sin guardar y luego «Guardar»', async () => {
      const calls = mockApi({
        ...base,
        'GET /templates': templateList({ templates: [templateInfo({ id: 'mi-cv', name: 'Mi CV', origin: 'user', editable: true })] }),
        'GET /templates/mi-cv/style': styleView(),
        'POST /templates/mi-cv/style/preview': { template_id: 'mi-cv', version: '7', pages: 1, max_pages: 1, warnings: [] },
        'PUT /templates/mi-cv/style': { template_id: 'mi-cv', version: '8', pages: 1, max_pages: 1, warnings: [] },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Mi CV' })
      await openMenuItem(card, 'Mi CV', 'Ajustar diseño')
      const dialog = await screen.findByRole('dialog', { name: 'Ajustar «Mi CV»' })
      // En una plantilla solo PDF, el tamaño y los márgenes no se tocan.
      expect(within(dialog).getByRole('slider', { name: 'Tamaño del texto' })).toBeDisabled()
      expect(within(dialog).getByRole('button', { name: 'Guardar' })).toBeDisabled()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Color #2E5E4E' }))
      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Proyectos' }))
      await userEvent.click(within(dialog).getByRole('radio', { name: 'Cuadrada' }))
      await waitFor(() => expect(calls.some((c) => c.path === '/templates/mi-cv/style/preview')).toBe(true), { timeout: 3000 })
      expect(await within(dialog).findByText('Vista previa al día · 1 página')).toBeInTheDocument()
      expect(within(dialog).getByRole('img', { name: /Vista previa de «Mi CV»/ })).toHaveAttribute(
        'src',
        'http://127.0.0.1:8000/templates/mi-cv/style/preview/7.png',
      )
      expect(calls.some((c) => c.method === 'PUT')).toBe(false)
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
      await waitFor(() =>
        expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
          accent_color: '#2E5E4E',
          font: null,
          font_scale: null,
          margins_mm: null,
          hidden_sections: ['projects'],
          photo: true,
          photo_shape: 'square',
        }),
      )
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })

    it('no deja ocultar todas las secciones y «Volver a como estaba» deshace los cambios', async () => {
      mockApi({
        ...base,
        'GET /templates': templateList({ templates: [templateInfo({ id: 'mi-cv', name: 'Mi CV', origin: 'user', editable: true })] }),
        'GET /templates/mi-cv/style': styleView({ sections: ['summary', 'experience'] }),
        'POST /templates/mi-cv/style/preview': { template_id: 'mi-cv', version: '7', pages: 1, max_pages: 1, warnings: [] },
      })
      renderApp('/plantillas')
      await openMenuItem(await screen.findByRole('article', { name: 'Mi CV' }), 'Mi CV', 'Ajustar diseño')
      const dialog = await screen.findByRole('dialog', { name: 'Ajustar «Mi CV»' })
      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Resumen' }))
      expect(within(dialog).getByRole('checkbox', { name: 'Experiencia' })).toBeDisabled()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Volver a como estaba' }))
      expect(within(dialog).getByRole('checkbox', { name: 'Resumen' })).toBeChecked()
      expect(within(dialog).getByRole('button', { name: 'Guardar' })).toBeDisabled()
    })

    it('una plantilla de la app se duplica y se abre el editor de la copia', async () => {
      let templates = [templateInfo()]
      const calls = mockApi({
        ...base,
        'GET /templates': () => templateList({ templates }),
        'POST /templates/ats-simple/duplicate': () => {
          templates = [templateInfo(), templateInfo({ id: 'ats-simple-copia', name: 'ATS sencilla (copia)', origin: 'user', editable: true })]
          return { template_id: 'ats-simple-copia', name: 'ATS sencilla (copia)' }
        },
        'GET /templates/ats-simple-copia/style': styleView({
          template_id: 'ats-simple-copia',
          name: 'ATS sencilla (copia)',
          engine: 'docx',
          scalable: true,
          accent_choices: null,
          photo_slot: false,
        }),
      })
      renderApp('/plantillas')
      await openMenuItem(await screen.findByRole('article', { name: 'ATS sencilla' }), 'ATS sencilla', 'Duplicar y ajustar')
      const dialog = await screen.findByRole('dialog', { name: 'Ajustar «ATS sencilla (copia)»' })
      expect(calls.some((c) => c.path === '/templates/ats-simple/duplicate')).toBe(true)
      expect(within(dialog).getByRole('slider', { name: 'Tamaño del texto' })).toBeEnabled()
      expect(within(dialog).getByText('Esta plantilla no tiene hueco de foto')).toBeInTheDocument()
    })

    it('sin datos personales ni imágenes, exportar descarga el fichero', async () => {
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
      mockApi({
        ...base,
        'GET /templates': templateList({ templates: [templateInfo()] }),
        'GET /templates/ats-simple/export/check': { template_id: 'ats-simple', ok: true, personal_data: [], images: [] },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'ATS sencilla' })
      await openMenuItem(card, 'ATS sencilla', 'Exportar a un fichero')
      await waitFor(() => expect(click).toHaveBeenCalled())
      expect((click.mock.contexts[0] as HTMLAnchorElement).href).toBe('http://127.0.0.1:8000/templates/ats-simple/export')
      click.mockRestore()
    })

    it('con datos personales no exporta y dice dónde están', async () => {
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
      mockApi({
        ...base,
        'GET /templates': templateList({ templates: [templateInfo({ id: 'mi-cv', name: 'Mi CV', origin: 'user' })] }),
        'GET /templates/mi-cv/export/check': {
          template_id: 'mi-cv',
          ok: false,
          personal_data: [{ file: 'template.docx', what: 'name' }],
          images: [],
        },
      })
      renderApp('/plantillas')
      const card = await screen.findByRole('article', { name: 'Mi CV' })
      await openMenuItem(card, 'Mi CV', 'Exportar a un fichero')
      const dialog = await screen.findByRole('dialog', { name: '«Mi CV» no se puede exportar' })
      expect(within(dialog).getByText(/El nombre del perfil/)).toBeInTheDocument()
      expect(within(dialog).queryByRole('button', { name: 'Exportar' })).not.toBeInTheDocument()
      expect(click).not.toHaveBeenCalled()
      click.mockRestore()
    })

    it('importa un fichero: enseña la comprobación y solo lo añade al aceptarlo', async () => {
      const calls = mockApi({
        ...base,
        'GET /templates': templateList({ templates: [templateInfo()] }),
        'POST /templates/import': {
          token: 'tok-0123456789abcdef',
          template_id: 'elegante-2',
          original_id: 'elegante',
          renamed: true,
          name: 'Elegante',
          engine: 'html',
          columns: 1,
          photo_supported: false,
          ats_friendly: true,
          valid: true,
          issues: [],
          warnings: ['Con el perfil de ejemplo ocupa 2 páginas y la plantilla admite 1.'],
          has_preview: true,
        },
        'POST /templates/import/tok-0123456789abcdef/accept': { template_id: 'elegante-2', name: 'Mi elegante' },
      })
      renderApp('/plantillas')
      await screen.findByRole('article', { name: 'ATS sencilla' })
      const file = new File(['PK'], 'elegante.cai-template', { type: 'application/zip' })
      await userEvent.upload(screen.getByLabelText('Elegir un fichero de plantilla'), file)
      const dialog = await screen.findByRole('dialog', { name: 'Importar «Elegante»' })
      expect(within(dialog).getByText(/se puede añadir/)).toBeInTheDocument()
      expect(within(dialog).getByText(/ocupa 2 páginas/)).toBeInTheDocument()
      expect(within(dialog).getByText(/se añadirá como «elegante-2»/)).toBeInTheDocument()
      expect(calls.some((c) => c.path.endsWith('/accept'))).toBe(false)
      const name = within(dialog).getByRole('textbox', { name: 'Nombre en la lista' })
      await userEvent.clear(name)
      await userEvent.type(name, 'Mi elegante')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Añadir la plantilla' }))
      await waitFor(() =>
        expect(calls.find((c) => c.path.endsWith('/accept'))?.body).toEqual({ name: 'Mi elegante' }),
      )
    })

    it('una plantilla no válida se enseña con sus problemas, no se añade y al cancelar se descarta', async () => {
      const calls = mockApi({
        ...base,
        'GET /templates': templateList({ templates: [templateInfo()] }),
        'POST /templates/import': {
          token: 'tok-0123456789abcdef',
          template_id: 'rota',
          original_id: 'rota',
          renamed: false,
          name: 'Rota',
          engine: 'html',
          columns: 1,
          photo_supported: false,
          ats_friendly: false,
          valid: false,
          issues: [{ field: 'template.html', reason: 'Usa variables fuera del contrato: secreto.' }],
          warnings: [],
          has_preview: false,
        },
        'DELETE /templates/import/tok-0123456789abcdef': null,
      })
      renderApp('/plantillas')
      await screen.findByRole('article', { name: 'ATS sencilla' })
      await userEvent.upload(
        screen.getByLabelText('Elegir un fichero de plantilla'),
        new File(['PK'], 'rota.cai-template', { type: 'application/zip' }),
      )
      const dialog = await screen.findByRole('dialog', { name: 'Importar «Rota»' })
      expect(within(dialog).getByText(/fuera del contrato/)).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: 'Añadir la plantilla' })).toBeDisabled()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
      await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
    })
  })
})
