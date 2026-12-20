import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  ColumnsIcon,
  CopyIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  ImageIcon,
  SlidersHorizontalIcon,
  PencilSimpleIcon,
  StarIcon,
  TrashIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react'
import { fileUrls, type TemplateInfo } from '@/api/client'
import {
  useCheckTemplateExport,
  useDefaultTemplate,
  useDeleteTemplate,
  useDuplicateTemplate,
  useHiddenTemplates,
  useRenameTemplate,
  useRestoreTemplate,
  useSetDefaultTemplate,
  useTemplates,
} from '@/api/queries'
import { MyCv } from '@/components/MyCv'
import { BusyLabel } from '@/components/StableLabel'
import { ErrorState, InlineCode } from '@/components/States'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { ExportDialog, ImportTemplateButton } from '@/components/templates/TemplateShare'
import { TemplateStyleDialog } from '@/components/templates/TemplateStyleDialog'
import { downloadTemplate } from '@/lib/templateExport'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { useTemplateText } from '@/lib/templateText'

/** La plantilla recién creada (duplicada o importada): su tarjeta se ve y abre el renombrado. */
const FreshTemplate = createContext<{
  fresh: string | null
  setFresh: (id: string | null) => void
  /** Fase 57.9b: abre el editor de ajustes de una plantilla. */
  setAdjusting: (id: string | null) => void
}>({
  fresh: null,
  setFresh: () => {},
  setAdjusting: () => {},
})

function Tag({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return (
    <li
      className={cn(
        'rounded-md px-2 py-1 text-[0.75rem] leading-none',
        strong
          ? 'bg-accent font-medium text-accent-foreground ring-1 ring-primary/15 ring-inset'
          : 'text-foreground/80 ring-1 ring-input ring-inset',
      )}
    >
      {children}
    </li>
  )
}

function Thumbnail({ src, alt }: { src: string; alt: string }) {
  return (
    <a href={src} target="_blank" rel="noopener noreferrer">
      <img src={src} alt={alt} loading="lazy" className="size-full object-cover object-top" />
    </a>
  )
}

/** Plantilla creada desde un CV: el original y cómo queda la plantilla, uno al lado del otro. */
function OriginalAndTemplate({ template }: { template: TemplateInfo }) {
  const { t } = useTranslation('templates')
  const text = useTemplateText()
  const recreated = template.engine === 'html' ? t('recreation') : t('template')
  return (
    <div className="grid size-full grid-cols-2 gap-px bg-border" aria-label={t('originalAndRecreation')}>
      {[
        { label: t('original'), src: fileUrls.templateSource(template.id) },
        { label: recreated, src: template.has_preview ? fileUrls.templatePreview(template.id, template.preview_version) : null },
      ].map(({ label, src }) => (
        <figure key={label} className="relative min-w-0 bg-white">
          {src ? (
            <Thumbnail src={src} alt={t('ofName', { label, name: text.name(template) })} />
          ) : (
            <span className="grid size-full place-items-center text-muted-foreground">
              <ImageIcon className="size-5" />
            </span>
          )}
          <figcaption className="absolute top-1.5 left-1.5 rounded bg-background/90 px-1.5 py-0.5 text-[0.7rem] font-medium shadow-sm">
            {label}
          </figcaption>
        </figure>
      ))}
    </div>
  )
}

/** El nombre de la plantilla; en las tuyas, con el lápiz para cambiarlo. */
function TemplateName({ template }: { template: TemplateInfo }) {
  const { t } = useTranslation('templates', { keyPrefix: 'actions' })
  const text = useTemplateText()
  const rename = useRenameTemplate()
  const name = text.name(template)
  const { fresh, setFresh } = useContext(FreshTemplate)
  const [draft, setDraft] = useState<string | null>(fresh === template.id ? name : null)
  useEffect(() => {
    if (fresh === template.id) setFresh(null)
  }, [fresh, template.id, setFresh])
  const save = (event: FormEvent) => {
    event.preventDefault()
    const value = (draft ?? '').trim()
    if (!value || value === name) return setDraft(null)
    rename.mutate({ templateId: template.id, name: value }, { onSuccess: () => setDraft(null) })
  }
  if (draft === null) {
    return (
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 font-semibold tracking-tight break-words">{name}</h2>
        {template.editable && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-mt-1 -mr-1 shrink-0"
            aria-label={t('rename', { name })}
            onClick={() => setDraft(name)}
          >
            <PencilSimpleIcon />
          </Button>
        )}
      </div>
    )
  }
  return (
    <form onSubmit={save} className="space-y-1">
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          value={draft}
          maxLength={80}
          aria-label={t('nameLabel')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setDraft(null)
          }}
          className="h-8"
        />
        <Button type="submit" variant="ghost" size="icon-sm" disabled={rename.isPending} aria-label={t('saveName')}>
          <CheckIcon />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('cancel')} onClick={() => setDraft(null)}>
          <XIcon />
        </Button>
      </div>
      {rename.isError && (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage(rename.error)}
        </p>
      )}
    </form>
  )
}

