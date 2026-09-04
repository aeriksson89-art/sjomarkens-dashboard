import { describe, expect, it } from 'vitest'
import { cronMatches, parseCron, zonedParts } from '../src/lib/alarm/cron'
import { checkSuppression, isActiveWindow, SUPPRESSIBLE, type DefrostWindow } from '../src/lib/alarm/suppression'
import { decide, unitsBlockedFromLive, type SiteContext } from '../src/lib/alarm/engine'
import { nextEscalation, type EscalationStep, type IncidentState } from '../src/lib/alarm/escalation'
import type { Finding } from '../src/lib/detect/types'

const TZ = 'Europe/Athens'

const window0200: DefrostWindow = {
  id: 'w1', unitId: 'u1', cron: '0 2 * * *',
  durationMin: 25, recoveryMin: 30, source: 'manual', confirmedBy: null,
}

describe('cron', () => {
  it('kräver fem fält', () => {
    expect(() => parseCron('0 2 * *')).toThrow()
  })

  it('förstår listor, intervall och steg', () => {
    const c = parseCron('0 2,14 * * 1-5')
    // 2026-03-10 är en tisdag.
    expect(cronMatches(c, Date.parse('2026-03-10T02:00:00+02:00'), TZ)).toBe(true)
    expect(cronMatches(c, Date.parse('2026-03-10T14:00:00+02:00'), TZ)).toBe(true)
    expect(cronMatches(c, Date.parse('2026-03-10T03:00:00+02:00'), TZ)).toBe(false)
    // Söndag.
    expect(cronMatches(c, Date.parse('2026-03-08T02:00:00+02:00'), TZ)).toBe(false)
  })

  it('tolkar schemat i butikens tidszon, inte i UTC', () => {
    const c = parseCron('0 2 * * *')
    expect(cronMatches(c, Date.parse('2026-03-10T02:00:00+02:00'), TZ)).toBe(true)
    expect(cronMatches(c, Date.parse('2026-03-10T02:00:00Z'), TZ)).toBe(false)
  })

  it('ger midnatt som timme 0', () => {
    expect(zonedParts(Date.parse('2026-03-10T00:30:00+02:00'), TZ).hour).toBe(0)
  })
})

describe('avfrostningsundertryckning', () => {
  const at = (iso: string) => Date.parse(iso)

  it('undertrycker under fönstret och återhämtningen', () => {
    expect(checkSuppression([window0200], TZ, at('2026-03-10T02:10:00+02:00')).suppressed).toBe(true)
    expect(checkSuppression([window0200], TZ, at('2026-03-10T02:50:00+02:00')).suppressed).toBe(true)
  })

  it('slutar undertrycka när återhämtningen är över', () => {
    expect(checkSuppression([window0200], TZ, at('2026-03-10T03:10:00+02:00')).suppressed).toBe(false)
  })

  it('använder aldrig ett inlärt schema som installatören inte godkänt', () => {
    const observed: DefrostWindow = { ...window0200, source: 'observed', confirmedBy: null }
    expect(isActiveWindow(observed)).toBe(false)
    expect(checkSuppression([observed], TZ, at('2026-03-10T02:10:00+02:00')).suppressed).toBe(false)
  })

  it('undertrycker inte på ett schema som inte går att tolka', () => {
    const broken: DefrostWindow = { ...window0200, cron: 'varje natt' }
    expect(checkSuppression([broken], TZ, at('2026-03-10T02:10:00+02:00')).suppressed).toBe(false)
  })

  it('undertrycker aldrig strömbortfall eller tystnad', () => {
    expect(SUPPRESSIBLE.has('power_loss')).toBe(false)
    expect(SUPPRESSIBLE.has('silence')).toBe(false)
    expect(SUPPRESSIBLE.has('under_limit')).toBe(false)
  })
})

