import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { PromptView } from '@/api/client'
import { useAnsweringPromptIds } from '@/api/queries'
import { Decide, Sent } from '@/components/ProfileProposal'

/**
 * Un portal de búsqueda que propone el agente sin ventana (fase 54.7), dentro de su conversación.
 * El agente no lo guarda: se guarda aquí, con el clic, por el mismo camino que `save_source`. Las
 * búsquedas salen como texto (no como enlaces): vienen de lo que leyó el agente en la web.
 */
export function SourceProposal({ prompt }: { prompt: PromptView }) {
  const { t } = useTranslation('nav', { keyPrefix: 'tasks.sourceProposal' })
  const sending = useAnsweringPromptIds().has(prompt.id)
  const proposal = prompt.source_proposal
  if (!proposal) return null
  const { source } = proposal
  const pending = prompt.status === 'pending'
  return (
    <div className="space-y-2">
      <p className="font-medium">{t(proposal.existing ? 'update' : 'create', { name: source.name })}</p>
      {proposal.reason && <p className="break-words whitespace-pre-wrap text-muted-foreground">{proposal.reason}</p>}
      <div>
        <p className="text-xs font-medium">{t('searches', { count: source.search_urls.length })}</p>
        <ul className="mt-1 space-y-1">
          {source.search_urls.map((url) => (
            <li key={url}>
              <code className="block rounded border bg-card px-2 py-1 font-mono text-xs break-all">{url}</code>
            </li>
          ))}
        </ul>
      </div>
      {proposal.host && (
        <p className="text-xs">
          {t('site', { host: proposal.host })}
          {!proposal.known_site && <span className="block text-warning-foreground">{t('unknownSite')}</span>}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {[
          t(`access.${source.access ?? 'free'}`),
          source.allow_agent_browsing === false ? t('notBrowsed') : null,
          source.max_offers ? t('maxOffers', { count: source.max_offers }) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {source.notes && <p className="text-xs break-words whitespace-pre-wrap text-muted-foreground">{source.notes}</p>}
      {sending ? (
        <Sent />
      ) : pending ? (
        <Decide prompt={prompt} partial={false} accepted={0} onSave={() => undefined} />
      ) : prompt.status === 'expired' ? (
        <p className="text-xs text-muted-foreground">{t('expired')}</p>
      ) : (
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>{t(`outcome.${proposal.outcome ?? 'discarded'}`)}</p>
          {(proposal.outcome === 'changes' || proposal.outcome === 'invalid') && proposal.comment && (
            <p className="break-words whitespace-pre-wrap text-foreground">«{proposal.comment}»</p>
          )}
          {proposal.outcome === 'saved' && (
            <Link to="/fuentes/plataformas" className="text-primary underline underline-offset-2">
              {t('seePlatforms')}
            </Link>
          )}
        </div>
      )}
    </div>
  )
}
