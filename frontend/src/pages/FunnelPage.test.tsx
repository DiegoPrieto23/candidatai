import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Calibration, CalibrationGroup, FunnelStats } from '@/api/client'
import { i18n } from '@/lib/i18n'
import { mockApi as mockRoutes, pickDate, renderApp, status } from '@/test/utils'

/** «¿Cómo van mis candidaturas?» pide sus cifras aparte: las mismas que las del embudo simulado. */
function mockApi(routes: Record<string, unknown>) {
  const funnel = routes['GET /stats/funnel'] as { steps?: unknown; duplicates_excluded?: number } | undefined
  return mockRoutes({
    'GET /stats/flow': { since: null, duplicates_excluded: funnel?.duplicates_excluded ?? 0, steps: funnel?.steps ?? [], stops: [{ step: 'applied', outcome: 'open', count: 2 }] },
    ...routes,
  })
}

const summary = (found: number, approved: number, applied: number, replied: number, interview: number) => ({
  found,
  approved,
  applied,
  replied,
  interview,
  reply_rate: applied ? Math.round((replied / applied) * 10_000) / 10_000 : null,
})

const STEPS: [FunnelStats['steps'][number]['step'], string, number][] = [
  ['found', 'Encontradas', 10],
  ['triaged', 'Pasan filtros', 8],
  ['approved', 'Aprobadas', 6],
  ['applied', 'Enviadas', 5],
  ['replied', 'Con respuesta', 3],
  ['interview', 'Entrevista', 1],
  ['offer', 'Oferta', 1],
  ['accepted', 'Aceptadas', 1],
]

function stats(overrides: Partial<FunnelStats> = {}): FunnelStats {
  return {
    since: null,
    duplicates_excluded: 1,
    steps: STEPS.map(([step, label, count], i) => ({
      step,
      label,
      count,
      rate_from_previous: i ? Math.round((count / STEPS[i - 1][2]) * 10_000) / 10_000 : null,
      rate_from_start: count / 10,
    })),
    by_source: [
      { source_id: 1, kind: 'greenhouse', name: 'Greenhouse Acme', ...summary(5, 3, 3, 2, 1), tokens: 120_000, cost_usd: 1.5 },
      { source_id: 2, kind: 'email_alerts', name: 'Alertas', ...summary(5, 3, 2, 1, 0), tokens: 0, cost_usd: null },
    ],
    by_title: [
      { title: 'data engineer', group: 'title', ...summary(3, 3, 3, 3, 1) },
      { title: 'Otros', group: 'others', ...summary(3, 1, 0, 0, 0) },
      { title: 'Sin leer', group: 'not_extracted', ...summary(1, 0, 0, 0, 0) },
    ],
    by_week: [
      { week: '2026-W38', week_start: '2026-09-14', ...summary(2, 2, 2, 2, 1) },
      { week: '2026-W39', week_start: '2026-09-21', ...summary(5, 3, 2, 0, 0) },
    ],
    by_referral: [
      { group: 'given', ...summary(2, 2, 2, 2, 1) },
      { group: 'requested', ...summary(1, 1, 1, 0, 0) },
      { group: 'none', ...summary(7, 3, 2, 1, 0) },
    ],
    by_channel: [
      { channel: 'referral', ...summary(2, 2, 2, 2, 1), median_reply_days: 1, timed_replies: 2 },
      { channel: 'company', ...summary(3, 1, 1, 0, 0), median_reply_days: null, timed_replies: 0 },
      { channel: 'portal', ...summary(5, 3, 2, 1, 0), median_reply_days: 4, timed_replies: 1 },
      { channel: 'manual', ...summary(0, 0, 0, 0, 0), median_reply_days: null, timed_replies: 0 },
    ],
    min_applied: 10,
    min_replied: 5,
    response_time: {
      applied: 5,
      replied: 3,
      median_days: 2,
      mean_days: 2.2,
      awaiting_reply: 1,
      closed_without_reply: 1,
    },
    discard_reasons: [
      { reason: 'skills', count: 2 },
      { reason: 'unspecified', count: 1 },
    ],
    hard_filter_failures: [{ filter: 'location', count: 2 }],
    agent_cost: {
      runs: 6,
      tokens: 120_000,
      cost_usd: 1.5,
      applied: 5,
      interview: 1,
      tokens_per_applied: 24_000,
      cost_per_applied_usd: 0.3,
      tokens_per_interview: 120_000,
      cost_per_interview_usd: 1.5,
    },
    ...overrides,
  }
}

