import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowSquareOutIcon, InfoIcon } from '@phosphor-icons/react'
import { useUpdateStatus } from '@/api/queries'
import { BrandMark } from '@/components/Sidebar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

const REPO = 'https://github.com/DiegoPrieto23/candidatai'
const LINK = 'inline-flex items-center gap-1 text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary'

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={LINK}>
      {children}
      <ArrowSquareOutIcon className="size-3.5" aria-hidden />
    </a>
  )
}

/** Qué versión del portal se usa, si hay otra más nueva y cómo está instalada. */
function AboutBody() {
  const { t } = useTranslation('nav', { keyPrefix: 'about' })
  const { data, isPending } = useUpdateStatus()
  if (isPending) return <p className="text-sm text-muted-foreground">{t('loading')}</p>
  if (!data) return <p className="text-sm text-muted-foreground">{t('unknown')}</p>
  return (
    <div className="grid gap-4 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-muted-foreground">{t('version')}</dt>
        <dd className="font-medium tabular-nums" data-testid="about-version">
          {data.current}
        </dd>
        <dt className="text-muted-foreground">{t('installedWith')}</dt>
        <dd>{t(`install.${data.install}`)}</dd>
      </dl>
      <p role="status">
        {data.available && data.latest
          ? t('newer', { version: data.latest })
          : data.latest
            ? t('upToDate')
            : t('notChecked')}
      </p>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <ExternalLink href={data.available && data.release_url ? data.release_url : `${REPO}/releases/tag/v${data.current}`}>
          {data.available ? t('newerNotes') : t('notes')}
        </ExternalLink>
        <ExternalLink href={REPO}>{t('repo')}</ExternalLink>
      </p>
      <p className="text-xs text-muted-foreground">{t('license')}</p>
    </div>
  )
}

/** «Acerca de», abajo en la barra lateral con «Cómo funciona», el idioma y el tema. */
export function AboutButton({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation('nav', { keyPrefix: 'about' })
  const [open, setOpen] = useState(false)
  const label = t('button')
  const button = (
    <Button
      variant="ghost"
      size={collapsed ? 'icon' : 'sm'}
      onClick={() => setOpen(true)}
      aria-label={collapsed ? label : undefined}
      className={cn(!collapsed && 'w-full justify-start gap-2.5 px-2.5 font-normal text-muted-foreground')}
    >
      <InfoIcon className="size-[18px]" />
      {!collapsed && label}
    </Button>
  )
  return (
    <>
      {collapsed ? (
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5">
              <BrandMark className="size-7" />
              CandidatAI
            </DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          {open && <AboutBody />}
        </DialogContent>
      </Dialog>
    </>
  )
}
