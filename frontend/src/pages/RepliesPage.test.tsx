import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { ReplyInboxItem } from '@/api/client'
import { jobView, mockApi, renderApp, status } from '@/test/utils'

const launcher = { available: true, agent: 'claude', reason: null, actions: [] }

/** Respuesta ficticia (como las de demo/emails/respuestas/). */
function reply(id: number, changes: Partial<ReplyInboxItem> = {}): ReplyInboxItem {
  return {
    reply_id: id,
    status: 'proposed',
    received_at: '2026-10-05T07:12:00Z',
    sender: 'laura.pazos@bretema.example',
    sender_name: 'Laura Pazos',
    subject: 'Entrevista para Data Engineer',
    risk_flags: [],
    candidates: [{ job_id: 1, title: 'Data Engineer', company: 'Brétema Analytics', stage: 'applied', reason: 'company_name' }],
    job_id: 1,
    proposal: {
      job_id: 1,
      event_type: 'interview_scheduled',
      occurred_at: null,
      milestone: {
        title: 'Entrevista con el equipo',
        starts_at: '2026-10-08T10:00:00+02:00',
        ends_at: '2026-10-08T10:45:00+02:00',
        all_day: false,
        location: 'Google Meet',
      },
      summary: 'Proponen entrevista por Meet el jueves 8 a las 10:00; piden confirmar.',
      confidence: 'high',
      injection_suspected: false,
    },
    proposed_by: 'claude-code',
    valid_now: true,
    event_id: null,
    resolved_at: null,
    ...changes,
  }
}

/** Otra candidatura (cada oferta agrupa sus correos en la lista). */
const otherJob: Partial<ReplyInboxItem> = {
  candidates: [{ job_id: 2, title: 'Analytics Engineer', company: 'Castro Labs', stage: 'applied', reason: 'domain' }],
  job_id: 2,
  proposal: { ...reply(0).proposal!, job_id: 2 },
}

function inbox(replies: ReplyInboxItem[]) {
  const counts = { new: 0, proposed: 0, accepted: 0, ignored: 0 }
  for (const r of replies) counts[r.status] += 1
  return { replies, counts }
}

const decided = (status: 'accepted' | 'ignored') => ({
  ok: true,
  reply_id: 1,
  status,
  job_id: 1,
  event_id: status === 'accepted' ? 30 : null,
  milestone_id: null,
  stage: status === 'accepted' ? 'in_process' : null,
  message: 'Hecho.',
})

function mockReplies(replies: ReplyInboxItem[], extra: Record<string, unknown> = {}) {
  return mockApi({
    'GET /status': status(),
    'GET /agent': launcher,
    'GET /replies': inbox(replies),
    ...Object.fromEntries(
      replies.map((r) => [`GET /replies/${r.reply_id}`, { ...r, body_text: `Hola:\n<b>Texto del correo ${r.reply_id}</b>` }]),
    ),
    ...extra,
  })
}

