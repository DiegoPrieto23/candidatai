/** Proyectos, formación, certificaciones y secciones extra (fase 25.7b): listas con el mismo patrón. */
import type { ReactNode } from 'react'
import { CertificateIcon, FolderSimpleIcon, GraduationCapIcon, ListBulletsIcon, PlusIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Block, BlockActions, CheckField, ItemControls, MonthField, SelectField, TagsField, TextField } from './fields'
import { move, removeAt, replaceAt, useBlockEditor, useProfileState, type BlockEditor } from './editor'
import { FoldAllButton, FoldItem } from './fold'
import { useListFolding, type ListFolding } from './folding'
import { codeOptions } from '@/lib/codes'
import { portalLang } from '@/lib/i18n'
import {
  PRESENT,
  localizedLabel,
  skillNames,
  splitLocalized,
  CREDENTIAL_KINDS,
  type Certification,
  type CredentialKind,
  type Education,
  type ExtraItem,
  type ExtraSection,
  type Localized,
  type LocalizedText,
  type ProfileData,
  type Project,
} from './types'

/** «Desplegar todo» (si hay algo) y «Añadir…»: la cabecera de cada lista. */
function ListActions<T extends { id?: string }>({
  folding,
  count,
  addLabel,
  onAdd,
}: {
  folding: ListFolding<T>
  count: number
  addLabel: string
  onAdd: () => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {count > 0 && <FoldAllButton allOpen={folding.allOpen} onClick={folding.toggleAll} />}
      <Button type="button" size="sm" variant="outline" onClick={onAdd}>
        <PlusIcon /> {addLabel}
      </Button>
    </div>
  )
}

