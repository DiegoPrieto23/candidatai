/**
 * Diff por palabras (fase 52.4): qué palabras se quitan y cuáles se añaden de un texto a otro, para
 * resaltarlas en el antes y el después de una propuesta. Los espacios van pegados a su palabra, así
 * que juntar los trozos devuelve el texto tal cual.
 */
export type WordPart = { text: string; op: 'same' | 'add' | 'del' }

/** Por encima de esto (palabras × palabras), sin diff fino: todo quitado y todo añadido. */
const MAX_CELLS = 400_000

function tokens(text: string): string[] {
  return text.match(/\s*\S+\s*|\s+/g) ?? []
}

function push(parts: WordPart[], text: string, op: WordPart['op']) {
  const last = parts[parts.length - 1]
  if (last && last.op === op) last.text += text
  else parts.push({ text, op })
}

export function wordDiff(before: string, after: string): WordPart[] {
  const a = tokens(before)
  const b = tokens(after)
  const parts: WordPart[] = []
  if (a.length * b.length > MAX_CELLS) {
    if (before) push(parts, before, 'del')
    if (after) push(parts, after, 'add')
    return parts
  }
  // Se comparan las palabras sin sus espacios: un espacio de más no es un cambio.
  const same = (i: number, j: number) => a[i].trim() === b[j].trim()
  // Longitud de la subsecuencia común más larga desde (i, j).
  const width = b.length + 1
  const lcs = new Uint32Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * width + j] = same(i, j) ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1])
    }
  }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (same(i, j)) {
      push(parts, b[j], 'same')
      i++
      j++
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      push(parts, a[i++], 'del')
    } else {
      push(parts, b[j++], 'add')
    }
  }
  while (i < a.length) push(parts, a[i++], 'del')
  while (j < b.length) push(parts, b[j++], 'add')
  return parts
}

/** Las partes que se ven en el «antes» (sin lo añadido) y en el «después» (sin lo quitado). */
export function beforeParts(parts: readonly WordPart[]): WordPart[] {
  return parts.filter((part) => part.op !== 'add')
}

export function afterParts(parts: readonly WordPart[]): WordPart[] {
  return parts.filter((part) => part.op !== 'del')
}