/**
 * Usar por defecto y eliminar, en todas. Eliminar una tuya la borra; una de la app se quita de tu lista
 * (no se borra del programa) y se restaura desde «Plantillas eliminadas».
 */
function TemplateActions({ template, isDefault }: { template: TemplateInfo; isDefault: boolean }) {
  const { t } = useTranslation('templates', { keyPrefix: 'actions' })
  const text = useTemplateText()
  const { t: ts } = useTranslation('templates', { keyPrefix: 'share' })
  const setDefault = useSetDefaultTemplate()
  const remove = useDeleteTemplate()
  const duplicate = useDuplicateTemplate()
  const exportCheck = useCheckTemplateExport()
  const { setFresh, setAdjusting } = useContext(FreshTemplate)
  const [confirming, setConfirming] = useState(false)
  const [exportReview, setExportReview] = useState<Parameters<typeof ExportDialog>[0]['check']>(null)
  const conflicts = setDefault.data?.conflicts ?? []
  const name = text.name(template)
  // Sin datos personales ni imágenes, se descarga sin más; si no, el diálogo dice qué mirar.
  const exportIt = () =>
    exportCheck.mutate(template.id, {
      onSuccess: (check) => {
        if (check.ok && check.images.length === 0) downloadTemplate(template.id)
        else setExportReview(check)
      },
    })
  const actionError = duplicate.error ?? exportCheck.error
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {isDefault ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
            <StarIcon weight="fill" /> {t('default')}
          </span>
        ) : (
          <Button size="xs" variant="outline" onClick={() => setDefault.mutate(template.id)} disabled={setDefault.isPending}>
            <StarIcon /> <BusyLabel busy={setDefault.isPending} busyText={t('saving')} text={t('useDefault')} />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={ts('menu', { name })}>
              <DotsThreeIcon weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {/* Una de la app se duplica antes de ajustarla: el editor abre la copia. */}
            <DropdownMenuItem
              disabled={duplicate.isPending}
              onSelect={() =>
                template.editable
                  ? setAdjusting(template.id)
                  : duplicate.mutate(
                      { templateId: template.id, name: ts('copyName', { name }) },
                      { onSuccess: (result) => setAdjusting(result.template_id) },
                    )
              }
            >
              <SlidersHorizontalIcon /> {template.editable ? ts('adjust') : ts('duplicateToAdjust')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={duplicate.isPending}
              onSelect={() =>
                duplicate.mutate(
                  { templateId: template.id, name: ts('copyName', { name }) },
                  { onSuccess: (result) => setFresh(result.template_id) },
                )
              }
            >
              <CopyIcon /> {ts('duplicate')}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={exportCheck.isPending} onSelect={exportIt}>
              <DownloadSimpleIcon /> {ts('export')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirming(true)}>
              <TrashIcon /> {t('delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(actionError)}
        </p>
      )}
      <ExportDialog name={name} check={exportReview} onClose={() => setExportReview(null)} />
      {setDefault.isError && (
        <p role="alert" className="text-sm text-destructive">
          <InlineCode text={errorMessage(setDefault.error)} />
        </p>
      )}
      {conflicts.length > 0 && (
        <ul aria-label={t('conflicts')} className="space-y-1 text-xs text-muted-foreground">
          {conflicts.map((conflict) => (
            <li key={conflict}>
              <InlineCode text={conflict} />
            </li>
          ))}
        </ul>
      )}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(template.editable ? 'confirmTitle' : 'confirmTitleBuiltin', { name })}</DialogTitle>
            <DialogDescription>
              {template.editable
                ? isDefault
                  ? t('confirmDefault')
                  : t('confirmBody')
                : isDefault
                  ? t('confirmBuiltinDefault')
                  : t('confirmBuiltin')}
            </DialogDescription>
          </DialogHeader>
          {remove.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(remove.error)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate(template.id, { onSuccess: () => setConfirming(false) })}
            >
              {t('confirmDelete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** El original y la plantilla, en grande: útil justo después de importarla, no siempre a la vista. */
function CompareWithOriginal({ template }: { template: TemplateInfo }) {
  const { t } = useTranslation('templates')
  const text = useTemplateText()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" size="xs" variant="outline" className="self-start" onClick={() => setOpen(true)}>
        <ColumnsIcon /> {t('compare')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{text.name(template)}</DialogTitle>
            <DialogDescription>{t('compareHint')}</DialogDescription>
          </DialogHeader>
          <div className="aspect-[420/297] overflow-hidden rounded-lg border">
            <OriginalAndTemplate template={template} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function TemplateCard({ template, isDefault }: { template: TemplateInfo; isDefault: boolean }) {
  const { t } = useTranslation('templates')
  const text = useTemplateText()
  const columns = t('columns', { count: template.columns })
  const { fresh } = useContext(FreshTemplate)
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (fresh === template.id) card.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [fresh, template.id])
  return (
    <article ref={card} aria-label={text.name(template)} className="flex flex-col overflow-hidden rounded-xl border bg-card">
      <div className="aspect-[210/297] border-b bg-white">
        {template.has_preview ? (
          <a href={fileUrls.templatePreview(template.id, template.preview_version)} target="_blank" rel="noopener noreferrer">
            <img
              src={fileUrls.templatePreview(template.id, template.preview_version)}
              alt={t('previewOf', { name: text.name(template) })}
              loading="lazy"
              className="size-full object-cover object-top"
            />
          </a>
        ) : template.has_source_preview ? (
          <Thumbnail src={fileUrls.templateSource(template.id)} alt={t('ofName', { label: t('original'), name: text.name(template) })} />
        ) : (
          <div className="grid size-full place-items-center text-sm text-muted-foreground">
            <span className="flex flex-col items-center gap-2">
              <ImageIcon className="size-6" />
              {t('noPreview')}
            </span>
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <TemplateName template={template} />
        {template.has_source_preview && template.has_preview && <CompareWithOriginal template={template} />}
        {template.description && (
          <p className="text-sm leading-relaxed text-foreground/80">{text.description(template)}</p>
        )}
        <ul className="mt-auto flex flex-wrap gap-1.5" aria-label={t('features')}>
          <Tag strong={template.ats_friendly}>{template.ats_friendly ? t('ats') : t('notAts')}</Tag>
          <Tag>{template.photo_supported ? t('withPhoto') : t('noPhoto')}</Tag>
          <Tag>{columns}</Tag>
          <Tag>{template.engine === 'html' ? t('pdfOnly') : t('pdfAndWord')}</Tag>
          {template.accent_colors && <Tag>{t('colors', { count: template.accent_colors.choices.length })}</Tag>}
          <Tag>{template.from_user_cv ? t('yourCv') : template.origin === 'builtin' ? t('builtin') : t('yours')}</Tag>
        </ul>
        <TemplateActions template={template} isDefault={isDefault} />
      </div>
    </article>
  )
}

/** Las de la app que eliminaste de tu lista, con su botón para restaurarlas. */
function HiddenTemplates() {
  const { t } = useTranslation('templates')
  const text = useTemplateText()
  const hidden = useHiddenTemplates()
  const restore = useRestoreTemplate()
  const items = hidden.data ?? []
  if (items.length === 0) return null
  return (
    <section aria-label={t('hidden.label')} className="rounded-xl border border-dashed p-5">
      <h2 className="font-semibold tracking-tight">{t('hidden.title', { count: items.length })}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t('hidden.intro')}</p>
      <ul className="mt-3 divide-y text-sm">
        {items.map((template) => {
          const name = text.name(template)
          return (
            <li key={template.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate font-medium">{name}</span>
              <Button
                size="xs"
                variant="outline"
                aria-label={t('hidden.restoreAria', { name })}
                disabled={restore.isPending}
                onClick={() => restore.mutate(template.id)}
              >
                <ArrowCounterClockwiseIcon /> {t('hidden.restore')}
              </Button>
            </li>
          )
        })}
      </ul>
      {restore.isError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {errorMessage(restore.error)}
        </p>
      )}
    </section>
  )
}

export function TemplatesPage() {
  const { t } = useTranslation('templates')
  const { data, isPending, isError, error, refetch } = useTemplates()
  const defaultTemplate = useDefaultTemplate()
  const [fresh, setFresh] = useState<string | null>(null)
  const [adjusting, setAdjusting] = useState<string | null>(null)
  return (
    <FreshTemplate.Provider value={{ fresh, setFresh, setAdjusting }}>
    <TemplateStyleDialog templateId={adjusting} onClose={() => setAdjusting(null)} />
    <div className="animate-in fade-in duration-300">
      <header className="mb-8 max-w-[65ch]">
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t('intro')}
        </p>
      </header>

      <MyCv />

      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 className="text-lg font-semibold tracking-tight">{t('all')}</h2>
        <ImportTemplateButton onAdded={setFresh} />
      </div>

      {isPending ? (
        <div aria-busy="true" aria-label={t('loading')} className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 @6xl:grid-cols-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="aspect-[210/297] rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-8">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 @6xl:grid-cols-4">
            {data.templates.map((template) => (
              <TemplateCard key={template.id} template={template} isDefault={defaultTemplate.data?.template_id === template.id} />
            ))}
          </div>
          <HiddenTemplates />
          {data.invalid.length > 0 && (
            <section
              aria-label={t('invalidLabel')}
              className="rounded-xl border border-warning-border bg-warning p-5 text-warning-foreground"
            >
              <h2 className="flex items-center gap-2 font-semibold">
                <WarningIcon className="size-5" weight="duotone" />
                {t('invalidTitle')}
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                {data.invalid.map((item) => (
                  <li key={item.id}>
                    <span className="font-medium">{item.id}</span>: {item.reason}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
    </FreshTemplate.Provider>
  )
}
