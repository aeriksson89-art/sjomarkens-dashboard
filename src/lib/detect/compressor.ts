import type { AlarmPolicy, Finding, Sample, UnitConfig } from './types'

export type RecoveryCycle = {
  /** När temperaturen vände nedåt efter en topp. */
  startedAt: number
  /** Minuter från topp till dess att börvärdet nåddes igen. */
  minutes: number
  peakC: number
}

/**
 * Plockar ut återhämtningstiden för varje kylcykel.
 *
 * En cykel är: temperaturen toppar, kompressorn arbetar, börvärdet nås igen.
 * Tiden däremellan är måttet. En kompressor som blir sämre behöver längre tid
 * — långt innan den blir så dålig att gränsen passeras.
 */
export function extractRecoveryCycles(
  samples: Sample[],
  setpoint: number,
  toleranceC = 0.5,
): RecoveryCycle[] {
  const sorted = [...samples].sort((a, b) => a.ts - b.ts)
  const cycles: RecoveryCycle[] = []
  let peak: Sample | null = null

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const cur = sorted[i]

    // Vändning nedåt över börvärdet = ny topp.
    if (cur.c < prev.c && prev.c > setpoint + toleranceC) {
      if (!peak || prev.c > peak.c) peak = prev
    }

    if (peak && cur.c <= setpoint + toleranceC && cur.ts > peak.ts) {
      cycles.push({
        startedAt: peak.ts,
        minutes: (cur.ts - peak.ts) / 60_000,
        peakC: peak.c,
      })
      peak = null
    }
  }

  return cycles
}

function median(values: number[]): number {
  if (values.length === 0) return NaN
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/**
 * Kompressorförsämring.
 *
 * Trend över fjorton dagar: senaste tre dygnen mot de tidigaste sju. Utfallet
 * är en maintenance-post med kind = 'predicted', inte ett larm. Det är den här
 * funktionen som gör planerat servicebesök av en nattlig utryckning.
 */
export function detectCompressorTrend(
  unit: UnitConfig,
  cycles: RecoveryCycle[],
  policy: AlarmPolicy,
  now: number,
): Finding | null {
  const windowStart = now - 14 * 24 * 3600_000
  const inWindow = cycles.filter((c) => c.startedAt >= windowStart)

  const baselineEnd = windowStart + 7 * 24 * 3600_000
  const recentStart = now - 3 * 24 * 3600_000

  const baseline = inWindow.filter((c) => c.startedAt < baselineEnd).map((c) => c.minutes)
  const recent = inWindow.filter((c) => c.startedAt >= recentStart).map((c) => c.minutes)

  // För få cykler är inte en trend. Hellre inget fynd än ett gissat.
  if (baseline.length < 5 || recent.length < 5) return null

  const b = median(baseline)
  const r = median(recent)
  if (!(b > 0)) return null

  const increasePct = ((r - b) / b) * 100
  if (increasePct < policy.compressorTrendPct) return null

  return {
    kind: 'compressor',
    severity: 'warning',
    siteId: unit.siteId,
    unitId: unit.id,
    since: recentStart,
    detail:
      `Återhämtningstiden har ökat ${Math.round(increasePct)} % på fjorton dagar ` +
      `(${b.toFixed(0)} → ${r.toFixed(0)} min)`,
    dedupeKey: `compressor:${unit.id}`,
    predictive: true,
    evidence: {
      baselineMedianMin: Number(b.toFixed(1)),
      recentMedianMin: Number(r.toFixed(1)),
      increasePct: Math.round(increasePct),
      baselineCycles: baseline.length,
      recentCycles: recent.length,
    },
  }
}
