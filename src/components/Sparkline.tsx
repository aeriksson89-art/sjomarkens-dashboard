type Point = { ts: number; c: number }

/**
 * Minidiagram för butiksvyn.
 *
 * Luckor ritas som avbrott i linjen. Att dra linjen rakt över en lucka vore
 * att påstå ett mätvärde som aldrig togs.
 */
export function Sparkline({
  points,
  limitLow,
  limitHigh,
  expectedIntervalMin = 15,
  width = 180,
  height = 36,
}: {
  points: Point[]
  limitLow: number
  limitHigh: number
  expectedIntervalMin?: number
  width?: number
  height?: number
}) {
  if (points.length < 2) return <svg width={width} height={height} aria-hidden />

  const xs = points.map((p) => p.ts)
  const t0 = Math.min(...xs)
  const t1 = Math.max(...xs)
  const lo = Math.min(limitLow, ...points.map((p) => p.c)) - 1
  const hi = Math.max(limitHigh, ...points.map((p) => p.c)) + 1

  const x = (ts: number) => ((ts - t0) / Math.max(t1 - t0, 1)) * width
  const y = (c: number) => height - ((c - lo) / Math.max(hi - lo, 0.1)) * height

  const gapMs = expectedIntervalMin * 60_000 * 2.5
  const segments: Point[][] = [[]]
  for (let i = 0; i < points.length; i++) {
    if (i > 0 && points[i].ts - points[i - 1].ts > gapMs) segments.push([])
    segments[segments.length - 1].push(points[i])
  }

  const bandTop = y(limitHigh)
  const bandBottom = y(limitLow)

  return (
    <svg width={width} height={height} role="img" aria-hidden>
      <rect
        x={0}
        y={bandTop}
        width={width}
        height={Math.max(bandBottom - bandTop, 1)}
        fill="currentColor"
        opacity={0.07}
      />
      {segments
        .filter((s) => s.length > 1)
        .map((seg, i) => (
          <polyline
            key={i}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            points={seg.map((p) => `${x(p.ts)},${y(p.c)}`).join(' ')}
          />
        ))}
    </svg>
  )
}
