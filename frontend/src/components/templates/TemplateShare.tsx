/**
 * Exportar e importar plantillas (fase 57.9a). Exportar comprueba antes que la plantilla no lleva
 * datos personales; si los lleva, dice dónde y no la exporta, y si lleva imágenes las enseña para
 * mirarlas antes de compartirla. Importar abre el fichero, enseña la comprobación y la vista previa
 * con la candidata de ejemplo, y solo la añade con «Añadir la plantilla».
 */
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircleIcon, UploadSimpleIcon, WarningIcon, XCircleIcon } from '@phosphor-icons/react'
import { fileUrls, type Schemas } from '@/api/client'
import {
  useAcceptTemplateImport,
  useCancelTemplateImport,
  useStageTemplateImport,
  type TemplateImportPreview,
} from '@/api/queries'
import { InlineCode } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errorMessage } from '@/lib/errors'
import { downloadTemplate } from '@/lib/templateExport'

type ExportCheck = Schemas['ExportCheck']

/** Lo que impide exportar (datos personales) o lo que conviene mirar antes (imágenes). */
export function ExportDialog({ name, check, onClose }: { name: string; check: ExportCheck | null; onClose: () => void }) {
  const { t } = useTranslation('templates', { keyPrefix: 'share' })
  const blocked = check ? !check.ok : false
  return (
    <Dialog open={check !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(blocked ? 'blockedTitle' : 'imagesTitle', { name })}</DialogTitle>
          <DialogDescription>{t(blocked ? 'blockedBody' : 'imagesBody')}</DialogDescription>
        </DialogHeader>
        {check && blocked && (
          <ul aria-label={t('personalData')} className="space-y-1 text-sm">
            {check.personal_data.map((finding) => (
              <li key={`${finding.file}-${finding.what}`} className="flex items-center gap-2">
                <XCircleIcon className="size-4 shrink-0 text-destructive" aria-hidden />
                {t(`what.${finding.what}` as never)} · <InlineCode text={`\`${finding.file}\``} />
              </li>
            ))}
          </ul>
        )}
        {check && !blocked && (
          <ul aria-label={t('images')} className="space-y-1 text-sm">
            {check.images.map((image) => (
              <li key={image}>
                <InlineCode text={`\`${image}\``} />
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t(blocked ? 'close' : 'cancel')}
          </Button>
          {check && !blocked && (
            <Button
              type="button"
              onClick={() => {
                downloadTemplate(check.template_id)
                onClose()
              }}
            >
              {t('exportAnyway')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ImportDialog({ staged, onClose }: { staged: TemplateImportPreview | null; onClose: (added: string | null) => void }) {
  const { t } = useTranslation('templates', { keyPrefix: 'share' })
  const accept = useAcceptTemplateImport()
  const cancel = useCancelTemplateImport()
  const [name, setName] = useState<string | null>(null)
  const close = () => {
    if (staged) cancel.mutate(staged.token)
    setName(null)
    accept.reset()
    onClose(null)
  }
  return (
    <Dialog open={staged !== null} onOpenChange={(open) => !open && close()}>
      {staged && (
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('importTitle', { name: staged.name })}</DialogTitle>
            <DialogDescription>
              {t('importMeta', {
                engine: staged.engine === 'html' ? t('engineHtml') : t('engineDocx'),
                count: staged.columns,
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-[11rem_minmax(0,1fr)] gap-5">
            <div className="aspect-[210/297] overflow-hidden rounded-md border bg-white">
              {staged.has_preview ? (
                <img
                  src={fileUrls.templateImportPreview(staged.token)}
                  alt={t('importPreview', { name: staged.name })}
                  className="size-full object-cover object-top"
                />
              ) : (
                <div className="grid size-full place-items-center p-3 text-center text-xs text-muted-foreground">
                  {t('noPreview')}
                </div>
              )}
            </div>
            <div className="min-w-0 space-y-3">
              <h3 className="text-sm font-semibold">{t('checkTitle')}</h3>
              {staged.valid ? (
                <p className="flex items-center gap-2 text-sm text-success">
                  <CheckCircleIcon className="size-4 shrink-0" aria-hidden />
                  {t('valid')}
                </p>
              ) : (
                <ul aria-label={t('issues')} className="space-y-1 text-sm">
                  {staged.issues.map((issue) => (
                    <li key={`${issue.field}-${issue.reason}`} className="flex gap-2">
                      <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                      <span className="min-w-0 break-words">
                        <InlineCode text={`\`${issue.field}\``} />: {issue.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {staged.warnings.map((warning) => (
                <p key={warning} className="flex gap-2 text-sm text-warning-foreground">
                  <WarningIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {warning}
                </p>
              ))}
              {staged.valid && (
                <div className="space-y-1.5">
                  <Label htmlFor="import-template-name">{t('nameLabel')}</Label>
                  <Input
                    id="import-template-name"
                    value={name ?? staged.name}
                    maxLength={80}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
              )}
              {staged.renamed && <p className="text-xs text-muted-foreground">{t('renamed', { id: staged.template_id })}</p>}
              {accept.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {errorMessage(accept.error)}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={!staged.valid || accept.isPending}
              onClick={() =>
                accept.mutate(
                  {
                    token: staged.token,
                    name: (name ?? staged.name).trim() || undefined,
                  },
                  {
                    onSuccess: (result) => {
                      setName(null)
                      onClose(result.template_id)
                    },
                  },
                )
              }
            >
              {t('add')}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
}

/** «Importar una plantilla»: elige el fichero, lo comprueba y abre el diálogo con el resultado. */
export function ImportTemplateButton({ onAdded }: { onAdded?: (templateId: string) => void }) {
  const { t } = useTranslation('templates', { keyPrefix: 'share' })
  const input = useRef<HTMLInputElement>(null)
  const stage = useStageTemplateImport()
  const [staged, setStaged] = useState<TemplateImportPreview | null>(null)
  return (
    <div className="flex flex-col items-end gap-1">
      <input
        ref={input}
        type="file"
        accept=".cai-template,application/zip"
        className="sr-only"
        aria-label={t('chooseFile')}
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) stage.mutate(file, { onSuccess: setStaged })
        }}
      />
      <Button type="button" variant="outline" disabled={stage.isPending} onClick={() => input.current?.click()}>
        <UploadSimpleIcon aria-hidden />
        {stage.isPending ? t('checking') : t('import')}
      </Button>
      {stage.isError && (
        <p role="alert" className="max-w-sm text-right text-sm text-destructive">
          {errorMessage(stage.error)}
        </p>
      )}
      <ImportDialog
        staged={staged}
        onClose={(added) => {
          setStaged(null)
          stage.reset()
          if (added) onAdded?.(added)
        }}
      />
    </div>
  )
}
