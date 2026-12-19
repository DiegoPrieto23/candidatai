import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Schemas } from '@/api/client'
import { mockApi, renderApp, status } from '@/test/utils'

type View = Schemas['SkillGapsView']
type Gap = Schemas['SkillGap']

function gap(changes: Partial<Gap> & Pick<Gap, 'skill' | 'key'>): Gap {
  return {
    must_have_count: 1,
    nice_to_have_count: 0,
    jobs_count: 1,
    weight: 0.5,
    mark: null,
    examples: [{ job_id: 7, title: 'Data Engineer', company: 'Brétema Analytics', score: 62, kind: 'must_have' }],
    ...changes,
  }
}

function view(changes: Partial<View> = {}): View {
  return {
    days: 60,
    jobs_considered: 4,
    gaps: [
      gap({ skill: 'Data Warehousing', key: 'data warehousing', must_have_count: 2, nice_to_have_count: 1, jobs_count: 3, weight: 1.2 }),
      gap({ skill: 'Kafka', key: 'kafka', must_have_count: 0, nice_to_have_count: 2, jobs_count: 2, weight: 1.6, mark: 'gap' }),
      gap({ skill: 'Terraform', key: 'terraform', mark: 'have' }),
    ],
    profile_skills: [
      { name: 'Python', level: 'F' },
      { name: 'Snowflake', level: 'F' },
      { name: 'dbt', level: 'basic' },
    ],
    ...changes,
  }
}

const AGENT = { available: true, agent: 'claude', reason: null, actions: [] }

const skillNames = () =>
  within(screen.getByRole('table', { name: 'Skills por desarrollar, por frecuencia' }))
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent)

