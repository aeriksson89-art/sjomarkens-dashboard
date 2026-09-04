import { cronMatches, parseCron, type ParsedCron } from './cron'

/**
 * Avfrostningsundertryckning.
 *
 * Byggs först i larmfasen. Utan den larmar varje enhet vid varje avfrostning
 * och personalen stänger av notiserna inom en vecka — och då är produkten död
 * oavsett hur bra resten är.
 */

export type DefrostWindow = {
  id: string
  unitId: string
  cron: string
  durationMin: number
  recoveryMin: number
  source: 'manual' | 'observed'
  confirmedBy: string | null
}

export type SuppressionResult =
  | { suppressed: false }
  | { suppressed: true; windowId: string; reason: string; startedAt: number }

/**
 * Ett schema som kommer ur data ('observed') och inte är godkänt av
 * installatören används aldrig. Ett felinlärt schema maskerar ett verkligt fel,
 * vilket är den värsta bugg produkten kan ha.
 */
export function isActiveWindow(w: DefrostWindow): boolean {
  return w.source === 'manual' || w.confirmedBy !== null
}

export function checkSuppression(
  windows: DefrostWindow[],
  timeZone: string,
  now: number,
): SuppressionResult {
  for (const w of windows) {
    if (!isActiveWindow(w)) continue

    let parsed: ParsedCron
    try {
      parsed = parseCron(w.cron)
    } catch {
      // Ett schema som inte går att tolka undertrycker ingenting. Hellre ett
      // falskt larm än ett tyst fel.
      continue
    }

    const spanMin = w.durationMin + w.recoveryMin
    // Gå bakåt minut för minut: träffar cron någon minut inom fönstret pågår
    // avfrostningen fortfarande.
    for (let back = 0; back <= spanMin; back++) {
      const ts = now - back * 60_000
      if (cronMatches(parsed, ts, timeZone)) {
        return {
          suppressed: true,
          windowId: w.id,
          reason: `Avfrostning ${w.cron} (${w.durationMin} min + ${w.recoveryMin} min återhämtning)`,
          startedAt: ts,
        }
      }
    }
  }
  return { suppressed: false }
}

/**
 * Vilka fynd får undertryckas.
 *
 * Bara det som avfrostning faktiskt förklarar. Strömbortfall och tystnad
 * förklaras aldrig av en avfrostning, och undertrycks därför aldrig — annars
 * blir tystnad ett godkänt läge.
 */
export const SUPPRESSIBLE = new Set(['over_limit', 'door_open'])
