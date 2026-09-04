import { describe, expect, it } from 'vitest'
import { detectPowerLoss, detectSilence } from '../src/lib/detect/power'
import { detectDoorOpen, reversals, slopePer10Min } from '../src/lib/detect/door'
import { detectThreshold, excursionBudget } from '../src/lib/detect/threshold'
import { detectCompressorTrend, extractRecoveryCycles } from '../src/lib/detect/compressor'
import { defaultPolicy, type Sample, type UnitConfig } from '../src/lib/detect/types'

const NOW = Date.parse('2026-03-10T12:00:00Z')
const MIN = 60_000

const unit: UnitConfig = {
  id: 'u1',
  siteId: 's1',
  boardId: 'b1',
  kind: 'chill',
  setpoint: 4,
  limitLow: 0,
  limitHigh: 8,
  calibrationOffsetC: 0,
  excursionBudgetMinPerDay: 240,
  isLive: true,
}

function series(points: [number, number][]): Sample[] {
  return points.map(([minutesAgo, c]) => ({
    ts: NOW - minutesAgo * MIN,
    tsDevice: NOW - minutesAgo * MIN,
    c,
  }))
}

describe('strömbortfall', () => {
  const board = {
    boardId: 'b1', siteId: 's1', label: 'Central A',
    lastSeenAt: NOW - 3 * MIN, timeoutMin: 10, unitIds: ['u1', 'u2', 'u3'],
  }

  it('larmar inte medan incheckningarna kommer', () => {
    expect(detectPowerLoss(board, NOW)).toBeNull()
  })

  it('larmar när incheckningen uteblir', () => {
    const f = detectPowerLoss({ ...board, lastSeenAt: NOW - 15 * MIN }, NOW)
    expect(f?.severity).toBe('critical')
    expect(f?.dedupeKey).toBe('power_loss:b1')
  })

  it('låter strömgivaren gå före heartbeat', () => {
    const f = detectPowerLoss(
      { ...board, powerSensorOnline: false, powerSensorAt: NOW - 30_000 }, NOW,
    )
    expect(f?.evidence).toMatchObject({ source: 'power_sensor' })
  })

  it('larmar inte för en central som aldrig setts — det är en oavslutad installation', () => {
    expect(detectPowerLoss({ ...board, lastSeenAt: null }, NOW)).toBeNull()
  })
})

describe('tystnad', () => {
  it('är ett larm, inte ett godkänt läge', () => {
    const f = detectSilence(
      { sensorId: 'x', unitId: 'u1', siteId: 's1', lastSeenAt: NOW - 60 * MIN, timeoutMin: 45 },
      NOW,
    )
    expect(f?.kind).toBe('silence')
    expect(f?.severity).toBe('critical')
  })
})

describe('öppen dörr', () => {
  it('mäter lutning i grader per tio minuter', () => {
    const s = series([[20, 2], [10, 4], [0, 6]])
    expect(slopePer10Min(s)).toBeCloseTo(2, 1)
  })

  it('räknar riktningsbyten i en sågtandskurva', () => {
    expect(reversals(series([[25, 3], [20, 6], [15, 3], [10, 6], [5, 3], [0, 6]]))).toBeGreaterThanOrEqual(2)
  })

  it('ger warning på stadig stigning innan gränsen passeras', () => {
    const s = series([[25, 3], [20, 3.2], [12, 4], [8, 5], [4, 6], [0, 7]])
    const f = detectDoorOpen(unit, s, defaultPolicy, NOW)
    expect(f?.kind).toBe('door_open')
    expect(f?.severity).toBe('warning')
  })

  it('larmar inte på kompressorns egen sågtand', () => {
    const s = series([[28, 3], [24, 6], [20, 3], [16, 6], [12, 3], [8, 6], [4, 3], [0, 6]])
    expect(detectDoorOpen(unit, s, defaultPolicy, NOW)).toBeNull()
  })

  it('skiljer på en dörr som återhämtade sig och en som inte gjorde det', () => {
    const recovering = series([[30, 3], [25, 3], [22, 5], [20, 7], [10, 4], [0, 3.2]])
    const notRecovering = series([[30, 3], [25, 3.5], [20, 5], [12, 7], [6, 8.5], [0, 9]])
    expect(detectDoorOpen(unit, recovering, defaultPolicy, NOW)?.recovered ?? true).toBe(true)
    expect(detectDoorOpen(unit, notRecovering, defaultPolicy, NOW)?.recovered).toBe(false)
  })
})

