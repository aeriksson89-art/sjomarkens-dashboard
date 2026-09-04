import type { AlarmPolicy, Finding, Sample, UnitConfig } from './types'
import { effectiveHigh } from './types'

const TEN_MIN = 10 * 60_000

/** Minsta kvadrat-lutning i grader per tio minuter. */
export function slopePer10Min(samples: Sample[]): number {
  if (samples.length < 3) return 0
  const t0 = samples[0].ts
  let sx = 0, sy = 0, sxx = 0, sxy = 0
  for (const s of samples) {
    const x = (s.ts - t0) / TEN_MIN
    sx += x; sy += s.c; sxx += x * x; sxy += x * s.c
  }
  const n = samples.length
  const denom = n * sxx - sx * sx
  if (Math.abs(denom) < 1e-9) return 0
  return (n * sxy - sx * sy) / denom
}

/**
 * Antal riktningsbyten i serien.
 *
 * Kompressorns normala arbete ger en sågtandskurva: temperaturen stiger,
 * kompressorn slår till, den faller igen. En dörr som står öppen ger en
 * stadig stigning utan de här vändningarna. Skillnaden mellan de två är hela
 * detektorn.
 */
export function reversals(samples: Sample[], noiseC = 0.3): number {
  let count = 0
  let dir = 0
  let anchor = samples[0]?.c ?? 0
  for (const s of samples) {
    const delta = s.c - anchor
    if (Math.abs(delta) < noiseC) continue
    const nextDir = delta > 0 ? 1 : -1
    if (dir !== 0 && nextDir !== dir) count++
    dir = nextDir
    anchor = s.c
  }
  return count
}

export type DoorResult = Finding & {
  /**
   * Sant när temperaturen gick tillbaka till utgångsläget inom
   * doorRecoveryMin. En dörröppning som återhämtar sig är drift; en som inte
   * gör det är ett fel. Skillnaden är återhämtningen, inte toppen.
   */
  recovered: boolean
}

/**
 * Öppen dörr.
 *
 * Ger warning innan gränsen passeras — det är hela poängen. Har gränsen redan
 * passerats är det tröskeldetektorns fynd, inte det här.
 */
export function detectDoorOpen(
  unit: UnitConfig,
  samples: Sample[],
  policy: AlarmPolicy,
  now: number,
): DoorResult | null {
  const windowStart = now - 30 * 60_000
  const win = samples.filter((s) => s.ts >= windowStart).sort((a, b) => a.ts - b.ts)
  if (win.length < 4) return null

  const recent = win.filter((s) => s.ts >= now - 15 * 60_000)
  if (recent.length < 3) return null

  const slope = slopePer10Min(recent)
  if (slope < policy.doorSlopeCPer10Min) return null

  // Sågtand betyder att kompressorn arbetar som den ska. Då är stigningen
  // en del av cykeln, inte en öppen dörr.
  if (reversals(recent) >= 2) return null

  const baseline = win[0].c
  const peak = Math.max(...recent.map((s) => s.c))
  const last = recent[recent.length - 1]
  const since = recent[0].ts

  // Återhämtning mäts först när fönstret hunnit gå ut.
  const recoveryDeadline = since + policy.doorRecoveryMin * 60_000
  const recovered = now >= recoveryDeadline && last.c <= baseline + 0.5

  return {
    kind: 'door_open',
    // Under gränsen är det drift. Över gränsen tar tröskeldetektorn vid, men
    // dörrfyndet höjs ändå så att orsaken följer med incidentet.
    severity: last.c > effectiveHigh(unit) ? 'alarm' : 'warning',
    siteId: unit.siteId,
    unitId: unit.id,
    since,
    detail: `Stadig stigning ${slope.toFixed(1)} °C per 10 min utan kompressorcykel`,
    dedupeKey: `door_open:${unit.id}`,
    recovered,
    evidence: {
      slopeCPer10Min: Number(slope.toFixed(2)),
      baselineC: baseline,
      peakC: peak,
      reversals: reversals(recent),
      recovered,
    },
  }
}
