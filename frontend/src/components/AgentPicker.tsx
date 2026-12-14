/**
 * Con qué agente trabajar, en «Primeros pasos»: los instalados que la app sabe abrir, como tarjetas,
 * con lo que cambia entre ellos (dónde trabajan y si buscan en los portales). Elegir uno lo guarda
 * como agente por defecto; el modelo y el agente de cada acción siguen en «Agente».
 */
import { useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { AgentEntry } from '@/api/client'
import { useAgentsOverview, useSaveAgentPreferences } from '@/api/queries'
import { AgentLogo } from '@/components/AgentLogo'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

/** El agente elegido a propósito (no el que se usaría por ser el primero instalado), si sigue ahí. */
export function useChosenAgent(): AgentEntry | null {
  const { data } = useAgentsOverview()
  return data?.agents.find((a) => a.name === data.preferences.default_agent && a.installed) ?? null
}

export function AgentPicker() {
  const { t } = useTranslation('home', { keyPrefix: 'firstSteps.agent' })
  const { data, isPending, isError } = useAgentsOverview()
  const save = useSaveAgentPreferences()
  const chosen = useChosenAgent()
  const [changing, setChanging] = useState(false)
  const agentPage = <Link to="/agente" className="text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary" />
  if (isPending) return <Skeleton className="h-16" />
  const launchable = new Set(isError ? [] : data.launchable)
  const usable = isError ? [] : data.agents.filter((a) => launchable.has(a.name))
  const installed = usable.filter((a) => a.installed)
  const missing = usable.filter((a) => !a.installed).map((a) => a.info.display_name)
  if (isError || installed.length === 0) {
    return (
      <p className="text-muted-foreground">
        <Trans t={t} i18nKey={isError ? 'failed' : 'none'} components={{ agent: agentPage }} />
      </p>
    )
  }
  if (chosen && !changing) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <AgentLogo name={chosen.name} className="size-7" />
        <span>{t('current', { name: chosen.info.display_name })}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => setChanging(true)}>
          {t('change')}
        </Button>
      </p>
    )
  }
  const choose = (name: string) =>
    save.mutate(
      { default_agent: name, agents: { ...data.preferences.agents }, actions: { ...data.preferences.actions } },
      { onSuccess: () => setChanging(false) },
    )
  return (
    <>
      <p className="text-muted-foreground">{t('body')}</p>
      <div role="group" aria-label={t('title')} className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2">
        {installed.map((entry) => {
          const on = chosen?.name === entry.name
          const { browser, headless } = entry.capabilities
          return (
            <button
              key={entry.name}
              type="button"
              aria-pressed={on}
              disabled={save.isPending}
              onClick={() => choose(entry.name)}
              className={cn(
                'flex items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-left outline-none transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                on && 'border-primary bg-accent text-accent-foreground shadow-[inset_0_0_0_1px_var(--primary)]',
              )}
            >
              <AgentLogo name={entry.name} />
              <span className="grid gap-0.5">
                <span className="font-medium">{entry.info.display_name}</span>
                <span className="text-xs leading-snug text-muted-foreground">{t(headless ? 'inPortal' : 'inTerminal')}</span>
                <span className="text-xs leading-snug text-muted-foreground">
                  {t(browser === true ? 'browserYes' : browser === false ? 'browserNo' : 'browserUnknown')}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {missing.length > 0 && <>{t('missing', { names: missing.join(', ') })} </>}
        <Trans t={t} i18nKey="more" components={{ agent: agentPage }} />
      </p>
      {save.isError && (
        <p role="alert" className="text-destructive">
          {errorMessage(save.error)}
        </p>
      )}
    </>
  )
}
