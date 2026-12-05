import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Choice, type ChoiceOption } from '@/components/ui/choice'

function Harness({ options, initial = '' }: { options: ChoiceOption[]; initial?: string }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <Choice aria-label="Tipo" placeholder="Elegir…" value={value} onChange={setValue} options={options} />
      <output>{JSON.stringify(value)}</output>
    </>
  )
}

describe('Choice', () => {
  it('admite una opción con valor vacío y la devuelve como vacío', async () => {
    render(
      <Harness
        initial="hr"
        options={[
          { value: '', label: 'Sin tipo' },
          { value: 'hr', label: 'RR. HH.' },
        ]}
      />,
    )
    const trigger = screen.getByRole('combobox', { name: 'Tipo' })
    expect(trigger).toHaveTextContent('RR. HH.')
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('option', { name: 'Sin tipo' }))
    expect(trigger).toHaveTextContent('Sin tipo')
    expect(screen.getByRole('status')).toHaveTextContent('""')
  })

  it('sin valor ni opción vacía enseña el placeholder; las deshabilitadas no se eligen', async () => {
    render(
      <Harness
        options={[
          { value: 'a', label: 'Una', disabled: true },
          { value: 'b', label: 'Otra', title: 'Explicación' },
        ]}
      />,
    )
    const trigger = screen.getByRole('combobox', { name: 'Tipo' })
    expect(trigger).toHaveTextContent('Elegir…')
    await userEvent.click(trigger)
    expect(screen.getByRole('option', { name: 'Una' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('option', { name: 'Otra' })).toHaveAttribute('title', 'Explicación')
    await userEvent.click(screen.getByRole('option', { name: 'Otra' }))
    expect(screen.getByRole('status')).toHaveTextContent('"b"')
  })
})
