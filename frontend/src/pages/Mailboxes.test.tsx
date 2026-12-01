import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { MailSourceView } from '@/api/client'
import { alertJob, mockApi, renderApp, status } from '@/test/utils'

function mailbox(id: number, overrides: Partial<MailSourceView> = {}): MailSourceView {
  return {
    id,
    label: `Buzón ${id}`,
    kind: 'imap',
    host: 'imap.gmail.com',
    port: 993,
    security: 'ssl',
    user: 'ana@example.com',
    folder: 'Alertas empleo',
    replies_folders: ['INBOX'],
    enabled: true,
    read_replies: false,
    allow_private: false,
    from_env: false,
    has_password: true,
    secret_ref: `CAI_IMAP_BUZON_${id}_PASSWORD`,
    path: null,
    last_polled_at: null,
    last_error: null,
    ...overrides,
  }
}

function routes(sources: MailSourceView[], extra: Record<string, unknown> = {}) {
  return {
    'GET /status': status(),
    'GET /alerts': { jobs: [], total: 0, passed: 0, filters_applied: true },
    'GET /mail-sources': { sources, demo: false, can_store_passwords: true },
    ...extra,
  }
}

async function openWizard() {
  await userEvent.click((await screen.findAllByRole('button', { name: 'Añadir buzón' }))[0])
  return screen.findByRole('dialog')
}

