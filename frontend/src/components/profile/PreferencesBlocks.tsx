/**
 * Preferencias de CV y carta. Son partes de la sección `preferences`: cada bloque cambia la suya y
 * guarda la sección entera con las demás tal cual. Lo que buscas se edita en «Buscar ofertas»
 * (`components/search/`).
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useTemplates } from '@/api/queries'
import { Block, BlockActions, CheckField, CodeTagsField, SelectField, TagsField, TextField } from './fields'
import { useBlockEditor, useProfileState } from './editor'
import { FileTextIcon } from '@phosphor-icons/react'
import { buildFileName, DEFAULT_PATTERN, DEFAULT_PATTERN_EN, unknownVariables, type DocKind, type DocLanguage } from '@/lib/fileName'
import type { CoverLetterPreferences, CvPreferences, Preferences, ProfileData } from './types'
import { useTemplateText } from '@/lib/templateText'

const prefs = (p: ProfileData): Preferences =>
  p.preferences ?? { roles: [], seniority_target: [], remote_modes: [], languages_for_work: [], cv: { photo_policy: { default: true } } }

const num = (value: string): number | null => (value.trim() === '' ? null : Number(value))

const readCv = (p: ProfileData): CvPreferences => prefs(p).cv
const writeCv = (d: CvPreferences, p: ProfileData) => ({ preferences: { ...prefs(p), cv: d } })

/** Plantilla por defecto, páginas, foto por país, indicaciones y lo que no quieres que diga. */
export function CvPreferencesBlock() {
  const { t } = useTranslation('profileEditor')
  const text = useTemplateText()
  const templates = useTemplates()
  const block = useBlockEditor('cv', readCv, writeCv)
  const d = block.draft
  const err = (path: string) => block.errors.get(`preferences.cv.${path}`)
  const set = (change: Partial<CvPreferences>) => block.update((current) => ({ ...current, ...change }))
  const byCountry = d.photo_policy.by_country ?? {}
  const options = [
    { value: '', label: t('fields.templateAuto') },
    ...(templates.data?.templates ?? []).map((tpl) => ({ value: tpl.id, label: text.name(tpl) })),
  ]
  if (d.default_template && !options.some((o) => o.value === d.default_template)) {
    options.push({ value: d.default_template, label: d.default_template })
  }
  return (
    <Block id="cv" title={t('blocks.cv.title')} hint={t('blocks.cv.hint')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t('fields.defaultTemplate')}
          value={d.default_template ?? ''}
          options={options}
          error={err('default_template')}
          onChange={(v) => set({ default_template: v || null })}
        />
        <SelectField
          label={t('fields.maxPages')}
          value={d.max_pages == null ? '' : String(d.max_pages)}
          options={[{ value: '', label: t('fields.maxPagesAuto') }, ...['1', '2', '3'].map((v) => ({ value: v, label: v }))]}
          onChange={(v) => set({ max_pages: num(v) })}
        />
        <SelectField
          label={t('fields.projectLinks')}
          value={d.project_links ?? 'url'}
          options={[
            { value: 'url', label: t('fields.projectLinksUrl') },
            { value: 'name', label: t('fields.projectLinksName') },
          ]}
          error={err('project_links')}
          onChange={(v) => set({ project_links: v === 'name' ? 'name' : null })}
        />
      </div>
      <FileNameField value={d.file_name} error={err('file_name')} onChange={(v) => set({ file_name: v.trim() === '' ? null : v })} />
      <div className="grid gap-2">
        <CheckField
          label={t('fields.photoDefault')}
          checked={d.photo_policy.default}
          onChange={(v) => set({ photo_policy: { ...d.photo_policy, default: v } })}
        />
        <CodeTagsField
          kind="region"
          label={t('fields.photoNo')}
          value={Object.entries(byCountry).filter(([, v]) => !v).map(([k]) => k)}
          error={[...block.errors].find(([k]) => k.startsWith('preferences.cv.photo_policy'))?.[1]}
          onChange={(v) =>
            set({
              photo_policy: {
                ...d.photo_policy,
                by_country: {
                  ...Object.fromEntries(Object.entries(byCountry).filter(([, on]) => on)),
                  ...Object.fromEntries(v.map((c) => [c, false])),
                },
              },
            })
          }
        />
      </div>
      <TextField multiline label={t('fields.cvInstructions')} hint={t('fields.instructionsHint')} value={d.instructions} onChange={(v) => set({ instructions: v })} />
      <TagsField label={t('fields.avoid')} hint={t('fields.avoidHint')} value={d.avoid} onChange={(v) => set({ avoid: v })} />
      {(d.template_rules ?? []).length > 0 && (
        <p className="text-xs text-muted-foreground">{t('blocks.cv.rules', { count: (d.template_rules ?? []).length })}</p>
      )}
      <BlockActions block={block} />
    </Block>
  )
}

