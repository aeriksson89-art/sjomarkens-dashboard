import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { decodeUplink } from '@/lib/ingest/decode'
import { verifySecret } from '@/lib/ingest/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Intag från LoRaWAN-nätverksservern.
 *
 * Idempotent på (sensor_id, ts_device): nätverksservern gör om leveranser, och
 * sensorns datalogg skickar om historik efter nätbortfall. En dubblett är ett
 * väntat normalfall, inte ett fel.
 */
export async function POST(request: Request) {
  if (!verifySecret(request.headers.get('x-webhook-secret'), process.env.LORAWAN_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
  }

  let uplink
  try {
    uplink = decodeUplink(body)
  } catch (err) {
    return NextResponse.json(
      { error: 'decode_failed', detail: (err as Error).message },
      { status: 422 },
    )
  }

  const db = supabaseAdmin()
  const { data, error } = await db.rpc('ingest_reading', {
    p_hw_id: uplink.hwId,
    p_ts_device: uplink.tsDevice.toISOString(),
    p_value_c: uplink.valueC,
    p_source: 'sensor',
    p_raw_payload: body as Record<string, unknown>,
  })

  if (error) {
    return NextResponse.json({ error: 'ingest_failed', detail: error.message }, { status: 500 })
  }

  const result = Array.isArray(data) ? data[0] : data
  if (result?.reason === 'unknown_sensor') {
    // 202: nätverksservern ska inte köa om för en sensor vi inte känner till.
    return NextResponse.json({ accepted: false, reason: 'unknown_sensor' }, { status: 202 })
  }

  if (uplink.batteryPct !== null) {
    await db
      .from('sensors')
      .update({ battery_pct: Math.round(uplink.batteryPct) })
      .eq('hw_id', uplink.hwId)
  }

  return NextResponse.json({ accepted: result?.accepted ?? false, reason: result?.reason ?? null })
}
