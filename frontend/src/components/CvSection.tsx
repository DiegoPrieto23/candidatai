import { useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  ColumnsIcon,
  DownloadSimpleIcon,
  EyeIcon,
  FilePdfIcon,
  ImageIcon,
  ListChecksIcon,
  PaperPlaneTiltIcon,
  SealCheckIcon,
  SealWarningIcon,
  TerminalWindowIcon,
} from '@phosphor-icons/react'
import { Trans, useTranslation } from 'react-i18next'
import {
  fileUrls,
  type CvRenderOptions,
  type CvView,
  type JobCv,
  type JobView,
  type RenderResult,
  type SectionName,
  type Stage,
  type TemplateInfo,
} from '@/api/client'
import {
  useAgentRuns,
  useCvHistory,
  useJobCv,
  useJobRequirements,
  useRenderCv,
  useRequestCvCorrection,
  useSelectRender,
  useTemplates,
} from '@/api/queries'
import { AgentButton } from '@/components/AgentButton'
import { CvBrief } from '@/components/CvBrief'
import { CvCorrection } from '@/components/CvCorrection'
import { CvCoverage } from '@/components/CvCoverage'
import { CvInlineEditor } from '@/components/CvInlineEditor'
import { CvVersions } from '@/components/CvVersions'
import { ClosedHint } from '@/components/JobSignals'
import { PdfCover } from '@/components/PdfCover'
import { RenderWarnings } from '@/components/RenderWarnings'
import { Reveal } from '@/components/Reveal'
import { ErrorState, InlineCode } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { errorMessage } from '@/lib/errors'
import { issueLocation } from '@/lib/issueLocation'
import { i18n } from '@/lib/i18n'
import { colorLabel, formatDateTime, PHOTO_MODE_LABEL, SECTION_LABEL } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { useTemplateText } from '@/lib/templateText'
import { BusyLabel } from '@/components/StableLabel'

type PhotoMode = NonNullable<CvRenderOptions['photo']>
const PHOTO_MODES: PhotoMode[] = ['auto', 'include', 'exclude']
type ProjectLinks = NonNullable<CvRenderOptions['project_links']>
const PROJECT_LINKS: ProjectLinks[] = ['url', 'name']

/**
 * Etapas con sección CV: de la aprobación en adelante. Es una lista explícita para que una etapa
 * nueva anterior a la aprobación (p. ej. `pending_detail`, fase 09b) no la muestre por defecto.
 * En `closed` solo aparece si la oferta llegó a tener CV.
 */
const CV_SECTION_STAGES = new Set<Stage>(['approved', 'cv_ready', 'applied', 'in_process', 'closed'])

function Code({ children }: { children?: ReactNode }) {
  return (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground">{children}</code>
  )
}

function Chip({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'primary' | 'warning' }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-1 rounded-full px-2 text-[0.7rem] font-medium whitespace-nowrap',
        tone === 'primary' && 'bg-primary text-primary-foreground',
        tone === 'warning' && 'border border-warning-border bg-warning text-warning-foreground',
        tone === 'plain' && 'text-foreground/75 ring-1 ring-input ring-inset',
      )}
    >
      {children}
    </span>
  )
}

// --- Verificación --------------------------------------------------------------------------------

type VerificationIssue = NonNullable<CvView['verification']>['issues'][number]

/** Lo que cabe en «Qué corregir» (lo mismo que en `CvCorrection`). */
const MAX_FIX_INSTRUCTION = 2000

/** Dónde está un problema, con los nombres de este CV en vez de sus ids. */
function useIssueLocation(cv: CvView) {
  const { t } = useTranslation('cv')
  return (issue: VerificationIssue) => issueLocation(issue.location, { ...cv.content, labels: cv.labels }, t)
}

/**
 * El veredicto, separado en tres: los errores (lo único que impide enviar el CV), las sugerencias
 * de criterio (opcionales) y los ajustes de la matriz de requisitos, que no cambian el documento.
 * Solo los errores salen abiertos y en rojo; los ajustes del recuento van con ellos a la corrección.
 */
