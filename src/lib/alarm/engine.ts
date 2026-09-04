import type { Finding } from '../detect/types'
import { checkSuppression, SUPPRESSIBLE, type DefrostWindow } from './suppression'

export type SiteContext = {
  siteId: string
  timeZone: string
  /** Nycklar på fynd som redan har ett öppet incident. */
  openDedupeKeys: Set<string>
  defrostWindowsByUnit: Map<string, DefrostWindow[]>
  /** Enheter per elcentral, för gruppering av strömbortfall. */
  unitsByBoard: Map<string, string[]>
}

export type Action =
  | {
      type: 'open_incident'
      finding: Finding
      /** Ett strömavbrott som slår ut fyrtio enheter blir ETT incident. */
      unitIds: string[]
    }
  | { type: 'already_open'; dedupeKey: string }
  | {
      type: 'suppress'
      unitId: string
      wouldHaveFiredAt: number
      reason: string
      defrostWindowId: string
    }
  | { type: 'predicted_maintenance'; finding: Finding }

/**
 * Larmmotorn.
 *
 * Ordningen är avsiktlig: undertryckning prövas före allt annat, gruppering
 * före notifiering, och ett undertryckt larm skrivs alltid ned. Ett larm som
 * tystas utan spår är en mekanism som kan dölja fel, och det bryter mot
 * principen om öppet redovisade luckor.
 */
export function decide(findings: Finding[], ctx: SiteContext, now: number): Action[] {
  const actions: Action[] = []

  for (const finding of findings) {
    // 1. Prediktiva fynd är underlag för planerad service, inte larm.
    if (finding.predictive) {
      actions.push({ type: 'predicted_maintenance', finding })
      continue
    }

    // 2. Avfrostning. Bara det som avfrostning faktiskt förklarar.
    if (finding.unitId && SUPPRESSIBLE.has(finding.kind)) {
      const windows = ctx.defrostWindowsByUnit.get(finding.unitId) ?? []
      const s = checkSuppression(windows, ctx.timeZone, now)
      if (s.suppressed) {
        actions.push({
          type: 'suppress',
          unitId: finding.unitId,
          wouldHaveFiredAt: now,
          reason: s.reason,
          defrostWindowId: s.windowId,
        })
        continue
      }
    }

    // 3. Ett öppet incident per orsak.
    if (ctx.openDedupeKeys.has(finding.dedupeKey)) {
      actions.push({ type: 'already_open', dedupeKey: finding.dedupeKey })
      continue
    }

    // 4. Gruppering.
    const unitIds =
      finding.kind === 'power_loss' && finding.boardId
        ? (ctx.unitsByBoard.get(finding.boardId) ?? [])
        : finding.unitId
          ? [finding.unitId]
          : []

    actions.push({ type: 'open_incident', finding, unitIds })
  }

  return actions
}

/**
 * Enheter utan bekräftat avfrostningsschema får inte gå live.
 *
 * Kontrollen ligger här och inte bara i databasen, så att driftsättningen kan
 * visa listan innan någon försöker.
 */
export function unitsBlockedFromLive(
  unitIds: string[],
  defrostWindowsByUnit: Map<string, DefrostWindow[]>,
): string[] {
  return unitIds.filter((id) => {
    const windows = defrostWindowsByUnit.get(id) ?? []
    return !windows.some((w) => w.source === 'manual' || w.confirmedBy !== null)
  })
}
