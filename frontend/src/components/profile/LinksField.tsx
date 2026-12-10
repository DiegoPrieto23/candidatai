import { PlusIcon, TrashIcon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { CheckField, SelectField, TextField } from './fields'
import { LINK_KINDS, type LinkKind, type ProfileLink } from './types'

/** Como en el perfil: hasta 8 enlaces. */
const MAX_LINKS = 8

/**
 * Los enlaces más allá de LinkedIn y GitHub (fase 55.4): portfolio, web, Behance, la ficha del
 * colegio… Salen en el contacto del CV salvo que se desmarque «En el CV».
 */
export function LinksField({
  value,
  onChange,
  error,
}: {
  value: ProfileLink[]
  onChange: (value: ProfileLink[]) => void
  error: (path: string) => string | undefined
}) {
  const { t } = useTranslation('profileEditor')
  const set = (i: number, change: Partial<ProfileLink>) => onChange(value.map((link, j) => (j === i ? { ...link, ...change } : link)))
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-sm font-medium">{t('links.title')}</legend>
      <p className="text-xs text-muted-foreground">{t('links.hint')}</p>
      {value.map((link, i) => (
        <div
          key={i}
          role="group"
          aria-label={t('links.item', { n: i + 1 })}
          className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
        >
          <SelectField
            label={t('links.kind')}
            value={link.kind}
            options={LINK_KINDS.map((k) => ({ value: k, label: t(`links.kinds.${k}`) }))}
            error={error(`personal.links.${i}.kind`)}
            onChange={(v) => set(i, { kind: v as LinkKind, label: v === 'other' ? link.label : null })}
          />
          <TextField label={t('links.url')} type="url" placeholder="https://" value={link.url} error={error(`personal.links.${i}.url`)} onChange={(v) => set(i, { url: v })} />
          {link.kind === 'other' && (
            <TextField label={t('links.label')} value={link.label} error={error(`personal.links.${i}.label`)} onChange={(v) => set(i, { label: v || null })} />
          )}
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <CheckField label={t('links.inCv')} checked={!link.hide_in_cv} onChange={(checked) => set(i, { hide_in_cv: !checked })} />
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <TrashIcon aria-hidden /> {t('links.remove')}
            </Button>
          </div>
        </div>
      ))}
      {value.length < MAX_LINKS && (
        <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => onChange([...value, { kind: 'portfolio', url: '' }])}>
          <PlusIcon aria-hidden /> {t('links.add')}
        </Button>
      )}
    </fieldset>
  )
}