describe('Respuestas', () => {
  it('con teclado, el correo con el foco se distingue del seleccionado (fase 36)', async () => {
    mockReplies([reply(1), reply(2, { ...otherJob, sender_name: 'Iago Souto', subject: 'Prueba técnica' })])
    renderApp('/respuestas')
    const row = (name: string) => screen.getAllByText(name).map((el) => el.closest<HTMLButtonElement>('li > button')).find(Boolean)!
    await screen.findAllByText('Iago Souto')
    const selected = row('Laura Pazos')
    const other = row('Iago Souto')
    expect(selected).toHaveAttribute('aria-current', 'true')

    other.focus()
    expect(other).toHaveFocus()
    // El foco es un anillo; la selección, el fondo: no comparten clase.
    expect(other).toHaveClass('focus-visible:ring-2')
    expect(other).not.toHaveClass('bg-accent/70')
    expect(selected).toHaveClass('bg-accent/70')
    expect(other.className).not.toMatch(/focus-visible:bg-/)
  })

  it('enseña la propuesta en una frase y el correo como texto', async () => {
    mockReplies([reply(1)])
    renderApp('/respuestas')

    expect(
      await screen.findByText('Parece una invitación a entrevista el jueves 8 de octubre a las 10:00.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Clara')).toBeInTheDocument()
    // El correo se ve como texto: las etiquetas no se interpretan.
    expect(await screen.findByText(/<b>Texto del correo 1<\/b>/)).toBeInTheDocument()
    // Sin correos sin clasificar no sale el botón del agente.
    expect(screen.queryByRole('button', { name: /Revisar respuestas/ })).not.toBeInTheDocument()
    const nav = screen.getByRole('link', { name: /^Respuestas/ })
    expect(await within(nav).findByText('1')).toBeInTheDocument()
  })

  it('Aceptar manda la propuesta tal cual', async () => {
    const calls = mockReplies([reply(1)], { 'POST /replies/1/accept': decided('accepted') })
    renderApp('/respuestas')

    await userEvent.click(await screen.findByRole('button', { name: 'Aceptar' }))

    await waitFor(() => expect(calls.some((c) => c.path === '/replies/1/accept')).toBe(true))
    const body = calls.find((c) => c.path === '/replies/1/accept')?.body as Record<string, unknown>
    expect(body).toMatchObject({
      job_id: 1,
      event_type: 'interview_scheduled',
      milestone: { starts_at: '2026-10-08T10:00:00+02:00', location: 'Google Meet' },
    })
  })

  it('Cambiar deja corregir el tipo antes de registrar', async () => {
    const calls = mockReplies([reply(1)], { 'POST /replies/1/accept': decided('accepted') })
    renderApp('/respuestas')

    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Fecha y hora (opcional)')).toHaveTextContent('8 oct 2026 · 10:00')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Rechazo' }))
    await userEvent.type(within(dialog).getByLabelText('Nota (opcional)'), 'Lo leo así.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }))

    await waitFor(() => expect(calls.some((c) => c.path === '/replies/1/accept')).toBe(true))
    const body = calls.find((c) => c.path === '/replies/1/accept')?.body
    expect(body).toMatchObject({ job_id: 1, event_type: 'rejected', milestone: null, note: 'Lo leo así.' })
  })

  it('Ignorar no registra nada', async () => {
    const calls = mockReplies([reply(1)], { 'POST /replies/1/ignore': decided('ignored') })
    renderApp('/respuestas')

    await userEvent.click(await screen.findByRole('button', { name: 'Ignorar' }))

    await waitFor(() => expect(calls.some((c) => c.path === '/replies/1/ignore')).toBe(true))
    expect(calls.find((c) => c.path === '/replies/1/ignore')?.body).toEqual({})
    expect(calls.some((c) => c.path.endsWith('/accept'))).toBe(false)
  })

  it('con teclado: J/K cambian de correo, A acepta e I ignora el seleccionado', async () => {
    const calls = mockReplies([reply(1), reply(2, { sender_name: 'Iago Souto', subject: 'Prueba técnica' })], {
      'POST /replies/1/accept': decided('accepted'),
      'POST /replies/2/ignore': { ...decided('ignored'), reply_id: 2 },
    })
    renderApp('/respuestas')
    const accept = await screen.findByRole('button', { name: 'Aceptar' })
    expect(accept).toHaveAttribute('aria-keyshortcuts', 'A')
    expect(screen.getByRole('button', { name: 'Ignorar' })).toHaveAttribute('aria-keyshortcuts', 'I')

    await userEvent.keyboard('j')
    expect(await screen.findByRole('heading', { name: 'Prueba técnica' })).toBeInTheDocument()
    await userEvent.keyboard('k')
    expect(await screen.findByRole('heading', { name: 'Entrevista para Data Engineer' })).toBeInTheDocument()
    await userEvent.keyboard('a')
    await waitFor(() => expect(calls.some((c) => c.path === '/replies/1/accept')).toBe(true))

    await userEvent.keyboard('j')
    expect(await screen.findByRole('heading', { name: 'Prueba técnica' })).toBeInTheDocument()
    await userEvent.keyboard('i')
    await waitFor(() => expect(calls.some((c) => c.path === '/replies/2/ignore')).toBe(true))
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2)
  })

  it('los atajos no actúan escribiendo ni con el diálogo de «Cambiar» abierto', async () => {
    const calls = mockReplies([reply(1)], { 'POST /replies/1/accept': decided('accepted') })
    renderApp('/respuestas')
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Nota (opcional)'), 'ai')
    expect(within(dialog).getByLabelText('Nota (opcional)')).toHaveValue('ai')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('los filtros de estado son una sola parada de Tab, con flechas', async () => {
    mockReplies([reply(1), reply(2, { status: 'accepted' })])
    renderApp('/respuestas')
    const filters = await screen.findByRole('radiogroup', { name: 'Filtrar por estado' })
    const pending = within(filters).getByRole('radio', { name: /Pendientes/ })
    expect(pending).toHaveAttribute('aria-checked', 'true')
    expect(within(filters).getAllByRole('radio').filter((r) => r.tabIndex === 0)).toEqual([pending])
    pending.focus()
    await userEvent.keyboard('{ArrowRight}')
    const accepted = within(filters).getByRole('radio', { name: /Aceptadas/ })
    expect(accepted).toHaveAttribute('aria-checked', 'true')
    expect(accepted).toHaveFocus()
  })

  it('tras aceptar avisa de dónde ha quedado registrada antes de pasar al siguiente (H-008)', async () => {
    let first = reply(1)
    const second = reply(2, { subject: 'Otra cosa de Brétema' })
    mockReplies([first, second], {
      'GET /replies': () => inbox([first, second]),
      'POST /replies/1/accept': () => {
        first = { ...first, status: 'accepted' }
        return decided('accepted')
      },
    })
    renderApp('/respuestas')

    await userEvent.click(await screen.findByRole('button', { name: 'Aceptar' }))
    const notice = (await screen.findByText(/Aceptada: registrada en/)).closest('[role="status"]') as HTMLElement
    expect(notice).toHaveTextContent('Aceptada: registrada en Data Engineer · Brétema Analytics')
    expect(within(notice).getByRole('link', { name: 'Data Engineer · Brétema Analytics' })).toHaveAttribute('href', '/jobs/1')
    // Ya se ve el siguiente pendiente.
    expect(await screen.findByRole('heading', { name: 'Otra cosa de Brétema' })).toBeInTheDocument()
  })

  it('tras ignorar avisa y deja deshacerlo (H-008)', async () => {
    let first = reply(1)
    const calls = mockReplies([first], {
      'GET /replies': () => inbox([first]),
      'POST /replies/1/ignore': () => {
        first = { ...first, status: 'ignored' }
        return decided('ignored')
      },
      'POST /replies/1/unignore': () => {
        first = { ...first, status: 'proposed' }
        return { ...decided('ignored'), status: 'proposed' }
      },
    })
    renderApp('/respuestas')

    await userEvent.click(await screen.findByRole('button', { name: 'Ignorar' }))
    const text = await screen.findByText('Ignorada: no se ha registrado nada.')
    const notice = text.closest('[role="status"]') as HTMLElement
    await userEvent.click(within(notice).getByRole('button', { name: 'Deshacer' }))

    await waitFor(() => expect(calls.find((c) => c.path === '/replies/1/unignore')?.body).toEqual({}))
    expect(await screen.findByRole('button', { name: 'Aceptar' })).toBeInTheDocument()
    expect(screen.queryByText('Ignorada: no se ha registrado nada.')).not.toBeInTheDocument()
  })

  it('agrupa los correos de una misma candidatura bajo el más reciente', async () => {
    mockReplies([
      reply(3, { subject: 'No seguimos adelante', received_at: '2026-10-20T09:00:00Z' }),
      reply(2, { ...otherJob, sender_name: 'Iago Souto', subject: 'Prueba técnica', received_at: '2026-10-10T09:00:00Z' }),
      reply(1, { subject: 'Entrevista para Data Engineer' }),
    ])
    renderApp('/respuestas')
    const list = await screen.findByRole('list', { name: 'Respuestas' })
    // El más antiguo de Brétema va plegado bajo el más reciente, no en su propia fila.
    expect(within(list).getByText('No seguimos adelante')).toBeInTheDocument()
    expect(within(list).queryByText('Entrevista para Data Engineer')).not.toBeInTheDocument()
    const toggle = within(list).getByRole('button', { name: '1 correo anterior de esta candidatura' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(within(list).getByText('Entrevista para Data Engineer'))
    expect(await screen.findByRole('heading', { name: 'Entrevista para Data Engineer' })).toBeInTheDocument()

    // J/K recorren la lista en el orden en que se ve: tras el grupo, la otra candidatura.
    await userEvent.keyboard('j')
    expect(await screen.findByRole('heading', { name: 'Prueba técnica' })).toBeInTheDocument()
  })

  it('un rechazo propuesto y la opción «Rechazo» se ven en rojo', async () => {
    mockReplies([reply(1, { proposal: { ...reply(0).proposal!, event_type: 'rejected', milestone: null } })])
    renderApp('/respuestas')
    const list = await screen.findByRole('list', { name: 'Respuestas' })
    expect(within(list).getByText('Rechazo')).toHaveClass('text-destructive')

    await userEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('radio', { name: 'Rechazo' })).toHaveClass('text-destructive')
    expect(within(dialog).getByRole('radio', { name: 'Entrevista' })).not.toHaveClass('text-destructive')
  })

  it('sin ninguna respuesta ni buzón, «Conectar el correo» abre aquí el alta con las respuestas activadas', async () => {
    mockApi({
      'GET /status': status(),
      'GET /replies': { replies: [], counts: {} },
      'GET /mail-sources': { sources: [], demo: false, can_store_passwords: true, keyring: true },
    })
    renderApp('/respuestas')
    const empty = (await screen.findByText('Aún no hay respuestas')).closest('section') as HTMLElement
    await userEvent.click(within(empty).getByRole('button', { name: 'Conectar el correo' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Añadir buzón' })).toBeInTheDocument()
    expect(within(dialog).getByRole('switch', { name: 'Leer las respuestas de las empresas' })).toHaveAttribute('aria-checked', 'true')
  })

  it('con un buzón que aún no lee respuestas, «Conectar el correo» lo abre con ellas activadas', async () => {
    const box = {
      id: 1,
      label: 'Principal',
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
      secret_ref: null,
      password_storage: 'keyring',
      path: null,
      last_polled_at: null,
      last_error: null,
    }
    const calls = mockReplies([], {
      'GET /mail-sources': { sources: [box], demo: false, can_store_passwords: true, keyring: true },
      'PATCH /mail-sources/1': { status: 200, body: { source: { ...box, read_replies: true }, message: 'ok', env_line: null } },
    })
    renderApp('/respuestas')
    expect(await screen.findByText('Aún no se leen las respuestas de ningún buzón.')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Conectar el correo' })[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Configurar «Principal»' })).toBeInTheDocument()
    expect(within(dialog).getByRole('switch', { name: 'Leer las respuestas de las empresas' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ read_replies: true, replies_folders: ['INBOX'] })
  })

  it('con correos sin clasificar ofrece abrir tu agente y avisa del riesgo', async () => {
    mockReplies([
      reply(2, {
        status: 'new',
        proposal: null,
        valid_now: null,
        sender: 'seleccion@castrolabs.example',
        sender_name: 'Castro Labs',
        risk_flags: ['hidden_text', 'injection_phrase'],
      }),
    ])
    renderApp('/respuestas')

    expect(await screen.findByRole('button', { name: /Revisar respuestas/ })).toBeInTheDocument()
    expect(screen.getByText(/1 correo sin clasificar/)).toBeInTheDocument()
    expect(screen.getByText(/Sin clasificar todavía/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aceptar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decidir' })).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('texto oculto y frases que parecen instrucciones para una IA')
  })

  it('«Revisar correo ahora» lee el correo y enseña el resultado', async () => {
    const calls = mockReplies([], {
      'POST /replies/poll': { processes: 2, checked: 40, created: 0, reply_ids: [], errors: [], message: 'Sin respuestas nuevas.' },
    })
    renderApp('/respuestas')

    await userEvent.click(await screen.findByRole('button', { name: /Revisar correo ahora/ }))

    expect(await screen.findByText('Sin respuestas nuevas.')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/replies/poll')).toBe(true)
  })

  it('dice de qué buzones y carpetas lee, con el enlace para cambiarlo (fase 48.3)', async () => {
    const box = {
      id: 1,
      label: 'Principal',
      kind: 'imap',
      host: 'imap.gmail.com',
      port: 993,
      security: 'ssl',
      user: 'ana@example.com',
      folder: 'Alertas empleo',
      replies_folders: ['INBOX', 'Procesos'],
      enabled: true,
      read_replies: true,
      allow_private: false,
      from_env: true,
      has_password: true,
      secret_ref: 'CAI_IMAP_PASSWORD',
      path: null,
      last_polled_at: null,
      last_error: null,
    }
    mockReplies([], {
      'GET /mail-sources': { sources: [box], demo: false, can_store_passwords: true },
      'POST /replies/poll': {
        processes: 2,
        checked: 40,
        created: 0,
        reply_ids: [],
        errors: [],
        message: 'Sin respuestas nuevas.',
        read: ['Principal · INBOX', 'Principal · Procesos'],
      },
    })
    renderApp('/respuestas')
    expect(await screen.findByText('Se leen: Principal · Bandeja de entrada y Procesos')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Configurar' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Revisar correo ahora/ }))
    expect(
      await screen.findByText('Mirado: Principal · Bandeja de entrada y Principal · Procesos'),
    ).toBeInTheDocument()
  })

  it('sin ningún buzón que lea respuestas, lo dice', async () => {
    mockReplies([], { 'GET /mail-sources': { sources: [], demo: false, can_store_passwords: true } })
    renderApp('/respuestas')
    expect(await screen.findByText('Aún no se leen las respuestas de ningún buzón.')).toBeInTheDocument()
  })
})

describe('Ficha de la oferta con una respuesta por revisar', () => {
  it('avisa con la propuesta y deja aceptarla allí mismo', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /agent': launcher,
      'GET /jobs/1': jobView({ stage: 'applied' }),
      'GET /replies': (_req: Request, url: URL) =>
        url.searchParams.get('job_id') === '1' ? inbox([reply(1)]) : inbox([]),
      'POST /replies/1/accept': decided('accepted'),
    })
    renderApp('/jobs/1')

    const notice = await screen.findByRole('region', { name: 'Respuesta de la empresa por revisar' })
    expect(
      within(notice).getByText('Parece una invitación a entrevista el jueves 8 de octubre a las 10:00.'),
    ).toBeInTheDocument()
    expect(within(notice).getByRole('link', { name: 'Ver el correo' })).toHaveAttribute('href', '/respuestas?correo=1')
    expect(within(notice).getByRole('button', { name: 'Cambiar' })).toBeInTheDocument()
    await userEvent.click(within(notice).getByRole('button', { name: 'Aceptar' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/replies/1/accept')).toBe(true))
  })
})
