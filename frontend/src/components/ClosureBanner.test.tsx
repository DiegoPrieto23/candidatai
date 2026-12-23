import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { jobRow, jobView, mockApi, renderApp, status } from '@/test/utils'

const SUSPECT = {
  job_id: 7,
  title: 'Data Engineer',
  company: 'Acme Datos',
  url: 'https://es.indeed.com/viewjob?jk=1',
  stage: 'cv_ready',
  reason: 'closed_text',
  detail: 'la página dice «este empleo ha caducado en indeed»',
  since: '2026-11-20T08:00:00Z',
}
const OTHER = { ...SUSPECT, job_id: 8, title: 'BI Analyst', reason: 'stale', detail: 'vista hace 45 días (más de 30)' }
const JOBS = { items: [jobRow()], total: 1, limit: 50, offset: 0 }

describe('Ofertas que pueden estar cerradas (Bandeja)', () => {
  beforeEach(() => localStorage.clear())

  it('lista las sospechosas, las descarta todas como cerradas y comprueba ahora', async () => {
    const calls = mockApi({
      'GET /status': status(),
      'GET /jobs': JOBS,
      'GET /jobs/closure-suspects': { items: [SUSPECT, OTHER] },
      'POST /jobs/check-open': { stale: 2, queued: 5, message: '' },
      'POST /jobs/7/events': { event_id: 1, stage: 'closed' },
      'POST /jobs/8/events': { event_id: 2, stage: 'closed' },
    })
    renderApp('/bandeja')
    const banner = await screen.findByRole('region', { name: 'Ofertas que pueden estar cerradas' })
    expect(within(banner).getByText('2 ofertas pueden estar cerradas o caducadas')).toBeInTheDocument()
    expect(within(banner).queryByRole('button', { name: /Revisar ofertas caducadas/ })).not.toBeInTheDocument()

    await userEvent.click(within(banner).getByRole('button', { name: 'Ver las 2' }))
    expect(within(banner).getByRole('link', { name: 'Data Engineer' })).toHaveAttribute('href', '/jobs/7')
    expect(within(banner).getByText(/^La página dice «este empleo ha caducado en indeed»/)).toBeInTheDocument()

    await userEvent.click(within(banner).getByRole('button', { name: 'Comprobar ahora' }))
    expect(await within(banner).findByText(/Comprobaciones en cola: 5/)).toBeInTheDocument()

    await userEvent.click(within(banner).getByRole('button', { name: 'Descartar las 2' }))
    await userEvent.click(within(banner).getByRole('button', { name: 'Sí, descartar' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs/8/events')).toBe(true))
    for (const id of [7, 8]) {
      expect(calls.find((c) => c.path === `/jobs/${id}/events`)?.body).toEqual({ type: 'discarded', reason: 'closed' })
    }
  })

  it('la X cierra el aviso sin tocar las ofertas; vuelve con una sospechosa nueva o al comprobar', async () => {
    const NAME = 'Ofertas que pueden estar cerradas'
    const routes = (items: object[]) => ({
      'GET /status': status(),
      'GET /jobs': JOBS,
      'GET /jobs/closure-suspects': { items },
      'POST /jobs/check-open': { stale: 0, queued: 1, message: '' },
    })
    const calls = mockApi(routes([SUSPECT]))
    const first = renderApp('/bandeja')
    let banner = await screen.findByRole('region', { name: NAME })
    expect(within(banner).getByText('Una oferta puede estar cerrada o caducada')).toBeInTheDocument()
    await userEvent.click(within(banner).getByRole('button', { name: 'Cerrar el aviso' }))
    expect(within(banner).queryByText('Una oferta puede estar cerrada o caducada')).not.toBeInTheDocument()
    expect(within(banner).queryByRole('button', { name: 'Cerrar el aviso' })).not.toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    first.unmount()

    // Al recargar sigue cerrado; con otra sospechosa, el aviso habla solo de la nueva.
    mockApi(routes([SUSPECT, OTHER]))
    renderApp('/bandeja')
    banner = await screen.findByRole('region', { name: NAME })
    await userEvent.click(within(banner).getByRole('button', { name: 'Ver la oferta' }))
    expect(within(banner).getByRole('link', { name: 'BI Analyst' })).toBeInTheDocument()
    expect(within(banner).queryByRole('link', { name: 'Data Engineer' })).not.toBeInTheDocument()

    await userEvent.click(within(banner).getByRole('button', { name: 'Comprobar ahora' }))
    expect(await within(banner).findByText('2 ofertas pueden estar cerradas o caducadas')).toBeInTheDocument()
  })

  it('sin sospechosas deja solo los botones', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs': JOBS,
      'GET /jobs/closure-suspects': { items: [] },
    })
    renderApp('/bandeja')
    const banner = await screen.findByRole('region', { name: 'Ofertas que pueden estar cerradas' })
    expect(within(banner).getByText('¿Siguen abiertas?')).toBeInTheDocument()
    expect(within(banner).queryByRole('button', { name: /Descartar/ })).not.toBeInTheDocument()
  })

  it('la ficha dice que no se pudo comprobar y enlaza al anuncio', async () => {
    mockApi({
      'GET /status': status(),
      'GET /jobs/1': jobView({
        stage: 'pending_triage',
        url: 'https://es.indeed.com/viewjob?jk=2',
        signals: {
          liveness: {
            checked_at: '2026-11-26T08:00:00Z',
            status: 'unknown',
            detail: 'la página bloquea el acceso (HTTP 403)',
            http_status: 403,
          },
        },
      }),
    })
    renderApp('/jobs/1')
    const note = await screen.findByRole('region', { name: 'No se ha podido comprobar si sigue abierta' })
    expect(within(note).getByText(/^La página bloquea el acceso \(HTTP 403\)/)).toBeInTheDocument()
    expect(within(note).getByRole('link', { name: /Ver el anuncio/ })).toHaveAttribute('href', 'https://es.indeed.com/viewjob?jk=2')
  })

  describe('el aviso se resuelve desde la ficha (fase 54.9)', () => {
    const unchecked = (checkedAt = '2026-11-26T08:00:00Z') =>
      jobView({
        stage: 'pending_triage',
        url: 'https://es.indeed.com/viewjob?jk=2',
        signals: { liveness: { checked_at: checkedAt, status: 'unknown', detail: 'la página pide iniciar sesión', http_status: null } },
      })
    const NAME = 'No se ha podido comprobar si sigue abierta'

    it('«Sigue abierta» la deja comprobada a mano', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /jobs/1': unchecked(),
        'POST /jobs/1/still-open': { job_id: 1, status: 'open', possibly_closed: null, message: 'ok' },
      })
      renderApp('/jobs/1')
      const note = await screen.findByRole('region', { name: NAME })
      await userEvent.click(within(note).getByRole('button', { name: 'Sigue abierta' }))
      await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/jobs/1/still-open')).toBe(true))
    })

    it('«Está cerrada» la descarta como cerrada por la empresa', async () => {
      const calls = mockApi({
        'GET /status': status(),
        'GET /jobs/1': unchecked(),
        'POST /jobs/1/events': { event_id: 3, stage: 'closed' },
      })
      renderApp('/jobs/1')
      const note = await screen.findByRole('region', { name: NAME })
      await userEvent.click(within(note).getByRole('button', { name: 'Está cerrada' }))
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: /Descartar/ }))
      await waitFor(() => expect(calls.some((c) => c.path === '/jobs/1/events')).toBe(true))
      expect(calls.find((c) => c.path === '/jobs/1/events')?.body).toMatchObject({ type: 'discarded', reason: 'closed' })
    })

    it('la X solo cierra el aviso, y no vuelve con la misma comprobación', async () => {
      localStorage.clear()
      const calls = mockApi({ 'GET /status': status(), 'GET /jobs/1': unchecked() })
      const { unmount } = renderApp('/jobs/1')
      const note = await screen.findByRole('region', { name: NAME })
      await userEvent.click(within(note).getByRole('button', { name: 'Cerrar el aviso' }))
      expect(screen.queryByRole('region', { name: NAME })).not.toBeInTheDocument()
      expect(calls.some((c) => c.method === 'POST')).toBe(false)
      unmount()
      renderApp('/jobs/1')
      await screen.findByRole('heading', { level: 1 })
      expect(screen.queryByRole('region', { name: NAME })).not.toBeInTheDocument()
      localStorage.clear()
    })
  })
})