describe('gränser', () => {
  const clear = { breachStartedAt: null, breachKind: null } as const

  it('larmar aldrig på första mätvärdet över gränsen', () => {
    const s = series([[10, 5], [5, 5], [0, 9]])
    const r = detectThreshold(unit, s, defaultPolicy, clear, NOW)
    expect(r.finding).toBeNull()
    expect(r.state.breachStartedAt).not.toBeNull()
  })

  it('larmar på ihållande överskridande', () => {
    const s = series([[40, 5], [30, 9], [20, 9.5], [10, 9.5], [0, 9.5]])
    const r = detectThreshold(unit, s, defaultPolicy, clear, NOW)
    expect(r.finding?.kind).toBe('over_limit')
  })

  it('larmar lika hårt under gränsen', () => {
    const s = series([[40, 4], [30, -1], [20, -1.5], [10, -2], [0, -2]])
    const r = detectThreshold(unit, s, defaultPolicy, clear, NOW)
    expect(r.finding?.kind).toBe('under_limit')
    expect(r.finding?.severity).toBe('alarm')
  })

  it('nollställer fördröjningen när temperaturen är tillbaka innanför', () => {
    const s = series([[10, 9], [0, 5]])
    const r = detectThreshold(unit, s, defaultPolicy, { breachStartedAt: NOW - 60 * MIN, breachKind: 'over_limit' }, NOW)
    expect(r.finding).toBeNull()
    expect(r.state.breachStartedAt).toBeNull()
  })

  it('flyttar gränsen med kalibreringsavvikelsen, inte mätvärdet', () => {
    const s = series([[40, 8.4], [20, 8.4], [0, 8.4]])
    const calibrated = { ...unit, calibrationOffsetC: 0.5 }
    expect(detectThreshold(calibrated, s, defaultPolicy, clear, NOW).finding).toBeNull()
    expect(detectThreshold(unit, s, defaultPolicy, clear, NOW).finding?.kind).toBe('over_limit')
  })
})

describe('avvikelsebudget', () => {
  it('räknar ackumulerad tid utanför gränsen', () => {
    const s = series([[120, 9], [60, 9], [0, 4]])
    const b = excursionBudget(unit, s, 24 * 3600_000)
    expect(b.usedMin).toBeCloseTo(120, 0)
    expect(b.exceeded).toBe(false)
  })

  it('räknar inte en lucka som känd avvikelse', () => {
    const s = series([[600, 9], [0, 4]])
    expect(excursionBudget(unit, s, 24 * 3600_000).usedMin).toBe(0)
  })
})

describe('kompressortrend', () => {
  function cyclesFor(dayOffsets: number[], minutes: number) {
    return dayOffsets.map((d) => ({
      startedAt: NOW - d * 24 * 3600_000,
      minutes,
      peakC: 7,
    }))
  }

  it('plockar ut återhämtningstid per kylcykel', () => {
    const s = series([[60, 7], [50, 6], [40, 4.2], [30, 7], [20, 5], [10, 4.1], [0, 4]])
    expect(extractRecoveryCycles(s, 4).length).toBeGreaterThanOrEqual(1)
  })

  it('ger en predicted-post, inte ett larm, när trenden stiger', () => {
    const cycles = [
      ...cyclesFor([13, 12.5, 12, 11.5, 11, 10], 30),
      ...cyclesFor([2.5, 2, 1.5, 1, 0.5, 0.2], 45),
    ]
    const f = detectCompressorTrend(unit, cycles, defaultPolicy, NOW)
    expect(f?.predictive).toBe(true)
    expect(f?.severity).toBe('warning')
  })

  it('gissar inte på för få cykler', () => {
    const cycles = [...cyclesFor([13, 12], 30), ...cyclesFor([1, 0.5], 60)]
    expect(detectCompressorTrend(unit, cycles, defaultPolicy, NOW)).toBeNull()
  })
})
