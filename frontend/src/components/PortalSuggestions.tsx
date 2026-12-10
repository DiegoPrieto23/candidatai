import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { EnvelopeSimpleIcon, PlusIcon, RobotIcon } from '@phosphor-icons/react'
import type { PortalSuggestion } from '@/api/client'
import { usePortalSuggestions } from '@/api/queries'
import { AddPlatformButton } from '@/components/AddPlatformDialog'
import { Button } from '@/components/ui/button'

/** Dónde se usa un portal que no deja que lo recorra un agente. */
const HOW_TO: Record<PortalSuggestion['use'][number], string> = {
  alerts: '/fuentes/correo',
  capture: '/fuentes/extension',
  api: '/fuentes/empresas',
}

function Initial({ name }: { name: string }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-md border bg-muted text-xs font-semibold text-muted-foreground" aria-hidden>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

function Row({ item }: { item: PortalSuggestion }) {
  const { t } = useTranslation('platforms', { keyPrefix: 'suggest' })
  const use = item.use[0]
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-sm">
      <Initial name={item.name} />
      <span className="min-w-28 font-medium">{item.name}</span>
      <span className="flex-1 text-xs text-muted-foreground">
        {t(`why.${item.id}`, { defaultValue: '' })}
        {!item.agent && use && <> {t(`with.${use}`)}</>}
      </span>
      {item.agent ? (
        <AddPlatformButton
          initial={{ name: item.name, urls: item.search_urls }}
          render={(open) => (
            <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={open} aria-label={t('addLabel', { name: item.name })}>
              <PlusIcon />
              {t('add')}
            </Button>
          )}
        />
      ) : (
        use && (
          <Link to={HOW_TO[use]} className="text-xs text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary">
            {t('how')}
          </Link>
        )
      )}
    </li>
  )
}

/**
 * Fase 55.6: los portales sugeridos para el sector y los países del perfil, en dos grupos: los que
 * el agente puede recorrer («Añadir» abre el diálogo ya relleno con las búsquedas del perfil) y los
 * que se usan sin agente, con alertas por correo, el botón de captura o su API.
 */
export function PortalSuggestions() {
  const { t } = useTranslation('platforms', { keyPrefix: 'suggest' })
  const { t: tSector } = useTranslation('profileEditor', { keyPrefix: 'sector.names' })
  const query = usePortalSuggestions()
  if (!query.isSuccess) return null
  const pending = query.data.suggestions.filter((s) => !s.added)
  const agent = pending.filter((s) => s.agent)
  const other = pending.filter((s) => !s.agent)
  if (agent.length === 0 && other.length === 0) return null
  const sector = query.data.sector && query.data.sector !== 'other' ? query.data.sector : null
  const list = 'divide-y rounded-lg border bg-card'
  return (
    <div className="grid gap-2 text-left">
      {agent.length > 0 && (
        <>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <RobotIcon className="size-4" aria-hidden />
            {sector ? t('agentFor', { sector: tSector(sector) }) : t('agent')}
          </p>
          <ul className={list} aria-label={t('agentList')}>
            {agent.map((item) => (
              <Row key={item.id} item={item} />
            ))}
          </ul>
        </>
      )}
      {other.length > 0 && (
        <>
          <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <EnvelopeSimpleIcon className="size-4" aria-hidden />
            {t('without')}
          </p>
          <ul className={list} aria-label={t('withoutList')}>
            {other.map((item) => (
              <Row key={item.id} item={item} />
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
