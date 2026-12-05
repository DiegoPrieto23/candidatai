import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SuggestInput } from '@/components/ui/suggest-input'

function Harness({ onEnter }: { onEnter?: () => void }) {
  const [value, setValue] = useState('')
  return (
    <SuggestInput
      aria-label="Categoría"
      value={value}
      onValueChange={setValue}
      suggestions={['Datos', 'Nube', 'Análisis']}
      onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
    />
  )
}

describe('SuggestInput', () => {
  it('sugiere sin distinguir tildes y elige con el ratón', async () => {
    render(<Harness />)
    const box = screen.getByRole('combobox', { name: 'Categoría' })
    await userEvent.type(box, 'anal')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Análisis'])
    await userEvent.click(screen.getByRole('option', { name: 'Análisis' }))
    expect(box).toHaveValue('Análisis')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('con flechas e Intro elige; sin ninguna marcada, Intro sigue a quien la usa', async () => {
    const onEnter = vi.fn()
    render(<Harness onEnter={onEnter} />)
    const box = screen.getByRole('combobox', { name: 'Categoría' })
    await userEvent.type(box, 'nu{ArrowDown}{Enter}')
    expect(box).toHaveValue('Nube')
    expect(onEnter).not.toHaveBeenCalled()
    await userEvent.type(box, '{Enter}')
    expect(onEnter).toHaveBeenCalledTimes(1)
  })

  it('admite un texto que no está entre las sugerencias', async () => {
    render(<Harness />)
    const box = screen.getByRole('combobox', { name: 'Categoría' })
    await userEvent.type(box, 'Otra{Escape}')
    expect(box).toHaveValue('Otra')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('con la caja vacía no se abre al enfocarla; con la flecha abajo enseña todas', async () => {
    render(<Harness />)
    const box = screen.getByRole('combobox', { name: 'Categoría' })
    await userEvent.click(box)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getAllByRole('option')).toHaveLength(3)
  })

  it('sin sugerencias es una caja de texto normal', () => {
    render(<SuggestInput aria-label="Etiqueta" value="" onValueChange={() => {}} suggestions={[]} />)
    expect(screen.getByRole('textbox', { name: 'Etiqueta' })).toBeInTheDocument()
  })
})
