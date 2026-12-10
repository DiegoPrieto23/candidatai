import { render, screen } from '@testing-library/react'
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
})
