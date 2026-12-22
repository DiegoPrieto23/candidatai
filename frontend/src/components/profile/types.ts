/**
 * Las secciones de `data/profile.yaml` tal como las devuelve `GET /profile/editable` (fase 25.7b).
 * La API las da sin tipar (`dict`): estos tipos siguen `backend/app/schemas/profile.py`. Las claves
 * que la UI no conoce se conservan, porque cada formulario parte del objeto que recibió y solo
 * cambia lo que edita (la API borra las claves que no vuelven).
 */

export type SkillLevel = 'F' | 'C+' | 'C' | 'B'
export type Seniority = 'intern' | 'junior' | 'mid' | 'senior' | 'lead'
export type RemoteMode = 'onsite' | 'hybrid' | 'remote'

export const LINK_KINDS = ['portfolio', 'website', 'behance', 'dribbble', 'scholar', 'orcid', 'kaggle', 'professional_body', 'other'] as const
export type LinkKind = (typeof LINK_KINDS)[number]

/** Un enlace más allá de LinkedIn y GitHub (fase 55.4); con `hide_in_cv`, no sale en el contacto del CV. */
export interface ProfileLink {
  kind: LinkKind
  url: string
  label?: string | null
  hide_in_cv?: boolean
}

export interface Personal {
  name: string
  email?: string | null
  phone?: string | null
  linkedin?: string | null
  github?: string | null
  links?: ProfileLink[]
  city?: string | null
  profile_location?: string | null
  availability?: string | null
  mobility?: string | null
  [key: string]: unknown
}

export interface Localized {
  es?: string | null
  en?: string | null
  [key: string]: unknown
}

/** Lo que sale tal cual en el CV (el título de una formación, el nombre de una certificación): un
 * texto sin idioma, el de siempre, o uno por idioma. Cada CV usa el suyo y nunca se traduce. */
export type LocalizedText = string | Localized

/** Para enseñarlo fuera del CV: las dos versiones, «es / en», si las hay. */
export function localizedLabel(value: LocalizedText | null | undefined): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  return [...new Set([value.es, value.en].filter((v): v is string => !!v))].join(' / ')
}

/** Sus dos versiones para editarlas. Un texto sin idioma va al campo del idioma del portal: el de
 * quien lo escribió, casi siempre. */
export function splitLocalized(value: LocalizedText | null | undefined, uiLang: 'es' | 'en'): { es: string; en: string } {
  if (!value) return { es: '', en: '' }
  if (typeof value === 'string') return uiLang === 'es' ? { es: value, en: '' } : { es: '', en: value }
  return { es: value.es ?? '', en: value.en ?? '' }
}

export interface Achievement {
  id?: string
  text: string
  metrics?: string | null
  skills?: string[]
  nda?: boolean
  source?: string | null
  [key: string]: unknown
}

export interface Experience {
  id?: string
  company: string
  city?: string | null
  role: string
  start: string
  end: string
  context?: string | null
  achievements?: Achievement[]
  [key: string]: unknown
}

export interface Project {
  id?: string
  name: string
  date?: string | null
  text: string
  url?: string | null
  skills?: string[]
  nda?: boolean
  source?: string | null
  [key: string]: unknown
}

export interface Education {
  id?: string
  title: LocalizedText
  center: string
  start?: string | null
  end?: string | null
  [key: string]: unknown
}

// Fase 55.4: también colegiación o habilitación profesional y carnés.
export const CREDENTIAL_KINDS = ['certification', 'registration', 'license'] as const
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number]

export interface Certification {
  id?: string
  name: LocalizedText
  issuer?: string | null
  date?: string | null
  source?: string | null
  kind?: CredentialKind | null
  number?: string | null
  country?: string | null
  [key: string]: unknown
}

export interface ExtraItem {
  id?: string
  text: string
  date?: string | null
  source?: string | null
  [key: string]: unknown
}

export interface ExtraSection {
  id?: string
  title: Localized
  items: ExtraItem[]
  [key: string]: unknown
}

export interface Language {
  language: string
  level: string
  regional?: string | null
  [key: string]: unknown
}

export interface Skill {
  name: string
  level: SkillLevel
  category?: string | null
  [key: string]: unknown
}

export interface Story {
  id?: string
  title: string
  situation: string
  task: string
  action: string
  result: string
  evidence: string[]
  [key: string]: unknown
}

export interface CvPreferences {
  default_template?: string | null
  photo_file?: string
  max_pages?: number | null
  photo_policy: { default: boolean; by_country?: Record<string, boolean>; [key: string]: unknown }
  template_rules?: { when: Record<string, string[]>; use: string }[]
  instructions?: string | null
  avoid?: string[]
  file_name?: string | null
  project_links?: 'url' | 'name' | null
  [key: string]: unknown
}