describe('Skills', () => {
  it('lista las ausentes por frecuencia, con su desglose y ejemplos', async () => {
    const calls = mockApi({ 'GET /status': status(), 'GET /skills/gaps': view(), 'GET /agent': AGENT })
    renderApp('/skills')

    await screen.findByRole('table', { name: 'Skills por desarrollar, por frecuencia' })
    expect(skillNames()).toEqual(['Data Warehousing', 'Kafka', 'Terraform'])
    expect(screen.getByText('obligatoria en 2, deseable en 1')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Data Engineer · Brétema Analytics/ })[0]).toHaveAttribute('href', '/jobs/7')
    expect(calls.find((c) => c.path === '/skills/gaps')?.search.get('days')).toBe('60')
    // Hay una marcada «La tengo»: aparece el botón para añadirlas al perfil.
    expect(screen.getByRole('button', { name: /Añadir al perfil las marcadas «La tengo» \(1\)/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Plan de formación/ })).toBeInTheDocument()
    // El periodo explica qué ofertas cuenta.
    expect(screen.getByRole('button', { name: 'Qué ofertas cuenta el periodo' })).toBeInTheDocument()
  })

  it('van de 25 en 25 y un filtro vuelve a la primera página', async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      gap({ skill: `Skill ${i + 1}`, key: `skill ${i + 1}`, jobs_count: 40 - i, must_have_count: 40 - i }),
    )
    mockApi({ 'GET /status': status(), 'GET /skills/gaps': view({ gaps: many }), 'GET /agent': AGENT })
    renderApp('/skills')
    await screen.findByRole('table', { name: 'Skills por desarrollar, por frecuencia' })
    expect(skillNames()).toHaveLength(25)
    expect(screen.getByText('1-25 de 30')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Siguientes/ }))
    expect(skillNames()).toEqual(['Skill 26', 'Skill 27', 'Skill 28', 'Skill 29', 'Skill 30'])
    await userEvent.click(screen.getByRole('button', { name: 'Obligatorias' }))
    expect(skillNames()[0]).toBe('Skill 1')
  })

  it('ordena por peso y filtra por tipo, marca y periodo', async () => {
    const calls = mockApi({ 'GET /status': status(), 'GET /skills/gaps': view(), 'GET /agent': AGENT })
    renderApp('/skills')
    await screen.findByRole('table', { name: 'Skills por desarrollar, por frecuencia' })

    await userEvent.click(screen.getByRole('button', { name: 'Peso' }))
    expect(skillNames()).toEqual(['Kafka', 'Data Warehousing', 'Terraform'])

    await userEvent.click(screen.getByRole('button', { name: 'Obligatorias' }))
    expect(skillNames()).toEqual(['Data Warehousing', 'Terraform'])

    await userEvent.click(screen.getByRole('button', { name: 'Todas', pressed: false }))
    await userEvent.click(screen.getByRole('button', { name: 'Sin decidir' }))
    expect(skillNames()).toEqual(['Data Warehousing'])

    await userEvent.click(screen.getByRole('button', { name: '90 días' }))
    await waitFor(() => expect(calls.filter((c) => c.path === '/skills/gaps').at(-1)?.search.get('days')).toBe('90'))
  })

  it('«Es lo mismo que…» añade el alias con una skill del perfil', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /skills/gaps': view(),
      'GET /agent': AGENT,
      'POST /skills/aliases': {
        ok: true,
        skill: 'Data Warehousing',
        canonical: 'Snowflake',
        profile_skill: 'Snowflake',
        added: true,
        rescore_queued: true,
      },
    })
    renderApp('/skills')
    await screen.findByRole('table', { name: 'Skills por desarrollar, por frecuencia' })

    const row = screen.getByRole('group', { name: 'Acciones para Data Warehousing' })
    await userEvent.click(within(row).getByRole('button', { name: /Es lo mismo que/ }))
    const dialog = await screen.findByRole('dialog', { name: '«Data Warehousing» es lo mismo que…' })
    expect(within(dialog).getByRole('button', { name: 'Son lo mismo' })).toBeDisabled()

    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Buscar en el perfil' }), 'snow')
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1)
    await userEvent.click(within(dialog).getByRole('radio', { name: /Snowflake/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Son lo mismo' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.path === '/skills/aliases')?.body).toEqual({
      skill: 'Data Warehousing',
      profile_skill: 'Snowflake',
    })
    expect(screen.getByText(/cuenta ya como «Snowflake»/)).toHaveAttribute('role', 'status')
    // Se vuelve a pedir la lista: el hueco desaparece.
    await waitFor(() => expect(calls.filter((c) => c.path === '/skills/gaps').length).toBeGreaterThan(1))
  })

  it('enseña el error si el alias choca con otro', async () => {
    mockApi({
      'GET /status': status(),
      'GET /skills/gaps': view(),
      'GET /agent': AGENT,
      'POST /skills/aliases': {
        status: 422,
        body: { ok: false, error: { type: 'invalid_request', message: '«Kafka» ya es sinónimo de «Apache Kafka».', details: [] } },
      },
    })
    renderApp('/skills')
    await screen.findByRole('table', { name: 'Skills por desarrollar, por frecuencia' })
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Acciones para Kafka' })).getByRole('button', { name: /Es lo mismo que/ }),
    )
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('radio', { name: /Python/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Son lo mismo' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('ya es sinónimo de «Apache Kafka»')
  })

  it('marca «No la tengo» y «La tengo», y quita la marca al pulsar otra vez', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /skills/gaps': view(),
      'GET /agent': AGENT,
      'POST /skills/marks': (request: Request) =>
        request.json().then((body: { skill: string; status: string | null }) => ({
          ok: true,
          key: body.skill.toLowerCase(),
          skill: body.skill,
          mark: body.status,
        })),
    })
    renderApp('/skills')
    await screen.findByRole('table', { name: 'Skills por desarrollar, por frecuencia' })

    const dwh = screen.getByRole('group', { name: 'Acciones para Data Warehousing' })
    await userEvent.click(within(dwh).getByRole('button', { name: /No la tengo/ }))
    const kafka = screen.getByRole('group', { name: 'Acciones para Kafka' })
    expect(within(kafka).getByRole('button', { name: /No la tengo/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(kafka).getByRole('button', { name: /No la tengo/ }))

    await waitFor(() => expect(calls.filter((c) => c.path === '/skills/marks')).toHaveLength(2))
    expect(calls.filter((c) => c.path === '/skills/marks').map((c) => c.body)).toEqual([
      { skill: 'Data Warehousing', status: 'gap' },
      { skill: 'Kafka', status: null },
    ])
  })

  it('sin perfil no pide los huecos (sin 404 en la consola) y conserva el título', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /agent': AGENT,
      'GET /profile/editable': { exists: false, file_hash: null, profile: null, issues: [], profile_version_id: null, undo_available: 0 },
    })
    renderApp('/skills')
    expect(await screen.findByText('Aún no hay perfil')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Habilidades por desarrollar' })).toBeInTheDocument()
    expect(calls.some((c) => c.path.startsWith('/skills/gaps'))).toBe(false)
  })

  it('sin perfil explica cómo crearlo y sin huecos lo celebra', async () => {
    mockApi({
      'GET /status': status(),
      'GET /agent': AGENT,
      'GET /skills/gaps': { status: 404, body: { ok: false, error: { type: 'not_found', message: 'Sin perfil', details: [] } } },
    })
    const first = renderApp('/skills')
    expect(await screen.findByText('Aún no hay perfil')).toBeInTheDocument()
    first.unmount()

    mockApi({ 'GET /status': status(), 'GET /agent': AGENT, 'GET /skills/gaps': view({ gaps: [] }) })
    renderApp('/skills')
    expect(await screen.findByText('El perfil cubre lo que piden las ofertas')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Añadir al perfil/ })).not.toBeInTheDocument()
  })
})

