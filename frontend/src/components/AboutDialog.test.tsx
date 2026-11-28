import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { mockApi, renderApp, status } from '@/test/utils'

function update(overrides: Record<string, unknown> = {}) {
  return {
    current: '1.1.0',
    latest: '1.1.0',
    available: false,
    release_url: 'https://github.com/DiegoPrieto23/candidatai/releases/tag/v1.1.0',
    install: 'installer',
    can_apply: false,
    command: null,
    ...overrides,
  }
}

async function openAbout() {
  await userEvent.click(await screen.findByRole('button', { name: 'Acerca de' }))
  return screen.findByRole('dialog', { name: 'CandidatAI' })
}

describe('Acerca de', () => {
  it('dice la versión en uso, cómo está instalada y que es la última', async () => {
    mockApi({ 'GET /status': status(), 'GET /updates': update() })
    renderApp('/')
    const dialog = await openAbout()
    expect(await within(dialog).findByTestId('about-version')).toHaveTextContent('1.1.0')
    expect(within(dialog).getByText('el instalador')).toBeInTheDocument()
    expect(within(dialog).getByText('Es la última versión publicada.')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Novedades de esta versión/ })).toHaveAttribute(
      'href',
      'https://github.com/DiegoPrieto23/candidatai/releases/tag/v1.1.0',
    )
  })

  it('avisa de una versión más nueva y enlaza sus novedades', async () => {
    const url = 'https://github.com/DiegoPrieto23/candidatai/releases/tag/v1.2.0'
    mockApi({
      'GET /status': status(),
      'GET /updates': update({ latest: '1.2.0', available: true, release_url: url }),
    })
    renderApp('/')
    const dialog = await openAbout()
    expect(await within(dialog).findByText(/Hay una versión más nueva: 1.2.0/)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Novedades de la nueva versión/ })).toHaveAttribute('href', url)
  })

  it('sin comprobar la última, lo dice en vez de darla por buena', async () => {
    mockApi({ 'GET /status': status(), 'GET /updates': update({ latest: null, release_url: null }) })
    renderApp('/')
    const dialog = await openAbout()
    expect(await within(dialog).findByText(/No se ha comprobado/)).toBeInTheDocument()
  })
})
