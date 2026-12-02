import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ProposalChanges } from '@/components/ProposalChanges'
import type { ProposalChange } from '@/lib/proposalChanges'
import { i18n } from '@/lib/i18n'
// Los cambios que da el backend (`profile_proposal_changes.changes`) con el perfil de la demo, por
// sección: cada sección añadida entera y con textos cambiados, un elemento quitado y otro añadido.
import FIXTURES from '@/test/fixtures/proposalChanges.json'

const ALL = FIXTURES as unknown as (ProposalChange & { case: string })[]

function change(changes: Partial<ProposalChange>): ProposalChange {
  return {
    id: 'c1',
    section: 'extra_sections',
    kind: 'added',
    item: null,
    within: null,
    detail: null,
    field: 'extra_sections',
    chip: false,
    before: null,
    after: null,
    editable: false,
    ...changes,
  }
}

/** Los textos sueltos de la tarjeta: ninguno puede ser JSON. */
function textNodes(root: HTMLElement): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const texts: string[] = []
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent?.trim()
    if (text) texts.push(text)
  }
  return texts
}

describe('Propuestas sin JSON (fase 53.4)', () => {
  it('la de «Otras secciones» del ejemplo se lee como un título y dos líneas con fecha', () => {
    const { container } = render(
      <ProposalChanges
        changes={[
          change({
            after: {
              id: 'otros',
              title: { es: 'Otros: trabajos de verano durante la universidad', en: 'Other: summer jobs during university' },
              items: [
                { id: 'o1', text: 'Prácticas en ABANCA (oct-nov 2022)', date: '2022-10' },
                { id: 'o2', text: 'Monitor de campamento', date: '2021-07' },
              ],
            },
          }),
        ]}
      />,
    )
    expect(screen.getByText('Otros: trabajos de verano durante la universidad')).toBeInTheDocument()
    // El otro idioma, debajo y en gris.
    expect(screen.getByText('Other: summer jobs during university')).toHaveClass('text-muted-foreground')
    const items = screen.getAllByRole('listitem').filter((li) => li.closest('ul')?.classList.contains('list-disc'))
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Prácticas en ABANCA (oct-nov 2022)oct 2022')
    expect(items[1]).toHaveTextContent('Monitor de campamentojul 2021')
    expect(container.textContent).not.toMatch(/[{}"]/)
    expect(container.textContent).not.toContain('o1')
  })

  it('la sección entera como lista (una propuesta sobre «Otras secciones» vacía) también se lee', () => {
    const { container } = render(
      <ProposalChanges
        changes={[
          change({
            item: null,
            after: [
              {
                id: 'otros',
                title: { es: 'Otros: trabajos de verano durante la universidad', en: 'Other: summer jobs during university' },
                items: [{ id: 'o1', text: 'Prácticas en ABANCA (oct-nov 2022)', date: '2022-10' }],
              },
            ],
          }),
        ]}
      />,
    )
    expect(screen.getByText('Otros: trabajos de verano durante la universidad')).toBeInTheDocument()
    expect(screen.getByText('oct 2022')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/[{}"]/)
  })

  it('un objeto anidado desconocido se lee como «Campo: valor», sin ids', () => {
    const { container } = render(
      <ProposalChanges
        changes={[
          change({
            section: 'projects',
            field: 'projects',
            after: { id: 'p9', name: 'Panel de ventas', url: 'https://example.com', extra: { level: 'F', start: '2024-05' } },
          }),
        ]}
      />,
    )
    const dl = container.querySelector('dl')!
    expect(within(dl).getByText('Panel de ventas')).toBeInTheDocument()
    expect(dl).toHaveTextContent('Extra:')
    expect(dl).toHaveTextContent('mayo de 2024')
    expect(container.textContent).not.toMatch(/[{}]/)
    expect(container.textContent).not.toContain('p9')
  })

  it('un texto bilingüe sin traducción solo enseña el que hay', () => {
    render(<ProposalChanges changes={[change({ section: 'headline', field: 'headline', after: { es: '', en: 'Data Engineer' } })]} />)
    expect(screen.getByText('Data Engineer')).not.toHaveClass('text-muted-foreground')
    expect(screen.queryAllByText(/./, { selector: '.text-xs.text-muted-foreground' })).toHaveLength(0)
  })

  it('en inglés, el bilingüe enseña primero el inglés', async () => {
    await i18n.changeLanguage('en')
    try {
      render(<ProposalChanges changes={[change({ after: { id: 'x', title: { es: 'Voluntariado', en: 'Volunteering' }, items: [] } })]} />)
      expect(screen.getByText('Volunteering')).not.toHaveClass('text-muted-foreground')
      expect(screen.getByText('Voluntariado')).toHaveClass('text-muted-foreground')
    } finally {
      await i18n.changeLanguage('es')
    }
  })

  it('un cambio de un texto bilingüe pinta los dos lados legibles', () => {
    const { container } = render(
      <ProposalChanges
        changes={[change({ kind: 'modified', field: 'title', before: { es: 'Voluntariado', en: 'Volunteering' }, after: { es: 'Mentoría', en: 'Mentoring' } })]}
      />,
    )
    expect(container.querySelector('del')).toHaveTextContent('Voluntariado')
    expect(container.querySelector('ins')).toHaveTextContent('Mentoría')
    expect(container.textContent).not.toMatch(/[{}]/)
  })

  it.each(['edit', 'new'])('ninguna sección del perfil se pinta en JSON (%s)', (which) => {
    const changes = ALL.filter((c) => c.case === which)
    expect(new Set(changes.map((c) => c.section)).size).toBeGreaterThanOrEqual(12)
    const { container } = render(<ProposalChanges changes={changes} />)
    const raw = textNodes(container).filter((text) => text.startsWith('{') || text.startsWith('['))
    expect(raw).toEqual([])
    expect(container.textContent).not.toContain('"')
    expect(container.textContent).not.toContain('[object Object]')
  })
})