/** Un elemento de la lista, plegado tras su cabecera, con subir, bajar y borrar. */
function Item<T extends { id?: string }>({
  block,
  folding,
  item,
  index,
  label,
  summary,
  icon,
  children,
}: {
  block: BlockEditor<T[]>
  folding: ListFolding<T>
  item: T
  index: number
  label: string
  summary?: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <FoldItem
      label={label}
      title={label}
      summary={summary}
      icon={icon}
      open={folding.isOpen(item, index)}
      onOpenChange={(open) => folding.setOpen(item, index, open)}
      controls={
        <ItemControls
          label={label}
          index={index}
          count={block.draft.length}
          onMove={(delta) => block.update((d) => move(d, index, delta))}
          onRemove={() => block.update((d) => removeAt(d, index))}
        />
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </FoldItem>
  )
}

/** Las partes que haya de un resumen, separadas por « · ». */
const summarize = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ')

/** «2019-09 – 2023-06», con «Actualidad» si sigue. */
const period = (start: string | null | undefined, end: string | null | undefined, present: string) =>
  [start, end === PRESENT ? present : end].filter(Boolean).join(' – ')

const readProjects = (p: ProfileData): Project[] => p.projects ?? []
const writeProjects = (d: Project[]) => ({ projects: d })

export function ProjectsBlock() {
  const { t } = useTranslation('profileEditor')
  const { profile } = useProfileState()
  const block = useBlockEditor('projects', readProjects, writeProjects)
  const folding = useListFolding(block, 'projects')
  const err = (path: string) => block.errors.get(path)
  const set = (i: number, change: Partial<Project>) => block.update((d) => replaceAt(d, i, { ...d[i], ...change }))
  return (
    <Block
      id="projects"
      title={t('blocks.projects.title')}
      hint={t('blocks.projects.hint')}
      actions={
        <ListActions
          folding={folding}
          count={block.draft.length}
          addLabel={t('blocks.projects.add')}
          onAdd={() => {
            folding.openNew(block.draft.length)
            block.update((d) => [...d, { name: '', text: '', skills: [] }])
          }}
        />
      }
    >
      {block.draft.map((prj, i) => (
        <Item
          key={folding.keyOf(prj, i)}
          block={block}
          folding={folding}
          item={prj}
          index={i}
          label={prj.name || t('blocks.projects.untitled')}
          summary={summarize(prj.date, (prj.skills ?? []).slice(0, 4).join(', '))}
          icon={<FolderSimpleIcon weight="duotone" />}
        >
          <TextField label={t('fields.projectName')} value={prj.name} error={err(`projects.${i}.name`)} onChange={(v) => set(i, { name: v })} />
          <MonthField label={t('fields.date')} value={prj.date} error={err(`projects.${i}.date`)} onChange={(v) => set(i, { date: v })} />
          <TextField className="sm:col-span-2" multiline label={t('fields.description')} value={prj.text} error={err(`projects.${i}.text`)} onChange={(v) => set(i, { text: v })} />
          <TextField label={t('fields.url')} type="url" value={prj.url} error={err(`projects.${i}.url`)} onChange={(v) => set(i, { url: v })} />
          <TextField label={t('fields.source')} type="url" value={prj.source} error={err(`projects.${i}.source`)} onChange={(v) => set(i, { source: v })} />
          <TagsField
            className="sm:col-span-2"
            label={t('fields.skills')}
            hint={t('fields.skillsHint')}
            value={prj.skills}
            suggestions={skillNames(profile)}
            error={[...block.errors].find(([k]) => k.startsWith(`projects.${i}.skills`))?.[1]}
            onChange={(v) => set(i, { skills: v })}
          />
          <CheckField label={t('fields.nda')} checked={Boolean(prj.nda)} onChange={(v) => set(i, { nda: v })} />
        </Item>
      ))}
      <BlockActions block={block} />
    </Block>
  )
}

/** Los dos campos de un texto por idioma (fase 49.5). Al tocar uno, el texto pasa a `{es, en}`, sin
 * el idioma que quede vacío. Un error del título sale en el campo del idioma del portal. */
function LocalizedFields({
  labels,
  value,
  error,
  onChange,
}: {
  labels: { es: string; en: string }
  value: LocalizedText
  error?: string
  onChange: (value: Localized) => void
}) {
  const lang = portalLang()
  const both = splitLocalized(value, lang)
  const change = (next: { es: string; en: string }) =>
    onChange(Object.fromEntries(Object.entries(next).filter(([, v]) => v.trim() !== '')))
  return (
    <>
      <TextField label={labels.es} value={both.es} error={lang === 'es' ? error : undefined} onChange={(v) => change({ ...both, es: v })} />
      <TextField label={labels.en} value={both.en} error={lang === 'en' ? error : undefined} onChange={(v) => change({ ...both, en: v })} />
    </>
  )
}

const readEducation = (p: ProfileData): Education[] => p.education ?? []
const writeEducation = (d: Education[]) => ({ education: d })

export function EducationBlock() {
  const { t } = useTranslation('profileEditor')
  const block = useBlockEditor('education', readEducation, writeEducation)
  const folding = useListFolding(block, 'education')
  const err = (path: string) => block.errors.get(path)
  const set = (i: number, change: Partial<Education>) => block.update((d) => replaceAt(d, i, { ...d[i], ...change }))
  return (
    <Block
      id="education"
      title={t('blocks.education.title')}
      actions={
        <ListActions
          folding={folding}
          count={block.draft.length}
          addLabel={t('blocks.education.add')}
          onAdd={() => {
            folding.openNew(block.draft.length)
            block.update((d) => [...d, { title: '', center: '' }])
          }}
        />
      }
    >
      {block.draft.map((edu, i) => (
        <Item
          key={folding.keyOf(edu, i)}
          block={block}
          folding={folding}
          item={edu}
          index={i}
          label={localizedLabel(edu.title) || t('blocks.education.untitled')}
          summary={summarize(edu.center, period(edu.start, edu.end, t('fields.present')))}
          icon={<GraduationCapIcon weight="duotone" />}
        >
          <LocalizedFields
            labels={{ es: t('fields.degreeEs'), en: t('fields.degreeEn') }}
            value={edu.title}
            error={err(`education.${i}.title`)}
            onChange={(v) => set(i, { title: v })}
          />
          <TextField label={t('fields.center')} value={edu.center} error={err(`education.${i}.center`)} onChange={(v) => set(i, { center: v })} />
          <MonthField label={t('fields.start')} value={edu.start} error={err(`education.${i}.start`)} onChange={(v) => set(i, { start: v })} />
          <MonthField label={t('fields.end')} allowPresent value={edu.end} error={err(`education.${i}.end`) ?? err(`education.${i}`)} onChange={(v) => set(i, { end: v })} />
        </Item>
      ))}
      <BlockActions block={block} />
    </Block>
  )
}

const readCertifications = (p: ProfileData): Certification[] => p.certifications ?? []
const writeCertifications = (d: Certification[]) => ({ certifications: d })

/** Cambia el tipo; sin número ni país donde no se usan (una certificación no lleva número). */
function credentialKind(kind: CredentialKind, cert: Certification): Partial<Certification> {
  return {
    kind: kind === 'certification' ? null : kind,
    number: kind === 'certification' ? null : cert.number,
    country: kind === 'registration' ? cert.country : null,
  }
}

export function CertificationsBlock() {
  const { t, i18n } = useTranslation('profileEditor')
  const block = useBlockEditor('certifications', readCertifications, writeCertifications)
  const folding = useListFolding(block, 'certifications')
  const err = (path: string) => block.errors.get(path)
  const set = (i: number, change: Partial<Certification>) => block.update((d) => replaceAt(d, i, { ...d[i], ...change }))
  return (
    <Block
      id="certifications"
      title={t('blocks.certifications.title')}
      actions={
        <ListActions
          folding={folding}
          count={block.draft.length}
          addLabel={t('blocks.certifications.add')}
          onAdd={() => {
            folding.openNew(block.draft.length)
            block.update((d) => [...d, { name: '' }])
          }}
        />
      }
    >
      {block.draft.map((cert, i) => (
        <Item
          key={folding.keyOf(cert, i)}
          block={block}
          folding={folding}
          item={cert}
          index={i}
          label={localizedLabel(cert.name) || t('blocks.certifications.untitled')}
          summary={summarize(cert.issuer, cert.date)}
          icon={<CertificateIcon weight="duotone" />}
        >
          <LocalizedFields
            labels={{ es: t('fields.certNameEs'), en: t('fields.certNameEn') }}
            value={cert.name}
            error={err(`certifications.${i}.name`)}
            onChange={(v) => set(i, { name: v })}
          />
          <SelectField
            label={t('fields.credentialKind')}
            value={cert.kind ?? 'certification'}
            options={CREDENTIAL_KINDS.map((k) => ({ value: k, label: t(`credentialKinds.${k}`) }))}
            error={err(`certifications.${i}.kind`)}
            onChange={(v) => set(i, credentialKind(v as CredentialKind, cert))}
          />
          <TextField label={t('fields.issuer')} hint={cert.kind === 'registration' ? t('fields.issuerRegistrationHint') : undefined} value={cert.issuer} onChange={(v) => set(i, { issuer: v })} />
          {cert.kind === 'registration' || cert.kind === 'license' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t('fields.credentialNumber')}
                hint={t('fields.credentialNumberHint')}
                value={cert.number}
                error={err(`certifications.${i}.number`)}
                onChange={(v) => set(i, { number: v || null })}
              />
              {cert.kind === 'registration' && (
                <SelectField
                  label={t('fields.credentialCountry')}
                  value={cert.country ?? ''}
                  options={[{ value: '', label: t('fields.noCountry') }, ...codeOptions('region', i18n.language).map((o) => ({ value: o.code, label: o.name }))]}
                  error={err(`certifications.${i}.country`)}
                  onChange={(v) => set(i, { country: v || null })}
                />
              )}
            </div>
          ) : null}
          <MonthField label={t('fields.date')} value={cert.date} error={err(`certifications.${i}.date`)} onChange={(v) => set(i, { date: v })} />
          <TextField label={t('fields.verifyUrl')} type="url" value={cert.source} error={err(`certifications.${i}.source`)} onChange={(v) => set(i, { source: v })} />
        </Item>
      ))}
      <BlockActions block={block} />
    </Block>
  )
}

