import Link from 'next/link'
import { getT } from '@/lib/i18n/server'
import { supabaseServer } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export default async function SitesPage() {
  const { t } = await getT()
  const db = await supabaseServer()

  // RLS avgör vad som syns. Ingen filtrering på site_id i koden — den som
  // skriver en glömd filtrering skriver också en läcka.
  const { data: sites } = await db.from('sites').select('id, name, address').order('name')
  const { data: open } = await db
    .from('incidents')
    .select('site_id, severity')
    .is('closed_at', null)

  const bySite = new Map<string, number>()
  for (const i of open ?? []) bySite.set(i.site_id, (bySite.get(i.site_id) ?? 0) + 1)

  return (
    <main style={{ padding: 16 }}>
      <h1>{t('nav.sites')}</h1>
      <div className="unit-grid">
        {(sites ?? []).map((s) => (
          <Link key={s.id} href={`/sites/${s.id}`} className="unit-card">
            <div className="name">{s.name}</div>
            <div className="dim" style={{ fontSize: 12 }}>{s.address}</div>
            <div style={{ marginTop: 8 }}>
              {bySite.get(s.id) ? (
                <span className="badge s-alarm">{bySite.get(s.id)}</span>
              ) : (
                <span className="badge s-ok">{t('status.ok')}</span>
              )}
            </div>
          </Link>
        ))}
      </div>
    </main>
  )
}
