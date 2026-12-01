/**
 * Fase 52.2: lo que el fichero del perfil tiene de raro, arriba en «Mi perfil».
 *
 * - El perfil de ejemplo (la candidata ficticia que dejaba `cai profile init`): no es de nadie, así
 *   que se sustituye por uno nuevo con un clic (la app guarda una copia).
 * - Un fichero cambiado fuera de «Mi perfil» y sin importar: «Importarlo» lo hace la app, sin
 *   terminal.
 * - Un perfil propio que aún trae datos del de ejemplo: la lista de dónde, para cambiarlos.
 */
import { useTranslation } from 'react-i18next'
import { ArrowsClockwiseIcon, DownloadSimpleIcon, WarningIcon } from '@phosphor-icons/react'
import { useImportProfileFile, useRemoveExampleProfile, type EditableProfile } from '@/api/queries'
import { BusyLabel } from '@/components/StableLabel'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/errors'
import { exampleSections } from './exampleSections'

const BOX = 'grid gap-3 rounded-lg border px-4 py-3 text-sm'
const WARNING = `${BOX} border-warning-border bg-warning text-warning-foreground`

function ExampleList({ fields }: { fields: string[] }) {
  const { t } = useTranslation('profile', { keyPrefix: 'stateNotice' })
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {exampleSections(fields).map(({ section, count }) => (
        <li key={section}>{t('sectionCount', { section: t(`sections.${section}`), count })}</li>
      ))}
    </ul>
  )
}

export function ProfileStateNotice({ state }: { state: EditableProfile }) {
  const { t } = useTranslation('profile', { keyPrefix: 'stateNotice' })
  const remove = useRemoveExampleProfile()
  const importFile = useImportProfileFile()

  if (state.state === 'example') {
    return (
      <section role="status" aria-labelledby="profile-example-title" className={WARNING}>
        <p id="profile-example-title" className="flex items-center gap-2 font-medium">
          <WarningIcon weight="fill" />
          {t('exampleTitle')}
        </p>
        <p>{t('exampleBody')}</p>
        {remove.error != null && <p role="alert">{errorMessage(remove.error)}</p>}
        <div>
          <Button type="button" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(state.file_hash)}>
            <ArrowsClockwiseIcon />
            <BusyLabel busy={remove.isPending} busyText={t('replacing')} text={t('replace')} />
          </Button>
        </div>
      </section>
    )
  }

  const pending = state.state === 'not_imported'
  const fields = state.example_fields ?? []
  const mixed = fields.length > 0
  if (!pending && !mixed) return null
  return (
    <div className="grid gap-3">
      {pending && (
        <section role="status" aria-labelledby="profile-pending-title" className={`${BOX} border-border bg-muted/40`}>
          <p id="profile-pending-title" className="font-medium">
            {t('pendingTitle')}
          </p>
          <p className="text-muted-foreground">{t('pendingBody')}</p>
          {importFile.error != null && (
            <p role="alert" className="text-destructive">
              {errorMessage(importFile.error)}
            </p>
          )}
          <div>
            <Button
              type="button"
              size="sm"
              disabled={importFile.isPending}
              onClick={() => importFile.mutate(state.file_hash)}
            >
              <DownloadSimpleIcon />
              <BusyLabel busy={importFile.isPending} busyText={t('importing')} text={t('import')} />
            </Button>
          </div>
        </section>
      )}
      {mixed && (
        <section role="status" aria-labelledby="profile-mixed-title" className={WARNING}>
          <p id="profile-mixed-title" className="flex items-center gap-2 font-medium">
            <WarningIcon weight="fill" />
            {t('mixedTitle')}
          </p>
          <p>{t('mixedBody')}</p>
          <ExampleList fields={fields} />
        </section>
      )}
    </div>
  )
}
