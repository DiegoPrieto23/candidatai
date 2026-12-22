import { describe, expect, it } from 'vitest'
import { i18n } from '@/lib/i18n'
import { issueLocation } from './issueLocation'

const source = {
  labels: { 'exp-acme': 'Data Engineer · Acme', 'prj-a': 'Housing Explorer', 'prj-a-2': 'Capsule Club' },
  experience: [{ experience_id: 'exp-acme' }],
  projects: [{ project_id: 'prj-a-2' }, { project_id: 'prj-a' }],
  skills: [{ group: 'Lenguajes', items: ['Python', 'SQL'] }],
  coverage: [{ requirement: 'Inglés C1' }],
}

describe('issueLocation', () => {
  it.each([
    ['projects.prj-a.bullets.0', 'Proyecto «Housing Explorer», logro 1'],
    ['projects[0].bullets[1]', 'Proyecto «Capsule Club», logro 2'],
    ['content.experience[0]', 'Experiencia «Data Engineer · Acme»'],
    ['experience.exp-acme.bullets.1', 'Experiencia «Data Engineer · Acme», logro 2'],
    ['experience.exp-otra.bullets.1', 'Experiencia'],
    ['projects (orden: prj-a, prj-a-2)', 'Proyectos (orden: Housing Explorer, Capsule Club)'],
    ['skills (Ingeniería de datos): monitorización', 'Skills (Ingeniería de datos): monitorización'],
    ['skills[0].items[1]', 'Skills, «SQL»'],
    ['summary', 'Resumen'],
    ['exp-acme/a2', 'Data Engineer · Acme'],
    ['coverage', ''],
    ['coverage[0]', '«Inglés C1»'],
    ['coverage > «Kafka»', '«Kafka»'],
    ['paragraphs[1]', 'Párrafo 2'],
    ['El resumen, segunda frase', 'El resumen, segunda frase'],
  ])('%s → %s', (location, expected) => {
    expect(issueLocation(location, source, i18n.getFixedT('es', 'cv'))).toBe(expected)
  })
})