const EMPTY = stats({
  duplicates_excluded: 0,
  steps: stats().steps.map((s) => ({ ...s, count: 0, rate_from_previous: null, rate_from_start: null })),
  by_source: [],
  by_title: [],
  by_week: [],
  response_time: { applied: 0, replied: 0, median_days: null, mean_days: null, awaiting_reply: 0, closed_without_reply: 0 },
  discard_reasons: [],
  hard_filter_failures: [],
})

/** Abre «Más análisis», donde van la calibración, por tipo de puesto, el coste y los números. */
async function openMore() {
  await userEvent.click(await screen.findByRole('button', { name: 'Más análisis' }))
}

describe('Resultados', () => {
  // La ruta carga la página en diferido (Recharts): se precarga para no depender de lo que tarde
  // la importación con toda la batería en paralelo.
  beforeAll(async () => {
    await import('@/pages/FunnelPage')
  }, 30_000)

  it('muestra el embudo, las cifras clave, los desgloses y los motivos', async () => {
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats() })
    renderApp('/resultados')

    await userEvent.click(await screen.findByRole('button', { name: 'Ver como tabla' }))
    const funnel = await screen.findByRole('table', { name: 'Ofertas por paso del embudo' })
    const rows = within(funnel).getAllByRole('row').slice(1)
    // Intl separa la cifra del «%» con un espacio duro.
    const text = (el: HTMLElement) => el.textContent?.replace(/ /g, ' ')
    expect(rows.map(text)).toEqual([
      'Encontradas10—',
      'Pasan filtros880 %',
      'Aprobadas675 %',
      'Enviadas583 %',
      'Con respuesta360 %',
      'Entrevista133 %',
      'Oferta1100 %',
      'Aceptadas1100 %',
    ])
    // El gráfico lo dice en palabras a quien no lo ve, y cada rama lleva a esas candidaturas.
    expect(screen.getByRole('img', { name: /^5 enviadas, 3 con respuesta, 1 en entrevista, 1 con oferta y 1 aceptadas/ })).toBeInTheDocument()
    // Arriba, una frase con lo esencial; en el dibujo, lo que se quedó en cada fase.
    expect(screen.getByText((_, el) => el?.tagName === 'P' && /^De 5 candidaturas enviadas, 3 tuvieron respuesta/.test(el.textContent ?? ''))).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /^5 enviadas/ })).toHaveTextContent(/2 esperando/)
    expect(screen.getByRole('button', { name: 'Qué muestra este gráfico' })).toBeInTheDocument()
    expect(screen.getByText(/Sin contar 1 duplicadas/)).toBeInTheDocument()

    const response = screen.getByRole('region', { name: 'Primera respuesta' })
    expect(within(response).getByText('2 días')).toBeInTheDocument()
    expect(within(response).getByText('2,2 días')).toBeInTheDocument()
    expect(within(response).getByText('1 esperando · 1 cerradas')).toBeInTheDocument()

    const sources = screen.getByRole('table', { name: 'Embudo por fuente' })
    const greenhouse = within(sources).getByRole('row', { name: /Greenhouse Acme/ })
    expect(within(greenhouse).getAllByRole('cell').map(text)).toEqual(['5', '3', '3', '2', '1', '67 %', '0,5000 USD'])
    expect(within(sources).getByText('Alertas por correo')).toBeInTheDocument()


    expect(screen.getByRole('table', { name: 'Ofertas por semana' })).toHaveTextContent('14 sept (2026-W38)')

    const referrals = screen.getByRole('table', { name: 'Embudo por referencia' })
    const given = within(referrals).getByRole('row', { name: /Con referencia/ })
    expect(within(given).getAllByRole('cell').map(text)).toEqual(['2', '2', '2', '2', '1', '100 %'])
    expect(within(referrals).getByRole('rowheader', { name: 'Sin referencia' })).toBeInTheDocument()

    const discards = screen.getByRole('table', { name: 'Descartes por motivo' })
    expect(within(discards).getByRole('rowheader', { name: 'No tiene lo que piden' })).toBeInTheDocument()
    expect(within(discards).getByRole('rowheader', { name: 'Sin motivo' })).toBeInTheDocument()
    const filters = screen.getByRole('table', { name: 'Cierres por filtro duro' })
    expect(within(filters).getByRole('rowheader', { name: 'Ubicación' })).toBeInTheDocument()

    // Por tipo de puesto, sin «Sin leer» como si fuera un puesto.
    const titles = screen.getByRole('table', { name: 'Embudo por tipo de puesto' })
    expect(within(titles).getByRole('rowheader', { name: 'Otros' })).toBeInTheDocument()
    expect(within(titles).queryByRole('rowheader', { name: 'Sin leer' })).not.toBeInTheDocument()
    expect(screen.getByText('Falta que el agente lea 1 oferta: no cuenta aquí hasta entonces.')).toBeInTheDocument()
  })

  it('responde arriba con frases y agrupa lo demás por pregunta', async () => {
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats({ min_applied: 2, min_replied: 1 }) })
    renderApp('/resultados')

    expect(await screen.findByRole('heading', { level: 1, name: 'Resultados' })).toBeInTheDocument()
    const cards = await screen.findByRole('list', { name: 'Lo que dicen los datos' })
    const text = (el: HTMLElement) => el.textContent?.replace(/ /g, ' ')
    expect(within(cards).getAllByRole('listitem').map(text)).toEqual([
      // Referencia, 2 de 2, frente al resto, 1 de 3.
      'Dónde responden másResponden más por referencia: 100 % frente a 33 % en el resto.',
      'Cuánto tardanLas empresas tardan 2 días de mediana en responder.',
      'Dónde responden antesResponden antes por referencia: 1 día de mediana, frente a 4 días en los portales de empleo.',
      'Mejor fuenteLa fuente con más respuesta es Greenhouse Acme, con un 67 %.',
    ])
    for (const question of ['¿Por dónde responden más y antes?', '¿Dónde se quedan las candidaturas?', '¿Qué puestos reciben respuesta?', '¿Por qué se descartan ofertas?']) {
      expect(screen.getByRole('heading', { level: 2, name: question })).toBeInTheDocument()
    }
    const channels = screen.getByRole('table', { name: 'Respuesta por canal' })
    const referral = within(channels).getByRole('row', { name: /Referencia/ })
    expect(within(referral).getAllByRole('cell').map(text)).toEqual(['2', '2', '100 %', '1 día'])
    // Sin ofertas, el canal no sale.
    expect(within(channels).queryByRole('rowheader', { name: 'Añadidas a mano' })).not.toBeInTheDocument()
  })

  it('sin candidaturas suficientes, dice cuándo saldrán las frases', async () => {
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats() })
    renderApp('/resultados')
    expect(await screen.findByText('Con unas 10 candidaturas enviadas, aquí se verá qué funciona.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Lo que dicen los datos' })).not.toBeInTheDocument()
  })

  it('el nombre de una fuente se ve tal cual, sin tomarse por marcado', async () => {
    const sources = stats().by_source.map((s, i) => (i ? s : { ...s, name: '<strong>Acme</strong>' }))
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats({ min_applied: 2, min_replied: 1, by_source: sources }) })
    renderApp('/resultados')
    expect(await screen.findByText('<strong>Acme</strong>', { selector: 'strong' })).toBeInTheDocument()
  })

  it('la dirección antigua lleva a «Resultados»', async () => {
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats() })
    renderApp('/embudo')
    expect(await screen.findByRole('heading', { level: 1, name: 'Resultados' })).toBeInTheDocument()
  })

  it('con una sola oferta da la cifra real de cada etapa, sin dividir por cero', async () => {
    const counts = [1, 0, 0, 0, 0, 0, 0, 0]
    mockApi({
      'GET /status': status(),
      'GET /stats/funnel': stats({
        steps: stats().steps.map((s, i) => ({
          ...s,
          count: counts[i],
          rate_from_previous: i === 1 ? 0 : null,
          rate_from_start: counts[i],
        })),
      }),
    })
    renderApp('/resultados')

    await userEvent.click(await screen.findByRole('button', { name: 'Ver como tabla' }))
    const funnel = await screen.findByRole('table', { name: 'Ofertas por paso del embudo' })
    const text = (el: HTMLElement) => el.textContent?.replace(/\u00a0/g, ' ')
    const rows = within(funnel).getAllByRole('row').slice(1).map(text)
    expect(rows[0]).toBe('Encontradas1—')
    expect(rows[1]).toBe('Pasan filtros00 %')
    expect(rows[2]).toBe('Aprobadas0—')
    expect(document.body).not.toHaveTextContent('NaN')
  })

  it('el embudo también se lee en inglés', async () => {
    await i18n.changeLanguage('en')
    try {
      mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats() })
      renderApp('/resultados')
      await userEvent.click(await screen.findByRole('button', { name: 'View as a table' }))
      const funnel = await screen.findByRole('table', { name: 'Jobs per funnel step' })
      expect(within(funnel).getByRole('columnheader', { name: '% of previous step' })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: /^5 sent, 3 with a reply/ })).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('es')
    }
  })

  it('enseña el coste del agente por candidatura y por entrevista, y por fuente (fase 25.4)', async () => {
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats(), 'GET /stats/calibration': calibration(), 'GET /agent': AGENT })
    renderApp('/resultados')
    await openMore()
    const panel = await screen.findByRole('region', { name: 'Coste del agente' })
    expect(within(panel).getByText('Por candidatura enviada').nextSibling).toHaveTextContent(/0[.,]3000 USD/)
    expect(within(panel).getByText('Por entrevista').nextSibling).toHaveTextContent(/1[.,]50 USD/)
    const sources = screen.getByRole('table', { name: 'Embudo por fuente' })
    expect(within(sources).getByRole('columnheader', { name: 'Coste por enviada' })).toBeInTheDocument()
    const greenhouse = within(sources).getByRole('row', { name: /Greenhouse Acme/ })
    expect(within(greenhouse).getAllByRole('cell').at(-1)).toHaveTextContent(/0[.,]5000 USD/)  // 1,5 / 3 enviadas
    const alerts = within(sources).getByRole('row', { name: /Alertas/ })
    expect(within(alerts).getAllByRole('cell').at(-1)).toHaveTextContent('—')
  })

  it('cuenta toda la búsqueda en números y copia la línea del README (fase 25.6)', async () => {
    const story = {
      started_on: '2026-08-13',
      first_applied_on: '2026-08-20',
      last_activity_on: '2026-10-05',
      weeks: 8,
      found: 65,
      evaluated: 62,
      approved: 32,
      applied: 21,
      replied: 14,
      interviews: 6,
      offers: 1,
      accepted: 0,
      reply_rate: 0.6667,
      interview_rate: 0.2857,
      median_days_to_reply: 4,
      markdown: { es: '**Mi búsqueda con CandidatAI**: 62 ofertas evaluadas.', en: '**My search with CandidatAI**: 62 postings evaluated.' },
    }
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats(), 'GET /stats/story': story })
    renderApp('/resultados')

    await openMore()
    const panel = await screen.findByRole('region', { name: 'La búsqueda en números' })
    expect(within(panel).getByText('Evaluadas').nextSibling).toHaveTextContent('62')
    expect(within(panel).getByText('Ofertas recibidas').nextSibling).toHaveTextContent('1')
    expect(within(panel).getByText(/^Del 13 ago 2026 al 5 oct 2026/)).toBeInTheDocument()
    expect(within(panel).getByText(story.markdown.es)).toBeInTheDocument()
    await userEvent.click(within(panel).getByRole('button', { name: 'Copiar en inglés' }))
    expect(writeText).toHaveBeenCalledWith(story.markdown.en)
  })

  it('pide el periodo elegido con `since`', async () => {
    const calls = mockApi({ 'GET /status': status(), 'GET /stats/funnel': stats() })
    renderApp('/resultados')
    await screen.findByRole('img', { name: /^5 enviadas/ })
    const funnelCalls = () => calls.filter((c) => c.path === '/stats/funnel')
    expect(funnelCalls()[0].search.get('since')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: '30 días' }))
    await waitFor(() => expect(funnelCalls()).toHaveLength(2))
    expect(funnelCalls()[1].search.get('since')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // «¿Cómo van mis candidaturas?» sigue el mismo periodo.
    await waitFor(() => expect(calls.filter((c) => c.path === '/stats/flow').at(-1)?.search.get('since')).toBe(funnelCalls()[1].search.get('since')))
    expect(screen.getByRole('button', { name: '30 días' })).toHaveAttribute('aria-pressed', 'true')

    await pickDate(screen.getByLabelText('Desde'), '2026-09-01')
    await waitFor(() => expect(funnelCalls().at(-1)?.search.get('since')).toBe('2026-09-01'))
    expect(screen.getByRole('button', { name: '30 días' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('explica el estado vacío', async () => {
    mockApi({ 'GET /status': status(), 'GET /stats/funnel': EMPTY })
    renderApp('/resultados')
    expect(await screen.findByText('Aún no hay datos')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '90 días' }))
    expect(await screen.findByText('No hay ofertas en este periodo')).toBeInTheDocument()
  })

  it('muestra un error si la API falla', async () => {
    mockApi({
      'GET /status': status(),
      'GET /stats/funnel': { status: 500, body: { ok: false, error: { type: 'internal', message: 'Fallo', details: [] } } },
    })
    renderApp('/resultados')
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido cargar')
  })
})

