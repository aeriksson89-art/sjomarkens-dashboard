import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { verifySecret } from '@/lib/ingest/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const schema = z.object({
  board_id: z.uuid(),
  /** true = nätspänning finns. Utebliven rapport hanteras av heartbeat-timeouten. */
  online: z.boolean(),
})

/**
 * Intag från strömgivare eller smart plugg.
 *
 * Egen endpoint eftersom nätstatus är en annan sorts påstående än en
 * temperatur. Strömgivaren ger utslag innan någon temperatur hunnit röra sig,
 * och går därför före heartbeat i detektionsmotorn.
 */
export async function POST(request: Request) {
  if (!verifySecret(request.headers.get('x-webhook-secret'), process.env.POWER_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 })
  }

  const db = supabaseAdmin()
  // Varje rapport, även "online: false", räknas som incheckning: elcentralen
  // hörs av. Det är utebliven rapport som är strömbortfall.
  const { error } = await db
    .from('boards')
    .update({
      last_seen_at: new Date().toISOString(),
      power_sensor_online: parsed.data.online,
      power_sensor_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.board_id)

  if (error) {
    return NextResponse.json({ error: 'update_failed', detail: error.message }, { status: 500 })
  }

  return NextResponse.json({ accepted: true, online: parsed.data.online })
}
