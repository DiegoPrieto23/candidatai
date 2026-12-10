import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PencilSimpleIcon, PlusIcon, SparkleIcon, WarningIcon } from '@phosphor-icons/react'
import type { BrowseAccess, SourceView } from '@/api/client'
import { useAddPlatform, useEditableProfile, useEditPlatform, usePlatforms } from '@/api/queries'
import { Hint } from '@/components/Hint'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/errors'
import { buildSearches, canBuildSearches, searchLabel, type SearchPreferences } from '@/lib/searches'
import { BusyLabel } from '@/components/StableLabel'

/**
 * Portales conocidos: su id, sus dominios y una búsqueda de ejemplo. Fase 54.9: no se eligen de una
 * lista; se reconocen por la dirección de las búsquedas o, sin ella, por el nombre.
 */
// Los dominios, como los reconoce el servidor (Indeed: `indeed.com`, `es.indeed.com`, `indeed.es`,
// `uk.indeed.co.uk`, `br.indeed.com.br`…).
const domain = (base: string) => (host: string) => host === base || host.endsWith(`.${base}`)
const INDEED = /(?:^|\.)indeed\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/
const KNOWN: { id: string; name: string; isHost: (host: string) => boolean; example: string }[] = [
  { id: 'infojobs', name: 'InfoJobs', isHost: domain('infojobs.net'), example: 'https://www.infojobs.net/ofertas-trabajo/madrid?keyword=data%20engineer' },
  { id: 'tecnoempleo', name: 'Tecnoempleo', isHost: domain('tecnoempleo.com'), example: 'https://www.tecnoempleo.com/ofertas-trabajo/?te=data+engineer' },
  { id: 'indeed', name: 'Indeed', isHost: (host) => INDEED.test(host), example: 'https://es.indeed.com/jobs?q=data+engineer&l=Madrid' },
  { id: 'glassdoor', name: 'Glassdoor', isHost: (host) => /(?:^|\.)glassdoor\.[a-z.]+$/.test(host), example: 'https://www.glassdoor.es/Empleo/madrid-data-engineer-empleos-SRCH_IL.0,6_IC2664239_KO7,20.htm' },
  { id: 'manfred', name: 'Manfred', isHost: domain('getmanfred.com'), example: 'https://www.getmanfred.com/ofertas-empleo' },
  { id: 'linkedin', name: 'LinkedIn', isHost: (host) => domain('linkedin.com')(host) || domain('lnkd.in')(host), example: 'https://www.linkedin.com/jobs/search/?keywords=data%20engineer&location=Madrid' },
]

