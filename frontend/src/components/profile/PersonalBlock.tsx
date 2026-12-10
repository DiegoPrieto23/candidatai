import { LockIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { effectiveSector } from '@/lib/sectors'
import { Block, BlockActions, TextField } from './fields'
import { useBlockEditor, useProfileState } from './editor'
import { LinksField } from './LinksField'
import type { Localized, Personal, ProfileData, ProfileLink, Sector } from './types'
import { SummarySuggestion } from './SummarySuggestion'

interface Draft {
  personal: Personal
  headline: string
  summary: Localized
}

const read = (p: ProfileData): Draft => ({
  personal: p.personal ?? { name: '' },
  headline: p.headline ?? '',
  summary: p.summary ?? {},
})
const write = (d: Draft, p: ProfileData) => ({
  personal: d.personal,
  // Sin titular ni resumen en el fichero y sin escribirlos: no se manda nada (ni `''` ni `{}`).
  ...(d.headline || p.headline !== undefined ? { headline: d.headline } : {}),
  ...(d.summary.es || d.summary.en || p.summary !== undefined ? { summary: d.summary } : {}),
})

const PUBLIC_FIELDS = ['linkedin', 'github', 'city', 'profile_location', 'availability', 'mobility'] as const

/** GitHub, solo donde se usa (tecnología, otro o sin sector) o si ya está escrito (fase 55.4). */
function showsGithub(sector: Sector | null | undefined, github: string | null | undefined): boolean {
  const effective = effectiveSector(sector)
  return effective === null || effective === 'technology' || Boolean(github)
}

/** Nombre, contacto (privado), enlaces, ciudad, disponibilidad, titular y resumen. */
export function PersonalBlock() {
  const { t } = useTranslation('profileEditor')
  const block = useBlockEditor('personal', read, write)
  const { profile } = useProfileState()
  const { personal, headline, summary } = block.draft
  const err = (path: string) => block.errors.get(path)
  const setPersonal = (key: string, value: string) => block.update((d) => ({ ...d, personal: { ...d.personal, [key]: value } }))
  const setLinks = (links: ProfileLink[]) => block.update((d) => ({ ...d, personal: { ...d.personal, links } }))
  const sector = profile?.preferences?.sector
  const publicFields = PUBLIC_FIELDS.filter((key) => key !== 'github' || showsGithub(sector, personal.github))
  return (
    <Block id="personal" title={t('blocks.personal.title')} hint={t('blocks.personal.hint')}>
      {/* Fase 53.5: con sitio (el de la página, no el de la ventana: ver `lib/layout.ts`), los datos a la izquierda y los dos resúmenes a la derecha. */}
      <div className="grid gap-4 @6xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @6xl:gap-6">
        <div className="grid content-start gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t('fields.name')} value={personal.name} error={err('personal.name')} onChange={(v) => setPersonal('name', v)} />
            <TextField
              label={t('fields.headline')}
              hint={t('fields.headlineHint')}
              value={headline}
              error={err('headline')}
              onChange={(v) => block.update((d) => ({ ...d, headline: v }))}
            />
          </div>
          <div className="grid gap-4 rounded-lg border border-dashed p-3 sm:grid-cols-2">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground sm:col-span-2">
              <LockIcon aria-hidden /> {t('fields.privateContact')}
            </p>
            <TextField label={t('fields.email')} type="email" value={personal.email} error={err('personal.email')} onChange={(v) => setPersonal('email', v)} />
            <TextField label={t('fields.phone')} value={personal.phone} error={err('personal.phone')} onChange={(v) => setPersonal('phone', v)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {publicFields.map((key) => (
              <TextField
                key={key}
                label={t(`fields.${key}`)}
                value={personal[key] as string | null | undefined}
                error={err(`personal.${key}`)}
                onChange={(v) => setPersonal(key, v)}
              />
            ))}
          </div>
          <LinksField value={personal.links ?? []} onChange={setLinks} error={err} />
        </div>
        <div className="grid content-start gap-4 sm:grid-cols-2">
          {(['es', 'en'] as const).map((lang) => {
            const field = (
              <TextField
                key={lang}
                multiline
                rows={5}
                label={t(`fields.summary.${lang}`)}
                value={summary[lang]}
                error={err(`summary.${lang}`) ?? err('summary')}
                onChange={(v) => block.update((d) => ({ ...d, summary: { ...d.summary, [lang]: v } }))}
              />
            )
            if (lang === 'es') return field
            // Fase 54.5: «Generar resumen en inglés» pegado a su caja, no al final del bloque.
            return (
              <div key={lang} className="grid content-start gap-1">
                {field}
                <SummarySuggestion
                  spanish={summary.es}
                  saved={profile?.summary?.es}
                  onUse={(text) => block.update((d) => ({ ...d, summary: { ...d.summary, en: text } }))}
                />
              </div>
            )
          })}
        </div>
      </div>
      <BlockActions block={block} />
    </Block>
  )
}