function Verification({ cv, jobId, canVerify }: { cv: CvView; jobId: number; canVerify: boolean }) {
  const { t } = useTranslation('cv', { keyPrefix: 'verification' })
  const verification = cv.verification
  const verify = canVerify && (
    <AgentButton action="verify-cv" jobId={jobId}>
      {t('verify')}
    </AgentButton>
  )
  if (!verification) {
    return (
      <div className="space-y-2">
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <SealWarningIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            <Trans t={t} i18nKey="pending" components={{ code: <Code /> }} />
          </span>
        </p>
        {verify}
      </div>
    )
  }
  const blockers = verification.issues.filter((i) => i.severity === 'blocker')
  const suggestions = verification.issues.filter((i) => i.severity !== 'blocker' && i.area !== 'coverage')
  const coverage = verification.issues.filter((i) => i.severity !== 'blocker' && i.area === 'coverage')
  return (
    <div className="space-y-2">
      <p className={cn('flex items-center gap-2 text-sm font-medium', !verification.passed && 'text-destructive')}>
        {verification.passed ? (
          <SealCheckIcon className="size-[18px] text-primary" weight="duotone" />
        ) : (
          <SealWarningIcon className="size-[18px]" weight="duotone" />
        )}
        {verification.passed ? t('passed') : t('failed', { count: Math.max(blockers.length, 1) })}
      </p>
      {blockers.length > 0 && <Issues cv={cv} issues={blockers} />}
      {!verification.passed && canVerify && (
        <FixWithAgent cv={cv} jobId={jobId} issues={[...blockers, ...coverage]} label={t('fix')} extra={verify} />
      )}
      {suggestions.length > 0 && (
        <Reveal label={t('showSuggestions', { count: suggestions.length })}>
          <p className="mb-1.5 text-xs text-muted-foreground">{t('suggestionsHint')}</p>
          <Issues cv={cv} issues={suggestions} />
        </Reveal>
      )}
      {coverage.length > 0 && (
        <Reveal label={t('showCoverage', { count: coverage.length })}>
          <p className="mb-1.5 text-xs text-muted-foreground">{t('coverageHint')}</p>
          <Issues cv={cv} issues={coverage} />
          {/* Con errores, el botón de arriba ya las incluye. */}
          {verification.passed && canVerify && (
            <div className="mt-2">
              <FixWithAgent cv={cv} jobId={jobId} issues={coverage} label={t('fixCoverage')} />
            </div>
          )}
        </Reveal>
      )}
    </div>
  )
}

/** Pide a `correct-cv` justo estos problemas, escritos en «Qué corregir» por la app. */
function FixWithAgent({
  cv,
  jobId,
  issues,
  label,
  extra,
}: {
  cv: CvView
  jobId: number
  issues: VerificationIssue[]
  label: string
  extra?: ReactNode
}) {
  const { t } = useTranslation('cv', { keyPrefix: 'verification' })
  const history = useCvHistory(jobId)
  const request = useRequestCvCorrection(jobId)
  const pending = history.data?.correction?.status === 'pending'
  const where = useIssueLocation(cv)
  const instruction = [
    t('fixPrompt'),
    ...issues.map((i) => `- ${[where(i), i.suggestion || i.problem].filter(Boolean).join(': ')}`),
  ]
    .join('\n')
    .slice(0, MAX_FIX_INSTRUCTION)
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        <AgentButton
          action="correct-cv"
          jobId={jobId}
          prepare={() => request.mutateAsync(instruction)}
          disabled={request.isPending || pending}
        >
          {label}
        </AgentButton>
        {extra}
      </div>
      <p className="text-xs text-muted-foreground">{pending ? t('fixPending') : t('fixHint')}</p>
      {request.error && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(request.error)}
        </p>
      )}
    </div>
  )
}

function Issues({ cv, issues }: { cv: CvView; issues: VerificationIssue[] }) {
  const where = useIssueLocation(cv)
  const { t } = useTranslation('cv', { keyPrefix: 'verification' })
  const label = (issue: VerificationIssue) =>
    issue.severity === 'blocker' ? t('blocker') : issue.area === 'coverage' ? t('coverageNote') : t('suggestion')
  return (
    <ul className="space-y-1.5 text-sm">
      {issues.map((issue, i) => (
        <li key={i} className="rounded-md bg-muted/70 px-3 py-2">
          <span className={cn('font-medium', issue.severity === 'blocker' && 'text-destructive')}>
            {[label(issue), where(issue)].filter(Boolean).join(' · ')}
          </span>
          <span className="block text-foreground/85">{issue.problem}</span>
          {issue.suggestion && <span className="block text-muted-foreground">{issue.suggestion}</span>}
        </li>
      ))}
    </ul>
  )
}

// --- Formulario de render -----------------------------------------------------------------------

