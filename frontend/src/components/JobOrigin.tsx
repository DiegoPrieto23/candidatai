import { useState } from 'react'
import {
  ArrowsClockwiseIcon,
  BuildingsIcon,
  EnvelopeSimpleIcon,
  FunnelIcon,
  HandIcon,
  RobotIcon,
} from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { JobMethod, JobRow, Stage } from '@/api/client'
import { useJobOrigins } from '@/api/queries'
import { Switch } from '@/components/Switch'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDate, formatRelative } from '@/lib/labels'
import { AGE_OPTIONS, COMPANY_PORTAL, METHODS, rememberAge, rememberedAge, usePortalLabel } from '@/lib/jobOrigin'
import { cn } from '@/lib/utils'

const METHOD_ICON: Record<JobMethod, Icon> = {
  agent: RobotIcon,
  email: EnvelopeSimpleIcon,
  manual: HandIcon,
  company: BuildingsIcon,
  connector: ArrowsClockwiseIcon,
}

type Origin = Pick<JobRow, 'portal' | 'method' | 'site'>
type Dated = Pick<JobRow, 'posted_at' | 'posted_approx' | 'first_seen_at'>

/** Cómo llegó (icono con el texto al pasar el ratón) y el portal donde está publicada. */
export function OriginLabel({ job, className }: { job: Origin; className?: string }) {
  const { t } = useTranslation('inbox')
  const portalLabel = usePortalLabel()
  const method = job.method ?? undefined
  const MethodIcon = method ? METHOD_ICON[method] : undefined
  const ats = job.site?.kind === 'ats' ? job.site.name : null
  const how = method ? t(`origin.method.${method}`) + (ats ? ` (${ats})` : '') : undefined
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      {MethodIcon && how && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0} role="img" aria-label={how} className="inline-flex shrink-0 rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <MethodIcon className="size-4" />
            </span>
          </TooltipTrigger>
          <TooltipContent>{how}</TooltipContent>
        </Tooltip>
      )}
      {job.portal ? (
        <span className="truncate" title={ats && job.portal === COMPANY_PORTAL ? ats : undefined}>
          {portalLabel(job.portal)}
        </span>
      ) : (
        <span className="text-muted-foreground/70">{t('origin.unknownPortal')}</span>
      )}
    </span>
  )
}

/** «~hace 3 días» si se publicó entonces (aproximada con «~»); si no se sabe, cuándo se vio. */
export function PublishedDate({ job }: { job: Dated }) {
  const { t } = useTranslation('inbox')
  const seen = t('origin.seenOn', { date: formatDate(job.first_seen_at) })
  if (!job.posted_at) {
    return (
      <time dateTime={job.first_seen_at} title={`${t('origin.noPostedDate')} ${seen}`} className="italic">
        {t('origin.seenAgo', { when: formatRelative(job.first_seen_at) })}
      </time>
    )
  }
  const posted = t(job.posted_approx ? 'origin.postedOnApprox' : 'origin.postedOn', { date: formatDate(job.posted_at) })
  return (
    <time dateTime={job.posted_at} title={`${posted} · ${seen}`}>
      {job.posted_approx && (
        <>
          <span aria-hidden className="mr-px font-semibold text-foreground">
            ~
          </span>
          <span className="sr-only">{t('origin.approx')} </span>
        </>
      )}
      {formatRelative(job.posted_at)}
    </time>
  )
}

