import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { DailyNote } from '@/components/DailyNote'
import { DailyNoteToggle } from '@/components/Sidebar'
import { MAX_ANOTHER } from '@/lib/dailyNote'

const noteText = () => screen.getByText(/Nota del día:/).parentElement!.textContent

describe('DailyNote', () => {
  it('enseña una frase y «Otra» la cambia hasta el tope del día', async () => {
    const user = userEvent.setup()
    render(<DailyNote />)
    const seen = new Set([noteText()])
    for (let i = 0; i < MAX_ANOTHER; i++) {
      await user.click(screen.getByRole('button', { name: 'Otra nota' }))
      seen.add(noteText())
    }
    expect(seen.size).toBe(MAX_ANOTHER + 1)
    expect(screen.queryByRole('button', { name: 'Otra nota' })).not.toBeInTheDocument()
  })

  it('«Ocultar hoy» la quita', async () => {
    const user = userEvent.setup()
    render(<DailyNote />)
    await user.click(screen.getByRole('button', { name: 'Opciones de la nota del día' }))
    await user.click(screen.getByRole('menuitem', { name: 'Ocultar hoy' }))
    expect(screen.queryByText(/Nota del día:/)).not.toBeInTheDocument()
  })

  it('«No mostrarla más» la apaga y el interruptor de la barra lateral la enciende', async () => {
    const user = userEvent.setup()
    render(
      <>
        <DailyNote />
        <DailyNoteToggle withLabel />
      </>,
    )
    expect(screen.getByRole('button', { name: 'Nota del día: sí' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Opciones de la nota del día' }))
    await user.click(screen.getByRole('menuitem', { name: /No mostrarla más/ }))
    const menu = { name: 'Opciones de la nota del día' }
    expect(screen.queryByRole('button', menu)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Nota del día: no' }))
    expect(screen.getByRole('button', menu)).toBeInTheDocument()
  })
})
