import type { TranslationKey } from './i18n'

/**
 * Enhetens status i gränssnittet.
 *
 * 'silent' finns som eget läge eftersom tystnad aldrig får se ut som "allt är
 * bra". En enhet utan färsk mätning är grå, aldrig grön.
 */
export type UnitStatus = 'ok' | 'warning' | 'alarm' | 'critical' | 'silent' | 'defrost' | 'not_live'

export const statusKey: Record<UnitStatus, TranslationKey> = {
  ok: 'status.ok',
  warning: 'status.warning',
  alarm: 'status.alarm',
  critical: 'status.critical',
  silent: 'status.silent',
  defrost: 'status.defrost',
  not_live: 'status.not_live',
}

export function unitStatus(input: {
  isLive: boolean
  lastReadingAt: number | null
  lastValueC: number | null
  limitLow: number
  limitHigh: number
  silenceTimeoutMin: number
  inDefrost: boolean
  openSeverity: 'warning' | 'alarm' | 'critical' | null
  now: number
}): UnitStatus {
  if (!input.isLive) return 'not_live'
  if (input.openSeverity === 'critical') return 'critical'

  const stale =
    input.lastReadingAt === null ||
    input.now - input.lastReadingAt > input.silenceTimeoutMin * 60_000
  if (stale) return 'silent'

  if (input.inDefrost) return 'defrost'
  if (input.openSeverity) return input.openSeverity

  const v = input.lastValueC
  if (v !== null && (v > input.limitHigh || v < input.limitLow)) return 'warning'
  return 'ok'
}
