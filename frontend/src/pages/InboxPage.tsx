import { type ReactNode, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { rememberInboxView } from '@/lib/inboxReturn'
import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowSquareOutIcon,
  ArrowsDownUpIcon,
  ArrowUpIcon,
  CaretDownIcon,
  FunnelIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  ProhibitIcon,
  TrayIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Trans, useTranslation } from 'react-i18next'
import type { DiscardReason, InboxFilter, JobMethod, JobRow, ManualTarget, Stage } from '@/api/client'
import { type JobSort, PAGE_SIZE, type SortDirection, useEditableProfile, useJobs, useStatus } from '@/api/queries'
import { DiscardDialog } from '@/components/DiscardDialog'
import { Hint } from '@/components/Hint'
import { SignalBadges } from '@/components/JobSignals'
import { ClosureBanner } from '@/components/ClosureBanner'
import { DuplicatesBanner } from '@/components/Duplicates'
import { ReopenedBadge, RepublishedBanner } from '@/components/Reopenings'
import { KnownBadge } from '@/components/KnownBadge'
import { CompanyAppsBadge } from '@/components/CompanyApplications'
import { AgeSwitch, OriginFilter, OriginLabel, PublishedDate } from '@/components/JobOrigin'
import { METHODS, parseAge } from '@/lib/jobOrigin'
import { type CloseTarget, StageMenu } from '@/components/ManualStage'
import { type MoveScope, targetsFor, useTargetLabel } from '@/lib/manualStage'
import { useManualStage } from '@/lib/useManualStage'
import { Pager } from '@/components/Pager'
import { ScoreBadge } from '@/components/MatchDetails'
import { StageBadge } from '@/components/StageBadge'
import { StageGuide } from '@/components/StageGuide'
import { EmptyState, ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  eventLabel,
  formatDate,
  formatRelative,
  formatSalary,
  REMOTE_LABEL,
  STAGE_LABEL,
  STAGES,
} from '@/lib/labels'
import { useRadioGroup } from '@/lib/radioGroup'
import { openJobLabel, siteTitle } from '@/lib/jobSite'
import { cn } from '@/lib/utils'

const MODE_FILTERS = ['onsite', 'hybrid', 'remote', 'unknown'] as const
const SALARY_FILTERS = ['yes', 'no'] as const
const FIT_FILTERS = ['none', '50', '70', '85'] as const
type CloseReason = NonNullable<JobRow['close_reason']>
const CLOSE_REASONS: readonly CloseReason[] = [
  'discarded',
  'filtered_out',
  'rejected',
  'withdrawn',
  'expired',
  'closed_by_company',
  'duplicate',
  'accepted',
]

interface Filters {
  mode?: (typeof MODE_FILTERS)[number]
  salary?: (typeof SALARY_FILTERS)[number]
  fit?: (typeof FIT_FILTERS)[number]
  /** Motivo de cierre: solo en «Cerrada» y en «Todas». */
  reason?: CloseReason
  /** Origen (fase 56.2): portales y cómo llegaron, varios a la vez. */
  portals: string[]
  methods: JobMethod[]
  /** «Ocultar las de más de N días». */
  age?: number
}

/** Los filtros viven en la URL (`mode`, `salary`, `fit`, `reason`, `portal`, `method`, `age`), como la etapa y el orden; lo que no vale se ignora. */
function parseFilters(params: URLSearchParams, stage: Stage | undefined): Filters {
  const mode = params.get('mode')
  const salary = params.get('salary')
  const fit = params.get('fit')
  const reason = params.get('reason')
  return {
    mode: MODE_FILTERS.find((value) => value === mode),
    salary: SALARY_FILTERS.find((value) => value === salary),
    fit: FIT_FILTERS.find((value) => value === fit),
    reason: showsReason(stage) ? CLOSE_REASONS.find((value) => value === reason) : undefined,
    portals: [...new Set(params.getAll('portal').filter(Boolean))].slice(0, 50),
    methods: METHODS.filter((method) => params.getAll('method').includes(method)),
    age: parseAge(params.get('age')),
  }
}

/** El motivo de cierre se ve y se filtra en «Cerrada» y en «Todas». */
function showsReason(stage: Stage | undefined): boolean {
  return stage === undefined || stage === 'closed'
}

/** De los filtros de la URL a los parámetros de la API. */
function filterQuery({ mode, salary, fit, reason, portals, methods, age }: Filters) {
  return {
    remote_mode: mode,
    has_salary: salary ? salary === 'yes' : undefined,
    has_score: fit === 'none' ? false : undefined,
    min_score: fit && fit !== 'none' ? Number(fit) : undefined,
    close_reason: reason,
    portal: portals.length ? portals : undefined,
    method: methods.length ? methods : undefined,
    max_age_days: age,
  }
}

function hasFilters(filters: Filters): boolean {
  const { mode, salary, fit, reason, portals, methods, age } = filters
  return Boolean(mode || salary || fit || reason || portals.length || methods.length || age)
}

const STAGES_NONE = 'none'
// Como mucho, las que admite la API en `ids`.
const MAX_IDS = 500

