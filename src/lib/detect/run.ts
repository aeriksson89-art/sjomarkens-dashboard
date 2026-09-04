import type { SupabaseClient } from '@supabase/supabase-js'
import { decide, type SiteContext } from '../alarm/engine'
import type { DefrostWindow } from '../alarm/suppression'
import { detectCompressorTrend, extractRecoveryCycles, type RecoveryCycle } from './compressor'
import { detectDoorOpen } from './door'
import { detectPowerLoss, detectSilence, type BoardHeartbeat } from './power'
import { detectThreshold, type BreachState } from './threshold'
import { defaultPolicy, type AlarmPolicy, type Finding, type Sample, type UnitConfig } from './types'

/** Fönster av rådata som detektorerna behöver. Dashboarden läser aggregaten. */
const SAMPLE_WINDOW_MS = 6 * 3600_000
const CYCLE_HISTORY_MS = 14 * 24 * 3600_000

export type RunSummary = {
  siteId: string
  findings: number
  opened: number
  suppressed: number
  predicted: number
  closed: number
}

export async function runDetection(
  db: SupabaseClient,
  siteId: string,
  now = Date.now(),
): Promise<RunSummary> {
  const since = new Date(now - SAMPLE_WINDOW_MS).toISOString()

  const [siteRes, policyRes, boardsRes, unitsRes, sensorsRes, defrostRes, openRes, stateRes] =
    await Promise.all([
      db.from('sites').select('id, timezone').eq('id', siteId).single(),
      db.from('alarm_policies').select('*').eq('site_id', siteId).maybeSingle(),
      db.from('boards').select('*').eq('site_id', siteId),
      db.from('units').select('*').eq('site_id', siteId),
      db.from('sensors').select('id, unit_id, last_seen_at, silence_timeout_min, units!inner(site_id)')
        .eq('units.site_id', siteId),
      db.from('defrost_windows').select('*, units!inner(site_id)').eq('units.site_id', siteId),
      db.from('incidents').select('dedupe_key').eq('site_id', siteId).is('closed_at', null),
      db.from('unit_alert_state').select('*, units!inner(site_id)').eq('units.site_id', siteId),
    ])

  if (siteRes.error) throw siteRes.error
  const timeZone: string = siteRes.data.timezone

  const policy: AlarmPolicy = policyRes.data
    ? {
        overLimitDelayMin: policyRes.data.over_limit_delay_min,
        underLimitDelayMin: policyRes.data.under_limit_delay_min,
        doorSlopeCPer10Min: Number(policyRes.data.door_slope_c_per_10min),
        doorRecoveryMin: policyRes.data.door_recovery_min,
        compressorTrendPct: policyRes.data.compressor_trend_pct,
      }
    : defaultPolicy

  const units: UnitConfig[] = (unitsRes.data ?? []).map((u) => ({
    id: u.id,
    siteId: u.site_id,
    boardId: u.board_id,
    kind: u.kind,
    setpoint: Number(u.setpoint),
    limitLow: Number(u.limit_low),
    limitHigh: Number(u.limit_high),
    calibrationOffsetC: 0,
    excursionBudgetMinPerDay: u.excursion_budget_min_per_day,
    isLive: u.is_live,
  }))

  // Kalibreringsavvikelsen bor på sensorn och flyttar enhetens larmgräns.
  // Mätvärdet rörs aldrig.
  const offsets = new Map<string, number>()
  const { data: calib } = await db
    .from('sensors')
    .select('unit_id, calibration_offset_c, units!inner(site_id)')
    .eq('units.site_id', siteId)
  for (const s of calib ?? []) offsets.set(s.unit_id, Number(s.calibration_offset_c ?? 0))
  for (const u of units) u.calibrationOffsetC = offsets.get(u.id) ?? 0

  const defrostByUnit = new Map<string, DefrostWindow[]>()
  for (const w of defrostRes.data ?? []) {
    const list = defrostByUnit.get(w.unit_id) ?? []
    list.push({
      id: w.id,
      unitId: w.unit_id,
      cron: w.cron,
      durationMin: w.duration_min,
      recoveryMin: w.recovery_min,
      source: w.source,
      confirmedBy: w.confirmed_by,
    })
    defrostByUnit.set(w.unit_id, list)
  }

  const unitsByBoard = new Map<string, string[]>()
  for (const u of units) {
    if (!u.boardId) continue
    const list = unitsByBoard.get(u.boardId) ?? []
    list.push(u.id)
    unitsByBoard.set(u.boardId, list)
  }

  // Rådata för fönstret, en fråga för hela butiken.
  const { data: rows, error: readErr } = await db
    .from('readings')
    .select('unit_id, ts_server, ts_device, value_c')
    .in('unit_id', units.map((u) => u.id))
    .gte('ts_server', since)
    .order('ts_server', { ascending: true })
  if (readErr) throw readErr

  const samplesByUnit = new Map<string, Sample[]>()
  for (const r of rows ?? []) {
    const list = samplesByUnit.get(r.unit_id) ?? []
    list.push({
      ts: new Date(r.ts_server).getTime(),
      tsDevice: new Date(r.ts_device).getTime(),
      c: Number(r.value_c),
    })
    samplesByUnit.set(r.unit_id, list)
  }

  const stateByUnit = new Map<string, { breach: BreachState; cycles: RecoveryCycle[] }>()
  for (const s of stateRes.data ?? []) {
    stateByUnit.set(s.unit_id, {
      breach: {
        breachStartedAt: s.breach_started_at ? new Date(s.breach_started_at).getTime() : null,
        breachKind: s.breach_kind,
      },
      cycles: (s.recovery_samples ?? []) as RecoveryCycle[],
    })
  }

  const findings: Finding[] = []

  // 1. Strömbortfall, per elcentral.
  for (const b of boardsRes.data ?? []) {
    const heartbeat: BoardHeartbeat = {
      boardId: b.id,
      siteId: b.site_id,
      label: b.label,
      lastSeenAt: b.last_seen_at ? new Date(b.last_seen_at).getTime() : null,
      timeoutMin: b.heartbeat_timeout_min,
      powerSensorOnline: b.power_sensor_online,
      powerSensorAt: b.power_sensor_at ? new Date(b.power_sensor_at).getTime() : null,
      unitIds: unitsByBoard.get(b.id) ?? [],
    }
    const f = detectPowerLoss(heartbeat, now)
    if (f) findings.push(f)
  }

  // Enheter på en strömlös central får inte också larma var för sig; orsaken
  // är redan känd och grupperad.
  const poweredDownUnits = new Set(
    findings.filter((f) => f.kind === 'power_loss' && f.boardId)
      .flatMap((f) => unitsByBoard.get(f.boardId!) ?? []),
  )

  // 2. Tystnad.
  for (const s of sensorsRes.data ?? []) {
    if (poweredDownUnits.has(s.unit_id)) continue
    const f = detectSilence(
      {
        sensorId: s.id,
        unitId: s.unit_id,
        siteId,
        lastSeenAt: s.last_seen_at ? new Date(s.last_seen_at).getTime() : null,
        timeoutMin: s.silence_timeout_min,
      },
      now,
    )
    if (f) findings.push(f)
  }

  // 3 och 4. Dörr, tröskel och kompressortrend, per enhet.
  const stateWrites: Record<string, unknown>[] = []

  for (const unit of units) {
    if (!unit.isLive) continue
    if (poweredDownUnits.has(unit.id)) continue

    const samples = samplesByUnit.get(unit.id) ?? []
    const prev = stateByUnit.get(unit.id)

    const door = detectDoorOpen(unit, samples, policy, now)
    // En dörröppning som återhämtade sig är drift, inte fel.
    if (door && !door.recovered) findings.push(door)

    const threshold = detectThreshold(
      unit,
      samples,
      policy,
      prev?.breach ?? { breachStartedAt: null, breachKind: null },
      now,
    )
    if (threshold.finding) findings.push(threshold.finding)

    const fresh = extractRecoveryCycles(samples, unit.setpoint)
    const merged = mergeCycles(prev?.cycles ?? [], fresh, now)
    const compressor = detectCompressorTrend(unit, merged, policy, now)
    if (compressor) findings.push(compressor)

    stateWrites.push({
      unit_id: unit.id,
      breach_started_at: threshold.state.breachStartedAt
        ? new Date(threshold.state.breachStartedAt).toISOString()
        : null,
      breach_kind: threshold.state.breachKind,
      last_evaluated_at: new Date(now).toISOString(),
      recovery_samples: merged,
    })
  }

  if (stateWrites.length > 0) {
    const { error } = await db.from('unit_alert_state').upsert(stateWrites, { onConflict: 'unit_id' })
    if (error) throw error
  }

  const ctx: SiteContext = {
    siteId,
    timeZone,
    openDedupeKeys: new Set((openRes.data ?? []).map((i) => i.dedupe_key)),
    defrostWindowsByUnit: defrostByUnit,
    unitsByBoard,
  }

  const actions = decide(findings, ctx, now)
  const summary: RunSummary = {
    siteId,
    findings: findings.length,
    opened: 0,
    suppressed: 0,
    predicted: 0,
    closed: 0,
  }

  for (const action of actions) {
    if (action.type === 'open_incident') {
      const { data: incident, error } = await db
        .from('incidents')
        .insert({
          site_id: action.finding.siteId,
          board_id: action.finding.boardId ?? null,
          kind: action.finding.kind,
          severity: action.finding.severity,
          opened_at: new Date(action.finding.since).toISOString(),
          cause: action.finding.detail,
          dedupe_key: action.finding.dedupeKey,
        })
        .select('id')
        .single()
      // Unik-konflikt betyder att en parallell körning hann före. Väntat.
      if (error) continue
      if (action.unitIds.length > 0) {
        await db.from('incident_units').insert(
          action.unitIds.map((unit_id) => ({ incident_id: incident.id, unit_id })),
        )
      }
      summary.opened++
    } else if (action.type === 'suppress') {
      await db.from('suppressed_alerts').insert({
        unit_id: action.unitId,
        would_have_fired_at: new Date(action.wouldHaveFiredAt).toISOString(),
        reason: action.reason,
        defrost_window_id: action.defrostWindowId,
      })
      summary.suppressed++
    } else if (action.type === 'predicted_maintenance') {
      // En predicted-post per enhet och pågående trend, inte en per körning.
      const { data: existing } = await db
        .from('maintenance')
        .select('id')
        .eq('unit_id', action.finding.unitId!)
        .eq('kind', 'predicted')
        .is('performed_at', null)
        .limit(1)
      if (existing && existing.length > 0) continue
      await db.from('maintenance').insert({
        unit_id: action.finding.unitId,
        kind: 'predicted',
        notes: action.finding.detail,
        evidence: action.finding.evidence ?? null,
      })
      summary.predicted++
    }
  }

  summary.closed = await closeResolved(db, siteId, findings, now)
  return summary
}

