import { useEffect, useState, type ComponentType, type ReactElement, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  CalendarDotsIcon,
  ChartLineUpIcon,
  ChatsCircleIcon,
  DesktopIcon,
  GlobeIcon,
  HouseIcon,
  KanbanIcon,
  ListIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  PlusIcon,
  QuotesIcon,
  QuestionIcon,
  RobotIcon,
  SidebarSimpleIcon,
  SunIcon,
  TrayIcon,
  UserCircleIcon,
  XIcon,
  type IconProps,
} from '@phosphor-icons/react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useEditableProfile, useFollowups, useReplies, useStatus } from '@/api/queries'
import { AboutButton } from '@/components/AboutDialog'
import { LanguageFlag } from '@/components/LanguageFlag'
import { Button } from '@/components/ui/button'
import { useDailyNoteEnabled } from '@/lib/dailyNote'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useLanguage } from '@/lib/i18n'
import { preloadRoute } from '@/lib/pages'
import { useProfileUnsaved } from '@/lib/profileUnsaved'
import { useNoPlatforms } from '@/lib/firstSteps'
import { useTheme, type ThemeChoice } from '@/lib/theme'
import { languageName } from '@/locales'
import { SIDEBAR_ICON, SIDEBAR_ITEM } from '@/lib/sidebar'
import { cn } from '@/lib/utils'

// --- Recuentos --------------------------------------------------------------------------------

/** Lo que espera algo de ti en cada página. `strong`: te toca a ti; si no, es informativo. */
type CountLabel = 'toReview' | 'agent' | 'followUp'
type Count = { value: number; strong: boolean; label: CountLabel | null }
/** Lo que falta en una entrada sin cifra que dar: se ve como un punto y lo dice al lector de pantalla. */
type Signal = 'noProfile' | 'unsaved' | 'noPlatforms'

/** Candidaturas que llevan días sin respuesta: toca un seguimiento. */
function useFollowupsCount(): Count {
  const { data } = useFollowups()
  return { value: data?.followups.length ?? 0, strong: true, label: 'followUp' }
}

/** Correos de empresas con una propuesta que espera a que la aceptes o la ignores. */
function useRepliesCount(): Count {
  const { data } = useReplies()
  return { value: data?.counts.proposed ?? 0, strong: true, label: 'toReview' }
}

/** Los encargos pendientes para tu próxima sesión. */
function useAgentCount(): Count {
  const { data } = useStatus()
  return { value: data?.agent_requests ?? 0, strong: false, label: 'agent' }
}

/** Sin perfil no hay encaje ni CV, y unos cambios sin guardar se pierden al salir. */
function useProfileSignal(): Signal | null {
  const unsaved = useProfileUnsaved()
  const { data } = useEditableProfile()
  if (data && !data.exists) return 'noProfile'
  return unsaved > 0 ? 'unsaved' : null
}

/** Sin portales en «Dónde buscar» no hay búsqueda que lanzar: es el otro primer paso. */
function useSearchSignal(): Signal | null {
  return useNoPlatforms() ? 'noPlatforms' : null
}

function CountBadge({ count }: { count: Count }) {
  if (!count.value) return null
  return (
    <span
      aria-hidden
      className={cn(
        'tabular ml-auto grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[0.7rem] font-semibold',
        count.strong ? 'bg-primary text-primary-foreground' : 'bg-foreground/10 text-foreground/80',
      )}
    >
      {count.value}
    </span>
  )
}

// --- Entradas -----------------------------------------------------------------------------------

type EntryKey =
  | 'home'
  | 'profile'
  | 'inbox'
  | 'search'
  | 'processes'
  | 'calendar'
  | 'replies'
  | 'funnel'
  | 'agent'

type Entry = {
  to: string
  label: EntryKey
  icon: ComponentType<IconProps>
  end?: boolean
  useCount?: () => Count
  useSignal?: () => Signal | null
  /** Otras rutas en las que esta entrada cuenta como la activa (la ficha de una oferta…). */
  alsoActive?: string[]
}