export interface CoverLetterPreferences {
  max_words?: number | null
  tone?: string | null
  sign_off?: Localized
  instructions?: string | null
  avoid?: string[]
  default_format?: 'text' | 'pdf' | null
  [key: string]: unknown
}

export const CONTRACT_TYPES = ['permanent', 'fixed_term', 'freelance'] as const
export type ContractType = (typeof CONTRACT_TYPES)[number]
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'internship'] as const
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]
export const EMPLOYER_KINDS = ['consultancy', 'agency'] as const
export type EmployerKind = (typeof EMPLOYER_KINDS)[number]
export type ExcludeSignal = 'employer_hidden' | 'fixed_term'

export const SECTORS = ['technology', 'health', 'engineering', 'education', 'business', 'sales', 'creative', 'industry', 'hospitality', 'other'] as const
export type Sector = (typeof SECTORS)[number]

export interface Preferences {
  roles: string[]
  // Fase 55.3: vacía = no filtra por nivel.
  seniority_target: Seniority[]
  sector?: Sector | null
  sector_other?: string | null
  /** Fase 56.3: el país donde se busca (ISO de 2 letras u `other`); sin él, España. */
  search_country?: string | null
  search_country_other?: string | null
  search_region?: string | null
  remote_international?: boolean
  max_years_required?: number | null
  remote_modes: RemoteMode[]
  locations?: { preferred?: string[]; allowed?: string[]; excluded?: string[]; [key: string]: unknown }
  languages_for_work: string[]
  // Fase 27.5: más filtros duros (vacíos = sin filtro).
  min_years_required?: number | null
  discard_title_keywords?: string[]
  contract_types?: ContractType[]
  employment_types?: EmploymentType[]
  excluded_employer_kinds?: EmployerKind[]
  exclude_signals?: ExcludeSignal[]
  // Fase 55.5: descartar si falta una colegiación o un carné imprescindibles.
  require_credentials?: boolean
  cv: CvPreferences
  cover_letter?: CoverLetterPreferences | null
  [key: string]: unknown
}

export interface ProfileData {
  personal?: Personal
  headline?: string
  summary?: Localized
  experience?: Experience[]
  projects?: Project[]
  education?: Education[]
  certifications?: Certification[]
  extra_sections?: ExtraSection[]
  languages?: Language[]
  skills?: Skill[]
  basic_skills?: string[]
  stories?: Story[]
  preferences?: Preferences
  [key: string]: unknown
}

export const PRESENT = 'present'
export const SKILL_LEVELS: SkillLevel[] = ['F', 'C+', 'C', 'B']
export const SENIORITIES: Seniority[] = ['intern', 'junior', 'mid', 'senior', 'lead']
export const REMOTE_MODES: RemoteMode[] = ['remote', 'hybrid', 'onsite']
export const LANGUAGE_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Nativo'] as const

/** Lo que una historia STAR puede citar como evidencia, con un nombre legible. */
export function evidenceOptions(profile: ProfileData): { ref: string; label: string; group: string }[] {
  const out: { ref: string; label: string; group: string }[] = []
  for (const exp of profile.experience ?? []) {
    for (const ach of exp.achievements ?? []) {
      if (exp.id && ach.id) out.push({ ref: `${exp.id}/${ach.id}`, label: ach.text, group: `${exp.role} · ${exp.company}` })
    }
  }
  for (const prj of profile.projects ?? []) if (prj.id) out.push({ ref: prj.id, label: prj.name, group: 'projects' })
  for (const edu of profile.education ?? []) if (edu.id) out.push({ ref: edu.id, label: `${localizedLabel(edu.title)}, ${edu.center}`, group: 'education' })
  for (const cert of profile.certifications ?? []) if (cert.id) out.push({ ref: cert.id, label: localizedLabel(cert.name), group: 'certifications' })
  for (const sec of profile.extra_sections ?? []) {
    for (const item of sec.items ?? []) {
      if (sec.id && item.id) out.push({ ref: `${sec.id}/${item.id}`, label: item.text, group: sec.title.es ?? sec.title.en ?? sec.id })
    }
  }
  return out
}

/** Nombres de las skills del perfil (con nivel y básicas): lo único que admite un logro. */
export function skillNames(profile: ProfileData): string[] {
  return [...(profile.skills ?? []).map((s) => s.name), ...(profile.basic_skills ?? [])]
}