function TemplatePicker({
  templates,
  value,
  onChange,
}: {
  templates: TemplateInfo[]
  value: string
  onChange: (id: string) => void
}) {
  const { t } = useTranslation('cv', { keyPrefix: 'template' })
  const text = useTemplateText()
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{t('legend')}</legend>
      <div className="grid grid-cols-2 gap-3">
        {templates.map((template) => {
          const checked = template.id === value
          return (
            <label
              key={template.id}
              className={cn(
                'group cursor-pointer rounded-lg border bg-background p-2 transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
                checked ? 'border-primary ring-1 ring-primary' : 'hover:border-foreground/25',
              )}
            >
              <input
                type="radio"
                name="template"
                value={template.id}
                checked={checked}
                onChange={() => onChange(template.id)}
                className="sr-only"
              />
              <span className="block aspect-[210/297] overflow-hidden rounded-md border bg-white">
                {template.has_preview ? (
                  <img
                    src={fileUrls.templatePreview(template.id)}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover object-top"
                  />
                ) : (
                  <span className="grid size-full place-items-center text-muted-foreground">
                    <ImageIcon className="size-6" />
                  </span>
                )}
              </span>
              <span className="mt-2 flex items-center gap-1.5 text-sm font-medium">
                <span className="min-w-0">{text.name(template)}</span>
                {template.from_user_cv && <Chip>{t('yourCv')}</Chip>}
              </span>
              <span className="block text-xs text-muted-foreground">
                {template.ats_friendly ? t('ats') : t('notAts')}
                {template.photo_supported && t('withPhoto')}
                {template.engine === 'html' && t('pdfOnly')}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function PhotoPicker({
  value,
  onChange,
  supported,
}: {
  value: PhotoMode
  onChange: (mode: PhotoMode) => void
  supported: boolean
}) {
  const { t } = useTranslation('cv', { keyPrefix: 'photo' })
  return (
    <fieldset disabled={!supported}>
      <legend className="mb-2 text-sm font-medium">{t('legend')}</legend>
      <div className="inline-flex rounded-md border bg-background p-0.5">
        {PHOTO_MODES.map((mode) => (
          <label
            key={mode}
            className={cn(
              'cursor-pointer rounded-[5px] px-3 py-1 text-sm transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50',
              value === mode ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <input
              type="radio"
              name="photo"
              value={mode}
              checked={value === mode}
              onChange={() => onChange(mode)}
              className="sr-only"
            />
            {PHOTO_MODE_LABEL[mode]}
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {supported
          ? t('autoHint')
          : t('unsupported')}
      </p>
    </fieldset>
  )
}

function ColorPicker({
  colors,
  value,
  onChange,
}: {
  colors: NonNullable<TemplateInfo['accent_colors']>
  value: string
  onChange: (color: string) => void
}) {
  const { t } = useTranslation('cv')
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{t('accent')}</legend>
      <div className="flex flex-wrap gap-2">
        {colors.choices.map((color) => (
          <label
            key={color}
            title={colorLabel(color)}
            className={cn(
              'grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 ring-offset-card transition-shadow has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
              value === color && 'ring-2 ring-foreground',
            )}
            style={{ backgroundColor: color }}
          >
            <input
              type="radio"
              name="accent"
              value={color}
              checked={value === color}
              onChange={() => onChange(color)}
              aria-label={colorLabel(color)}
              className="sr-only"
            />
            {value === color && <CheckCircleIcon className="size-4 text-white" weight="fill" />}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function SectionsPicker({
  sections,
  hidden,
  onChange,
}: {
  sections: SectionName[]
  hidden: SectionName[]
  onChange: (hidden: SectionName[]) => void
}) {
  const { t } = useTranslation('cv')
  const toggle = (section: SectionName, hide: boolean) =>
    onChange(hide ? [...hidden, section] : hidden.filter((s) => s !== section))
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{t('hideSections')}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {sections.map((section) => (
          <label key={section} className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={hidden.includes(section)}
              onChange={(e) => toggle(section, e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
            {SECTION_LABEL[section]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function LinksPicker({ value, onChange }: { value: ProjectLinks; onChange: (value: ProjectLinks) => void }) {
  const { t } = useTranslation('cv', { keyPrefix: 'links' })
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{t('legend')}</legend>
      <div className="grid gap-2">
        {PROJECT_LINKS.map((option) => (
          <label key={option} className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="radio"
              name="project-links"
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="size-4 accent-[var(--primary)]"
            />
            {t(option)}
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{t('hint')}</p>
    </fieldset>
  )
}

function RenderForm({
  cv,
  jobId,
  templates,
}: {
  cv: CvView
  jobId: number
  templates: TemplateInfo[]
}) {
  const { t } = useTranslation('cv')
  const base = cv.renders.find((r) => r.selected) ?? cv.renders.at(-1)
  const [templateId, setTemplateId] = useState(base?.template_id ?? templates[0]?.id ?? '')
  const [photo, setPhoto] = useState<PhotoMode>('auto')
  const [accent, setAccent] = useState<string | null>(base?.options.accent_color ?? null)
  const [hidden, setHidden] = useState<SectionName[]>(base?.options.hidden_sections ?? [])
  const [links, setLinks] = useState<ProjectLinks>(base?.options.project_links ?? 'url')
  const render = useRenderCv(jobId)

  const template = templates.find((tpl) => tpl.id === templateId)
  const colors = template?.accent_colors ?? null
  const color = colors ? (accent && colors.choices.includes(accent) ? accent : colors.default) : null

  const chooseTemplate = (id: string) => {
    setTemplateId(id)
    setAccent(null) // cada plantilla tiene sus colores: vuelve al suyo por defecto
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!template) return
    render.mutate({
      documentId: cv.document_id,
      options: {
        template_id: template.id,
        photo: template.photo_supported ? photo : 'exclude',
        accent_color: color,
        hidden_sections: hidden.filter((s) => template.sections.includes(s)),
        project_links: links,
      },
    })
  }

  return (
    <form onSubmit={submit} aria-label={t('renderForm')} className="space-y-6">
      <TemplatePicker templates={templates} value={templateId} onChange={chooseTemplate} />
      {template && (
        <div className="grid gap-6">
          <PhotoPicker value={photo} onChange={setPhoto} supported={template.photo_supported} />
          {colors && color && <ColorPicker colors={colors} value={color} onChange={setAccent} />}
          <SectionsPicker sections={template.sections} hidden={hidden} onChange={setHidden} />
          {cv.content.projects.length > 0 && <LinksPicker value={links} onChange={setLinks} />}
        </div>
      )}
      {render.isError && (
        <p role="alert" className="text-sm text-destructive">
          <InlineCode text={errorMessage(render.error)} />
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!template || render.isPending} className="active:translate-y-px">
          <ArrowsClockwiseIcon className={cn(render.isPending && 'animate-spin')} />
          <BusyLabel busy={render.isPending} busyText={t('rendering')} text={t('render')} />
        </Button>
        <p className="text-xs text-muted-foreground">
          {render.isPending
            ? t('renderingHint')
            : t('renderHint')}
        </p>
      </div>
    </form>
  )
}

// --- Renders -------------------------------------------------------------------------------------

function optionsSummary(render: RenderResult): string {
  const t = i18n.getFixedT(null, 'cv', 'summary')
  const parts = [render.options.photo ? t('withPhoto') : t('noPhoto')]
  if (render.options.accent_color) parts.push(colorLabel(render.options.accent_color))
  if (render.options.hidden_sections.length)
    parts.push(t('without', { sections: render.options.hidden_sections.map((s) => SECTION_LABEL[s].toLowerCase()).join(', ') }))
  if (render.options.project_links === 'name') parts.push(t('namedLinks'))
  return parts.join(' · ')
}

/** El mismo texto y las mismas opciones con la plantilla como está ahora: sin agente. */
function ApplyTemplate({
  render,
  template,
  documentId,
  jobId,
}: {
  render: RenderResult
  template: TemplateInfo
  documentId: number
  jobId: number
}) {
  const { t } = useTranslation('cv')
  const again = useRenderCv(jobId)
  const { photo, accent_color: accent, hidden_sections: hidden, project_links: links } = render.options
  const apply = () =>
    again.mutate({
      documentId,
      options: {
        template_id: template.id,
        photo: photo && template.photo_supported ? 'include' : 'exclude',
        // Lo que la plantilla ya no ofrece vuelve a su valor por defecto.
        accent_color: accent && template.accent_colors?.choices.includes(accent) ? accent : (template.accent_colors?.default ?? null),
        hidden_sections: hidden.filter((section) => template.sections.includes(section)),
        project_links: links,
      },
    })
  return (
    <>
      <Button type="button" size="xs" disabled={again.isPending} onClick={apply}>
        <ArrowsClockwiseIcon className={cn(again.isPending && 'animate-spin')} />
        <BusyLabel busy={again.isPending} busyText={t('rendering')} text={t('applyTemplate')} />
      </Button>
      {again.isError && (
        <p role="alert" className="text-xs text-destructive">
          <InlineCode text={errorMessage(again.error)} />
        </p>
      )}
    </>
  )
}

function RenderCard({
  render,
  templateName,
  comparing,
  onCompare,
  canCompare,
  jobId,
  sent,
  cover = true,
  onShow,
  documentId,
  template,
  canEdit,
}: {
  render: RenderResult
  templateName: string
  comparing: boolean
  onCompare: (on: boolean) => void
  canCompare: boolean
  jobId: number
  sent: boolean
  cover?: boolean
  onShow?: () => void
  documentId: number
  /** La plantilla del diseño, si sigue existiendo. */
  template?: TemplateInfo
  canEdit: boolean
}) {
  const { t } = useTranslation('cv')
  const select = useSelectRender(jobId)
  const coverage = render.keyword_coverage
  const total = coverage.present.length + coverage.missing.length
  const tooLong = render.warnings.some((w) => w.code === 'too_long')
  return (
    <li
      aria-label={t('renderAria', { id: render.render_id })}
      className={cn('rounded-lg border bg-background p-4', render.selected && 'border-primary/50 ring-1 ring-primary/30')}
    >
      <div className="flex items-start gap-4">
        {cover && (
          <PdfCover
            href={fileUrls.renderPdf(render.render_id)}
            src={fileUrls.renderCover(render.render_id)}
            className="w-16"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {templateName}
                {render.selected && (
                  <Chip tone="primary">
                    <PaperPlaneTiltIcon weight="fill" /> {sent ? t('sentOne') : t('toSend')}
                  </Chip>
                )}
                {render.template_changed && <Chip tone="warning">{t('templateChanged')}</Chip>}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {optionsSummary(render)} · {formatDateTime(render.created_at)}
              </p>
            </div>
            <dl className="flex gap-4 text-right text-xs">
              <div>
                <dt className="text-muted-foreground">{t('pages')}</dt>
                <dd className={cn('tabular font-medium', tooLong && 'text-destructive')}>
                  {render.pages}/{render.max_pages}
                </dd>
              </div>
              {total > 0 && (
                <div>
                  <dt className="text-muted-foreground">{t('keywords')}</dt>
                  <dd
                    className="tabular font-medium"
                    title={coverage.missing.length ? t('missingKeywords', { list: coverage.missing.join(', ') }) : undefined}
                  >
                    {t('keywordsOf', { present: coverage.present.length, total })}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {render.template_changed && (
            <div className="mt-2 space-y-2">
              <p className="text-xs text-muted-foreground">{t(template ? 'templateChangedHint' : 'templateGoneHint')}</p>
              {canEdit && template && <ApplyTemplate render={render} template={template} documentId={documentId} jobId={jobId} />}
            </div>
          )}
          <RenderWarnings warnings={render.warnings} />
          {/* Lo que se arregla cambiando el texto, sin buscar el botón en el panel. */}
          {canEdit && !onShow && render.warnings.some((w) => w.fix === 'content') && (
            <AgentButton action="generate-cv" jobId={jobId} className="mt-2 ml-6">
              {t('rewrite')}
            </AgentButton>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="xs">
              <a href={fileUrls.renderPdf(render.render_id)} target="_blank" rel="noopener noreferrer">
                <FilePdfIcon /> {t('viewPdf')}
              </a>
            </Button>
            {render.docx_path && (
              <Button asChild variant="ghost" size="xs">
                <a href={fileUrls.renderDocx(render.render_id)} download>
                  <DownloadSimpleIcon /> DOCX
                </a>
              </Button>
            )}
            {onShow && (
              <Button variant="ghost" size="xs" onClick={onShow}>
                <EyeIcon /> {t('preview.show')}
              </Button>
            )}
            {canCompare && (
              <label className="flex cursor-pointer items-center gap-1.5 px-1 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={comparing}
                  onChange={(e) => onCompare(e.target.checked)}
                  className="size-3.5 accent-[var(--primary)]"
                />
                {t('compare')}
              </label>
            )}
            {!render.selected && (
              <Button
                size="xs"
                variant="secondary"
                className="ml-auto"
                disabled={select.isPending}
                onClick={() => select.mutate(render.render_id)}
              >
                <PaperPlaneTiltIcon /> {t('useThis')}
              </Button>
            )}
          </div>
          {select.isError && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {errorMessage(select.error)}
            </p>
          )}
        </div>
      </div>
    </li>
  )
}

function Compare({ renders, names, onClose }: { renders: RenderResult[]; names: Map<string, string>; onClose: () => void }) {
  const { t } = useTranslation('cv')
  return (
    <section aria-label={t('comparison')} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <ColumnsIcon className="size-4" /> {t('sideBySide')}
        </h3>
        <Button variant="ghost" size="xs" onClick={onClose}>
          {t('closeComparison')}
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {renders.map((render) => (
          <figure key={render.render_id} className="min-w-0">
            <figcaption className="mb-1.5 truncate text-xs text-muted-foreground">
              {names.get(render.template_id) ?? render.template_id} · {optionsSummary(render)}
            </figcaption>
            <iframe
              title={t('pdfOf', { id: render.render_id })}
              src={`${fileUrls.renderPdf(render.render_id)}#view=FitH`}
              className="h-[75vh] w-full rounded-lg border bg-white"
            />
          </figure>
        ))}
      </div>
    </section>
  )
}

/** Las páginas del PDF a tamaño de lectura, como imágenes: se ven igual en cualquier navegador. */
function CvPreview({ render }: { render: RenderResult }) {
  const { t } = useTranslation('cv', { keyPrefix: 'preview' })
  const [failed, setFailed] = useState(false)
  const pages = Array.from({ length: Math.max(render.pages, 1) }, (_, i) => i + 1)
  if (failed) return <p className="rounded-lg bg-muted/60 p-6 text-sm text-muted-foreground">{t('failed')}</p>
  return (
    <div className="space-y-4 rounded-lg bg-muted/60 p-6">
      {pages.map((page) => (
        <img
          key={page}
          src={fileUrls.renderPage(render.render_id, page)}
          alt={t('page', { page, total: pages.length })}
          loading={page === 1 ? 'eager' : 'lazy'}
          onError={() => setFailed(true)}
          className="aspect-[1/1.414] w-full bg-white object-contain shadow-md"
        />
      ))}
    </div>
  )
}

type PanelTab = 'ask' | 'text' | 'design'
const PANEL_TABS: PanelTab[] = ['ask', 'text', 'design']

/**
 * Las tres formas de cambiar el CV. Las pestañas siguen montadas aunque no se vean: cambiar de una a
 * otra no pierde lo que estabas escribiendo, y la corrección pendiente se sigue vigilando.
 */
function EditorPanel({
  cv,
  jobId,
  templatesQuery,
  missingKeywords,
  otherRenders,
}: {
  cv: CvView
  jobId: number
  templatesQuery: ReturnType<typeof useTemplates>
  missingKeywords: string[]
  otherRenders: ReactNode
}) {
  const { t } = useTranslation('cv')
  const [tab, setTab] = useState<PanelTab>('ask')
  const templates = templatesQuery.data?.templates ?? []
  return (
    <aside
      aria-label={t('panel.label')}
      className="sticky top-6 -mx-1 max-h-[calc(100vh-3rem)] overflow-y-auto px-1 pb-1 [scrollbar-gutter:stable]"
    >
      <Tabs value={tab} onValueChange={(value) => setTab(value as PanelTab)} className="gap-4">
        {/* Tres partes iguales, y la barra de scroll con su sitio reservado: al cambiar no se mueven. */}
        <TabsList className="grid w-full grid-cols-3 gap-1 border bg-muted/60 p-1 group-data-[orientation=horizontal]/tabs:h-10">
          {PANEL_TABS.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              className="h-full px-1 text-[0.8125rem] data-[state=active]:border-primary/40 data-[state=active]:bg-primary/15 data-[state=active]:text-primary dark:data-[state=active]:bg-primary/20 dark:data-[state=active]:text-primary"
            >
              {t(`panel.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="ask" forceMount hidden={tab !== 'ask'} className="space-y-5">
          <CvCorrection jobId={jobId} missingKeywords={missingKeywords} language={cv.content.language} />
          {/* Rehacer el CV con otras indicaciones: plegadas, que el CV ya está hecho. */}
          <div className="space-y-3 border-t pt-4">
            <Reveal label={t('brief.label')}>
              <CvBrief jobId={jobId} hideLabel />
            </Reveal>
            <AgentButton action="generate-cv" jobId={jobId}>
              {t('rewrite')}
            </AgentButton>
          </div>
        </TabsContent>
        <TabsContent value="text" forceMount hidden={tab !== 'text'}>
          <CvInlineEditor cv={cv} jobId={jobId} />
        </TabsContent>
        <TabsContent value="design" forceMount hidden={tab !== 'design'} className="space-y-6">
          {templatesQuery.isPending ? (
            <Skeleton className="h-40" />
          ) : templatesQuery.isError ? (
            <ErrorState error={templatesQuery.error} onRetry={() => templatesQuery.refetch()} className="border-0 p-0" />
          ) : (
            <RenderForm key={cv.document_id} cv={cv} jobId={jobId} templates={templates} />
          )}
          {otherRenders}
        </TabsContent>
      </Tabs>
    </aside>
  )
}

/**
 * El editor: el CV a tamaño de lectura a la izquierda y, a la derecha, cómo cambiarlo. A la vista, el
 * diseño que se enviará; un diseño recién generado pasa a verse solo, para decidir si te quedas con
 * él. Sin poder editar (ya enviado), solo el CV y sus diseños.
 */
function CvWorkspace({
  cv,
  jobId,
  names,
  sent,
  canEdit,
  templatesQuery,
}: {
  cv: CvView
  jobId: number
  names: Map<string, string>
  sent: boolean
  canEdit: boolean
  templatesQuery: ReturnType<typeof useTemplates>
}) {
  const { t } = useTranslation('cv')
  const [compare, setCompare] = useState<number[]>([])
  const newest = [...cv.renders].reverse()
  const newestId = newest[0]?.render_id ?? null
  const [shownId, setShownId] = useState<number | null>(null)
  const [seen, setSeen] = useState({ document: cv.document_id, newest: newestId })
  if (seen.document !== cv.document_id || seen.newest !== newestId) {
    // Otra versión del texto: vuelve al que se envía. El mismo texto con un diseño nuevo: enséñalo.
    setSeen({ document: cv.document_id, newest: newestId })
    setShownId(seen.document === cv.document_id ? newestId : null)
  }
  const shown = newest.find((r) => r.render_id === shownId) ?? newest.find((r) => r.selected) ?? newest[0]
  if (!shown) return null
  const others = newest.filter((r) => r !== shown)
  const toggle = (id: number, on: boolean) =>
    setCompare((current) => (on ? [...current.filter((c) => c !== id), id].slice(-2) : current.filter((c) => c !== id)))
  const compared = compare
    .map((id) => cv.renders.find((r) => r.render_id === id))
    .filter((r): r is RenderResult => r !== undefined)
  const card = (render: RenderResult, isShown: boolean) => (
    <RenderCard
      key={render.render_id}
      render={render}
      templateName={names.get(render.template_id) ?? render.template_id}
      comparing={compare.includes(render.render_id)}
      onCompare={(on) => toggle(render.render_id, on)}
      canCompare={others.length > 0}
      jobId={jobId}
      sent={sent}
      cover={!isShown}
      onShow={isShown ? undefined : () => setShownId(render.render_id)}
      documentId={cv.document_id}
      template={templatesQuery.data?.templates.find((tpl) => tpl.id === render.template_id)}
      canEdit={canEdit}
    />
  )
  const otherCards = <ul className="space-y-3">{others.map((render) => card(render, false))}</ul>
  const main = (
    <div className="min-w-0 space-y-4">
      <Verification cv={cv} jobId={jobId} canVerify={canEdit} />
      <CvCoverage coverage={cv.content.coverage} jobId={jobId} />
      <ul>{card(shown, true)}</ul>
      <CvPreview key={shown.render_id} render={shown} />
    </div>
  )
  return (
    <div className="space-y-6">
      {compared.length === 2 && <Compare renders={compared} names={names} onClose={() => setCompare([])} />}
      {compared.length === 1 && <p className="text-xs text-muted-foreground">{t('pickAnother')}</p>}
      {canEdit ? (
        <div className="grid grid-cols-[minmax(0,1fr)_22rem] items-start gap-6">
          {main}
          <EditorPanel
            cv={cv}
            jobId={jobId}
            templatesQuery={templatesQuery}
            missingKeywords={shown.keyword_coverage.missing}
            otherRenders={
              others.length > 0 && (
                <div className="space-y-3 border-t pt-4">
                  <h3 className="text-sm font-medium">{t('preview.others')}</h3>
                  {otherCards}
                </div>
              )
            }
          />
        </div>
      ) : (
        <div className="max-w-3xl space-y-4">
          {main}
          {others.length > 0 && <Reveal label={t('otherRenders', { count: others.length })}>{otherCards}</Reveal>}
        </div>
      )}
    </div>
  )
}

// --- Sección ------------------------------------------------------------------------------------

function CvBody({
  data,
  jobId,
  signals,
  templatesQuery,
  sent,
}: {
  data: JobCv
  jobId: number
  signals?: JobView['signals']
  templatesQuery: ReturnType<typeof useTemplates>
  sent: boolean
}) {
  const { t } = useTranslation('cv')
  const text = useTemplateText()
  if (!data.cv) {
    return (
      <div className="flex items-start gap-4 rounded-lg border border-dashed p-5">
        <TerminalWindowIcon className="mt-0.5 size-6 shrink-0 text-primary" weight="duotone" />
        <div className="text-sm leading-relaxed">
          <p className="font-semibold">{t('none.title')}</p>
          {data.can_render ? (
            <>
              <p className="mt-1 text-muted-foreground">
                <Trans t={t} i18nKey="none.hint" values={{ id: jobId }} components={{ code: <Code /> }} />
              </p>
              <div className="mt-3 max-w-xl">
                <CvBrief jobId={jobId} />
              </div>
              <AgentButton action="generate-cv" jobId={jobId} className="mt-3" primary>
                {t('none.generate')}
              </AgentButton>
              <ClosedHint signals={signals} />
            </>
          ) : (
            <p className="mt-1 text-muted-foreground">{t('none.never')}</p>
          )}
        </div>
      </div>
    )
  }
  const templates = templatesQuery.data?.templates ?? []
  const names = new Map(templates.map((tpl) => [tpl.id, text.name(tpl)]))
  return (
    <div className="space-y-6">
      <CvWorkspace
        cv={data.cv}
        jobId={jobId}
        names={names}
        sent={sent}
        canEdit={data.can_render}
        templatesQuery={templatesQuery}
      />
      <CvVersions jobId={jobId} canRestore={data.can_render} />
    </div>
  )
}

/** Etapas en que se puede volver a leer la oferta (como `CV_STAGES` del servidor). */
const REEXTRACT_STAGES = new Set<Stage>(['approved', 'cv_ready'])

/**
 * Una extracción anterior a los requisitos uno a uno (fase 49): el CV no puede cubrirlos uno a uno
 * hasta volver a leer la oferta.
 */
function ReextractHint({ jobId }: { jobId: number }) {
  const { t } = useTranslation('cv')
  const requirements = useJobRequirements(jobId)
  if (!requirements.data?.needs_reextraction) return null
  return (
    <div className="mb-5 flex items-start gap-3 rounded-lg border border-warning-border bg-warning p-4 text-warning-foreground">
      <ListChecksIcon className="mt-0.5 size-5 shrink-0" weight="duotone" />
      <div className="text-sm leading-relaxed">
        <p className="font-semibold">{t('reextract.title')}</p>
        <p className="mt-1">{t('reextract.hint')}</p>
        <AgentButton action="reextract-job" jobId={jobId} className="mt-3">
          {t('reextract.action')}
        </AgentButton>
      </div>
    </div>
  )
}

// Fase 54.5: lo que redacta el CV de una oferta. Mientras trabaja, la ficha no enseña sus versiones
// ni verificaciones intermedias (una medida que falla y se repite, una verificación corregida).
const WRITING_CV = new Set(['generate-cv', 'correct-cv'])
// Más que esto sin terminar es que el worker se cayó: se vuelve a enseñar lo que haya.
const WRITING_LIMIT_MS = 60 * 60_000

function useWritingCv(jobId: number): boolean {
  const runs = useAgentRuns()
  const [now] = useState(() => Date.now())
  return (runs.data?.runs ?? []).some(
    (run) =>
      run.job_id === jobId &&
      WRITING_CV.has(run.action) &&
      (run.status === 'queued' || run.status === 'running') &&
      now - Date.parse(run.started_at ?? run.created_at) < WRITING_LIMIT_MS,
  )
}

export function CvSection({ job }: { job: JobView }) {
  const { t } = useTranslation('cv')
  const relevant = job.stage !== null && CV_SECTION_STAGES.has(job.stage)
  const cvQuery = useJobCv(job.id, relevant)
  const templatesQuery = useTemplates()
  const writing = useWritingCv(job.id)
  if (!relevant) return null
  if (job.stage === 'closed' && cvQuery.data && !cvQuery.data.cv) return null
  return (
    <section id="cv" aria-label={t('title')} className="scroll-mt-6 rounded-xl border bg-card p-5 sm:p-6">
      <h2 className="mb-5 text-base font-semibold tracking-tight">{t('title')}</h2>
      {job.stage !== null && REEXTRACT_STAGES.has(job.stage) && <ReextractHint jobId={job.id} />}
      {writing ? (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          <CircleNotchIcon className="size-4 animate-spin" aria-hidden />
          {t('writing')}
        </p>
      ) : cvQuery.isPending ? (
        <Skeleton className="h-48" />
      ) : cvQuery.isError ? (
        <ErrorState error={cvQuery.error} onRetry={() => cvQuery.refetch()} className="border-0 p-0" />
      ) : (
        <CvBody data={cvQuery.data} jobId={job.id} signals={job.signals} templatesQuery={templatesQuery} sent={job.stage === 'applied' || job.stage === 'in_process'} />
      )}
    </section>
  )
}
