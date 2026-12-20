/** Las líneas de «Qué corregir»: cada sugerencia es una línea que se pone o se quita. */
const lines = (text: string) => text.split('\n').map((line) => line.trim())

export function hasLine(text: string, line: string): boolean {
  return lines(text).includes(line)
}

export function toggleLine(text: string, line: string): string {
  if (hasLine(text, line)) {
    return text
      .split('\n')
      .filter((current) => current.trim() !== line)
      .join('\n')
      .trim()
  }
  return text.trim() ? `${text.trimEnd()}\n${line}` : line
}
