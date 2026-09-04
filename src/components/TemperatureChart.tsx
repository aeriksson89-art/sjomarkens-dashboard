import type { T } from '@/lib/i18n'

type Point = { ts: number; c: number }

/**
 * Temperatur över 24 timmar med gränsband och synliga luckor.
 *
 * Luckor ritas ut som skrafferade fält, inte som utelämnad yta. En lucka som
 * bara ser tom ut går att missta för lugn drift.
 */
export function TemperatureChart({
  points,
  limitLow,
  limitHigh,
  from,
  to,
  t,
  expectedIntervalMin = 15,
  width = 720,
  height = 220,
}: {
  points: Point[]
  limitLow: number
  limitHigh: number
  from: number
  to: number
  t: T
  expectedIntervalMin?: number
  width?: number
  height?: number
}) {
  const pad = { top: 12, right: 12, bottom: 24, left: 40 }
  const plotW = width - pad.left - pad.right
  const plotH = height - pad.top - pad.bottom

  const values = points.map((p) => p.c)
  const lo = Math.min(limitLow, ...values, limitLow) - 2
  const hi = Math.max(limitHigh, ...values, limitHigh) + 2

  const x = (ts: number) => pad.left + ((ts - from) / Math.max(to - from, 1)) * plotW
  const y = (c: number) => pad.top + plotH - ((c - lo) / Math.max(hi - lo, 0.1)) * plotH

  const gapMs = expectedIntervalMin * 60_000 * 2.5
  const segments: Point[][] = [[]]
  const gaps: { from: number; to: number }[] = []
  for (let i = 0; i < points.length; i++) {
    if (i > 0 && points[i].ts - points[i - 1].ts > gapMs) {
      gaps.push({ from: points[i - 1].ts, to: points[i].ts })
      segments.push([])
    }
    segments[segments.length - 1].push(points[i])
  }
  // Tystnad fram till nu är också en lucka.
  const last = points[points.length - 1]
  if (last && to - last.ts > gapMs) gaps.push({ from: last.ts, to })
  if (points.length > 0 && points[0].ts - from > gapMs) gaps.push({ from, to: points[0].ts })

  const ticks = [limitLow, limitHigh]

  return (
    <figure style={{ margin: 0 }} className="scroll-x">
      <svg width={width} height={height} role="img" aria-label={t('chart.24h')}>
        <defs>
          <pattern id="gap-hatch" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill="var(--silent-bg)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--silent)" strokeWidth="1.5" opacity="0.5" />
          </pattern>
        </defs>

        <rect
          x={pad.left}
          y={y(limitHigh)}
          width={plotW}
          height={Math.max(y(limitLow) - y(limitHigh), 1)}
          fill="var(--ok)"
          opacity={0.08}
        />

        {gaps.map((g, i) => (
          <rect
            key={i}
            x={x(g.from)}
            y={pad.top}
            width={Math.max(x(g.to) - x(g.from), 2)}
            height={plotH}
            fill="url(#gap-hatch)"
          >
            <title>{t('chart.gap')}</title>
          </rect>
        ))}

        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)}
              stroke="var(--border)" strokeDasharray="3 3"
            />
            <text x={4} y={y(v) + 4} fontSize={11} fill="var(--text-dim)">
              {v.toFixed(1)}
            </text>
          </g>
        ))}

        {segments
          .filter((s) => s.length > 1)
          .map((seg, i) => (
            <polyline
              key={i}
              fill="none"
              stroke="var(--text)"
              strokeWidth={1.5}
              points={seg.map((p) => `${x(p.ts)},${y(p.c)}`).join(' ')}
            />
          ))}

        <line
          x1={pad.left} x2={width - pad.right}
          y1={pad.top + plotH} y2={pad.top + plotH}
          stroke="var(--border)"
        />
      </svg>
      <figcaption className="dim" style={{ fontSize: 12 }}>
        {t('chart.24h')} · {t('chart.limit_band')} · {t('chart.gap')}
      </figcaption>
    </figure>
  )
}
