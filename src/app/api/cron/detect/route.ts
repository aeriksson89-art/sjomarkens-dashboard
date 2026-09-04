import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { runDetection } from '@/lib/detect/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Detektionsmotorn, schemalagd.
 *
 * Körs var femte minut. Utan den upptäcks tystnad aldrig — ett system som bara
 * reagerar på inkommande data kan inte se att data uteblir.
 */
export async function POST(request: Request) {
  const secret = request.headers.get('x-cron-secret')
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const db = supabaseAdmin()
  const { data: sites, error } = await db.from('sites').select('id')
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const results = []
  for (const site of sites ?? []) {
    try {
      results.push(await runDetection(db, site.id))
    } catch (err) {
      // En butik som fallerar får inte stoppa de andra.
      results.push({ siteId: site.id, error: (err as Error).message })
    }
  }

  return NextResponse.json({ ran_at: new Date().toISOString(), results })
}

export const GET = POST
