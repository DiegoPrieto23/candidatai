/**
 * Editor de ajustes de una plantilla propia: una ventana grande con los controles a la izquierda y
 * la vista previa a la derecha, que se rehace con el perfil de ejemplo poco después de cada
 * cambio. Lo que no se aplica a un motor sale desactivado con el
 * motivo. Nada se guarda hasta «Guardar».
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CircleNotchIcon, WarningIcon } from '@phosphor-icons/react'
import { fileUrls, type Schemas } from '@/api/client'
import {
  usePreviewTemplateStyle,
  useSaveTemplateStyle,
  useTemplateStyle,
  type TemplateStyleInput,
} from '@/api/queries'
import { ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type StyleView = Schemas['StyleView']
type Section = StyleView['sections'][number]
type Shape = NonNullable<TemplateStyleInput['photo_shape']>

const DEBOUNCE_MS = 600
const SHAPES: Shape[] = ['circle', 'square', 'rounded']
const HEX = /^#[0-9A-Fa-f]{6}$/
const DEFAULT_FONT = '__template__' // Radix Select no admite un valor vacío

function same(a: TemplateStyleInput, b: TemplateStyleInput) {
  return JSON.stringify(a) === JSON.stringify(b)
}

function Field({
  label,
  off,
  children,
  hint,
}: {
  label: string
  off?: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <fieldset className={cn('grid gap-2', off && 'opacity-60')} disabled={Boolean(off)}>
      <legend className="mb-2 flex w-full flex-wrap items-center justify-between gap-x-2 text-sm font-medium">
        {label}
        {off && (
          <span className="rounded border border-warning-border bg-warning px-1.5 text-xs font-normal text-warning-foreground">
            {off}
          </span>
        )}
      </legend>
      {hint && !off && <p className="-mt-2 text-xs text-muted-foreground">{hint}</p>}
      {children}
    </fieldset>
  )
}

function Editor({ view, onClose }: { view: StyleView; onClose: () => void }) {
  const { t } = useTranslation('templates', { keyPrefix: 'style' })
  const original = view.current
  const [draft, setDraft] = useState<TemplateStyleInput>(original)
  const [hex, setHex] = useState(original.accent_color ?? '')
  const preview = usePreviewTemplateStyle()
  const save = useSaveTemplateStyle()
  const timer = useRef<number | undefined>(undefined)
  // Solo se enseña la respuesta del último borrador pedido, aunque otra llegue después.
  const latest = useRef(0)
  const [shown, setShown] = useState<Schemas['StylePreview'] | null>(null)
  const dirty = !same(draft, original)

  // Se rehace la vista previa poco después del último cambio (no con cada tecla).
  useEffect(() => {
    if (!dirty) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const request = ++latest.current
      preview.mutate(
        { templateId: view.template_id, style: draft },
        { onSuccess: (result) => request === latest.current && setShown(result) },
      )
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer.current)
    // `preview` cambia en cada render: solo cuenta el borrador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, dirty, view.template_id])

  const set = (changes: Partial<TemplateStyleInput>) => setDraft((current) => ({ ...current, ...changes }))
  const htmlOnly = view.scalable ? undefined : t('notHtml')
  const visible = view.sections.filter((section) => !draft.hidden_sections?.includes(section))
  const toggleSection = (section: Section, on: boolean) =>
    set({
      hidden_sections: on
        ? (draft.hidden_sections ?? []).filter((s) => s !== section)
        : [...(draft.hidden_sections ?? []), section],
    })
  const src =
    dirty && shown
      ? fileUrls.templateStylePreview(view.template_id, shown.version)
      : fileUrls.templatePreview(view.template_id, view.preview_version)

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[19rem_minmax(0,1fr)] gap-6">
      <div className="min-h-0 space-y-5 overflow-y-auto pr-1">
        <Field label={t('accent')} off={view.accent_choices ? undefined : t('noAccent')}>
          {view.accent_choices && (
            <div className="flex flex-wrap items-center gap-2">
              {view.accent_choices.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={t('color', { color })}
                  aria-pressed={draft.accent_color?.toUpperCase() === color.toUpperCase()}
                  onClick={() => {
                    set({ accent_color: color })
                    setHex(color)
                  }}
                  className="size-7 rounded-full border-2 border-background ring-1 ring-border aria-pressed:ring-2 aria-pressed:ring-primary"
                  style={{ backgroundColor: color }}
                />
              ))}
              <Input
                aria-label={t('hex')}
                value={hex}
                maxLength={7}
                className="h-8 w-24 font-mono text-xs"
                onChange={(event) => {
                  setHex(event.target.value)
                  if (HEX.test(event.target.value)) set({ accent_color: event.target.value.toUpperCase() })
                }}
              />
            </div>
          )}
        </Field>

        <div className="grid gap-2">
          <Label htmlFor="style-font">{t('font')}</Label>
          <Select
            value={draft.font ?? DEFAULT_FONT}
            onValueChange={(font) => set({ font: font === DEFAULT_FONT ? null : font })}
          >
            <SelectTrigger id="style-font">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_FONT}>{t('fontDefault')}</SelectItem>
              {view.fonts.map((font) => (
                <SelectItem key={font} value={font}>
                  <span style={{ fontFamily: font }}>{font}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Field label={t('size')} off={htmlOnly}>
          <input
            type="range"
            min={85}
            max={120}
            step={5}
            aria-label={t('size')}
            aria-valuetext={`${Math.round((draft.font_scale ?? 1) * 100)} %`}
            value={Math.round((draft.font_scale ?? 1) * 100)}
            onChange={(event) => set({ font_scale: Number(event.target.value) / 100 })}
            className="accent-primary"
          />
          {!htmlOnly && (
            <span className="text-xs text-muted-foreground">{Math.round((draft.font_scale ?? 1) * 100)} %</span>
          )}
        </Field>

        <Field label={t('margins')} off={htmlOnly}>
          <input
            type="range"
            min={8}
            max={30}
            step={1}
            aria-label={t('margins')}
            aria-valuetext={draft.margins_mm ? `${draft.margins_mm} mm` : t('marginsDefault')}
            value={draft.margins_mm ?? 20}
            onChange={(event) => set({ margins_mm: Number(event.target.value) })}
            className="accent-primary"
          />
          {!htmlOnly && (
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {draft.margins_mm ? `${draft.margins_mm} mm` : t('marginsDefault')}
              {draft.margins_mm != null && (
                <button type="button" className="underline hover:text-foreground" onClick={() => set({ margins_mm: null })}>
                  {t('marginsReset')}
                </button>
              )}
            </span>
          )}
        </Field>

        <Field label={t('photo')} off={view.photo_slot ? undefined : t('noPhoto')}>
          {view.photo_slot && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={draft.photo ?? false}
                  onChange={(event) => set({ photo: event.target.checked })}
                />
                {t('withPhoto')}
              </label>
              {/* Radios nativos con aspecto de botones: Tab entra en el elegido y las flechas cambian. */}
              <div role="radiogroup" aria-label={t('shape')} className="inline-flex overflow-hidden rounded-md border text-xs">
                {SHAPES.map((shape) => (
                  <label
                    key={shape}
                    className="cursor-pointer px-2.5 py-1 has-checked:bg-primary/10 has-checked:font-medium has-checked:text-primary has-disabled:cursor-default has-disabled:opacity-50 has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input
                      type="radio"
                      name="style-photo-shape"
                      className="sr-only"
                      value={shape}
                      checked={draft.photo_shape === shape}
                      disabled={!draft.photo}
                      onChange={() => set({ photo_shape: shape })}
                    />
                    {t(`shapes.${shape}`)}
                  </label>
                ))}
              </div>
            </div>
          )}
        </Field>

        <Field label={t('sections')} hint={t('sectionsHint')}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            {view.sections.map((section) => {
              const on = !draft.hidden_sections?.includes(section)
              return (
                <label key={section} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={on}
                    // Tiene que quedar al menos una.
                    disabled={on && visible.length === 1}
                    onChange={(event) => toggleSection(section, event.target.checked)}
                  />
                  {t(`sectionNames.${section}`)}
                </label>
              )
            })}
          </div>
        </Field>
      </div>

      <div className="flex min-h-0 flex-col gap-3">
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-muted">
          {/* La hoja entera a la vista, quepa como quepa: centrada y sin recortar. */}
          <img
            src={src}
            alt={t('previewAlt', { name: view.name })}
            className={cn(
              'absolute inset-4 m-auto max-h-[calc(100%-2rem)] max-w-[calc(100%-2rem)] bg-white object-contain shadow-md transition-opacity',
              preview.isPending && 'opacity-60',
            )}
          />
          {preview.isPending && (
            <span className="absolute top-3 right-3 flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-xs shadow-sm">
              <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden />
              {view.engine === 'docx' ? t('updatingWord') : t('updating')}
            </span>
          )}
        </div>
        <div aria-live="polite" className="min-h-5 space-y-1 text-xs text-muted-foreground">
          {preview.isError && <p className="text-destructive">{errorMessage(preview.error)}</p>}
          {!preview.isPending && shown && dirty && <p>{t('upToDate', { count: shown.pages })}</p>}
          {dirty && shown?.warnings.map((warning) => (
            <p key={warning} className="flex gap-1.5 text-warning-foreground">
              <WarningIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {warning}
            </p>
          ))}
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(save.error)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!dirty}
            onClick={() => {
              setDraft(original)
              setHex(original.accent_color ?? '')
              latest.current++
              setShown(null)
            }}
          >
            {t('reset')}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            type="button"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate({ templateId: view.template_id, style: draft }, { onSuccess: onClose })}
          >
            {save.isPending ? t('saving') : t('save')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** La ventana del editor. `templateId` en `null`: cerrada. */
export function TemplateStyleDialog({ templateId, onClose }: { templateId: string | null; onClose: () => void }) {
  const { t } = useTranslation('templates', { keyPrefix: 'style' })
  const style = useTemplateStyle(templateId)
  const view = style.data
  return (
    <Dialog open={templateId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[min(52rem,92vh)] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t('title', { name: view?.name ?? '' })}</DialogTitle>
          <DialogDescription>
            {view ? (view.engine === 'html' ? t('subtitleHtml') : t('subtitleDocx')) : t('loading')}
          </DialogDescription>
        </DialogHeader>
        {style.isError ? (
          <ErrorState error={style.error} onRetry={() => style.refetch()} />
        ) : view ? (
          <Editor key={view.template_id} view={view} onClose={onClose} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