/**
 * Stänger incidenter vars orsak inte längre syns i mätdata.
 *
 * Ett incident stängs aldrig utan att någon har fyllt i åtgärd — men det
 * lämnar öppet läge, så att listan visar vad som faktiskt pågår just nu.
 */
async function closeResolved(
  db: SupabaseClient,
  siteId: string,
  findings: Finding[],
  now: number,
): Promise<number> {
  const active = new Set(findings.map((f) => f.dedupeKey))
  const { data: open } = await db
    .from('incidents')
    .select('id, dedupe_key')
    .eq('site_id', siteId)
    .is('closed_at', null)

  const stale = (open ?? []).filter((i) => !active.has(i.dedupe_key))
  if (stale.length === 0) return 0

  await db
    .from('incidents')
    .update({ closed_at: new Date(now).toISOString() })
    .in('id', stale.map((i) => i.id))

  return stale.length
}

function mergeCycles(prev: RecoveryCycle[], fresh: RecoveryCycle[], now: number): RecoveryCycle[] {
  const cutoff = now - CYCLE_HISTORY_MS
  const seen = new Map<number, RecoveryCycle>()
  for (const c of [...prev, ...fresh]) {
    if (c.startedAt < cutoff) continue
    seen.set(c.startedAt, c)
  }
  return [...seen.values()].sort((a, b) => a.startedAt - b.startedAt)
}
