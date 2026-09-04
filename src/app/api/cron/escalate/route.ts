import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { deliver } from '@/lib/alarm/channels'
import { nextEscalation, type EscalationStep, type IncidentState } from '@/lib/alarm/escalation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Eskalering, schemalagd varje minut.
 *
 * Ett okvitterat larm klättrar automatiskt. Kvittensen stoppar kedjan — inte
 * att felet är löst, utan att någon har tagit ansvaret för det.
 */
export async function POST(request: Request) {
  const secret = request.headers.get('x-cron-secret')
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const db = supabaseAdmin()
  const now = Date.now()

  const { data: incidents, error } = await db
    .from('incidents')
    .select('id, site_id, severity, opened_at, ack_at, closed_at, cause, kind')
    .is('closed_at', null)
    .is('ack_at', null)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const sent: string[] = []

  for (const incident of incidents ?? []) {
    const [{ data: steps }, { data: notified }] = await Promise.all([
      db.from('escalations').select('*').eq('site_id', incident.site_id),
      db.from('notifications').select('step').eq('incident_id', incident.id),
    ])

    const parsedSteps: EscalationStep[] = (steps ?? []).map((s) => ({
      step: s.step,
      delayMin: s.delay_min,
      channel: s.channel,
      target: s.target,
      minSeverity: s.min_severity,
    }))

    const state: IncidentState = {
      id: incident.id,
      severity: incident.severity,
      openedAt: new Date(incident.opened_at).getTime(),
      ackAt: null,
      closedAt: null,
      sentSteps: new Set((notified ?? []).map((n) => n.step)),
    }

    const step = nextEscalation(state, parsedSteps, now)
    if (!step) continue

    const message = `[${incident.severity}] ${incident.kind}: ${incident.cause ?? ''}`
    const result = await deliver(step, message)

    // Notisen skrivs ned även när leveransen misslyckades: raden är
    // eskaleringens minne, och utan den fastnar kedjan på samma steg.
    await db.from('notifications').insert({
      incident_id: incident.id,
      step: step.step,
      channel: step.channel,
      target: step.target,
      delivered_at: result.delivered ? new Date(now).toISOString() : null,
      error: result.error ?? null,
    })
    sent.push(`${incident.id}:${step.step}`)
  }

  return NextResponse.json({ ran_at: new Date().toISOString(), sent })
}

export const GET = POST
