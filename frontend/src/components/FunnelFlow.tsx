import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowRightIcon } from '@phosphor-icons/react'
import { Trans, useTranslation } from 'react-i18next'
import type { Schemas } from '@/api/client'
import { useFunnelFlow } from '@/api/queries'
import { Hint } from '@/components/Hint'
import { Reveal } from '@/components/Reveal'
import { ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  biggestStop,
  END_WIDTH,
  FLOW_STEPS,
  layoutFlow,
  NODE_WIDTH,
  stopLink,
  type FlowStep,
  type StopOutcome,
} from '@/lib/funnelFlow'
import { formatNumber } from '@/lib/labels'
import { toLocalDateInput } from '@/lib/time'
import { cn } from '@/lib/utils'

type Flow = Schemas['FunnelFlow']

const pct = (value: number | null | undefined) =>
  value == null ? '—' : formatNumber(value, { style: 'percent', maximumFractionDigits: 0 })

const STEP_COLOR: Record<FlowStep, string> = {
  applied: 'var(--flow-1)',
  replied: 'var(--flow-2)',
  interview: 'var(--flow-3)',
  offer: 'var(--flow-4)',
  accepted: 'var(--primary)',
}

/** Lo abierto sigue con el color de su paso; lo cerrado no compite con él. */
function outcomeColor(step: FlowStep, outcome: StopOutcome | null): string {
  if (outcome === 'rejected') return 'var(--flow-rejected)'
  if (outcome === 'withdrawn' || outcome === 'expired') return 'var(--flow-closed)'
  return STEP_COLOR[step]
}

/** Lo que sigue abierto en un paso va a rayas de su color: aún puede avanzar. */
function outcomeFill(step: FlowStep, outcome: StopOutcome | null): string {
  return outcome === 'open' ? `url(#flow-open-${step})` : outcomeColor(step, outcome)
}

/** Los periodos de la portada; en «Resultados», el selector de la página manda. */
const PERIODS = [
  { id: '30', days: 30 },
  { id: '90', days: 90 },
  { id: 'all', days: null },
] as const