type Idea = Schemas['ProjectIdeaView']

function idea(changes: Partial<Idea> & Pick<Idea, 'id' | 'title' | 'status'>): Idea {
  return {
    what: 'Leer eventos simulados y agregarlos por minuto.',
    skills: ['Kafka'],
    hours: 12,
    deliverable: 'Repositorio con README',
    profile_hint: 'un proyecto con el enlace al repositorio.',
    created_at: '2026-12-10T10:00:00Z',
    started_at: null,
    finished_at: null,
    stale: false,
    ...changes,
  }
}

describe('Ideas de proyectos (fase 57.5)', () => {
  const ideas = {
    ideas: [
      idea({ id: 1, title: 'Pipeline con Kafka', status: 'proposed' }),
      idea({ id: 2, title: 'Data lake con Terraform', status: 'in_progress', started_at: '2026-12-12T10:00:00Z' }),
      idea({ id: 3, title: 'Caso escrito con dbt', status: 'done' }),
      idea({ id: 4, title: 'Una descartada', status: 'dismissed' }),
    ],
  }

  it('una tarjeta por idea con su detalle y las acciones de su estado; las descartadas no salen', async () => {
    const user = userEvent.setup()
    const calls = mockApi({
      'GET /status': status(),
      'GET /skills/gaps': view(),
      'GET /agent': AGENT,
      'GET /skills/project-ideas': ideas,
      'POST /skills/project-ideas/1/status': idea({ id: 1, title: 'Pipeline con Kafka', status: 'in_progress' }),
    })
    renderApp('/skills')

    const section = await screen.findByRole('region', { name: 'Ideas de proyectos' })
    const cards = await within(section).findAllByRole('listitem')
    expect(cards.map((c) => within(c).getByRole('heading').textContent)).toEqual([
      'Pipeline con Kafka',
      'Data lake con Terraform',
      'Caso escrito con dbt',
    ])
    expect(within(cards[0]!).getByText('Propuesta')).toBeInTheDocument()
    expect(within(cards[0]!).getByText('12 h aprox.')).toBeInTheDocument()
    expect(within(cards[0]!).getByText('Repositorio con README')).toBeInTheDocument()
    expect(within(cards[0]!).getByText(/Cómo ponerlo en el perfil: un proyecto con el enlace/)).toBeInTheDocument()
    expect(within(cards[1]!).getByText('En marcha desde el 12 dic')).toBeInTheDocument()
    expect(within(cards[1]!).getByRole('button', { name: /Terminado/ })).toBeInTheDocument()
    expect(within(cards[2]!).getByRole('button', { name: /Añadir al perfil/ })).toBeInTheDocument()
    expect(within(cards[2]!).getByRole('button', { name: 'Ocultar' })).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: /Proponer proyectos/ })).toBeInTheDocument()

    await user.click(within(cards[0]!).getByRole('button', { name: /En marcha/ }))
    await waitFor(() => expect(calls.find((c) => c.path === '/skills/project-ideas/1/status')?.body).toEqual({ status: 'in_progress' }))
  })

  it('sin ideas, lo explica y propone; sin huecos marcados ni ideas, no sale', async () => {
    mockApi({ 'GET /status': status(), 'GET /skills/gaps': view(), 'GET /agent': AGENT, 'GET /skills/project-ideas': { ideas: [] } })
    const { unmount } = renderApp('/skills')
    const section = await screen.findByRole('region', { name: 'Ideas de proyectos' })
    expect(await within(section).findByText(/Aún no hay ideas/)).toBeInTheDocument()
    unmount()

    const noGaps = view({ gaps: view().gaps.map((g) => ({ ...g, mark: null })) })
    mockApi({ 'GET /status': status(), 'GET /skills/gaps': noGaps, 'GET /agent': AGENT, 'GET /skills/project-ideas': { ideas: [] } })
    renderApp('/skills')
    await screen.findByRole('table', { name: 'Skills por desarrollar, por frecuencia' })
    expect(screen.queryByRole('region', { name: 'Ideas de proyectos' })).not.toBeInTheDocument()
  })
})