describe('larmmotorn', () => {
  const NOW = Date.parse('2026-03-10T02:10:00+02:00')

  const base: SiteContext = {
    siteId: 's1',
    timeZone: TZ,
    openDedupeKeys: new Set(),
    defrostWindowsByUnit: new Map([['u1', [window0200]]]),
    unitsByBoard: new Map([['b1', ['u1', 'u2', 'u3']]]),
  }

  const overLimit: Finding = {
    kind: 'over_limit', severity: 'alarm', siteId: 's1', unitId: 'u1',
    since: NOW, detail: '', dedupeKey: 'over_limit:u1',
  }

  it('skriver ned varje undertryckt larm i stället för att kasta det', () => {
    const actions = decide([overLimit], base, NOW)
    expect(actions[0]).toMatchObject({ type: 'suppress', unitId: 'u1' })
  })

  it('grupperar ett strömavbrott till ETT incident över alla enheter', () => {
    const power: Finding = {
      kind: 'power_loss', severity: 'critical', siteId: 's1', boardId: 'b1',
      since: NOW, detail: '', dedupeKey: 'power_loss:b1',
    }
    const actions = decide([power], base, NOW)
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({ type: 'open_incident', unitIds: ['u1', 'u2', 'u3'] })
  })

  it('öppnar inte ett nytt incident för en orsak som redan är öppen', () => {
    const ctx = { ...base, openDedupeKeys: new Set(['over_limit:u1']), defrostWindowsByUnit: new Map() }
    expect(decide([overLimit], ctx, NOW)[0].type).toBe('already_open')
  })

  it('gör en kompressortrend till planerad service, inte till larm', () => {
    const trend: Finding = {
      kind: 'compressor', severity: 'warning', siteId: 's1', unitId: 'u1',
      since: NOW, detail: '', dedupeKey: 'compressor:u1', predictive: true,
    }
    expect(decide([trend], base, NOW)[0].type).toBe('predicted_maintenance')
  })

  it('pekar ut enheter som saknar bekräftat schema och därför inte får gå live', () => {
    const windows = new Map([
      ['u1', [window0200]],
      ['u2', [{ ...window0200, unitId: 'u2', source: 'observed' as const, confirmedBy: null }]],
    ])
    expect(unitsBlockedFromLive(['u1', 'u2', 'u3'], windows)).toEqual(['u2', 'u3'])
  })
})

describe('eskalering', () => {
  const OPEN = Date.parse('2026-03-10T02:00:00Z')
  const steps: EscalationStep[] = [
    { step: 1, delayMin: 0, channel: 'push', target: 'a', minSeverity: 'warning' },
    { step: 2, delayMin: 10, channel: 'sms', target: 'b', minSeverity: 'alarm' },
    { step: 3, delayMin: 15, channel: 'call', target: 'c', minSeverity: 'alarm' },
  ]

  const incident = (over: Partial<IncidentState> = {}): IncidentState => ({
    id: 'i1', severity: 'alarm', openedAt: OPEN, ackAt: null, closedAt: null,
    sentSteps: new Set(), ...over,
  })

  it('börjar på första steget direkt', () => {
    expect(nextEscalation(incident(), steps, OPEN)?.step).toBe(1)
  })

  it('klättrar när larmet inte kvitteras', () => {
    const state = incident({ sentSteps: new Set([1]) })
    expect(nextEscalation(state, steps, OPEN + 5 * 60_000)).toBeNull()
    expect(nextEscalation(state, steps, OPEN + 11 * 60_000)?.step).toBe(2)
  })

  it('stannar när någon har kvitterat', () => {
    expect(nextEscalation(incident({ ackAt: OPEN + 60_000 }), steps, OPEN + 60 * 60_000)).toBeNull()
  })

  it('hoppar över steg som kräver högre allvarlighetsgrad', () => {
    const state = incident({ severity: 'warning', sentSteps: new Set([1]) })
    expect(nextEscalation(state, steps, OPEN + 60 * 60_000)).toBeNull()
  })
})
