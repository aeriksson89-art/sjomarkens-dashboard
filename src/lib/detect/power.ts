import type { Finding } from './types'

export type BoardHeartbeat = {
  boardId: string
  siteId: string
  label: string
  lastSeenAt: number | null
  timeoutMin: number
  /**
   * Strömgivarens senaste rapport, om en sådan finns. Den ger utslag innan
   * någon temperatur har hunnit röra sig, och går därför före heartbeat.
   */
  powerSensorOnline?: boolean | null
  powerSensorAt?: number | null
  unitIds: string[]
}

/**
 * Strömbortfall.
 *
 * Ett avbrott som slår ut fyrtio enheter är ett fynd, inte fyrtio: alla
 * enheter på elcentralen knyts till samma dedupeKey och därmed till samma
 * incident.
 */
export function detectPowerLoss(board: BoardHeartbeat, now: number): Finding | null {
  const dedupeKey = `power_loss:${board.boardId}`

  // Strömgivaren går före. Den mäter orsaken; heartbeat mäter symptomet.
  if (board.powerSensorOnline === false && board.powerSensorAt != null) {
    return {
      kind: 'power_loss',
      severity: 'critical',
      siteId: board.siteId,
      boardId: board.boardId,
      since: board.powerSensorAt,
      detail: `Strömgivare rapporterar nätbortfall på ${board.label}`,
      dedupeKey,
      evidence: { source: 'power_sensor', unitCount: board.unitIds.length },
    }
  }

  if (board.lastSeenAt == null) {
    // Aldrig sedd. Det är inte tystnad efter drift, det är en installation
    // som inte är klar, och den ska inte larma som strömbortfall.
    return null
  }

  const silentMs = now - board.lastSeenAt
  if (silentMs <= board.timeoutMin * 60_000) return null

  return {
    kind: 'power_loss',
    severity: 'critical',
    siteId: board.siteId,
    boardId: board.boardId,
    since: board.lastSeenAt,
    detail: `Ingen incheckning från ${board.label} på ${Math.round(silentMs / 60_000)} minuter`,
    dedupeKey,
    evidence: {
      source: 'heartbeat',
      silentMinutes: Math.round(silentMs / 60_000),
      unitCount: board.unitIds.length,
    },
  }
}

export type SensorSilence = {
  sensorId: string
  unitId: string
  siteId: string
  lastSeenAt: number | null
  timeoutMin: number
}

/**
 * Tystnad.
 *
 * Tystnad är ett larm, aldrig ett godkänt läge. En enhet som slutar rapportera
 * är inte en enhet som mår bra.
 */
export function detectSilence(sensor: SensorSilence, now: number): Finding | null {
  if (sensor.lastSeenAt == null) return null
  const silentMs = now - sensor.lastSeenAt
  if (silentMs <= sensor.timeoutMin * 60_000) return null

  return {
    kind: 'silence',
    severity: 'critical',
    siteId: sensor.siteId,
    unitId: sensor.unitId,
    since: sensor.lastSeenAt,
    detail: `Ingen mätning på ${Math.round(silentMs / 60_000)} minuter`,
    dedupeKey: `silence:${sensor.sensorId}`,
    evidence: { silentMinutes: Math.round(silentMs / 60_000) },
  }
}