// --- ¿Acierta el encaje? (fase 20) -------------------------------------------------------------

const AGENT = { available: true, agent: 'claude', reason: null, actions: [] }

const interval = (rate: number | null, low: number | null, high: number | null) => ({ rate, low, high })

function group(key: string, label: string, applied: number, replied: number, interview: number, awaiting = 0): CalibrationGroup {
  return {
    key,
    label,
    applied,
    replied,
    interview,
    awaiting,
    reply_rate: applied ? interval(replied / applied, 0.1, 0.9) : interval(null, null, null),
    interview_rate: applied ? interval(interview / applied, 0.05, 0.6) : interval(null, null, null),
    low_data: applied < 10,
  }
}

function calibration(overrides: Partial<Calibration> = {}): Calibration {
  return {
    since: null,
    min_cases: 10,
    confidence: 0.95,
    total: { ...group('total', 'Total', 24, 9, 4, 3), reply_rate: interval(0.375, 0.2116, 0.5729) },
    by_score: [
      group('lt60', '< 60', 4, 0, 0),
      group('60_74', '60-74', 0, 0, 0),
      group('75_84', '75-84', 8, 3, 1, 2),
      { ...group('gte85', '≥ 85', 12, 6, 3, 1), reply_rate: interval(0.5, 0.2538, 0.7462) },
      group('none', 'Sin score', 0, 0, 0),
    ],
    by_verdict: [group('strong', 'Fuerte', 12, 6, 3)],
    by_source: [group('1', 'Greenhouse Acme', 14, 7, 3), group('2', 'Alertas por correo', 10, 2, 1)],
    by_platform: [group('none', 'Sin portal', 24, 9, 4)],
    by_template: [group('clasica', 'clasica', 24, 9, 4)],
    by_cover_letter: [group('with', 'Con carta', 6, 3, 2), group('without', 'Sin carta', 18, 6, 2)],
    by_referral: [group('given', 'Con referencia', 2, 2, 1), group('none', 'Sin referencia', 22, 7, 3)],
    by_days_to_apply: [group('0_1', '0-1 días', 24, 9, 4)],
    by_signal: [
      group('employer_hidden', 'Empresa oculta o agencia', 6, 1, 0),
      group('fixed_term', 'Temporal', 3, 1, 1),
      group('none', 'Nada que revisar', 16, 7, 3),
    ],
    ...overrides,
  }
}