function sinceOf(days: number | null): string | null {
  return days ? toLocalDateInput(new Date(Date.now() - (days - 1) * 86_400_000)) : null
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  // Antes de medir (y en los tests, sin diseño), un ancho razonable.
  const [width, setWidth] = useState(1000)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => {
      if (element.clientWidth > 0) setWidth(element.clientWidth)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

function Chart({ flow, counts }: { flow: Flow; counts: Record<FlowStep, number> }) {
  const { t } = useTranslation('funnel', { keyPrefix: 'flow' })
  const { t: tRoot } = useTranslation('funnel')
  const navigate = useNavigate()
  const { ref, width } = useWidth()
  const [hover, setHover] = useState<{ key: string; text: string; x: number; y: number } | null>(null)
  // En pantallas estrechas el dibujo mantiene un ancho mínimo y se desplaza de lado.
  const drawWidth = Math.max(width, 640)
  const layout = layoutFlow(counts, flow.stops as Parameters<typeof layoutFlow>[1], drawWidth)
  const stepInfo = (step: FlowStep) => flow.steps.find((s) => s.step === step)

  const stopLabel = (step: string, outcome: StopOutcome, count: number) => t(`stops.${step}.${outcome}` as never, { count })
  const stopHint = (step: string, outcome: StopOutcome, count: number) =>
    t('stopHint', { what: stopLabel(step, outcome, count), pct: pct(count / Math.max(1, counts.applied)) })

  const track = (key: string, text: string) => ({
    onMouseEnter: (e: React.MouseEvent) => place(key, text, e),
    onMouseMove: (e: React.MouseEvent) => place(key, text, e),
    onMouseLeave: () => setHover(null),
  })
  const place = (key: string, text: string, e: React.MouseEvent) => {
    const box = ref.current?.getBoundingClientRect()
    // El globo no se sale por los lados: queda dentro del ancho visible.
    if (box) setHover({ key, text, x: Math.min(Math.max(e.clientX - box.left, 110), box.width - 110), y: e.clientY - box.top })
  }
  // La franja señalada se refuerza; las demás no cambian.
  const strong = (key: string) => hover?.key === key

  const summary = t('chartLabel', {
    applied: counts.applied,
    replied: counts.replied,
    interview: counts.interview,
    offer: counts.offer,
    accepted: counts.accepted,
  })

  return (
    <div ref={ref} className="relative mt-4">
      <div className="overflow-x-auto">
        <svg role="img" aria-label={summary} width={drawWidth} height={layout.height} className="block overflow-visible">
          <defs>
            {FLOW_STEPS.map((step) => (
              <pattern key={step} id={`flow-open-${step}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="7" height="7" fill={STEP_COLOR[step]} fillOpacity={0.22} />
                <rect width="3" height="7" fill={STEP_COLOR[step]} />
              </pattern>
            ))}
          </defs>
          {layout.ribbons.map((r) => {
            const next = FLOW_STEPS[FLOW_STEPS.indexOf(r.step) + 1]
            const text = r.outcome
              ? stopHint(r.step, r.outcome, r.count)
              : t('passed', { count: r.count, from: tRoot(`steps.${r.step}`).toLowerCase(), to: tRoot(`steps.${next}`).toLowerCase() })
            const base = r.outcome === 'open' ? 0.8 : r.outcome ? 0.45 : 0.3
            return (
              <path
                key={r.key}
                d={r.path}
                fill={outcomeFill(r.step, r.outcome)}
                fillOpacity={strong(r.key) ? Math.min(1, base + 0.3) : base}
                className={cn('transition-[fill-opacity] duration-150', r.outcome && 'cursor-pointer')}
                onClick={r.outcome ? () => void navigate(stopLink(r.step, r.outcome!)) : undefined}
                {...track(r.key, text)}
              />
            )
          })}
          {layout.rates.map((rate) => (
            <text key={rate.step} x={rate.x} y={rate.y} textAnchor="middle" className="fill-muted-foreground text-xs">
              → {pct(stepInfo(rate.step)?.rate_from_previous)}
            </text>
          ))}
          {layout.nodes.map((node) =>
            node.count > 0 ? (
              <rect key={node.step} x={node.x} y={node.y} width={NODE_WIDTH} height={node.height} rx={NODE_WIDTH / 2} fill={STEP_COLOR[node.step]} />
            ) : (
              <EmptyStep key={node.step} x={node.x} y={node.y} />
            ),
          )}
          {layout.ends.map((end) => (
            <g
              key={end.key}
              className="cursor-pointer"
              onClick={() => void navigate(stopLink(end.step, end.outcome))}
              {...track(end.key, stopHint(end.step, end.outcome, end.count))}
            >
              <rect x={end.x} y={end.y} width={END_WIDTH} height={Math.max(end.height, 2)} rx={END_WIDTH / 2} fill={outcomeColor(end.step, end.outcome)} />
              <text x={end.x + END_WIDTH + 6} y={end.y + Math.max(end.height, 14) / 2} dominantBaseline="central" className="text-xs">
                <tspan className="tabular fill-foreground font-semibold">{formatNumber(end.count)}</tspan>
                <tspan className="fill-muted-foreground"> {String(stopLabel(end.step, end.outcome, end.count)).replace(/^\S+\s/, '')}</tspan>
              </text>
            </g>
          ))}
          {/* El eje: cada fase con su nombre y su cifra, debajo de todo. */}
          <line
            x1={layout.nodes[0].x}
            x2={layout.nodes.at(-1)!.x + NODE_WIDTH}
            y1={layout.axis}
            y2={layout.axis}
            className="stroke-border"
          />
          {layout.nodes.map((node) => (
            <g key={node.step}>
              <circle cx={node.x + NODE_WIDTH / 2} cy={layout.axis} r={4} fill={STEP_COLOR[node.step]} />
              <text x={node.x + NODE_WIDTH / 2} y={layout.axis + 20} textAnchor="middle" className="fill-muted-foreground text-xs">
                {tRoot(`steps.${node.step}`)}
              </text>
              <text x={node.x + NODE_WIDTH / 2} y={layout.axis + 40} textAnchor="middle" className="tabular fill-foreground text-base font-semibold">
                {formatNumber(node.count)}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {hover && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-full rounded-md bg-foreground px-2 py-1 text-xs text-background shadow-md"
          style={{ left: hover.x, top: hover.y - 8 }}
        >
          {hover.text}
        </div>
      )}
    </div>
  )
}

/** Un paso al que no ha llegado nada: un punto en la línea media, para que se vea que existe. */
function EmptyStep({ x, y }: { x: number; y: number }) {
  return <circle cx={x + NODE_WIDTH / 2} cy={y} r={3} fill="none" stroke="var(--flow-closed)" strokeWidth={1.5} />
}

function Numbers({ flow }: { flow: Flow }) {
  const { t } = useTranslation('funnel', { keyPrefix: 'flow' })
  const { t: tRoot } = useTranslation('funnel')
  return (
    <table className="w-full max-w-xl text-sm">
      <caption className="sr-only">{tRoot('funnel.caption')}</caption>
      <thead>
        <tr className="border-b text-left text-xs text-muted-foreground">
          <th scope="col" className="py-1.5 font-normal">{t('stepHead')}</th>
          <th scope="col" className="py-1.5 text-right font-normal">{tRoot('funnel.countHead')}</th>
          <th scope="col" className="py-1.5 text-right font-normal">{tRoot('funnel.fromPreviousHead')}</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {flow.steps.map((s) => (
          <tr key={s.step}>
            <th scope="row" className="py-1.5 text-left font-normal">{tRoot(`steps.${s.step}`)}</th>
            <td className="tabular py-1.5 text-right">{formatNumber(s.count)}</td>
            <td className="tabular py-1.5 text-right text-muted-foreground">{pct(s.rate_from_previous)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * «¿Cómo van mis candidaturas?»: hasta dónde ha llegado cada candidatura enviada, en un flujo centrado que se
 * estrecha fase a fase, y en qué se quedaron las que pararon. Cada franja lleva a esas candidaturas. Sin `since`, tiene su propio selector de periodo (la portada); con
 * él, el periodo lo decide quien lo pinta (la página «Resultados», que lo pone bajo una pregunta:
 * `level` 3).
 */
export function FunnelFlow({ since, more = false, level = 2 }: { since?: string | null; more?: boolean; level?: 2 | 3 }) {
  const Heading = level === 2 ? 'h2' : 'h3'
  const { t } = useTranslation('funnel', { keyPrefix: 'flow' })
  const { t: tRoot } = useTranslation('funnel')
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['id']>('all')
  const ownPeriod = since === undefined
  const days = PERIODS.find((p) => p.id === period)?.days ?? null
  const query = useFunnelFlow(ownPeriod ? sinceOf(days) : since)
  const flow = query.data

  const count = (step: string) => flow?.steps.find((s) => s.step === step)?.count ?? 0
  const counts = Object.fromEntries(FLOW_STEPS.map((step) => [step, count(step)])) as Record<FlowStep, number>
  const replyRate = flow?.steps.find((s) => s.step === 'replied')?.rate_from_previous
  const biggest = biggestStop(flow?.stops ?? [])

  return (
    <section aria-labelledby="funnel-flow" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div className="min-w-0 max-w-[75ch]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <div className="flex items-center gap-1.5">
              <Heading id="funnel-flow" className={cn('font-semibold tracking-tight', level === 2 ? 'text-lg' : 'text-base')}>
                {t('title')}
              </Heading>
              <Hint text={t('hint')} label={t('hintLabel')} />
            </div>
            {ownPeriod && (
              <div role="group" aria-label={tRoot('period')} className="flex gap-1">
                {PERIODS.map((p) => (
                  <Button
                    key={p.id}
                    size="xs"
                    variant="ghost"
                    aria-pressed={period === p.id}
                    className={cn(period === p.id ? 'bg-foreground/[0.07] text-foreground' : 'font-normal text-muted-foreground')}
                    onClick={() => setPeriod(p.id)}
                  >
                    {tRoot(`presets.${p.id}`)}
                  </Button>
                ))}
              </div>
            )}
          </div>
          {!ownPeriod && !!flow?.duplicates_excluded && (
            <p className="mt-0.5 text-sm text-muted-foreground">
              {tRoot('funnel.duplicates', { count: flow.duplicates_excluded })}
            </p>
          )}
        </div>
        {flow && counts.applied > 0 && (
          <p className="max-w-md text-sm text-muted-foreground">
            <Trans
              t={t}
              i18nKey="summary"
              count={counts.applied}
              values={{ replied: counts.replied, interview: counts.interview, rate: pct(replyRate) }}
              components={{ b: <b className="tabular font-semibold text-foreground" /> }}
            />
          </p>
        )}
      </div>

      {query.isPending ? (
        <Skeleton className="mt-6 h-72" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} className="mt-6" />
      ) : counts.applied === 0 ? (
        <>
          <p className="mt-6 text-sm text-muted-foreground">{ownPeriod && days ? t('emptyPeriod') : t('empty')}</p>
          {count('found') > 0 && (
            <Reveal label={t('numbers')} className="mt-3">
              <Numbers flow={flow!} />
            </Reveal>
          )}
        </>
      ) : (
        <>
          <Chart flow={flow!} counts={counts} />
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            {biggest && counts.applied >= 5 && (
              <p className="text-sm text-muted-foreground">
                {t('biggest', {
                  what: t(`stops.${biggest.step}.${biggest.outcome}` as never, { count: biggest.count }),
                  pct: pct(biggest.count / counts.applied),
                })}
              </p>
            )}
            {more && (
              <Link to="/resultados" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                {t('more')}
                <ArrowRightIcon className="size-3" />
              </Link>
            )}
          </div>
          <Reveal label={t('numbers')} className="mt-3">
            <Numbers flow={flow!} />
          </Reveal>
        </>
      )}
    </section>
  )
}