/** Fase 54.2: `?ids=3,7` (un grupo del resumen de una valoración); lo que no es un id se ignora. */
function parseIds(params: URLSearchParams): number[] | undefined {
  const raw = params.get('ids')
  if (!raw) return undefined
  const ids = raw.split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0)
  return ids.length ? [...new Set(ids)].slice(0, MAX_IDS) : undefined
}

/**
 * Las etapas marcadas en «Todas» (`?stages=cv_ready,closed`): sin el parámetro, todas
 * (`undefined`); `none`, ninguna. Lo que no es una etapa se ignora.
 */
function parseStages(params: URLSearchParams): Stage[] | undefined {
  const raw = params.get('stages')
  if (raw === null) return undefined
  if (raw === STAGES_NONE) return []
  const picked = raw.split(',').filter(isStage)
  if (!picked.length || picked.length === STAGES.length) return undefined
  return STAGES.filter((s) => picked.includes(s))
}

/** De las etapas marcadas al valor de la URL: todas, sin parámetro. */
function stagesParam(stages: readonly Stage[]): string | null {
  if (stages.length === STAGES.length) return null
  return stages.length ? stages.join(',') : STAGES_NONE
}

/** En «Todas»: qué etapas se ven, con casillas, «Todas» y «Ninguna». */
function StagePicker({ stages, onChange }: { stages: Stage[] | undefined; onChange: (stages: Stage[]) => void }) {
  const { t } = useTranslation('inbox')
  const { data } = useStatus()
  const picked: readonly Stage[] = stages ?? STAGES
  const summary =
    stages === undefined
      ? t('stagePicker.summaryAll')
      : picked.length === 0
        ? t('stagePicker.summaryNone')
        : t('stagePicker.summarySome', { count: picked.length, total: STAGES.length })
  const toggle = (stage: Stage) =>
    onChange(STAGES.filter((s) => (s === stage ? !picked.includes(s) : picked.includes(s))))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          aria-label={`${t('stagePicker.label')}: ${summary}`}
          className={cn('h-9 min-w-44 justify-between bg-card font-normal', stages !== undefined && 'border-ring bg-secondary/40')}
        >
          {summary}
          <CaretDownIcon className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" aria-label={t('stagePicker.label')}>
        {/* Elementos del menú, no botones: así se llega con las flechas, y no cierran el menú. */}
        <DropdownMenuItem onSelect={(e) => { e.preventDefault(); onChange([...STAGES]) }}>
          {t('stagePicker.all')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={(e) => { e.preventDefault(); onChange([]) }}>
          {t('stagePicker.none')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {STAGES.map((stage) => (
          <DropdownMenuCheckboxItem
            key={stage}
            checked={picked.includes(stage)}
            onCheckedChange={() => toggle(stage)}
            // Marcar varias sin que el menú se cierre en cada una.
            onSelect={(e) => e.preventDefault()}
          >
            <span className="flex-1">{STAGE_LABEL[stage]}</span>
            <span className="tabular text-xs text-muted-foreground">{data?.by_stage[stage] ?? 0}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const ANY = 'any'

function FilterSelect({
  label,
  value,
  any,
  options,
  onChange,
}: {
  label: string
  value: string | undefined
  any: string
  options: { value: string; label: string }[]
  onChange: (value: string | undefined) => void
}) {
  return (
    <Select value={value ?? ANY} onValueChange={(next) => onChange(next === ANY ? undefined : next)}>
      <SelectTrigger
        aria-label={label}
        className={cn('h-9 w-auto min-w-44 bg-card data-[size=default]:h-9', value && 'border-ring bg-secondary/40')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{any}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Modalidad, salario y encaje: filtros de la lista que se suman a la etapa y a la búsqueda. */
function InboxFilters({
  filters,
  stage,
  stages,
  onChange,
  onClear,
}: {
  filters: Filters
  stage: Stage | undefined
  stages: Stage[] | undefined
  onChange: (changes: Record<string, string | null>) => void
  onClear: () => void
}) {
  const { t } = useTranslation('inbox')
  const active = hasFilters(filters) || stages !== undefined
  const set = (key: string) => (value: string | undefined) => onChange({ [key]: value ?? null, page: null })
  return (
    <div role="group" aria-label={t('filters.label')} className="-mt-2 mb-4 flex flex-wrap items-center gap-2">
      {stage === undefined && (
        <StagePicker stages={stages} onChange={(next) => onChange({ stages: stagesParam(next), page: null })} />
      )}
      <FilterSelect
        label={t('filters.mode')}
        value={filters.mode}
        any={t('filters.modeAny')}
        options={MODE_FILTERS.map((value) => ({ value, label: REMOTE_LABEL[value] }))}
        onChange={set('mode')}
      />
      <FilterSelect
        label={t('filters.salary')}
        value={filters.salary}
        any={t('filters.salaryAny')}
        options={SALARY_FILTERS.map((value) => ({ value, label: t(`filters.salary_${value}`) }))}
        onChange={set('salary')}
      />
      <FilterSelect
        label={t('filters.fit')}
        value={filters.fit}
        any={t('filters.fitAny')}
        options={FIT_FILTERS.map((value) => ({ value, label: t(`filters.fit_${value}`) }))}
        onChange={set('fit')}
      />
      {showsReason(stage) && (
        <FilterSelect
          label={t('filters.reason')}
          value={filters.reason}
          any={t('filters.reasonAny')}
          options={CLOSE_REASONS.map((value) => ({ value, label: t(`closeReason.${value}`) }))}
          onChange={set('reason')}
        />
      )}
      {active && (
        <Button variant="ghost" size="sm" onClick={onClear}>
          <XIcon />
          {t('filters.clear')}
        </Button>
      )}
      <AgeSwitch days={filters.age} onChange={(days) => onChange({ age: days ? String(days) : null, page: null })} />
    </div>
  )
}

function isStage(value: string | null): value is Stage {
  return value !== null && (STAGES as readonly string[]).includes(value)
}

interface Sort {
  sort: JobSort
  dir: SortDirection
}

// Fase 56.2: por fecha de publicación (o, si no se sabe, de alta). `date` (solo alta) sigue valiendo.
const DEFAULT_SORT: Sort = { sort: 'posted', dir: 'desc' }

/** La fecha de cierre solo ordena en «Cerrada»; con otra etapa, un `sort=closed` se ignora. */
function sortsFor(stage: Stage | undefined): readonly JobSort[] {
  const common: JobSort[] = ['posted', 'date', 'score', 'salary']
  return stage === 'closed' ? [...common, 'closed'] : common
}

function parseSort(params: URLSearchParams, stage: Stage | undefined): Sort {
  const sort = params.get('sort')
  if (!sort || !(sortsFor(stage) as readonly string[]).includes(sort)) return DEFAULT_SORT
  return { sort: sort as JobSort, dir: params.get('dir') === 'asc' ? 'asc' : 'desc' }
}

/** Para el selector del móvil, donde no hay cabeceras. */
const SORT_OPTIONS = [
  { value: 'posted:desc', label: 'postedDesc' },
  { value: 'posted:asc', label: 'postedAsc' },
  { value: 'score:desc', label: 'scoreDesc' },
  { value: 'score:asc', label: 'scoreAsc' },
  { value: 'salary:desc', label: 'salaryDesc' },
  { value: 'salary:asc', label: 'salaryAsc' },
  { value: 'closed:desc', label: 'closedDesc' },
  { value: 'closed:asc', label: 'closedAsc' },
] as const

/** Etapas en las que se descarta desde la propia Bandeja: completar o extraer cuesta. */
const QUICK_DISCARD: readonly Stage[] = ['pending_detail', 'pending_extraction']
const QUICK_REASON: DiscardReason = 'not_interested'
const EMPTY_SELECTION: Set<number> = new Set()

function without(set: Set<number>, ids: number[]): Set<number> {
  const next = new Set(set)
  for (const id of ids) next.delete(id)
  return next
}

/** Búsqueda con retardo: no se lanza una consulta por cada tecla. */
function useDebounced<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return debounced
}

function RiskMark() {
  const { t } = useTranslation('inbox')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex text-warning-foreground" aria-label={t('risk')}>
          <WarningIcon className="size-4" weight="fill" />
        </span>
      </TooltipTrigger>
      <TooltipContent>{t('risk')}</TooltipContent>
    </Tooltip>
  )
}

/** Un dato que falta: un guion discreto, con el porqué para el lector de pantalla y el ratón. */
function Missing({ label }: { label: string }) {
  return (
    <span className="text-muted-foreground/50" title={label}>
      <span aria-hidden>—</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** Sin encaje: el porqué al pasar el ratón (falta tu perfil o que tu agente la lea); en el texto
 * oculto, para el lector de pantalla. Sin parada de tabulador: serían una por fila. */
function NoScore({ job, profileMissing }: { job: JobRow; profileMissing: boolean }) {
  const { t } = useTranslation('inbox')
  const why = profileMissing ? 'profile' : job.remote_mode == null ? 'unread' : 'other'
  const label = t(`noScoreWhy.${why}`)
  return (
    <Hint text={label}>
      <span className="text-xs text-muted-foreground/70">
        <span aria-hidden>{t('noScore')}</span>
        <span className="sr-only">{label}</span>
      </span>
    </Hint>
  )
}

function RemoteMode({ mode }: { mode: JobRow['remote_mode'] }) {
  const { t } = useTranslation('inbox')
  if (!mode) return <Missing label={t('notExtracted')} />
  return <span className={cn(mode === 'unknown' && 'text-muted-foreground')}>{REMOTE_LABEL[mode]}</span>
}

function Salary({ salary }: { salary: JobRow['salary'] }) {
  const { t } = useTranslation('inbox')
  const text = formatSalary(salary)
  if (!text) return <Missing label={t('noSalary')} />
  return <span className="tabular">{text}</span>
}

/** Cabecera que ordena: la primera pulsación, de mayor a menor; la siguiente, al revés. */
function SortHeader({
  field,
  current,
  onSort,
  className,
  children,
}: {
  field: JobSort
  current: Sort
  onSort: (sort: Sort) => void
  className?: string
  children: React.ReactNode
}) {
  const active = current.sort === field
  const Icon = !active ? ArrowsDownUpIcon : current.dir === 'desc' ? ArrowDownIcon : ArrowUpIcon
  return (
    <th
      aria-sort={active ? (current.dir === 'desc' ? 'descending' : 'ascending') : 'none'}
      className={cn('pb-3 font-medium', className)}
    >
      <button
        type="button"
        onClick={() => onSort({ sort: field, dir: active && current.dir === 'desc' ? 'asc' : 'desc' })}
        className={cn(
          'inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          active && 'text-foreground',
        )}
      >
        {children}
        <Icon className={cn('size-3.5', !active && 'opacity-50')} aria-hidden />
      </button>
    </th>
  )
}

/** Por qué se cerró; en las abiertas, un guion. */
function CloseReasonLabel({ reason }: { reason: JobRow['close_reason'] }) {
  const { t } = useTranslation('inbox')
  if (!reason) return <span className="text-muted-foreground/60">—</span>
  return <span>{t(`closeReason.${reason}`)}</span>
}

/** Cuándo y cómo se cerró, con la fecha completa y el evento en el globo nativo. */
function ClosedDate({ job }: { job: JobRow }) {
  if (!job.closed_at) return <span className="text-muted-foreground/60">—</span>
  const how = job.closed_by ? ` · ${eventLabel(job.closed_by)}` : ''
  return (
    <time dateTime={job.closed_at} title={`${formatDate(job.closed_at)}${how}`}>
      {formatRelative(job.closed_at)}
    </time>
  )
}

/** Lo que hace falta para seleccionar y mover ofertas desde la tabla. */
interface QuickActions {
  /** Botones de la fila (Abrir y Descartar): solo en «Por completar» y «Por leer». */
  rowButtons: boolean
  /** En «Por completar» se decide en el portal: «Abrir» lleva allí. */
  openable: boolean
  selected: Set<number>
  onToggle: (id: number) => void
  onToggleAll: () => void
  onDiscard: (job: JobRow) => void
  onDiscardWith: (job: JobRow) => void
  onMove: (job: JobRow, target: ManualTarget) => void
}

function SelectBox({ job, actions }: { job: JobRow; actions: QuickActions }) {
  const { t } = useTranslation('inbox')
  return (
    <input
      type="checkbox"
      checked={actions.selected.has(job.id)}
      onChange={() => actions.onToggle(job.id)}
      onClick={(e) => e.stopPropagation()}
      aria-label={t('quick.select', { title: job.title })}
      className="size-4 shrink-0 cursor-pointer accent-primary"
    />
  )
}

function RowActions({ job, actions }: { job: JobRow; actions: QuickActions }) {
  const { t } = useTranslation('inbox')
  return (
    // Nada de aquí abre la ficha; los clics del menú (en un portal) también suben hasta la fila.
    <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
      {actions.openable && job.url && (
        <Button variant="ghost" size="xs" asChild>
          <a
            href={job.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={openJobLabel(job.site, job.title, job.company)}
            title={siteTitle(job.site)}
          >
            <ArrowSquareOutIcon />
            {t('quick.open')}
          </a>
        </Button>
      )}
      <div className="inline-flex">
        <Button
          variant="outline"
          size="xs"
          onClick={() => actions.onDiscard(job)}
          aria-label={t('quick.discardJob', { title: job.title })}
          className="rounded-r-none"
        >
          <ProhibitIcon />
          {t('quick.discard')}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon-xs"
              aria-label={t('quick.moreReasons', { title: job.title })}
              className="rounded-l-none border-l-0"
            >
              <CaretDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => actions.onDiscardWith(job)}>{t('quick.otherReason')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

/** «Mover a…» de la barra de selección: todos los destinos; las que no puedan, se saltan. */
function BulkMoveMenu({ onMove, disabled }: { onMove: (target: ManualTarget) => void; disabled: boolean }) {
  const { t } = useTranslation('inbox')
  const label = useTargetLabel()
  const { forward } = targetsFor('pending_detail')
  const closing: CloseTarget[] = ['rejected', 'withdrawn']
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="rounded-full" disabled={disabled} aria-label={t('manual.bulkMoveLabel')}>
          <ArrowRightIcon />
          {t('manual.bulkMove')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" side="top" className="min-w-52">
        {forward.map((target) => (
          <DropdownMenuItem key={target} onSelect={() => onMove(target)}>
            {label(target)}
            {target !== 'approved' && <span className="ml-auto text-xs text-muted-foreground">{t('manual.asksDate')}</span>}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {closing.map((target) => (
          <DropdownMenuItem key={target} onSelect={() => onMove(target)}>
            {t(`manual.close.${target}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function JobTable({
  jobs,
  sort,
  onSort,
  closedView,
  reasonView,
  actions,
  originFilter,
}: {
  jobs: JobRow[]
  sort: Sort
  onSort: (sort: Sort) => void
  closedView: boolean
  reasonView: boolean
  actions?: QuickActions
  /** El filtro de la cabecera «Origen». */
  originFilter?: ReactNode
}) {
  const { t } = useTranslation('inbox')
  const navigate = useNavigate()
  const profileMissing = useEditableProfile().data?.exists === false
  const picked = actions ? jobs.filter((job) => actions.selected.has(job.id)).length : 0
  return (
    <>
      {/* Escritorio: tabla */}
      <table className="hidden w-full text-sm md:table">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            {actions && (
              <th className="w-0 pb-3 pl-4 font-medium" onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={picked > 0 && picked === jobs.length}
                  ref={(el) => {
                    if (el) el.indeterminate = picked > 0 && picked < jobs.length
                  }}
                  onChange={actions.onToggleAll}
                  aria-label={t('quick.selectAll')}
                  className="size-4 cursor-pointer accent-primary"
                />
              </th>
            )}
            <th className="pb-3 pl-4 font-medium">{t('columns.job')}</th>
            <th className="pb-3 pr-6 font-medium">
              <span className="inline-flex items-center gap-1">
                {t('columns.origin')}
                {originFilter}
              </span>
            </th>
            <th className="pb-3 pr-6 font-medium">{t('columns.mode')}</th>
            <SortHeader field="salary" current={sort} onSort={onSort} className="pr-6">
              {t('columns.salary')}
            </SortHeader>
            <SortHeader field="score" current={sort} onSort={onSort} className="pr-6 text-right">
              {t('columns.fit')}
            </SortHeader>
            <th className="pb-3 font-medium">{t('columns.stage')}</th>
            {reasonView && <th className="pb-3 pr-6 font-medium">{t('columns.reason')}</th>}
            <SortHeader
              field="posted"
              current={sort}
              onSort={onSort}
              className={cn('text-right', closedView || actions?.rowButtons ? 'pr-6' : 'pr-4')}
            >
              {t('columns.posted')}
            </SortHeader>
            {closedView && (
              <SortHeader field="closed" current={sort} onSort={onSort} className="pr-4 text-right">
                {t('columns.closed')}
              </SortHeader>
            )}
            {actions?.rowButtons && (
              <th className="pb-3 pr-4 text-right font-medium">
                <span className="sr-only">{t('columns.actions')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y">
          {jobs.map((job) => (
            <tr
              key={job.id}
              onClick={() => navigate(`/jobs/${job.id}`)}
              className="group cursor-pointer transition-colors hover:bg-foreground/[0.025]"
            >
              {actions && (
                <td className="py-3.5 pl-4" onClick={(e) => e.stopPropagation()}>
                  <SelectBox job={job} actions={actions} />
                </td>
              )}
              <td className="py-3.5 pl-4 pr-6">
                <div className="flex items-center gap-2">
                  <Link
                    to={`/jobs/${job.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="rounded-sm font-medium text-foreground underline-offset-4 outline-none group-hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                  >
                    {job.title}
                  </Link>
                  {job.risk_flags.length > 0 && <RiskMark />}
                  <ReopenedBadge reopeningOf={job.reopening_of} />
                  <SignalBadges signals={job.signals} />
                  <KnownBadge count={job.known_contacts} />
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  {job.company}
                  <CompanyAppsBadge count={job.company_active} company={job.company} className="ml-1.5 align-[1px]" />
                  {job.location && <span className="text-muted-foreground/70">, {job.location}</span>}
                </div>
              </td>
              <td className="max-w-44 py-3.5 pr-6 whitespace-nowrap">
                <OriginLabel job={job} className="max-w-full" />
              </td>
              <td className="py-3.5 pr-6 whitespace-nowrap">
                <RemoteMode mode={job.remote_mode} />
              </td>
              <td className="py-3.5 pr-6 whitespace-nowrap">
                <Salary salary={job.salary} />
              </td>
              <td className="py-3.5 pr-6 text-right">
                {job.score == null ? <NoScore job={job} profileMissing={profileMissing} /> : <ScoreBadge score={job.score} />}
              </td>
              <td className="py-3.5 pr-6">
                {actions ? (
                  <StageMenu stage={job.stage} title={job.title} onMove={(target) => actions.onMove(job, target)} />
                ) : (
                  <StageBadge stage={job.stage} />
                )}
              </td>
              {reasonView && (
                <td className="py-3.5 pr-6 whitespace-nowrap text-muted-foreground">
                  <CloseReasonLabel reason={job.close_reason} />
                </td>
              )}
              <td
                className={cn(
                  'py-3.5 text-right whitespace-nowrap text-muted-foreground',
                  closedView || actions?.rowButtons ? 'pr-6' : 'pr-4',
                )}
              >
                <PublishedDate job={job} />
              </td>
              {closedView && (
                <td className="py-3.5 pr-4 text-right whitespace-nowrap text-muted-foreground">
                  <ClosedDate job={job} />
                </td>
              )}
              {actions?.rowButtons && (
                <td className="py-3.5 pr-4">
                  <RowActions job={job} actions={actions} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Móvil: lista */}
      <ul className="divide-y md:hidden">
        {jobs.map((job) => (
          <li key={job.id} className={cn(actions && 'flex items-start gap-3 pl-4')}>
            {actions && (
              <div className="pt-5">
                <SelectBox job={job} actions={actions} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <Link
                to={`/jobs/${job.id}`}
                className={cn('block py-4 active:bg-foreground/[0.03]', actions ? 'pr-4 pb-2' : 'px-4')}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-medium">
                      <span className="truncate">{job.title}</span>
                      {job.risk_flags.length > 0 && (
                        <WarningIcon className="size-4 shrink-0 text-warning-foreground" weight="fill" />
                      )}
                      <ReopenedBadge reopeningOf={job.reopening_of} />
                  <SignalBadges signals={job.signals} />
                    <KnownBadge count={job.known_contacts} />
                    </p>
                    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <span className="truncate">{job.company}</span>
                      <CompanyAppsBadge count={job.company_active} company={job.company} />
                    </p>
                  </div>
                  <StageBadge stage={job.stage} />
                </div>
                <p className="mt-2 flex gap-3 text-xs text-muted-foreground">
                  {job.score != null && <span className="tabular font-medium text-foreground">{job.score}/100</span>}
                  <RemoteMode mode={job.remote_mode} />
                  {job.salary && <Salary salary={job.salary} />}
                  <OriginLabel job={job} />
                  {closedView && job.closed_at ? (
                    <time dateTime={job.closed_at}>{t('closedWhen', { when: formatRelative(job.closed_at) })}</time>
                  ) : (
                    <PublishedDate job={job} />
                  )}
                  {reasonView && job.close_reason && <span>{t(`closeReason.${job.close_reason}`)}</span>}
                </p>
              </Link>
              {actions?.rowButtons && (
                <div className="pr-4 pb-3">
                  <RowActions job={job} actions={actions} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Debajo de la lista: cuántas deja fuera «Ocultar las de más de N días», con «Ver todas». */
function HiddenByAge({ count, days, onShowAll }: { count: number; days: number | undefined; onShowAll: () => void }) {
  const { t } = useTranslation('inbox')
  return (
    <p role="status" className="border-t px-4 py-2.5 text-xs text-muted-foreground">
      {t('origin.hiddenByAge', { count, days })}{' '}
      <button type="button" onClick={onShowAll} className="text-primary underline underline-offset-4 hover:text-primary/80">
        {t('origin.showAll')}
      </button>
    </p>
  )
}

/** Las etapas como filtros, con cuántas hay en cada una. Las vacías se ven, atenuadas. */
function StageFilter({
  stage,
  onChange,
}: {
  stage: Stage | undefined
  onChange: (stage: Stage | undefined, byKeys: boolean) => void
}) {
  const { t } = useTranslation('inbox')
  const { data } = useStatus()
  const items: { key: Stage | undefined; label: string; count?: number }[] = [
    { key: undefined, label: t('allStages'), count: data?.total },
    ...STAGES.map((s) => ({ key: s, label: STAGE_LABEL[s], count: data?.by_stage[s] })),
  ]
  // Un solo Tab para las nueve: las flechas pasan de una a otra.
  const radios = useRadioGroup(
    items.map((i) => i.key),
    stage,
    onChange,
  )
  return (
    <div className="scroll-row -mx-4 mb-3 px-4 pb-3 sm:mx-0 sm:px-0">
      <div {...radios.group} aria-label={t('filterStage')} className="flex min-w-max gap-1.5">
        {items.map(({ key, label, count }, index) => {
          const selected = stage === key
          return (
            <button
              key={key ?? 'all'}
              type="button"
              {...radios.item(key, index)}
              className={cn(
                'flex items-baseline gap-1.5 rounded-md border px-2.5 py-1 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected
                  ? 'border-foreground bg-foreground text-background'
                  : 'bg-card text-foreground/80 hover:border-foreground/30',
                !selected && !count && 'text-muted-foreground/60',
              )}
            >
              {label}
              <span className={cn('tabular text-xs', selected ? 'text-background/70' : 'text-muted-foreground')}>
                {count ?? 0}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TableSkeleton() {
  const { t } = useTranslation('inbox')
  return (
    <div aria-busy="true" aria-label={t('loadingJobs')} className="divide-y">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-6 px-4 py-4">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-[min(22rem,70%)]" />
            <Skeleton className="h-3.5 w-40" />
          </div>
          <Skeleton className="hidden h-4 w-16 md:block" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="hidden h-4 w-16 md:block" />
        </div>
      ))}
    </div>
  )
}

export function InboxPage() {
  const { t } = useTranslation('inbox')
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  // «Bandeja de ofertas» en la ficha de una oferta vuelve a esta misma vista.
  useEffect(() => rememberInboxView(location.pathname, location.search), [location.pathname, location.search])
  const stageParam = params.get('stage')
  const stage = isStage(stageParam) ? stageParam : undefined
  const page = Math.max(1, Number(params.get('page')) || 1)
  const sort = parseSort(params, stage)
  const filters = parseFilters(params, stage)
  // Varias etapas a la vez, solo en «Todas».
  const stages = stage === undefined ? parseStages(params) : undefined
  const ids = parseIds(params)
  const noStages = stages?.length === 0
  const quick = stage !== undefined && QUICK_DISCARD.includes(stage)
  // La selección es de una vista (filtro, etapa, búsqueda y página): al cambiar, no se arrastra.
  // «Seleccionar las N que cumplen el filtro» (`all`): la acción va con el filtro, no con los ids.
  const viewKey = params.toString()
  const [selection, setSelection] = useState<{ view: string; ids: Set<number>; all: boolean }>(() => ({
    view: viewKey,
    ids: new Set(),
    all: false,
  }))
  const current = selection.view === viewKey
  const selected = current ? selection.ids : EMPTY_SELECTION
  const allMatching = current && selection.all
  const setSelected = (next: Set<number> | ((prev: Set<number>) => Set<number>)) =>
    setSelection((prev) => {
      const base = prev.view === viewKey ? prev.ids : EMPTY_SELECTION
      return { view: viewKey, ids: typeof next === 'function' ? next(base) : next, all: false }
    })
  const setAllMatching = (all: boolean) =>
    setSelection((prev) => ({ view: viewKey, ids: prev.view === viewKey ? prev.ids : EMPTY_SELECTION, all }))
  const [dialogJob, setDialogJob] = useState<JobRow | null>(null)
  // Con una etapa elegida, las que se mueven dejan de ser suyas: se ocultan ya, sin esperar a
  // que la lista se recargue. «Deshacer» las devuelve.
  const [hidden, setHidden] = useState<Set<number>>(() => new Set())
  const manual = useManualStage({
    onMoved: (result) => {
      setSelected((prev) => without(prev, result.moved))
      if (stage) setHidden((prev) => new Set([...prev, ...result.moved]))
    },
    onUndone: (ids) => setHidden((prev) => without(prev, ids)),
  })
  const [search, setSearch] = useState(params.get('q') ?? '')
  const q = useDebounced(search.trim())

  // La búsqueda vive en la URL: se puede recargar o compartir la vista.
  useEffect(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if ((prev.get('q') ?? '') === q) return prev
        if (q) next.set('q', q)
        else next.delete('q')
        next.delete('page')
        return next
      },
      { replace: true },
    )
  }, [q, setParams])

  const { data, isPending, isError, error, refetch, isPlaceholderData } = useJobs({ stage, stages, q, page, ids, ...sort, ...filterQuery(filters) }, { enabled: !noStages })

  const update = (changes: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace })
  }

  // El orden vive en la URL, como el filtro; el de por defecto no se escribe.
  const setSort = (next: Sort) => {
    const isDefault = next.sort === DEFAULT_SORT.sort && next.dir === DEFAULT_SORT.dir
    update({ sort: isDefault ? null : next.sort, dir: isDefault ? null : next.dir, page: null })
  }

  const total = data?.total ?? 0
  const hiddenByAge = data?.hidden_by_age ?? 0

  // Los portales y métodos van repetidos en la URL (`?portal=LinkedIn&portal=company`).
  const setOrigin = ({ portals, methods }: { portals: string[]; methods: JobMethod[] }) => {
    const next = new URLSearchParams(params)
    next.delete('portal')
    next.delete('method')
    next.delete('page')
    for (const portal of portals) next.append('portal', portal)
    for (const method of methods) next.append('method', method)
    setParams(next)
  }
  const originFilter = (
    <OriginFilter stage={stage} stages={stages} portals={filters.portals} methods={filters.methods} onChange={setOrigin} />
  )
  const filtered = Boolean(stage || stages || q || hasFilters(filters))
  const visible = (data?.items ?? []).filter((job) => !hidden.has(job.id))
  const picked = visible.filter((job) => selected.has(job.id))
  const pageAll = visible.length > 0 && picked.length === visible.length
  const selectedCount = allMatching ? total : picked.length

  const filterBody = (): InboxFilter => {
    const body: InboxFilter = { stage, stages, q: q || undefined, ...filterQuery(filters) }
    return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)) as InboxFilter
  }

  /** A qué ofertas se aplica una acción de la barra: las marcadas o todas las del filtro. */
  const selectionScope = (): MoveScope => {
    if (allMatching) return ids ? { jobIds: ids } : { filter: filterBody(), count: total }
    return picked.length === 1 ? { jobIds: [picked[0].id], title: picked[0].title } : { jobIds: picked.map((job) => job.id) }
  }

  const one = (job: JobRow): MoveScope => ({ jobIds: [job.id], title: job.title })
  const actions: QuickActions = {
    rowButtons: quick,
    openable: stage === 'pending_detail',
    selected,
    onToggle: (id) => {
      setAllMatching(false)
      setSelected((prev) => (prev.has(id) ? without(prev, [id]) : new Set(prev).add(id)))
    },
    onToggleAll: () => {
      setAllMatching(false)
      setSelected(pageAll ? new Set() : new Set(visible.map((job) => job.id)))
    },
    onDiscard: (job) => manual.move('discarded', one(job), { reason: QUICK_REASON }),
    onDiscardWith: setDialogJob,
    onMove: (job, target) =>
      manual.move(target, one(job), { reopen: job.stage === 'closed', ...(target === 'discarded' ? { reason: QUICK_REASON } : {}) }),
  }

  return (
    <div className="animate-in fade-in duration-300">
      <div className="mb-4 flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {stage ? STAGE_LABEL[stage] : t('title')}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isPending ? t('loading', { ns: 'common' }) : t('count', { count: total })}
          {q && t('matching', { q })}
        </p>
      </div>

      <StageGuide stage={stage} />

      <StageFilter stage={stage} onChange={(next, byKeys) => update({ stage: next ?? null, page: null }, byKeys)} />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label={t('search')}
            placeholder={t('search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 bg-card pl-9"
          />
        </div>
        <Select
          value={`${sort.sort}:${sort.dir}`}
          onValueChange={(value) => {
            const [field, dir] = value.split(':')
            setSort({ sort: field as JobSort, dir: dir as SortDirection })
          }}
        >
          <SelectTrigger aria-label={t('sortLabel')} className="h-10 w-full bg-card data-[size=default]:h-10 md:hidden">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.filter((option) => sortsFor(stage).includes(option.value.split(':')[0] as JobSort)).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {t(`sort.${option.label}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <InboxFilters
        filters={filters}
        stage={stage}
        stages={stages}
        onChange={(changes) => update(changes)}
        onClear={() => {
          const next = new URLSearchParams(params)
          for (const key of ['mode', 'salary', 'fit', 'reason', 'stages', 'page', 'portal', 'method', 'age']) next.delete(key)
          setParams(next)
        }}
      />

      <div className="mb-4 space-y-3 empty:hidden">
        {ids && (
          <div role="status" className="flex items-center gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm">
            <FunnelIcon className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
            <p className="min-w-0 flex-1">{t('byIds.body', { count: ids.length })}</p>
            <Button size="sm" variant="outline" onClick={() => update({ ids: null, page: null })}>
              {t('byIds.clear')}
            </Button>
          </div>
        )}
        <ClosureBanner />
        <RepublishedBanner />
        <DuplicatesBanner />
        {pageAll && total > visible.length && !ids && (
          <div role="status" className="flex items-center gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm">
            <p className="min-w-0 flex-1">
              {allMatching
                ? t('manual.allMatchingSelected', { count: total })
                : t('manual.pageSelected', { count: visible.length })}
            </p>
            {allMatching ? (
              <Button size="sm" variant="ghost" onClick={() => setAllMatching(false)}>
                {t('quick.clearSelection')}
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setAllMatching(true)}>
                {t('manual.selectAllMatching', { count: total })}
              </Button>
            )}
          </div>
        )}
      </div>

      <section
        className={cn(
          'overflow-hidden rounded-xl border bg-card shadow-[0_1px_2px_oklch(0.2_0.02_250/0.04)] transition-opacity',
          isPlaceholderData && 'opacity-60',
        )}
      >
        {noStages ? (
          <EmptyState icon={<TrayIcon className="size-6" weight="duotone" />} title={t('stagePicker.emptyTitle')}>
            {t('stagePicker.emptyBody')}
          </EmptyState>
        ) : isPending ? (
          <TableSkeleton />
        ) : isError ? (
          <ErrorState error={error} onRetry={() => refetch()} className="m-4 border-0" />
        ) : data.items.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={<MagnifyingGlassIcon className="size-6" weight="duotone" />}
              title={t('noResults.title')}
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('')
                    setParams(new URLSearchParams())
                  }}
                >
                  <XIcon />
                  {t('noResults.clear')}
                </Button>
              }
            >
              {t('noResults.body')}
            </EmptyState>
          ) : (
            <EmptyState
              icon={<TrayIcon className="size-6" weight="duotone" />}
              title={t('empty.title')}
              action={
                <Button asChild>
                  <Link to="/nueva">
                    <PlusIcon weight="bold" />
                    {t('empty.addFirst')}
                  </Link>
                </Button>
              }
            >
              <Trans
                t={t}
                i18nKey="empty.body"
                components={{ code: <code className="font-mono text-foreground" /> }}
              />
            </EmptyState>
          )
        ) : (
          <div className="pt-3 md:pt-4">
            <JobTable
              jobs={visible}
              sort={sort}
              onSort={setSort}
              closedView={stage === 'closed'}
              reasonView={showsReason(stage)}
              actions={actions}
              originFilter={originFilter}
            />
            {hiddenByAge > 0 && <HiddenByAge count={hiddenByAge} days={filters.age} onShowAll={() => update({ age: null, page: null })} />}
          </div>
        )}
      </section>

      {/* Flota sobre la lista (alto 0): marcar ofertas no mueve la cabecera ni la tabla. */}
      {selectedCount > 0 && (
        <div className="pointer-events-none sticky bottom-6 z-30 h-0">
          <div className="absolute inset-x-0 bottom-0 flex justify-center">
            <div className="pointer-events-auto flex items-center gap-2 rounded-full border bg-card py-1.5 pl-5 pr-1.5 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2">
              <p className="tabular mr-1">{t('quick.selectedCount', { count: selectedCount })}</p>
              <Button
                variant="ghost"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  setSelected(new Set())
                  setAllMatching(false)
                }}
              >
                {t('quick.clearSelection')}
              </Button>
              <BulkMoveMenu disabled={manual.busy} onMove={(target) => manual.move(target, selectionScope(), target === 'discarded' ? { reason: QUICK_REASON } : {})} />
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                disabled={manual.busy}
                onClick={() => manual.move('discarded', selectionScope(), { reason: QUICK_REASON })}
              >
                <ProhibitIcon />
                {t('quick.discardMany', { count: selectedCount })}
              </Button>
            </div>
          </div>
        </div>
      )}

      {manual.dialog}
      {manual.notice}

      <DiscardDialog
        open={dialogJob !== null}
        onOpenChange={(open) => !open && setDialogJob(null)}
        jobTitle={dialogJob?.title ?? ''}
        onConfirm={(choice) => {
          if (dialogJob) manual.move('discarded', one(dialogJob), choice)
          setDialogJob(null)
        }}
      />

      <Pager
        page={page}
        total={total}
        pageSize={PAGE_SIZE}
        onPage={(next) => update({ page: next > 1 ? String(next) : null })}
        className="mt-4"
      />
    </div>
  )
}