const readExtras = (p: ProfileData): ExtraSection[] => p.extra_sections ?? []
const writeExtras = (d: ExtraSection[]) => ({ extra_sections: d })

export function ExtraSectionsBlock() {
  const { t } = useTranslation('profileEditor')
  const block = useBlockEditor('extra_sections', readExtras, writeExtras)
  const folding = useListFolding(block, 'extra_sections')
  const err = (path: string) => block.errors.get(path)
  const set = (i: number, change: Partial<ExtraSection>) => block.update((d) => replaceAt(d, i, { ...d[i], ...change }))
  const setItem = (i: number, j: number, change: Partial<ExtraItem>) =>
    block.update((d) => replaceAt(d, i, { ...d[i], items: replaceAt(d[i].items, j, { ...d[i].items[j], ...change }) }))
  return (
    <Block
      id="extra_sections"
      title={t('blocks.extra.title')}
      hint={t('blocks.extra.hint')}
      actions={
        <ListActions
          folding={folding}
          count={block.draft.length}
          addLabel={t('blocks.extra.add')}
          onAdd={() => {
            folding.openNew(block.draft.length)
            block.update((d) => [...d, { title: { es: '', en: '' }, items: [{ text: '' }] }])
          }}
        />
      }
    >
      {block.draft.map((sec, i) => (
        <Item
          key={folding.keyOf(sec, i)}
          block={block}
          folding={folding}
          item={sec}
          index={i}
          label={sec.title.es || sec.title.en || t('blocks.extra.untitled')}
          summary={t('fold.items', { count: sec.items.length })}
          icon={<ListBulletsIcon weight="duotone" />}
        >
          <TextField label={t('fields.titleEs')} value={sec.title.es} error={err(`extra_sections.${i}.title`)} onChange={(v) => set(i, { title: { ...sec.title, es: v } })} />
          <TextField label={t('fields.titleEn')} value={sec.title.en} onChange={(v) => set(i, { title: { ...sec.title, en: v } })} />
          {sec.items.map((item, j) => (
            <div key={item.id ?? `new-${j}`} className="grid gap-3 rounded-md bg-muted/40 p-3 sm:col-span-2 sm:grid-cols-[1fr_auto_auto]">
              <TextField label={t('fields.item')} value={item.text} error={err(`extra_sections.${i}.items.${j}.text`)} onChange={(v) => setItem(i, j, { text: v })} />
              <MonthField label={t('fields.date')} value={item.date} onChange={(v) => setItem(i, j, { date: v })} />
              <ItemControls
                label={item.text || t('fields.item')}
                index={j}
                count={sec.items.length}
                onMove={(delta) => set(i, { items: move(sec.items, j, delta) })}
                onRemove={() => set(i, { items: removeAt(sec.items, j) })}
              />
            </div>
          ))}
          <Button type="button" size="sm" variant="ghost" className="justify-self-start" onClick={() => set(i, { items: [...sec.items, { text: '' }] })}>
            <PlusIcon /> {t('blocks.extra.addItem')}
          </Button>
        </Item>
      ))}
      <BlockActions block={block} />
    </Block>
  )
}