describe('Buzones de las alertas (fase 27.4)', () => {
  it('Gmail: prueba la conexión con la ayuda del error y guarda el buzón', async () => {
    const calls = mockApi(
      routes([], {
        'POST /mail-sources/test': {
          status: 200,
          body: { ok: false, code: 'imap_auth', message: 'El servidor IMAP rechazó el usuario o la contraseña.' },
        },
        'POST /mail-sources': { status: 201, body: { source: mailbox(1), message: 'ok', env_line: null } },
      }),
    )
    renderApp('/fuentes/correo')
    const dialog = await openWizard()
    expect(within(dialog).getByRole('tab', { name: 'Gmail', selected: true })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'contraseña de aplicación' })).toHaveAttribute(
      'href',
      'https://myaccount.google.com/apppasswords',
    )
    expect(within(dialog).getByRole('link', { name: /Guía completa/ }).getAttribute('href')).toMatch(/CONFIGURAR_CORREO\.md#gmail$/)
    await userEvent.type(within(dialog).getByLabelText('Correo electrónico'), 'ana@gmail.com')
    // Leer las respuestas: un interruptor apagado, con lo que hace a la vista y el detalle en una ayuda.
    expect(within(dialog).getByRole('switch', { name: 'Leer las respuestas de las empresas' })).toHaveAttribute('aria-checked', 'false')
    expect(within(dialog).getByText(/los deja en «Respuestas» para revisarlos/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Qué correos lee' })).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Contraseña de aplicación'), 'abcd efgh')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Probar conexión' }))
    const outcome = await within(dialog).findByRole('status')
    expect(outcome).toHaveTextContent('No se pudo conectar')
    expect(outcome).toHaveTextContent('que la contraseña sea de aplicación')
    expect(calls.find((c) => c.path === '/mail-sources/test')?.body).toMatchObject({
      label: 'Gmail',
      kind: 'imap',
      host: 'imap.gmail.com',
      port: 993,
      user: 'ana@gmail.com',
      password: 'abcd efgh',
    })

    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(calls.find((c) => c.method === 'POST' && c.path === '/mail-sources')?.body).toMatchObject({
      host: 'imap.gmail.com',
      folder: 'INBOX',
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('cada proveedor rellena su servidor; Outlook lleva a Gmail o a una carpeta', async () => {
    const calls = mockApi(
      routes([], {
        'POST /mail-sources': {
          status: 201,
          body: { source: mailbox(2, { kind: 'folder', path: 'data/inbox/alertas/' }), message: 'ok', env_line: null },
        },
      }),
    )
    renderApp('/fuentes/correo')
    const dialog = await openWizard()
    const host = () => within(dialog).getByLabelText('Servidor IMAP')

    await userEvent.click(within(dialog).getByRole('tab', { name: 'Yahoo' }))
    expect(host()).toHaveValue('imap.mail.yahoo.com')
    expect(within(dialog).getByLabelText('Nombre')).toHaveValue('Yahoo')
    await userEvent.click(within(dialog).getByRole('tab', { name: 'iCloud' }))
    expect(host()).toHaveValue('imap.mail.me.com')
    expect(within(dialog).getByLabelText('Usuario de iCloud')).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('tab', { name: 'Outlook / Hotmail' }))
    expect(within(dialog).getByText(/Microsoft ya no permite entrar por IMAP/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ir a Gmail' }))
    expect(within(dialog).getByRole('tab', { name: 'Gmail', selected: true })).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Outlook / Hotmail' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ir a «Carpeta de correos»' }))
    expect(within(dialog).getByRole('tab', { name: 'Carpeta de correos', selected: true })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Probar conexión' })).not.toBeInTheDocument()
    expect(within(dialog).getByText(/data\/inbox\/alertas\//)).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(calls.find((c) => c.method === 'POST' && c.path === '/mail-sources')?.body).toMatchObject({
      label: 'Carpeta de correos',
      kind: 'folder',
      folder: 'alertas',
    })
  })

  it('«Servidor y cifrado» abre plegado, también con un servidor propio (fase 53.3)', async () => {
    mockApi(routes([]))
    renderApp('/fuentes/correo')
    const dialog = await openWizard()
    const advanced = () => within(dialog).getByText('Servidor y cifrado').closest('details')!
    expect(advanced()).not.toHaveAttribute('open')
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Otro (IMAP)' }))
    expect(advanced()).not.toHaveAttribute('open')
    // Sin servidor escrito lo dice sin desplegarse.
    expect(within(advanced()).getByText(/falta el servidor/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByText('Servidor y cifrado'))
    expect(advanced()).toHaveAttribute('open')
  })

  it('«Servidor y cifrado» se despliega solo si la prueba falla por el servidor (fase 53.3)', async () => {
    mockApi(
      routes([], {
        'POST /mail-sources/test': {
          status: 200,
          body: { ok: false, code: 'network', message: 'No se encuentra el servidor imap.gmail.com.' },
        },
      }),
    )
    renderApp('/fuentes/correo')
    const dialog = await openWizard()
    const advanced = () => within(dialog).getByText('Servidor y cifrado').closest('details')!
    await userEvent.type(within(dialog).getByLabelText('Correo electrónico'), 'ana@gmail.com')
    await userEvent.type(within(dialog).getByLabelText('Contraseña de aplicación'), 'abcd')
    expect(advanced()).not.toHaveAttribute('open')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Probar conexión' }))
    await within(dialog).findByText(/No se encuentra el servidor/)
    expect(advanced()).toHaveAttribute('open')
  })

  it('«Servidor y cifrado» se despliega solo si al guardar falla un campo del servidor (fase 53.3)', async () => {
    mockApi(
      routes([], {
        'POST /mail-sources': {
          status: 422,
          body: {
            ok: false,
            error: {
              type: 'validation_error',
              message: 'Entrada no válida (1 campo): body.port.',
              details: [{ field: 'body.port', received: 0, reason: 'Debe ser mayor que 0' }],
            },
          },
        },
      }),
    )
    renderApp('/fuentes/correo')
    const dialog = await openWizard()
    const advanced = () => within(dialog).getByText('Servidor y cifrado').closest('details')!
    await userEvent.type(within(dialog).getByLabelText('Correo electrónico'), 'ana@gmail.com')
    await userEvent.type(within(dialog).getByLabelText('Contraseña de aplicación'), 'abcd')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Entrada no válida')
    expect(advanced()).toHaveAttribute('open')
  })

  it('al configurar un buzón propio, «Servidor y cifrado» también abre plegado (fase 53.3)', async () => {
    mockApi(routes([mailbox(1, { host: 'mail.example.org' })]))
    renderApp('/fuentes/correo')
    await userEvent.click(await screen.findByRole('button', { name: 'Configurar Buzón 1' }))
    const dialog = await screen.findByRole('dialog')
    const advanced = within(dialog).getByText('Servidor y cifrado').closest('details')!
    expect(advanced).not.toHaveAttribute('open')
    expect(within(advanced).queryByText(/falta el servidor/)).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText('Servidor IMAP')).toHaveValue('mail.example.org')
  })

  it('un error que no es del servidor no despliega «Servidor y cifrado» (fase 53.3)', async () => {
    mockApi(
      routes([], {
        'POST /mail-sources/test': {
          status: 200,
          body: { ok: false, code: 'imap_auth', message: 'El servidor IMAP rechazó el usuario o la contraseña.' },
        },
        'POST /mail-sources': {
          status: 422,
          body: {
            ok: false,
            error: { type: 'validation_error', message: 'Entrada no válida (1 campo): body.user.', details: [{ field: 'body.user', received: 'x', reason: '…' }] },
          },
        },
      }),
    )
    renderApp('/fuentes/correo')
    const dialog = await openWizard()
    const advanced = () => within(dialog).getByText('Servidor y cifrado').closest('details')!
    await userEvent.type(within(dialog).getByLabelText('Correo electrónico'), 'ana@gmail.com')
    await userEvent.type(within(dialog).getByLabelText('Contraseña de aplicación'), 'abcd')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Probar conexión' }))
    await within(dialog).findByText(/No se pudo conectar/)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await within(dialog).findByText(/Entrada no válida/)
    expect(advanced()).not.toHaveAttribute('open')
  })

  it('en Docker dice con palabras dónde va la contraseña, y el nombre en los detalles técnicos', async () => {
    mockApi(
      routes([], {
        'GET /mail-sources': { sources: [], demo: false, can_store_passwords: false, keyring: false },
        'POST /mail-sources': {
          status: 201,
          body: { source: mailbox(1, { has_password: false }), message: 'ok', env_line: 'CAI_IMAP_GMAIL_PASSWORD=…' },
        },
      }),
    )
    renderApp('/fuentes/correo')
    const dialog = await openWizard()
    await userEvent.type(within(dialog).getByLabelText('Correo electrónico'), 'ana@gmail.com')
    await userEvent.type(within(dialog).getByLabelText('Contraseña de aplicación'), 'x')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText(/En Docker, la contraseña se configura en el contenedor/)).toBeInTheDocument()
    expect(within(dialog).getByText('La app solo lee: los correos se quedan tal cual. La contraseña se configura en el contenedor.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: /Detalles técnicos/ }))
    expect(within(dialog).getByText('CAI_IMAP_GMAIL_PASSWORD')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('cada buzón dice dónde está su contraseña y mueve al llavero la que está en un fichero', async () => {
    const calls = mockApi(
      routes([], {
        'GET /mail-sources': {
          sources: [
            mailbox(1, { label: 'Gmail', password_storage: 'keyring' }),
            mailbox(2, { label: 'Trabajo', password_storage: 'file' }),
          ],
          demo: false,
          can_store_passwords: true,
          keyring: true,
        },
        'POST /secrets/move-to-keyring': { status: 200, body: { moved: ['CAI_IMAP_BUZON_2_PASSWORD'], failed: [], message: 'ok' } },
      }),
    )
    renderApp('/fuentes/correo')
    expect(await screen.findByText('Contraseña en el llavero del sistema')).toBeInTheDocument()
    expect(screen.getByText('Contraseña guardada en un fichero del equipo, sin cifrar.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mover al llavero' }))
    expect(calls.find((c) => c.path === '/secrets/move-to-keyring')?.body).toEqual({ names: ['CAI_IMAP_BUZON_2_PASSWORD'] })
  })

  it('el aviso ofrece mover al llavero las contraseñas en claro y «Ahora no» las deja como están', async () => {
    const plaintext = {
      secrets: [
        { name: 'CAI_IMAP_GMAIL_PASSWORD', kind: 'mailbox', label: 'Gmail' },
        { name: 'CAI_ADZUNA_APP_KEY', kind: 'adzuna', label: null },
      ],
      keyring: true,
    }
    const calls = mockApi(
      routes([], {
        'GET /secrets/plaintext': plaintext,
        'POST /secrets/move-to-keyring': { status: 200, body: { moved: [], failed: [], message: 'ok' } },
      }),
    )
    const view = renderApp('/fuentes/correo')
    const notice = await screen.findByRole('region', { name: 'Guardar las contraseñas en el llavero del sistema' })
    expect(within(notice).getByText('Buzón «Gmail» · Clave de Adzuna')).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/secrets/move-to-keyring')).toBe(false) // nada sin pulsar
    await userEvent.click(within(notice).getByRole('button', { name: 'Mover al llavero' }))
    expect(calls.find((c) => c.path === '/secrets/move-to-keyring')?.body).toEqual({
      names: ['CAI_IMAP_GMAIL_PASSWORD', 'CAI_ADZUNA_APP_KEY'],
    })
    await userEvent.click(within(notice).getByRole('button', { name: 'Ahora no' }))
    expect(screen.queryByText('Guardar las contraseñas en el llavero del sistema')).not.toBeInTheDocument()
    view.unmount()
    renderApp('/fuentes/correo')
    await screen.findAllByRole('button', { name: 'Añadir buzón' })
    expect(screen.queryByText('Guardar las contraseñas en el llavero del sistema')).not.toBeInTheDocument()
  })

  it('el panel enseña el estado, se abre solo con un error y prueba, desactiva y quita', async () => {
    const principal = mailbox(1, { label: 'Principal', from_env: true, secret_ref: 'CAI_IMAP_PASSWORD' })
    const broken = mailbox(2, {
      label: 'Trabajo',
      has_password: false,
      last_polled_at: '2026-10-23T08:00:00Z',
      last_error: { code: 'imap_folder', message: 'El servidor IMAP rechazó abrir la carpeta «X».' },
    })
    const calls = mockApi(
      routes([principal, broken], {
        'POST /mail-sources/2/test': { status: 200, body: { ok: true, code: null, message: 'Conectado: carpeta «X» abierta en solo lectura.' } },
        'PATCH /mail-sources/2': { status: 200, body: { source: { ...broken, enabled: false }, message: 'ok', env_line: null } },
        'DELETE /mail-sources/2': { status: 200, body: { message: 'Buzón «Trabajo» quitado.' } },
      }),
    )
    renderApp('/fuentes/correo')

    // Abierto de entrada porque uno tiene un error.
    expect(await screen.findByText(/2 buzones/)).toBeInTheDocument()
    expect(screen.getByText(/1 con error/)).toBeInTheDocument()
    expect(screen.getByText(/Falta la contraseña de aplicación de este buzón/)).toBeInTheDocument()
    expect(screen.getByText(/hace falta el nombre exacto/)).toBeInTheDocument()
    // Las variables y el mensaje del servidor, solo en «Detalles técnicos».
    expect(screen.queryByText(/CAI_IMAP|\.env/)).not.toBeInTheDocument()
    const details = screen.getAllByRole('button', { name: 'Detalles técnicos' })
    await userEvent.click(details[details.length - 1])
    expect(screen.getByText(/CAI_IMAP_BUZON_2_PASSWORD/)).toBeInTheDocument()
    expect(screen.getByText(/rechazó abrir la carpeta/)).toBeInTheDocument()
    // La cuenta de .env no se quita desde aquí.
    expect(screen.queryByRole('button', { name: 'Quitar Principal' })).not.toBeInTheDocument()

    const rows = screen.getAllByRole('listitem').filter((li) => li.textContent?.includes('Trabajo'))
    const row = rows[rows.length - 1]
    await userEvent.click(within(row).getByRole('button', { name: 'Probar las alertas' }))
    expect(await within(row).findByText(/Conectado/)).toBeInTheDocument()
    await userEvent.click(within(row).getByRole('switch', { name: 'Leer Trabajo' }))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ enabled: false })
    await userEvent.click(within(row).getByRole('button', { name: 'Quitar Trabajo' }))
    // Con el foco en el panel, D no abre el descarte de la lista.
    await userEvent.keyboard('d')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(within(row).getByRole('button', { name: '¿Quitar? Sí' }))
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/mail-sources/2')).toBe(true)
  })

  it('editar la cuenta de .env deja cambiar el nombre, la contraseña y las respuestas, no el servidor', async () => {
    const principal = mailbox(1, { label: 'Principal', from_env: true, has_password: false, secret_ref: 'CAI_IMAP_PASSWORD' })
    const calls = mockApi(
      routes([principal], {
        'PATCH /mail-sources/1': { status: 200, body: { source: principal, message: 'ok', env_line: null } },
      }),
    )
    renderApp('/fuentes/correo')
    // Sin contraseña, el panel se abre solo y el aviso lleva directo a escribirla.
    await userEvent.click(await screen.findByRole('button', { name: 'Escribir la contraseña' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Servidor IMAP')).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Correo electrónico')).not.toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Contraseña de aplicación'), 'abcd')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ label: 'Principal', read_replies: false, password: 'abcd' })
  })

  it('con la contraseña ya guardada, editar la cuenta de .env sin escribirla no la toca', async () => {
    const principal = mailbox(1, { label: 'Principal', from_env: true, secret_ref: 'CAI_IMAP_PASSWORD' })
    const calls = mockApi(
      routes([principal], {
        'PATCH /mail-sources/1': { status: 200, body: { source: principal, message: 'ok', env_line: null } },
      }),
    )
    renderApp('/fuentes/correo')
    expect(screen.queryByRole('button', { name: 'Escribir la contraseña' })).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Configurar Principal' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Vacía, no cambia')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ label: 'Principal', read_replies: false })
  })

  it('«Por completar» no enseña los buzones y sus teclas siguen funcionando', async () => {
    mockApi({
      ...routes([]),
      'GET /alerts': { jobs: [alertJob(1)], total: 1, passed: 1, filters_applied: true },
    })
    renderApp('/bandeja/por-completar')
    await screen.findByText('Alerta 1')
    // Los buzones ya no están aquí: esta lista solo tiene sus propias teclas.
    expect(screen.queryByRole('button', { name: 'Añadir buzón' })).not.toBeInTheDocument()
    await userEvent.keyboard('d')
    expect(await screen.findByRole('dialog')).toHaveTextContent('Descartar')
  })

  it('sin alertas ni buzones, la pantalla vacía ofrece añadir uno', async () => {
    mockApi(routes([]))
    renderApp('/fuentes/correo')
    const empty = await screen.findByText('Aún no hay ningún buzón')
    const section = empty.closest('section')
    expect(section).not.toBeNull()
    await userEvent.click(within(section as HTMLElement).getByRole('button', { name: 'Añadir buzón' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  describe('Respuestas: de qué carpetas se leen (fase 48.3)', () => {
    it('la tarjeta dice de dónde salen las alertas y de dónde las respuestas', async () => {
      mockApi(routes([mailbox(1, { read_replies: true, replies_folders: ['INBOX', 'Procesos'] }), mailbox(2)]))
      renderApp('/fuentes/correo')
      expect(await screen.findByText('Respuestas: Bandeja de entrada y Procesos')).toBeInTheDocument()
      expect(screen.getAllByText('Alertas: Alertas empleo')).toHaveLength(2)
      expect(screen.getByText('Respuestas: no se leen')).toBeInTheDocument()
      expect(screen.getAllByRole('button', { name: 'Probar las respuestas' })).toHaveLength(1)
    })

    it('las carpetas de respuestas se eligen de las del buzón y se guardan', async () => {
      const principal = mailbox(1, { label: 'Principal', from_env: true, secret_ref: 'CAI_IMAP_PASSWORD' })
      const calls = mockApi(
        routes([principal], {
          'POST /mail-sources/1/folders': { ok: true, folders: ['INBOX', 'Alertas empleo', 'Procesos'], message: '' },
          'PATCH /mail-sources/1': { status: 200, body: { source: principal, message: 'ok', env_line: null } },
        }),
      )
      renderApp('/fuentes/correo')
      await userEvent.click(await screen.findByRole('button', { name: 'Configurar Principal' }))
      const dialog = await screen.findByRole('dialog')
      // La carpeta de alertas de la cuenta de .env se ve, pero no se cambia aquí.
      expect(within(dialog).getByText(/Las alertas se leen de «Alertas empleo»/)).toBeInTheDocument()
      expect(within(dialog).queryByLabelText('Carpeta o etiqueta de las alertas')).not.toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('switch', { name: 'Leer las respuestas de las empresas' }))
      // Con la bandeja de entrada basta casi siempre: las demás carpetas, a petición.
      expect(within(dialog).getByText('Se leen de: Bandeja de entrada')).toBeInTheDocument()
      expect(within(dialog).queryByRole('button', { name: 'Elegir del buzón' })).not.toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cambiar carpetas' }))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Elegir del buzón' }))
      await userEvent.click(await within(dialog).findByRole('checkbox', { name: 'Procesos' }))
      // Marcar la de alertas avisa: las respuestas no suelen llegar ahí.
      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Alertas empleo' }))
      expect(within(dialog).getByText(/Es la misma carpeta que la de las alertas/)).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Alertas empleo' }))
      await userEvent.type(within(dialog).getByLabelText('Otra carpeta o etiqueta'), 'Entrevistas{Enter}')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        label: 'Principal',
        read_replies: true,
        replies_folders: ['INBOX', 'Procesos', 'Entrevistas'],
      })
    })

    it('si no se pueden pedir las carpetas, dice por qué y se pueden escribir', async () => {
      mockApi(
        routes([mailbox(1, { read_replies: true })], {
          'POST /mail-sources/1/folders': { ok: false, folders: [], code: 'imap_auth', message: 'El servidor IMAP rechazó el usuario.' },
        }),
      )
      renderApp('/fuentes/correo')
      await userEvent.click(await screen.findByRole('button', { name: 'Configurar Buzón 1' }))
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cambiar carpetas' }))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Elegir del buzón' }))
      expect(await within(dialog).findByText('El servidor IMAP rechazó el usuario.')).toBeInTheDocument()
      expect(within(dialog).getByLabelText('Otra carpeta o etiqueta')).toBeInTheDocument()
    })
  })
})
