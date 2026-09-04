export type Sample = {
  /** ts_server i millisekunder. Serverns tid är den enda tid som ordnar serien. */
  ts: number
  /** Sensorns egen tid. Skiljer sig vid efterlevererad datalogg. */
  tsDevice: number
  c: number
}

export type UnitConfig = {
  id: string
  siteId: string
  boardId: string | null
  kind: 'chill' | 'freeze' | 'coldroom'
  setpoint: number
  limitLow: number
  limitHigh: number
  /**
   * Kalibreringsavvikelse. Läses här och flyttar larmgränsen. Mätvärdet i
   * readings justeras aldrig.
   */
  calibrationOffsetC: number
  excursionBudgetMinPerDay: number
  isLive: boolean
}

export type AlarmPolicy = {
  overLimitDelayMin: number
  underLimitDelayMin: number
  doorSlopeCPer10Min: number
  doorRecoveryMin: number
  compressorTrendPct: number
}

export const defaultPolicy: AlarmPolicy = {
  overLimitDelayMin: 20,
  underLimitDelayMin: 20,
  doorSlopeCPer10Min: 1.5,
  doorRecoveryMin: 20,
  compressorTrendPct: 30,
}

export type FindingKind =
  | 'power_loss'
  | 'silence'
  | 'door_open'
  | 'over_limit'
  | 'under_limit'
  | 'compressor'

export type Severity = 'warning' | 'alarm' | 'critical'

export type Finding = {
  kind: FindingKind
  severity: Severity
  unitId?: string
  boardId?: string
  siteId: string
  /** När tillståndet började, inte när det upptäcktes. */
  since: number
  detail: string
  /** Ett öppet incident per nyckel. Grunden för grupperingen. */
  dedupeKey: string
  /**
   * Sant för fynd som är underlag för planerad service, inte för larm.
   * En kompressor som blir långsammare är ett servicebesök, inte en
   * nattlig utryckning.
   */
  predictive?: boolean
  evidence?: Record<string, unknown>
}

/** Effektiv övre gräns med kalibreringsavvikelsen inräknad. */
export function effectiveHigh(u: UnitConfig): number {
  return u.limitHigh + u.calibrationOffsetC
}

/** Effektiv undre gräns. Undre gränsen larmar lika hårt som den övre. */
export function effectiveLow(u: UnitConfig): number {
  return u.limitLow + u.calibrationOffsetC
}
