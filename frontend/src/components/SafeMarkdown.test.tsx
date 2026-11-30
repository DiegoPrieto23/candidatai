import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import { parseBlocks } from '@/lib/markdownBlocks'

describe('SafeMarkdown: el texto del agente como en la terminal (fase 51.1)', () => {
  it('pinta listas, negrita, código y tablas sin HTML', () => {
    const { container } = render(
      <SafeMarkdown
        text={[
          '## Resumen',
          'Hay **8 ofertas** y `get_status` dice <b>esto</b>.',
          '',
          '- una',
          '- [x] hecha',
          '1. primera',
          '',
          '| Oferta | Score |',
          '|---|---|',
          '| Acme | 82 |',
          '',
          '```',
          'cai status --json',
          '```',
        ].join('\n')}
      />,
    )
    expect(container.querySelector('strong')?.textContent).toBe('8 ofertas')
    expect(container.querySelector('code')?.textContent).toBe('get_status')
    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toContain('<b>esto</b>')
    expect(container.querySelectorAll('ul li')).toHaveLength(2)
    expect(container.querySelector('ol li')?.textContent).toBe('primera')
    expect(container.querySelector('td')?.textContent).toBe('Acme')
    expect(container.querySelector('pre')?.textContent).toBe('cai status --json')
  })

  it('solo enlaza http(s); lo demás se queda en texto', () => {
    const { container } = render(<SafeMarkdown text={'[web](https://acme.example/a) y [mal](javascript:alert(1)) y [fichero](file:///etc/passwd)'} />)
    const links = container.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute('href')).toBe('https://acme.example/a')
    expect(links[0].getAttribute('rel')).toContain('noopener')
    expect(container.textContent).toContain('[mal](javascript:alert(1))')
    // El texto no dice adónde lleva: se añade el sitio.
    expect(container.textContent).toContain('web (acme.example)')
  })

  it('un enlace cuyo texto aparenta otra web enseña adónde lleva de verdad', () => {
    const { container } = render(<SafeMarkdown text={'[https://mi-banco.es](https://otro.example/x) y [acme.example/a](https://acme.example/a)'} />)
    expect(container.textContent).toBe('https://mi-banco.es (otro.example) y acme.example/a')
    expect(container.querySelector('a')?.getAttribute('title')).toBe('https://otro.example/x')
  })

  it('un bloque de código sin cerrar llega hasta el final', () => {
    expect(parseBlocks('```\na\nb')).toEqual([{ kind: 'code', text: 'a\nb' }])
  })
})
