import { describe, expect, it } from 'vitest'
import { assertDevBypassIsSafe, devBypassRequested } from '../src/lib/supabase/server'

/**
 * Spärren runt utvecklingsläget utan inloggning. Den läser förbi all
 * behörighet, så den ska vara svår att aktivera av misstag och omöjlig att
 * missa när den är aktiv i fel miljö.
 */
describe('FP_DEV_NO_AUTH', () => {
  it('är av när variabeln inte är satt', () => {
    expect(devBypassRequested(undefined)).toBe(false)
  })

  it('kräver exakt "1" — ett slarvigt "true" räcker inte', () => {
    expect(devBypassRequested('true')).toBe(false)
    expect(devBypassRequested('0')).toBe(false)
    expect(devBypassRequested('1')).toBe(true)
  })

  it('kastar i produktion i stället för att servera data förbi RLS', () => {
    expect(() => assertDevBypassIsSafe('production')).toThrow(/produktionsbyggnad/)
  })

  it('släpper igenom i utveckling', () => {
    expect(() => assertDevBypassIsSafe('development')).not.toThrow()
  })
})
