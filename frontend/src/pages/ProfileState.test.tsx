/** Fase 52.2: el perfil de ejemplo, el fichero sin importar, el perfil mezclado y «Borrar perfil». */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { exampleSections } from '@/components/profile/exampleSections'
import { mockApi, renderApp, status } from '@/test/utils'

const PROFILE = {
  schema_version: 1,
  personal: { name: 'Demo Persona' },
  headline: 'Analista',
  summary: { es: 'Analista' },
  preferences: {
    roles: ['Data Analyst'],
    seniority_target: ['mid'],
    remote_modes: ['onsite', 'hybrid', 'remote'],
    languages_for_work: ['es'],
    cv: { photo_policy: { default: false } },
  },
}
const OK = {
  exists: true,
  file_hash: 'h1',
  issues: [],
  profile_version_id: 1,
  undo_available: 0,
  profile: PROFILE,
  state: 'ok',
  example_fields: [],
  erase_confirm: 'Demo Persona',
}
const NO_PROFILE = { ...OK, exists: false, file_hash: null, profile: null, profile_version_id: null, state: 'missing' }
const CONTEXT = { files: [], folders: [] }

function editable(changes: Record<string, unknown>) {
  return { ...OK, ...changes }
}

describe('el estado del perfil en «Mi perfil»', () => {
  it('cuenta los campos del ejemplo por sección, en el orden de la página', () => {
    expect(
      exampleSections(['skills.0.name', 'personal.phone', 'experience.0.context', 'experience.0.achievements.1.text']),
    ).toEqual([
      { section: 'personal', count: 1 },
      { section: 'experience', count: 2 },
      { section: 'skills', count: 1 },
    ])
  })

  it('el perfil de ejemplo se sustituye con un clic y no se ofrece mejorarlo ni borrarlo', async () => {
    let removed = false
    const calls = mockApi({
      'GET /status': status(),
      'GET /context': CONTEXT,
      'GET /profile/editable': () =>
        removed
          ? NO_PROFILE
          : editable({
              state: 'example',
              profile_version_id: null,
              profile: { ...PROFILE, personal: { name: 'Lucía Varela Otero' } },
              example_fields: ['personal.name', 'headline'],
            }),
      'POST /profile/remove-example': () => {
        removed = true
        return { status: 200, body: { ok: true, backup: 'backups/profile-1', message: 'Quitado.' } }
      },
    })
    renderApp('/perfil')
    const notice = await screen.findByRole('status', { name: 'El perfil actual es el de ejemplo' })
    expect(screen.queryByRole('button', { name: 'Mejorar perfil' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Borrar perfil' })).not.toBeInTheDocument()

    // Importar un CV con el perfil de ejemplo es empezar de cero, sin mezclarlo.
    await userEvent.click(screen.getAllByRole('button', { name: 'Importar información desde un CV' })[0]!)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/crea uno nuevo desde cero/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Crear el perfil desde un CV/ })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    await userEvent.click(within(notice).getByRole('button', { name: 'Sustituirlo por uno nuevo' }))
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/profile/remove-example')?.body).toEqual({ file_hash: 'h1' }),
    )
    expect(await screen.findByRole('button', { name: 'Empezar a mano' })).toBeInTheDocument()
  })

  it('un fichero sin importar se importa desde la página, sin terminal', async () => {
    let imported = false
    const calls = mockApi({
      'GET /status': status(),
      'GET /context': CONTEXT,
      'GET /profile/editable': () => editable({ state: imported ? 'ok' : 'not_imported' }),
      'POST /profile/import-file': () => {
        imported = true
        return { status: 200, body: { profile_version_id: 2, created: true } }
      },
    })
    renderApp('/perfil')
    const notice = await screen.findByRole('status', { name: 'Hay cambios en el perfil sin importar' })
    await userEvent.click(within(notice).getByRole('button', { name: 'Importarlo' }))
    await waitFor(() => expect(calls.find((c) => c.path === '/profile/import-file')?.body).toEqual({ file_hash: 'h1' }))
    await waitFor(() =>
      expect(screen.queryByRole('status', { name: 'Hay cambios en el perfil sin importar' })).not.toBeInTheDocument(),
    )
  })

  it('un perfil propio con datos del ejemplo dice dónde quedan', async () => {
    mockApi({
      'GET /status': status(),
      'GET /context': CONTEXT,
      'GET /profile/editable': editable({
        example_fields: ['personal.phone', 'summary.es', 'experience.0.context', 'experience.0.achievements.0.text'],
      }),
    })
    renderApp('/perfil')
    const notice = await screen.findByRole('status', { name: 'Aún quedan datos del perfil de ejemplo' })
    expect(within(notice).getByText('Datos personales: 1 campo')).toBeInTheDocument()
    expect(within(notice).getByText('Experiencia: 2 campos')).toBeInTheDocument()
    expect(within(notice).getByText('Resumen: 1 campo')).toBeInTheDocument()
  })

  it('«Borrar perfil» pide dos avisos y el nombre exacto, y enseña dónde quedó la copia', async () => {
    let erased = false
    const calls = mockApi({
      'GET /status': status(),
      'GET /context': CONTEXT,
      'GET /profile/editable': () => (erased ? NO_PROFILE : OK),
      'POST /profile/erase': () => {
        erased = true
        return { status: 200, body: { ok: true, backup: 'backups/profile-20261201', message: 'Borrado.' } }
      },
    })
    renderApp('/perfil')
    await userEvent.click(await screen.findByRole('button', { name: 'Borrar perfil' }))
    let dialog = await screen.findByRole('dialog', { name: '¿Borrar el perfil?' })
    expect(within(dialog).getByText(/la foto/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Se quedan los documentos subidos/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sí, continuar' }))
    dialog = await screen.findByRole('dialog', { name: 'Última comprobación' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sí, continuar' }))

    const erase = within(dialog).getByRole('button', { name: 'Borrar el perfil' })
    const input = within(dialog).getByLabelText(/escribir el nombre del perfil: Demo Persona/)
    await userEvent.type(input, 'Otra Persona')
    expect(erase).toBeDisabled()
    await userEvent.clear(input)
    await userEvent.type(input, 'demo persona')
    expect(erase).toBeEnabled()
    await userEvent.click(erase)
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/profile/erase')?.body).toEqual({ file_hash: 'h1', confirm: 'demo persona' }),
    )
    // El resultado se ve antes de que la página cambie entera.
    expect(await screen.findByText(/backups\/profile-20261201/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }))
    expect(await screen.findByRole('button', { name: 'Empezar a mano' })).toBeInTheDocument()
  })
})