const hostOf = (raw: string): string | null => {
  try {
    return new URL(raw.trim()).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** El portal conocido de una búsqueda, por su dominio (también sus subdominios: `es.indeed.com`). */
function knownByUrl(url: string | undefined) {
  const host = url ? hostOf(url) : null
  if (!host) return undefined
  return KNOWN.find((k) => k.isHost(host))
}

/**
 * El portal conocido: con búsquedas, solo por el dominio de la primera (así el id siempre casa con
 * ellas, que es lo que comprueba el servidor); sin búsquedas todavía, por el nombre.
 */
function recognize(name: string, urls: string[]) {
  if (urls.length > 0) return knownByUrl(urls[0])
  return KNOWN.find((k) => fold(k.name) === fold(name.trim()))
}

const slug = (text: string) =>
  fold(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')

/**
 * El id corto que guarda la app: el del portal conocido o, si no, sacado del nombre (o del sitio).
 * Nunca el de un portal conocido sin serlo («InfoJobs (2)» con otra web): el servidor lo rechazaría.
 */
function platformId(name: string, urls: string[]): string {
  const known = recognize(name, urls)
  if (known) return known.id
  const host = (urls[0] && hostOf(urls[0])) || ''
  const base = slug(name) || slug(host) || 'portal'
  const taken = KNOWN.some((k) => base === k.id || base.startsWith(`${k.id}-`))
  return taken ? `portal-${base}`.slice(0, 40).replace(/-+$/, '') : base
}

function LinkedInNotice() {
  const { t } = useTranslation('platforms', { keyPrefix: 'add' })
  return (
    <div role="note" className="flex gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
      <WarningIcon weight="fill" className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1.5">
        <p className="font-medium">{t('linkedinTitle')}</p>
        <p>{t('linkedinP1')}</p>
        <p>{t('linkedinP2')}</p>
      </div>
    </div>
  )
}

/** `preferences` de tu perfil, para generar las búsquedas sin IA. */
function useSearchPreferences(): SearchPreferences | null {
  const profile = useEditableProfile()
  const prefs = (profile.data?.profile as { preferences?: SearchPreferences } | null | undefined)?.preferences
  return prefs ?? null
}

const toLines = (urls: string) =>
  urls
    .split('\n')
    .map((u) => u.trim())
    .filter(Boolean)

/**
 * Las búsquedas de la plataforma: en un portal conocido salen solas de tu perfil (los puestos que
 * buscas, en tus ubicaciones y en remoto) y se pueden retocar; debajo, cómo se leen.
 */
function SearchesField({
  platform,
  urls,
  setUrls,
  example,
}: {
  platform: string
  urls: string
  setUrls: (value: string) => void
  example: string
}) {
  const { t } = useTranslation('platforms', { keyPrefix: 'add' })
  const prefs = useSearchPreferences()
  const generated = buildSearches(platform, prefs)
  const lines = toLines(urls)
  const hint = !canBuildSearches(platform) ? 'urlsHint' : generated.length > 0 ? 'urlsHintGenerated' : 'urlsHintNoRoles'
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Label htmlFor="platform-urls">{t('urls')}</Label>
        {generated.length > 0 && (
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => setUrls(generated.join('\n'))}>
            <SparkleIcon weight="duotone" className="text-primary" />
            {t('fromProfile')}
          </Button>
        )}
      </div>
      <Textarea id="platform-urls" value={urls} onChange={(e) => setUrls(e.target.value)} placeholder={example} rows={4} />
      <p className="text-xs text-muted-foreground">{t(hint)}</p>
      {/* Fase 54.9: el formato, con dos búsquedas de ejemplo (una por línea). */}
      {lines.length === 0 && (
        <div className="text-xs text-muted-foreground">
          <p>{t('urlsFormat')}</p>
          <pre className="mt-1 overflow-x-auto rounded-md border bg-muted/40 px-2 py-1 font-mono">{`${t('exampleOne')}
${t('exampleTwo')}`}</pre>
        </div>
      )}
      {lines.length > 0 && (
        <div className="text-xs">
          <p className="font-medium">{t('willSearch')}</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {lines.map((url) => (
              <li key={url} className="rounded-md border bg-muted/40 px-2 py-0.5">
                {searchLabel(url)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Lo que trae una sugerencia (fase 55.6): el nombre del portal y sus búsquedas. */
export type PlatformDraft = { name: string; urls: string[] }

function AddPlatformForm({ onDone, initial }: { onDone: () => void; initial?: PlatformDraft }) {
  const { t } = useTranslation('platforms', { keyPrefix: 'add' })
  const add = useAddPlatform()
  // Fase 27.3: la prioridad es un puesto sin empates. Por defecto, la última; en otro puesto, se
  // inserta delante de la que lo tiene y las siguientes bajan uno.
  const platforms = usePlatforms()
  const taken = [...(platforms.data?.sources ?? [])]
    .flatMap((s) => (s.browse?.priority ? [{ name: s.name, priority: s.browse.priority }] : []))
    .sort((a, b) => a.priority - b.priority)
  const last = taken.length + 1
  // `initial` solo cuenta al montar: el formulario se monta cada vez que se abre el diálogo.
  const [name, setName] = useState(initial?.name ?? '')
  // Lo que se escribe; sin tocarlo, en un portal conocido por su nombre, las búsquedas del perfil.
  const [ownUrls, setUrls] = useState<string | null>(
    initial?.urls.length ? initial.urls.join('\n') : null,
  )
  const [ownAccess, setAccess] = useState<BrowseAccess | null>(null)
  const [chosen, setChosen] = useState<number | null>(null) // sin elegir: la última
  const priority = chosen ?? last
  const prefs = useSearchPreferences()
  const byName = KNOWN.find((k) => fold(k.name) === fold(name.trim()))
  const urls = ownUrls ?? (byName ? buildSearches(byName.id, prefs).join('\n') : '')
  const searchUrls = toLines(urls)
  const known = recognize(name, searchUrls)
  // Sin nombre, el del portal que se reconoce por sus búsquedas.
  const finalName = name.trim() || (known?.name ?? '')
  const platform = platformId(finalName, searchUrls)
  const linkedin = platform === 'linkedin'
  const access = ownAccess ?? (linkedin ? 'login' : 'free')
  const ready = finalName !== '' && searchUrls.length > 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    add.mutate(
      {
        name: finalName,
        platform,
        search_urls: searchUrls,
        access,
        // Sin elegir, no se manda: el servidor la pone al final (aunque otra pestaña haya
        // añadido alguna entre tanto).
        priority: chosen ?? undefined,
        // LinkedIn se crea siempre desactivada; el resto, activada (puedes desactivarla después).
        allow_agent_browsing: linkedin ? false : undefined,
      },
      { onSuccess: onDone },
    )
  }

  const example = known?.example ?? t('examplePlaceholder')
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>
          {t('description')}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-1.5">
        <Label htmlFor="platform-name">{t('name')}</Label>
        <Input
          id="platform-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={known?.name ?? t('namePlaceholder')}
          maxLength={120}
        />
      </div>
      {linkedin && <LinkedInNotice />}
      <SearchesField platform={platform} urls={urls} setUrls={setUrls} example={example} />
      {known && <p className="-mt-2 text-xs text-muted-foreground">{t('recognized', { name: known.name })}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="platform-access">{t('access')}</Label>
          <Choice
            id="platform-access"
            value={access}
            onChange={(value) => setAccess(value as BrowseAccess)}
            options={[
              { value: 'free', label: t('free') },
              { value: 'login', label: t('login') },
              { value: 'blocked', label: t('blocked') },
            ]}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="platform-priority">{t('priority')}</Label>
          <Choice
            id="platform-priority"
            value={String(priority)}
            onChange={(value) => setChosen(Number(value))}
            options={[
              ...taken.map((slot) => ({ value: String(slot.priority), label: t('before', { position: slot.priority, name: slot.name }) })),
              { value: String(last), label: t('last', { position: last }) },
            ]}
          />
        </div>
      </div>

      {add.error && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(add.error)}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={!ready || add.isPending}>
          <BusyLabel busy={add.isPending} busyText={t('saving')} text={t('submit')} />
        </Button>
      </DialogFooter>
    </form>
  )
}

/** «Editar»: el nombre y las búsquedas. El portal no cambia (las búsquedas son de su sitio). */
function EditPlatformForm({ source, onDone }: { source: SourceView; onDone: () => void }) {
  const { t } = useTranslation('platforms', { keyPrefix: 'add' })
  const { t: te } = useTranslation('platforms', { keyPrefix: 'edit' })
  const edit = useEditPlatform()
  const platform = source.browse?.platform ?? ''
  const [name, setName] = useState(source.name)
  const [urls, setUrls] = useState((source.browse?.search_urls ?? []).join('\n'))
  const searchUrls = toLines(urls)
  const ready = name.trim() !== '' && searchUrls.length > 0
  const example = KNOWN.find((k) => k.id === platform)?.example ?? t('examplePlaceholder')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (ready) edit.mutate({ id: source.id, name: name.trim(), search_urls: searchUrls }, { onSuccess: onDone })
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{te('title', { name: source.name })}</DialogTitle>
        <DialogDescription>{te('description')}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor="platform-name">{t('name')}</Label>
        <Input id="platform-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      </div>
      <SearchesField platform={platform} urls={urls} setUrls={setUrls} example={example} />
      {edit.error && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(edit.error)}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={!ready || edit.isPending}>
          <BusyLabel busy={edit.isPending} busyText={t('saving')} text={te('submit')} />
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Botón de icono y diálogo «Editar» de una plataforma. */
export function EditPlatformButton({ source }: { source: SourceView }) {
  const { t } = useTranslation('platforms', { keyPrefix: 'edit' })
  const [open, setOpen] = useState(false)
  const label = t('button', { name: source.name })
  return (
    <>
      <Hint text={label}>
        <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={label} onClick={() => setOpen(true)}>
          <PencilSimpleIcon />
        </Button>
      </Hint>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          {open && <EditPlatformForm source={source} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * Botón y diálogo «Añadir portal». `primary`: relleno, si es la acción destacada de la pantalla; si
 * no, con borde. Con `render`, el botón lo pinta quien lo usa (la tarjeta de «Buscar»).
 */
export function AddPlatformButton({
  primary = false,
  render,
  initial,
}: {
  primary?: boolean
  render?: (open: () => void, label: string) => ReactNode
  /** Fase 55.6: el diálogo, ya relleno con un portal sugerido. */
  initial?: PlatformDraft
}) {
  const { t } = useTranslation('platforms', { keyPrefix: 'add' })
  const [open, setOpen] = useState(false)
  return (
    <>
      {render ? (
        render(() => setOpen(true), t('button'))
      ) : (
        <Button type="button" size="sm" variant={primary ? 'default' : 'outline'} onClick={() => setOpen(true)}>
          <PlusIcon />
          {t('button')}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          {open && <AddPlatformForm onDone={() => setOpen(false)} initial={initial} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
