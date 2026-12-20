import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { RenderWarnings } from '@/components/RenderWarnings'
import { i18n } from '@/lib/i18n'

const UNDERFILLED = {
  code: 'underfilled',
  message: 'La última página ocupa un 66 % y caben unas 14 líneas más: amplía con contenido del perfil.',
  fix: 'content' as const,
}
const TRUNCATED = { code: 'truncated', message: 'Se ha recortado el proyecto «TFG».' }

describe('RenderWarnings', () => {
  it('en español, el mensaje del servidor tal cual', () => {
    render(<RenderWarnings warnings={[UNDERFILLED]} />)
    expect(screen.getByText(/ocupa un 66 %/)).toBeInTheDocument()
  })

  it('en inglés, «underfilled» sale solo con su etiqueta y su arreglo, sin el detalle en español', async () => {
    await i18n.changeLanguage('en')
    try {
      render(<RenderWarnings warnings={[UNDERFILLED, TRUNCATED]} />)
      expect(screen.getByText('Room left on the page')).toBeInTheDocument()
      expect(screen.getByText(/There is room for more/)).toBeInTheDocument()
      expect(screen.queryByText(/ocupa un 66 %/)).not.toBeInTheDocument()
      // Los demás siguen con su etiqueta y el detalle del servidor.
      expect(screen.getByText(/Truncated: Se ha recortado/)).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('es')
    }
  })

  it('agrupa las frases copiadas de la oferta en un aviso que se despliega', async () => {
    const copied = (quote: string, location: { section: 'summary' | 'experience'; name?: string; item?: number }) => ({
      code: 'copied_from_offer',
      message: `Frase copiada tal cual de la oferta: «${quote}».`,
      quote,
      location,
    })
    render(
      <RenderWarnings
        warnings={[
          copied('diseñar y mantener pipelines de datos escalables', { section: 'summary' }),
          copied('colaborar estrechamente con los equipos de producto', { section: 'experience', name: 'Acme', item: 2 }),
          TRUNCATED,
        ]}
      />,
    )
    expect(screen.getByText(/2 frases copiadas tal cual de la oferta/)).toBeInTheDocument()
    expect(screen.queryByText('diseñar y mantener pipelines de datos escalables')).not.toBeInTheDocument()
    expect(screen.getByText(/Se ha recortado/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver las 2 frases copiadas' }))
    expect(screen.getByText('diseñar y mantener pipelines de datos escalables')).toBeInTheDocument()
    expect(screen.getByText('Resumen')).toBeInTheDocument()
    expect(screen.getByText('Experiencia en Acme, logro 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ocultar las 2 frases copiadas' })).toHaveAttribute('aria-expanded', 'true')
  })
})