/** El filtro de la columna «Origen»: portales (con cuántas hay) y cómo llegaron. */
export function OriginFilter({
  stage,
  stages,
  portals,
  methods,
  onChange,
}: {
  stage: Stage | undefined
  stages: Stage[] | undefined
  portals: string[]
  methods: JobMethod[]
  onChange: (next: { portals: string[]; methods: JobMethod[] }) => void
}) {
  const { t } = useTranslation('inbox')
  const portalLabel = usePortalLabel()
  // Solo se piden al abrir el menú: no hace falta una consulta más en cada carga de la Bandeja.
  const [open, setOpen] = useState(false)
  const { data } = useJobOrigins({ stage, stages }, open)
  const active = portals.length + methods.length
  const togglePortal = (portal: string) =>
    onChange({ portals: portals.includes(portal) ? portals.filter((p) => p !== portal) : [...portals, portal], methods })
  const toggleMethod = (method: JobMethod) =>
    onChange({ portals, methods: methods.includes(method) ? methods.filter((m) => m !== method) : [...methods, method] })
  // Los elegidos que ya no tienen ofertas en esta vista siguen en la lista, para poder quitarlos.
  const portalRows = [
    ...(data?.portals ?? []),
    ...portals.filter((p) => !data?.portals.some((row) => row.portal === p)).map((portal) => ({ portal, count: 0 })),
  ]
  const methodCount = (method: JobMethod) => data?.methods.find((row) => row.method === method)?.count ?? 0
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={active ? t('origin.filterActive', { count: active }) : t('origin.filter')}
          className={cn(
            '-my-1 h-6 gap-1 px-1.5 text-xs font-medium text-muted-foreground',
            active > 0 && 'bg-secondary text-foreground',
          )}
        >
          <FunnelIcon weight={active ? 'fill' : 'regular'} />
          {active > 0 && <span className="tabular">{active}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] min-w-60 overflow-y-auto">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t('origin.portals')}</DropdownMenuLabel>
        {portalRows.map((row) => (
          <DropdownMenuCheckboxItem
            key={row.portal}
            checked={portals.includes(row.portal)}
            onCheckedChange={() => togglePortal(row.portal)}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="flex-1 truncate">{portalLabel(row.portal)}</span>
            <span className="tabular text-xs text-muted-foreground">{row.count}</span>
          </DropdownMenuCheckboxItem>
        ))}
        {data && portalRows.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">{t('origin.noPortals')}</p>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t('origin.methods')}</DropdownMenuLabel>
        {METHODS.filter((method) => methodCount(method) > 0 || methods.includes(method)).map((method) => {
          const MethodIcon = METHOD_ICON[method]
          return (
            <DropdownMenuCheckboxItem
              key={method}
              checked={methods.includes(method)}
              onCheckedChange={() => toggleMethod(method)}
              onSelect={(e) => e.preventDefault()}
            >
              <MethodIcon className="text-muted-foreground" />
              <span className="flex-1">{t(`origin.method.${method}`)}</span>
              <span className="tabular text-xs text-muted-foreground">{methodCount(method)}</span>
            </DropdownMenuCheckboxItem>
          )
        })}
        {active > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange({ portals: [], methods: [] })}>{t('origin.clear')}</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** «Ocultar las de más de [30] días»: el interruptor y los días, que se recuerdan. */
export function AgeSwitch({ days, onChange }: { days: number | undefined; onChange: (days: number | undefined) => void }) {
  const { t } = useTranslation('inbox')
  const shown = days ?? rememberedAge()
  return (
    <div role="group" aria-label={t('origin.hideOld', { days: shown })} className="ml-auto flex items-center gap-2 text-sm">
      <Switch checked={days !== undefined} label={t('origin.hideOld', { days: shown })} onChange={(on) => onChange(on ? shown : undefined)} />
      <span aria-hidden>{t('origin.hideOldBefore')}</span>
      <Select
        value={String(shown)}
        onValueChange={(value) => {
          rememberAge(Number(value))
          onChange(Number(value))
        }}
      >
        <SelectTrigger aria-label={t('origin.ageDays')} className="h-8 w-auto bg-card data-[size=default]:h-8">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {AGE_OPTIONS.map((value) => (
            <SelectItem key={value} value={String(value)}>
              {value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span aria-hidden>{t('origin.hideOldAfter')}</span>
    </div>
  )
}
