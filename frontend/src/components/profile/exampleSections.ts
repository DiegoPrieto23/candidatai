/** Fase 52.2: los campos de un perfil propio que aún traen datos del perfil de ejemplo, por sección. */

// Las secciones del perfil, en el orden de «Mi perfil».
const SECTIONS = [
  'personal',
  'headline',
  'summary',
  'experience',
  'projects',
  'education',
  'certifications',
  'extra_sections',
  'languages',
  'skills',
  'basic_skills',
  'stories',
  'preferences',
] as const
export type Section = (typeof SECTIONS)[number]

/** Cuántos campos del ejemplo hay en cada sección (`experience.0.achievements.1.text` → experiencia). */
export function exampleSections(fields: string[]): { section: Section; count: number }[] {
  const counts = new Map<string, number>()
  for (const field of fields) {
    const section = field.split('.')[0] ?? ''
    counts.set(section, (counts.get(section) ?? 0) + 1)
  }
  return SECTIONS.filter((s) => counts.has(s)).map((section) => ({ section, count: counts.get(section) ?? 0 }))
}