const EXAMPLES: { key: 'cvEs' | 'cvEn' | 'letter'; kind: DocKind; language: DocLanguage }[] = [
  { key: 'cvEs', kind: 'cv', language: 'es' },
  { key: 'cvEn', kind: 'cv', language: 'en' },
  { key: 'letter', kind: 'cover_letter', language: 'es' },
]

/** Patrón del nombre al descargar el CV y la carta, con el ejemplo en vivo (variante A). */
function FileNameField({ value, error, onChange }: { value: string | null | undefined; error?: string; onChange: (value: string) => void }) {
  const { t, i18n } = useTranslation('profileEditor')
  const { profile } = useProfileState()
  const english = i18n.language.startsWith('en')
  // Hoy, en local (AAAA-MM-DD), para `{fecha}`; se calcula una vez al abrir el bloque.
  const [today] = useState(() => new Date().toLocaleDateString('sv-SE'))
  const pattern = value ?? ''
  const unknown = unknownVariables(pattern)
  const fullName = profile.personal?.name?.trim() || t('fields.fileName.exampleName')
  const data = { fullName, company: t('fields.fileName.exampleCompany'), title: t('fields.fileName.exampleTitle'), day: today }
  const preview =
    unknown.length > 0 ? null : (
      <ul className="grid gap-1 text-xs" aria-label={t('fields.fileName.previewLabel')}>
        {EXAMPLES.map(({ key, kind, language }) => (
          <li key={key} className="flex items-center gap-2">
            <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-24 text-muted-foreground">{t(`fields.fileName.examples.${key}`)}</span>
            <code className="break-all rounded bg-muted px-1.5 py-0.5">{buildFileName(pattern, { ...data, kind, language })}</code>
          </li>
        ))}
      </ul>
    )
  return (
    <TextField
      label={t('fields.fileName.label')}
      hint={t('fields.fileName.hint')}
      placeholder={english ? DEFAULT_PATTERN_EN : DEFAULT_PATTERN}
      inputClassName="font-mono text-sm"
      value={pattern}
      error={unknown.length > 0 ? t('fields.fileName.unknown', { name: `{${unknown[0]}}` }) : error}
      onChange={onChange}
      after={preview}
    />
  )
}

const readLetter = (p: ProfileData): CoverLetterPreferences => prefs(p).cover_letter ?? {}
const writeLetter = (d: CoverLetterPreferences, p: ProfileData) => ({ preferences: { ...prefs(p), cover_letter: d } })

/** Indicaciones generales de la carta. Las de cada oferta siguen en su ficha. */
export function LetterPreferencesBlock() {
  const { t } = useTranslation('profileEditor')
  const block = useBlockEditor('letter', readLetter, writeLetter)
  const d = block.draft
  const err = (path: string) => block.errors.get(`preferences.cover_letter.${path}`)
  const set = (change: Partial<CoverLetterPreferences>) => block.update((current) => ({ ...current, ...change }))
  const signOff = d.sign_off ?? {}
  return (
    <Block id="letter" title={t('blocks.letter.title')} hint={t('blocks.letter.hint')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('fields.tone')} value={d.tone} onChange={(v) => set({ tone: v })} />
        <TextField
          label={t('fields.maxWords')}
          hint={t('fields.maxWordsHint')}
          type="number"
          value={d.max_words == null ? '' : String(d.max_words)}
          error={err('max_words')}
          onChange={(v) => set({ max_words: num(v) })}
        />
        <TextField label={t('fields.signOffEs')} value={signOff.es} onChange={(v) => set({ sign_off: { ...signOff, es: v } })} />
        <TextField label={t('fields.signOffEn')} value={signOff.en} onChange={(v) => set({ sign_off: { ...signOff, en: v } })} />
        <SelectField
          label={t('fields.defaultFormat')}
          value={d.default_format ?? ''}
          options={[
            { value: '', label: t('fields.formatNone') },
            { value: 'text', label: t('fields.formatText') },
            { value: 'pdf', label: 'PDF' },
          ]}
          onChange={(v) => set({ default_format: (v || null) as CoverLetterPreferences['default_format'] })}
        />
      </div>
      <TextField multiline label={t('fields.letterInstructions')} hint={t('fields.letterInstructionsHint')} value={d.instructions} onChange={(v) => set({ instructions: v })} />
      <TagsField label={t('fields.avoid')} hint={t('fields.avoidHint')} value={d.avoid} onChange={(v) => set({ avoid: v })} />
      <BlockActions block={block} />
    </Block>
  )
}
