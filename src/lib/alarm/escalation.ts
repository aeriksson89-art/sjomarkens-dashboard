import type { Severity } from '../detect/types'

export type EscalationStep = {
  step: number
  delayMin: number
  channel: 'push' | 'sms' | 'call' | 'email'
  target: string
  minSeverity: Severity
}

export type IncidentState = {
  id: string
  severity: Severity
  openedAt: number
  ackAt: number | null
  closedAt: number | null
  /** Steg som redan har notifierats. notifications är eskaleringens minne. */
  sentSteps: Set<number>
}

const RANK: Record<Severity, number> = { warning: 1, alarm: 2, critical: 3 }

/**
 * Nästa eskaleringssteg som ska skickas nu.
 *
 * Notis → invänta kvittens → SMS → samtal → nästa person i kedjan. Ett
 * okvitterat larm klättrar automatiskt; ett kvitterat slutar klättra. Det är
 * kvittensen, inte att felet är löst, som stoppar kedjan — den som kvitterar
 * har tagit ansvaret.
 */
export function nextEscalation(
  incident: IncidentState,
  steps: EscalationStep[],
  now: number,
): EscalationStep | null {
  if (incident.closedAt !== null) return null
  if (incident.ackAt !== null) return null

  const ordered = [...steps].sort((a, b) => a.step - b.step)

  let cumulativeDelay = 0
  for (const step of ordered) {
    cumulativeDelay += step.delayMin
    if (RANK[incident.severity] < RANK[step.minSeverity]) continue
    if (incident.sentSteps.has(step.step)) continue
    if (now < incident.openedAt + cumulativeDelay * 60_000) return null
    return step
  }
  return null
}

/** Standardkedja för en butik som inte har konfigurerat något eget. */
export const defaultEscalation: Omit<EscalationStep, 'target'>[] = [
  { step: 1, delayMin: 0, channel: 'push', minSeverity: 'warning' },
  { step: 2, delayMin: 10, channel: 'sms', minSeverity: 'alarm' },
  { step: 3, delayMin: 15, channel: 'call', minSeverity: 'alarm' },
  { step: 4, delayMin: 20, channel: 'call', minSeverity: 'critical' },
]
