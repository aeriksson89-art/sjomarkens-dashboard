import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Förseglar gårdagen i hashkedjan, per butik.
 *
 * Idempotent genom unikhetsvillkoret på (site_id, period): en andra körning
 * samma dygn avvisas av databasen i stället för att skapa en andra länk.
 */
export async function POST(request: Request) {
  const secret = request.headers.get('x-cron-secret')
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const db = supabaseAdmin()
  const { data: sites, error } = await db.from('sites').select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const today = new Date()
  const yesterday = new Date(today.getTime() - 24 * 3600_000)
  const period = `[${yesterday.toISOString().slice(0, 10)},${today.toISOString().slice(0, 10)})`

  const sealed: string[] = []
  const skipped: string[] = []

  for (const site of sites ?? []) {
    const { error: sealErr } = await db.rpc('seal_period', {
      p_site_id: site.id,
      p_period: period,
    })
    if (sealErr) skipped.push(`${site.id}: ${sealErr.message}`)
    else sealed.push(site.id)
  }

  return NextResponse.json({ period, sealed, skipped })
}

export const GET = POST
