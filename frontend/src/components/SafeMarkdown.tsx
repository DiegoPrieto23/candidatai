/**
 * Markdown del agente en el portal (fase 51.1), para que su texto se lea como en la terminal:
 * títulos, párrafos, listas (con viñetas, numeradas y de casillas), negrita, cursiva, código en
 * línea y en bloque, citas, tablas sencillas y enlaces. El texto del agente es contenido no
 * confiable: sin dependencias ni HTML, todo se pinta como texto de React, y un enlace solo se
 * convierte en enlace si va a `http(s)://`; si no, se queda en texto.
 */
import { type ReactNode } from 'react'
import { parseBlocks } from '@/lib/markdownBlocks'
import { cn } from '@/lib/utils'

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_|\[[^\]\n]+\]\([^)\s]+\))/g

function safeUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}

function inline(text: string, keyBase: string): ReactNode[] {
  const parts: ReactNode[] = []
  let last = 0
  let index = 0
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0
    if (at > last) parts.push(text.slice(last, at))
    const token = match[0]
    const key = `${keyBase}-${index++}`
    if (token.startsWith('`')) {
      parts.push(
        <code key={key} className="rounded bg-background/70 px-1 py-px font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('**') || token.startsWith('__')) {
      parts.push(<strong key={key}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('[')) {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token)
      const href = link ? safeUrl(link[2]) : null
      if (href && link) {
        // El texto lo escribe el agente: si no dice adónde lleva, se añade el sitio (que
        // «[mi-banco.es](https://otro.example)» no engañe).
        const host = new URL(href).host
        parts.push(
          <a key={key} href={href} title={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
            {link[1]}
          </a>,
        )
        const shown = safeUrl(link[1])
        const honest = shown ? new URL(shown).host === host : link[1].toLowerCase().includes(host.toLowerCase())
        if (!honest) {
          parts.push(
            <span key={`${key}-host`} className="text-muted-foreground">
              {` (${host})`}
            </span>,
          )
        }
      } else parts.push(token)
    } else {
      parts.push(<em key={key}>{token.slice(1, -1)}</em>)
    }
    last = at + token.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

function withBreaks(lines: string[], key: string): ReactNode[] {
  // Como en la terminal, cada salto de línea se respeta.
  return lines.flatMap((line, index) => (index === 0 ? inline(line, `${key}-${index}`) : [<br key={`${key}-br${index}`} />, ...inline(line, `${key}-${index}`)]))
}

export function SafeMarkdown({ text, className }: { text: string; className?: string }) {
  const blocks = parseBlocks(text)
  return (
    <div className={cn('space-y-2 break-words', className)}>
      {blocks.map((block, index) => {
        const key = `b${index}`
        switch (block.kind) {
          case 'heading':
            return (
              // Encabezado para los lectores de pantalla, sin el tamaño de los títulos de la página.
              <p key={key} role="heading" aria-level={Math.min(block.level + 2, 6)} className={block.level <= 2 ? 'font-semibold' : 'font-medium'}>
                {inline(block.text, key)}
              </p>
            )
          case 'paragraph':
            return <p key={key}>{withBreaks(block.lines, key)}</p>
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul'
            return (
              <List key={key} className={cn('space-y-0.5 pl-5', block.ordered ? 'list-decimal' : block.items.every((item) => item.check !== null) ? 'list-none pl-1' : 'list-disc')}>
                {block.items.map((item, n) => (
                  <li key={n}>
                    {item.check !== null && (
                      <span aria-hidden className="mr-1.5 font-mono">
                        {item.check ? '☒' : '☐'}
                      </span>
                    )}
                    {inline(item.text, `${key}-${n}`)}
                  </li>
                ))}
              </List>
            )
          }
          case 'code':
            return (
              <pre key={key} className="overflow-x-auto rounded-md bg-background/70 px-2.5 py-2 font-mono text-xs whitespace-pre">
                {block.text}
              </pre>
            )
          case 'quote':
            return (
              <blockquote key={key} className="border-l-2 pl-2.5 text-muted-foreground">
                {withBreaks(block.lines, key)}
              </blockquote>
            )
          case 'table':
            return (
              <div key={key} className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      {block.head.map((cell, n) => (
                        <th key={n} className="border-b px-1.5 py-1 text-left font-medium">
                          {inline(cell, `${key}-h${n}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, n) => (
                          <td key={n} className="border-b border-border/60 px-1.5 py-1 align-top">
                            {inline(cell, `${key}-${r}-${n}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'rule':
            return <hr key={key} className="border-border" />
        }
      })}
    </div>
  )
}
