import type { AlarmPolicy, Finding, Sample, UnitConfig } from './types'
import { effectiveHigh, effectiveLow } from './types'

export type BreachState = {
  /** Null när enheten inte är i pågående överskridande. */
  breachStartedAt: number | null
  breachKind: 'over_limit' | 'under_limit' | null
}

export type ThresholdResult = {
  finding: Finding | null
  /** Skrivs tillbaka till unit_alert_state så att fördröjningen överlever körningen. */
  state: BreachState
}

/**
 * Undre och övre gräns.
 *
 * Larmar på ihållande överskridande i X minuter, aldrig på första mätvärdet
 * över gränsen. Undre gränsen behandlas exakt lika hårt som den övre — för
 * frys och för allt nära noll är för kallt lika förstörande som för varmt.
 */
export function detectThreshold(
  unit: UnitConfig,
  samples: Sample[],
  policy: AlarmPolicy,
  prev: BreachState,
  now: number,
): ThresholdResult {
  const sorted = [...samples].sort((a, b) => a.ts - b.ts)
  const last = sorted[sorted.length - 1]
  if (!last) return { finding: null, state: prev }

  const high = effectiveHigh(unit)
  const low = effectiveLow(unit)

  const kind: 'over_limit' | 'under_limit' | null =
    last.c > high ? 'over_limit' : last.c < low ? 'under_limit' : null

  if (kind === null) {
    // Tillbaka innanför gränsen. Fördröjningsfönstret börjar om.
    return { finding: null, state: { breachStartedAt: null, breachKind: null } }
  }

  // Nytt överskridande, eller byte av riktning: starta om klockan från det
  // första mätvärdet som faktiskt låg utanför.
  let startedAt = prev.breachStartedAt
  if (startedAt == null || prev.breachKind !== kind) {
    startedAt = firstBreachTs(sorted, kind, high, low) ?? last.ts
  }

  const state: BreachState = { breachStartedAt: startedAt, breachKind: kind }

  const delayMin =
    kind === 'over_limit' ? policy.overLimitDelayMin : policy.underLimitDelayMin
  const heldMin = (now - startedAt) / 60_000
  if (heldMin < delayMin) return { finding: null, state }

  return {
    finding: {
      kind,
      severity: 'alarm',
      siteId: unit.siteId,
      unitId: unit.id,
      since: startedAt,
      detail:
        kind === 'over_limit'
          ? `${last.c.toFixed(1)} °C över gränsen ${high.toFixed(1)} °C i ${Math.round(heldMin)} min`
          : `${last.c.toFixed(1)} °C under gränsen ${low.toFixed(1)} °C i ${Math.round(heldMin)} min`,
      dedupeKey: `${kind}:${unit.id}`,
      evidence: {
        valueC: last.c,
        limitC: kind === 'over_limit' ? high : low,
        heldMinutes: Math.round(heldMin),
        // Gränsen är justerad för kalibreringsavvikelsen; mätvärdet är orört.
        calibrationOffsetC: unit.calibrationOffsetC,
      },
    },
    state,
  }
}

function firstBreachTs(
  sorted: Sample[],
  kind: 'over_limit' | 'under_limit',
  high: number,
  low: number,
): number | null {
  // Gå bakåt från slutet till första mätvärdet som ligger innanför gränsen.
  for (let i = sorted.length - 1; i >= 0; i--) {
    const s = sorted[i]
    const outside = kind === 'over_limit' ? s.c > high : s.c < low
    if (!outside) return sorted[Math.min(i + 1, sorted.length - 1)].ts
  }
  return sorted[0]?.ts ?? null
}

/**
 * Avvikelsebudget.
 *
 * Ackumulerad tid utanför gränsen mot tillverkarens tolerans. Personalen
 * behöver svar på "ska vi kassera detta", inte "hur varmt blev det".
 */
export function excursionBudget(
  unit: UnitConfig,
  samples: Sample[],
  windowMs: number,
): { usedMin: number; budgetMin: number; exceeded: boolean } {
  const sorted = [...samples].sort((a, b) => a.ts - b.ts)
  const high = effectiveHigh(unit)
  const low = effectiveLow(unit)

  let usedMs = 0
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const cur = sorted[i]
    const outside = prev.c > high || prev.c < low
    if (!outside) continue
    const dt = cur.ts - prev.ts
    // Ett långt hopp mellan mätvärden är en lucka, inte en känd avvikelse.
    // Luckan redovisas separat; den räknas inte in i budgeten som om vi visste.
    if (dt > 60 * 60_000) continue
    usedMs += dt
  }

  const days = windowMs / (24 * 3600_000)
  const budgetMin = unit.excursionBudgetMinPerDay * days
  const usedMin = usedMs / 60_000
  return { usedMin, budgetMin, exceeded: usedMin > budgetMin }
}
