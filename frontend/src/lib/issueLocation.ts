/**
 * Dónde está un problema del verificador, en palabras de quien lee la ficha. El agente lo escribe con
 * las rutas del contenido (`projects.prj-x.bullets.0`, `experience[0].bullets[1]`), a veces dentro de
 * una frase: se traducen las rutas y los ids, y el resto se deja como está.
 */
import type { TFunction } from 'i18next'

export interface LocationSource {
  /** Id de una experiencia o un proyecto → cómo se llama. */
  labels?: Record<string, string>
  experience?: { experience_id: string }[]
  projects?: { project_id: string }[]
  skills?: { group: string; items: string[] }[]
  coverage?: { requirement: string }[]
}

const SECTIONS: Record<string, string> = {
  subtitle: 'subtitle',
  summary: 'summary',
  experience: 'experience',
  projects: 'projects',
  skills: 'skills',
  education: 'education',
  education_ids: 'education',
  certifications: 'certifications',
  certification_ids: 'certifications',
  extra_sections: 'extra_sections',
  languages: 'languages',
  coverage: 'coverage',
  recipient: 'recipient',
  greeting: 'greeting',
  paragraphs: 'paragraphs',
  sign_off: 'sign_off',
}

// `sección`, con o sin `content.` delante, y sus pasos: `.algo` o `[algo]`.
const PATH = new RegExp(
  `(?<![\\w.-])(?:content\\.)?(${Object.keys(SECTIONS).sort((a, b) => b.length - a.length).join('|')})(?![\\w-])((?:\\.[\\w/-]+|\\[[^\\]]+\\])*)`,
  'g',
)

const index = (step: string | undefined) => (step !== undefined && /^\d+$/.test(step) ? Number(step) : null)

/** `t`: la zona `cv` de los textos. Vacío si la ubicación no añade nada a la etiqueta. */
export function issueLocation(location: string, source: LocationSource, t: TFunction<'cv'>): string {
  const labels = source.labels ?? {}

  const block = (kind: 'experience' | 'projects', steps: string[]) => {
    const at = index(steps[0])
    const ids =
      kind === 'experience' ? source.experience?.map((e) => e.experience_id) : source.projects?.map((p) => p.project_id)
    const id = at === null ? steps[0]?.split('/')[0] : ids?.[at]
    const name = id === undefined ? undefined : labels[id]
    if (!name) return t(`where.${kind}`)
    const bullet = steps[1] === 'bullets' ? index(steps[2]) : null
    if (bullet !== null) return t(`where.${kind}Bullet`, { name, item: bullet + 1 })
    return t(`where.${kind}Item`, { name })
  }

  const words = (section: string, steps: string[]): string => {
    if (section === 'experience' || section === 'projects') return block(section, steps)
    const at = index(steps[0])
    if (section === 'skills' && at !== null) {
      const group = source.skills?.[at]
      const item = steps[1] === 'items' ? group?.items[index(steps[2]) ?? -1] : undefined
      if (group) return t('where.skillsItem', { name: item ?? group.group })
    }
    if (section === 'paragraphs' && at !== null) return t('where.paragraph', { item: at + 1 })
    // «Lista de requisitos» ya lo dice la etiqueta: solo el requisito, si se sabe cuál es.
    if (section === 'coverage') {
      const requirement = at === null ? undefined : source.coverage?.[at]?.requirement
      return requirement ? t('where.requirement', { name: requirement }) : ''
    }
    return t(`where.${section}` as 'where.summary')
  }

  let text = location.replace(PATH, (_match, section: string, path: string) => {
    const steps = [...path.matchAll(/\.([\w/-]+)|\[([^\]]+)\]/g)].map((m) => m[1] ?? m[2])
    return words(SECTIONS[section], steps)
  })
  // Los ids sueltos («orden: prj-a, prj-b», `exp-acme/a2`), el más largo primero.
  for (const id of Object.keys(labels).sort((a, b) => b.length - a.length)) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    text = text.replace(new RegExp(`(?<![\\w-])${escaped}(?:/[\\w-]+)?(?![\\w-])`, 'g'), () => labels[id])
  }
  return text.replace(/^[\s>:·,-]+/, '').trim()
}