type GroupKey = 'search' | 'processes' | 'settings'

const NAV_GROUPS: { title: GroupKey | null; entries: Entry[] }[] = [
  {
    title: null,
    entries: [
      { to: '/', label: 'home', icon: HouseIcon, end: true },
      { to: '/perfil', label: 'profile', icon: UserCircleIcon, useSignal: useProfileSignal },
    ],
  },
  {
    title: 'search',
    entries: [
      { to: '/buscar', label: 'search', icon: MagnifyingGlassIcon, alsoActive: ['/fuentes'], useSignal: useSearchSignal },
      { to: '/bandeja', label: 'inbox', icon: TrayIcon, alsoActive: ['/jobs/'] },
    ],
  },
  {
    title: 'processes',
    entries: [
      { to: '/procesos', label: 'processes', icon: KanbanIcon, useCount: useFollowupsCount },
      { to: '/calendario', label: 'calendar', icon: CalendarDotsIcon },
      { to: '/respuestas', label: 'replies', icon: ChatsCircleIcon, useCount: useRepliesCount },
      { to: '/resultados', label: 'funnel', icon: ChartLineUpIcon },
    ],
  },
  {
    title: 'settings',
    entries: [{ to: '/agente', label: 'agent', icon: RobotIcon, useCount: useAgentCount }],
  },
]

const noCount = (): Count => ({ value: 0, strong: false, label: null })
const noSignal = (): Signal | null => null

/** Para qué sirve una entrada de la barra, al pasar el ratón. Con la barra plegada, también su nombre (`title`). */
function SideHint({ hint, title, children }: { hint: string; title?: ReactNode; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={6} className="max-w-60 text-left text-pretty">
        {title && <span className="block font-semibold">{title}</span>}
        {hint}
      </TooltipContent>
    </Tooltip>
  )
}

