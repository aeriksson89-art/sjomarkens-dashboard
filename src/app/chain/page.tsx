import Link from 'next/link'
import { getT } from '@/lib/i18n/server'
import { supabaseServer } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/**
 * Kedjevy.
 *
 * Rullar upp per butik. Den som driver tjugo butiker behöver se vilken av dem
 * som är sämst just nu, inte tjugo dashboards.
 */
export default async function ChainPage() {
  const { t } = await getT()
  const db = await supabaseServer()
  const since = new Date(Date.now() - 30 * 24 * 3600_000).toISOString()

  const [{ data: sites }, { data: units }, { data: incidents }, { data: suppressed }] =
    await Promise.all([
      db.from('sites').select('id, name, address, chains(name)').order('name'),
      db.from('units').select('id, site_id, is_live'),
      db
        .from('incidents')
        .select('site_id, severity, opened_at, closed_at, ack_at')
        .gte('opened_at', since),
      db.from('suppressed_alerts').select('unit_id').gte('would_have_fired_at', since),
    ])

  const unitsBySite = new Map<string, { total: number; live: number }>()
  const siteByUnit = new Map<string, string>()
  for (const u of units ?? []) {
    siteByUnit.set(u.id, u.site_id)
    const e = unitsBySite.get(u.site_id) ?? { total: 0, live: 0 }
    e.total++
    if (u.is_live) e.live++
    unitsBySite.set(u.site_id, e)
  }

  const stats = new Map<string, { open: number; total: number; unacked: number }>()
  for (const i of incidents ?? []) {
    const e = stats.get(i.site_id) ?? { open: 0, total: 0, unacked: 0 }
    e.total++
    if (!i.closed_at) e.open++
    if (!i.ack_at && !i.closed_at) e.unacked++
    stats.set(i.site_id, e)
  }

  const suppressedBySite = new Map<string, number>()
  for (const s of suppressed ?? []) {
    const siteId = siteByUnit.get(s.unit_id)
    if (!siteId) continue
    suppressedBySite.set(siteId, (suppressedBySite.get(siteId) ?? 0) + 1)
  }

  const rows = (sites ?? []).map((s) => ({
    ...s,
    units: unitsBySite.get(s.id) ?? { total: 0, live: 0 },
    stat: stats.get(s.id) ?? { open: 0, total: 0, unacked: 0 },
    suppressed: suppressedBySite.get(s.id) ?? 0,
  }))
  // Värst först. Listan är till för att prioritera.
  rows.sort((a, b) => b.stat.open - a.stat.open || b.stat.unacked - a.stat.unacked)

  return (
    <main style={{ padding: 16 }}>
      <h1>{t('nav.chain')}</h1>
      <div className="card scroll-x">
        <table>
          <thead>
            <tr>
              <th>{t('report.site')}</th>
              <th className="num">{t('contractor.units')}</th>
              <th className="num">{t('status.not_live')}</th>
              <th className="num">{t('nav.incidents')}</th>
              <th className="num">{t('incident.ack')}</th>
              <th className="num">{t('suppressed.title')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/sites/${r.id}`}>{r.name}</Link>
                  <div className="dim" style={{ fontSize: 12 }}>{r.address}</div>
                </td>
                <td className="num">{r.units.live}</td>
                <td className="num">
                  {r.units.total - r.units.live > 0 ? (
                    <span className="badge s-warning">{r.units.total - r.units.live}</span>
                  ) : '0'}
                </td>
                <td className="num">
                  {r.stat.open > 0 ? <span className="badge s-alarm">{r.stat.open}</span> : '0'}
                </td>
                <td className="num">
                  {r.stat.unacked > 0 ? <span className="badge s-critical">{r.stat.unacked}</span> : '0'}
                </td>
                {/* Undertryckta larm hör hemma i kedjevyn: en butik med onormalt
                    många är en butik med fel avfrostningsschema. */}
                <td className="num">{r.suppressed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  )
}