describe('¿Acierta el encaje?', () => {
  beforeAll(async () => {
    await import('@/pages/FunnelPage')
  }, 30_000)

  // Intl separa la cifra del «%» con un espacio duro.
  const text = (el: HTMLElement) => el.textContent?.replace(/ /g, ' ')

  it('muestra la respuesta por tramo de score con su intervalo y el aviso', async () => {
    mockApi({
      'GET /status': status(),
      'GET /stats/funnel': stats(),
      'GET /stats/calibration': calibration(),
      'GET /agent': AGENT,
    })
    renderApp('/resultados')

    await openMore()
    const panel = await screen.findByRole('region', { name: '¿Acierta el encaje?' })
    expect(within(panel).getByText(/Orientativo/)).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Revisar la búsqueda' })).toBeInTheDocument()
    const table = await within(panel).findByRole('table', { name: 'Calibración por encaje' })
    const summary = within(panel).getByText((_, el) => el?.tagName === 'P' && /enviadas · respuesta/.test(el.textContent ?? ''))
    expect(text(summary)).toBe('24 enviadas · respuesta 38 % · entrevista 17 %')
    const top = within(table).getByRole('row', { name: /≥ 85/ })
    expect(within(top).getAllByRole('cell').map(text)).toEqual(['12', '50 % (25 %–75 %)', '25 % (5 %–60 %)', '1'])
    expect(within(top).queryByText('pocos datos')).not.toBeInTheDocument()
    expect(within(within(table).getByRole('row', { name: /75-84/ })).getByText('pocos datos')).toBeInTheDocument()
    const empty = within(table).getByRole('row', { name: /60-74/ })
    expect(within(empty).getAllByRole('cell').map(text)).toEqual(['0', '—', '—', '—'])
    expect(within(empty).queryByText('pocos datos')).not.toBeInTheDocument()

    await userEvent.click(within(panel).getByRole('tab', { name: 'Fuente' }))
    const sources = await within(panel).findByRole('table', { name: 'Calibración por fuente' })
    const greenhouse = within(sources).getByRole('row', { name: /Greenhouse Acme/ })
    expect(within(greenhouse).queryByText('pocos datos')).not.toBeInTheDocument()
    expect(within(sources).getByRole('row', { name: /Alertas por correo/ })).toBeInTheDocument()
  })

  it('agrupa por puntos a revisar (fase 25.3)', async () => {
    mockApi({
      'GET /status': status(),
      'GET /stats/funnel': stats(),
      'GET /stats/calibration': calibration(),
      'GET /agent': AGENT,
    })
    renderApp('/resultados')
    await openMore()
    const panel = await screen.findByRole('region', { name: '¿Acierta el encaje?' })
    await userEvent.click(await within(panel).findByRole('tab', { name: 'Puntos a revisar' }))
    const table = await within(panel).findByRole('table', { name: 'Calibración por puntos a revisar' })
    expect(within(table).getByRole('row', { name: /Empresa oculta o agencia/ })).toBeInTheDocument()
    expect(within(within(table).getByRole('row', { name: /Nada que revisar/ })).getAllByRole('cell')[0]).toHaveTextContent('16')
    expect(within(panel).getByText(/¿Responden peor\?/)).toBeInTheDocument()
  })

  it('pide la calibración con el mismo periodo', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /stats/funnel': stats(),
      'GET /stats/calibration': calibration(),
      'GET /agent': AGENT,
    })
    renderApp('/resultados')
    await openMore()
    await screen.findByRole('table', { name: 'Calibración por encaje' })
    const calibrationCalls = () => calls.filter((c) => c.path === '/stats/calibration')
    expect(calibrationCalls()[0].search.get('since')).toBeNull()

    await pickDate(screen.getByLabelText('Desde'), '2026-09-01')
    await waitFor(() => expect(calibrationCalls().at(-1)?.search.get('since')).toBe('2026-09-01'))
  })

  it('con un periodo sin ofertas nuevas, sigue enseñando lo enviado en él', async () => {
    mockApi({
      'GET /status': status(),
      'GET /stats/funnel': EMPTY,
      'GET /stats/calibration': calibration(),
      'GET /agent': AGENT,
    })
    renderApp('/resultados')
    expect(await screen.findByText('Aún no hay datos')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '¿Acierta el encaje?' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '30 días' }))
    expect(await screen.findByText('No hay ofertas en este periodo')).toBeInTheDocument()
    const panel = await screen.findByRole('region', { name: '¿Acierta el encaje?' })
    expect(await within(panel).findByRole('table', { name: 'Calibración por encaje' })).toBeInTheDocument()
  })

  it('sin candidaturas enviadas lo dice', async () => {
    const none = group('total', 'Total', 0, 0, 0)
    mockApi({
      'GET /status': status(),
      'GET /stats/funnel': stats(),
      'GET /stats/calibration': calibration({ total: none }),
      'GET /agent': AGENT,
    })
    renderApp('/resultados')
    await openMore()
    const panel = await screen.findByRole('region', { name: '¿Acierta el encaje?' })
    expect(await within(panel).findByText(/Aún no hay ninguna candidatura enviada/)).toBeInTheDocument()
    expect(within(panel).queryByRole('table')).not.toBeInTheDocument()
  })
})