function NavEntry({ entry, collapsed, onNavigate }: { entry: Entry; collapsed: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation('nav')
  const count = (entry.useCount ?? noCount)()
  const signal = (entry.useSignal ?? noSignal)()
  const label = t(`entries.${entry.label}`)
  const Icon = entry.icon
  const { pathname } = useLocation()
  const isActive =
    (entry.end ? pathname === entry.to : pathname === entry.to || pathname.startsWith(`${entry.to}/`)) ||
    (entry.alsoActive?.some((prefix) => pathname.startsWith(prefix)) ?? false)
  const link = (
    <Link
      to={entry.to}
      onClick={onNavigate}
      // Al acercarse al enlace ya se descarga la página: el clic no espera a la red.
      onMouseEnter={() => preloadRoute(entry.to)}
      onFocus={() => preloadRoute(entry.to)}
      // El nombre completo, con lo que te espera: «Por revisar (3 por revisar)».
      aria-label={
        count.value && count.label
          ? t('entryWithCount', { label, count: count.value, what: t(`counts.${count.label}`) })
          : signal
            ? t('entryWithSignal', { label, what: t(`signals.${signal}`) })
            : label
      }
      aria-current={isActive ? 'page' : undefined}
      className={cn(
          'relative flex items-center gap-2.5 rounded-md text-[15px] transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          collapsed ? 'size-8 justify-center' : 'h-7 px-2.5 tall:h-8 tall:text-base',
          isActive
            ? 'bg-foreground/[0.07] font-medium text-foreground dark:bg-foreground/10'
            : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground',
      )}
    >
      <Icon
        className={cn('size-[18px] shrink-0', !collapsed && 'tall:size-5')}
        weight={isActive ? 'fill' : 'regular'}
        aria-hidden
      />
          {collapsed ? (
            (count.value > 0 || signal) && (
              <span
                aria-hidden
                className={cn(
                  'absolute top-1 right-1 size-2 rounded-full',
                  count.strong || signal ? 'bg-primary' : 'bg-foreground/40',
                )}
              />
            )
          ) : (
            <>
              <span className="truncate">{label}</span>
              <CountBadge count={count} />
              {signal && <span aria-hidden className="ml-auto size-2 rounded-full bg-primary" />}
            </>
          )}
    </Link>
  )
  // En el cajón no: al abrirlo, el foco cae en la primera entrada y saldría solo.
  if (onNavigate) return link
  return (
    <SideHint
      hint={t(`hints.${entry.label}`)}
      title={
        collapsed && (
          <>
            {label}
            {count.value > 0 && ` · ${count.value}`}
            {signal && ` · ${t(`signals.${signal}`)}`}
          </>
        )
      }
    >
      {link}
    </SideHint>
  )
}

export function NavLinks({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation('nav')
  return (
    <nav aria-label={t('mainNav')} className="grid gap-3 tall:gap-3.5">
      {NAV_GROUPS.map((group) => (
        <div key={group.title ?? 'inicio'} className="grid gap-0.5">
          {group.title &&
            (collapsed ? (
              <div className="mx-auto my-1 h-px w-5 bg-border" aria-hidden />
            ) : (
              // Etiqueta de la lista, no un encabezado: no compite con el título de cada página.
              <span
                aria-hidden
                className="px-2.5 pb-0.5 text-[0.65rem] font-semibold tall:text-[0.72rem] tracking-wider text-muted-foreground/80 uppercase"
              >
                {t(`groups.${group.title}`)}
              </span>
            ))}
          <ul className="grid gap-0.5" aria-label={group.title ? t(`groups.${group.title}`) : undefined}>
            {group.entries.map((entry) => (
              <li key={entry.to}>
                <NavEntry entry={entry} collapsed={collapsed} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

// --- Marca y tema -------------------------------------------------------------------------------

/** El isotipo de `docs/brand/mark.svg`: torso de una persona con un sello de verificado por cabeza (fase 23.5a). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <rect width="64" height="64" rx="14" fill="#0F766E" />
      <path d="M12 64 C12 47 20.5 40.5 32 40.5 C43.5 40.5 52 47 52 64 Z" fill="#FFFFFF" />
      <polygon
        points="32.00,9.40 34.74,11.76 38.30,11.09 39.50,14.50 42.91,15.70 42.24,19.26 44.60,22.00 42.24,24.74 42.91,28.30 39.50,29.50 38.30,32.91 34.74,32.24 32.00,34.60 29.26,32.24 25.70,32.91 24.50,29.50 21.09,28.30 21.76,24.74 19.40,22.00 21.76,19.26 21.09,15.70 24.50,14.50 25.70,11.09 29.26,11.76"
        fill="#FFFFFF"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path
        d="M26.4 21.6 L30.4 25.6 L37.8 18.2"
        fill="none"
        stroke="#0F766E"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight whitespace-nowrap tall:text-xl">
      <BrandMark className="size-8 shrink-0 tall:size-9" />
      <span className={cn(compact && 'sr-only')}>CandidatAI</span>
    </Link>
  )
}

const THEME_ICON: Record<ThemeChoice, typeof SunIcon> = { system: DesktopIcon, light: SunIcon, dark: MoonIcon }

export function ThemeToggle({ withLabel = false }: { withLabel?: boolean }) {
  const { t } = useTranslation('nav')
  const { choice, cycle } = useTheme()
  const Icon = THEME_ICON[choice]
  const label = t(`theme.${choice}`)
  const button = (
    <Button
      variant="ghost"
      size={withLabel ? 'sm' : 'icon'}
      onClick={cycle}
      aria-label={withLabel ? undefined : label}
      className={withLabel ? SIDEBAR_ITEM : SIDEBAR_ICON}
    >
      <Icon className="size-[18px]" />
      {withLabel && label}
    </Button>
  )
  if (withLabel) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Enciende o apaga la nota de ánimo de Inicio; es la forma de volver a verla si se apagó desde la nota. */
export function DailyNoteToggle({ withLabel = false }: { withLabel?: boolean }) {
  const { t } = useTranslation('nav')
  const { enabled, setEnabled } = useDailyNoteEnabled()
  const label = t(enabled ? 'dailyNote.on' : 'dailyNote.off')
  const button = (
    <Button
      variant="ghost"
      size={withLabel ? 'sm' : 'icon'}
      onClick={() => setEnabled(!enabled)}
      aria-label={withLabel ? undefined : label}
      className={cn(withLabel ? SIDEBAR_ITEM : SIDEBAR_ICON, !enabled && 'text-muted-foreground')}
    >
      <QuotesIcon className="size-[18px]" weight={enabled ? 'fill' : 'regular'} />
      {withLabel && label}
    </Button>
  )
  if (withLabel) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Selector de idioma (fase 23.6): un menú con los idiomas, no un ciclo a ciegas. */
export function LanguageMenu({ withLabel = false }: { withLabel?: boolean }) {
  const { t } = useTranslation('nav')
  const { language, setLanguage, languages } = useLanguage()
  const name = languageName(language)
  const label = t('language.button', { name })
  const button = (
    <Button
      variant="ghost"
      size={withLabel ? 'sm' : 'icon'}
      aria-label={label}
      className={withLabel ? SIDEBAR_ITEM : SIDEBAR_ICON}
    >
      <GlobeIcon className="size-[18px]" />
      {withLabel && (
        <>
          {name}
          <LanguageFlag language={language} />
        </>
      )}
    </Button>
  )
  return (
    <DropdownMenu>
      {withLabel ? (
        <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      )}
      <DropdownMenuContent side={withLabel ? 'top' : 'right'} align="start" className="min-w-[10rem]">
        <DropdownMenuRadioGroup value={language} onValueChange={setLanguage}>
          {languages.map((code) => (
            <DropdownMenuRadioItem key={code} value={code} lang={code}>
              <LanguageFlag language={code} />
              {languageName(code)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// --- Barra lateral (escritorio) -----------------------------------------------------------------

const COLLAPSED_KEY = 'cai-sidebar-collapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

function writeCollapsed(value: boolean) {
  try {
    localStorage.setItem(COLLAPSED_KEY, value ? '1' : '0')
  } catch {
    // Sin almacenamiento (ventana privada…): se recuerda solo mientras dure la página.
  }
}

export function Sidebar() {
  const { t } = useTranslation('nav')
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    writeCollapsed(next)
  }
  return (
    <aside
      aria-label={t('sidebar')}
      className={cn(
        'sidebar-ink sticky top-0 hidden h-[100dvh] shrink-0 flex-col border-r transition-[width] duration-200 lg:flex',
        collapsed ? 'w-16 items-center px-2' : 'w-60 px-3 tall:w-[264px]',
      )}
    >
      <div className={cn('flex h-12 shrink-0 items-center tall:h-[52px]', collapsed ? 'justify-center' : 'px-1.5')}>
        <Brand compact={collapsed} />
      </div>
      <NewJobButton collapsed={collapsed} />
      <div className="-mx-1 flex-1 overflow-y-auto px-1 py-2">
        <NavLinks collapsed={collapsed} />
      </div>
      <div className={cn('grid shrink-0 gap-0.5 border-t py-2', collapsed ? 'justify-items-center' : '')}>
        <HelpLink collapsed={collapsed} />
        <AboutButton collapsed={collapsed} />
        <LanguageMenu withLabel={!collapsed} />
        <ThemeToggle withLabel={!collapsed} />
        <DailyNoteToggle withLabel={!collapsed} />
        <SidebarButton collapsed={collapsed} onClick={toggle} />
      </div>
    </aside>
  )
}

/** La acción de crear, siempre a mano y en el mismo sitio. */
function NewJobButton({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation('nav')
  const label = t('header.newJob')
  // En «Nueva oferta», el activo es este botón y no la Bandeja.
  const here = useLocation().pathname === '/nueva'
  const button = (
    <Button
      asChild
      size={collapsed ? 'icon' : 'sm'}
      className={cn('mt-2 mb-2 shrink-0', !collapsed && 'w-full tall:h-9 tall:text-[15px]', here && 'ring-2 ring-ring/60 ring-offset-2 ring-offset-card')}
    >
      <Link
        to="/nueva"
        aria-current={here ? 'page' : undefined}
        aria-label={collapsed ? label : undefined}
        onMouseEnter={() => preloadRoute('/nueva')}
        onFocus={() => preloadRoute('/nueva')}
      >
        <PlusIcon weight="bold" />
        {!collapsed && label}
      </Link>
    </Button>
  )
  return (
    <SideHint hint={t('hints.newJob')} title={collapsed && label}>
      {button}
    </SideHint>
  )
}

/** «Cómo funciona»: ayuda, no un paso más de tu búsqueda, así que va abajo con los ajustes de la barra. */
function HelpLink({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation('nav')
  const label = t('entries.howItWorks')
  const here = useLocation().pathname === '/como-funciona'
  const link = (
    <Button
      asChild
      variant="ghost"
      size={collapsed ? 'icon' : 'sm'}
      className={cn(collapsed ? SIDEBAR_ICON : SIDEBAR_ITEM, here && 'text-foreground')}
    >
      <Link
        to="/como-funciona"
        onClick={onNavigate}
        aria-label={collapsed ? label : undefined}
        aria-current={here ? 'page' : undefined}
        onMouseEnter={() => preloadRoute('/como-funciona')}
        onFocus={() => preloadRoute('/como-funciona')}
      >
        <QuestionIcon className="size-[18px]" weight={here ? 'fill' : 'regular'} />
        {!collapsed && label}
      </Link>
    </Button>
  )
  if (onNavigate) return link
  return (
    <SideHint hint={t('hints.howItWorks')} title={collapsed && label}>
      {link}
    </SideHint>
  )
}

function SidebarButton({ collapsed, onClick }: { collapsed: boolean; onClick: () => void }) {
  const { t } = useTranslation('nav')
  const label = collapsed ? t('expand') : t('collapse')
  const button = (
    <Button
      variant="ghost"
      size={collapsed ? 'icon' : 'sm'}
      onClick={onClick}
      aria-label={collapsed ? label : undefined}
      aria-expanded={!collapsed}
      // «Plegar el menú», un punto más pequeño que el resto: es un ajuste, no una función.
      className={collapsed ? SIDEBAR_ICON : cn(SIDEBAR_ITEM, 'text-[13px] tall:text-sm')}
    >
      <SidebarSimpleIcon className="size-[18px]" />
      {!collapsed && label}
    </Button>
  )
  if (!collapsed) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

// --- Cajón (móvil) ------------------------------------------------------------------------------

export function MobileNav() {
  const { t } = useTranslation('nav')
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  // Cualquier navegación (un enlace, la marca, el botón Atrás) cierra el cajón.
  const [openedAt, setOpenedAt] = useState(pathname)
  if (open && pathname !== openedAt) {
    setOpen(false)
    setOpenedAt(pathname)
  }
  // Si la ventana pasa a escritorio con el cajón abierto, se cierra: ahí ya está la barra.
  useEffect(() => {
    if (!open || typeof matchMedia !== 'function') return
    const desktop = matchMedia('(min-width: 1024px)')
    const close = () => desktop.matches && setOpen(false)
    desktop.addEventListener?.('change', close)
    return () => desktop.removeEventListener?.('change', close)
  }, [open])
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setOpenedAt(pathname)
      }}
    >
      <DialogPrimitive.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('openMenu')} className="lg:hidden">
          <ListIcon className="size-5" />
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="sidebar-ink fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r px-3 shadow-xl data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left"
        >
          <div className="flex h-14 shrink-0 items-center justify-between px-1.5">
            <DialogPrimitive.Title asChild>
              <span>
                <Brand />
              </span>
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('closeMenu')}>
                <XIcon className="size-5" />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto py-2">
            <NavLinks onNavigate={() => setOpen(false)} />
          </div>
          <div className="grid gap-0.5 border-t py-3">
            <HelpLink collapsed={false} onNavigate={() => setOpen(false)} />
            <AboutButton />
            <LanguageMenu withLabel />
            <ThemeToggle withLabel />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
