import Link from 'next/link'
import { getT } from '@/lib/i18n/server'
import { supabaseServer } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/**
 * Reparatörens månadsvy.
 *
 * Underlaget för deras fakturering mot kedjan, och skälet till att de
 * fortsätter betala. RLS gör att bara enheter under aktivt avtal syns —
 * det finns ingen filtrering här som kan glömmas bort.
 */
export default async function ContractorPage() {
  const { t } = await getT()
  const db = await supabaseServer()
  const since = new Date(Date.now() - 30 * 24 * 3600_000).toISOString()

  const [{ data: units }, { data: orders }, { data: sla }, { data: predicted }] =
    await Promise.all([
      db.from('units').select('id, code, name_en, site_id, sites(name)'),
      db
        .from('work_orders')
        .select('*, units(code)')
        .gte('opened_at', since)
        .order('opened_at', { ascending: false }),
      db.from('work_order_sla').select('*').gte('opened_at', since),
      db
        .from('maintenance')
        .select('*, units(code, name_en)')
        .eq('kind', 'predicted')
        .is('performed_at', null),
    ])

  const withinSla = (sla ?? []).filter((s) => s.within_sla === true).length
  const measured = (sla ?? []).filter((s) => s.within_sla !== null).length

  const faultsByUnit = new Map<string, number>()
  for (const o of orders ?? []) {
    faultsByUnit.set(o.unit_id, (faultsByUnit.get(o.unit_id) ?? 0) + 1)
  }
  const repeat = [...faultsByUnit.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])
  const unitById = new Map((units ?? []).map((u) => [u.id, u]))

  return (
    <main style={{ padding: 16 }}>
      <h1>{t('contractor.month')}</h1>

      <div className="unit-grid" style={{ marginBottom: 24 }}>
        <div className="card">
          <h3>{t('contractor.units')}</h3>
          <div className="temp">{units?.length ?? 0}</div>
        </div>
        <div className="card">
          <h3>{t('wo.response_time')}</h3>
          <div className="temp">
            {measured > 0 ? `${Math.round((withinSla / measured) * 100)} %` : '—'}
          </div>
          <div className="dim" style={{ fontSize: 12 }}>
            {withinSla}/{measured} {t('wo.sla_met')}
          </div>
        </div>
        <div className="card">
          <h3>{t('contractor.degrading')}</h3>
          <div className="temp">{predicted?.length ?? 0}</div>
        </div>
      </div>

      {/* Prediktivt underhåll är den enda kanal som gör reparatören till
          vinnare i stället för till någon som får fler nattsamtal. */}
      <section className="card" style={{ marginBottom: 16 }}>
        <h2>{t('maint.predicted')}</h2>
        {(predicted ?? []).length === 0 ? (
          <p className="dim">{t('maint.none')}</p>
        ) : (
          <table>
            <thead><tr><th>{t('report.site')}</th><th>{t('wo.diagnosis')}</th><th /></tr></thead>
            <tbody>
              {(predicted ?? []).map((m) => (
                <tr key={m.id}>
                  <td>{m.units?.code}</td>
                  <td>{m.notes}</td>
                  <td><Link href={`/contractor/work-orders/new?maintenance=${m.id}`}>{t('wo.title')}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h2>{t('wo.title')}</h2>
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>{t('incident.opened')}</th>
                <th>{t('report.site')}</th>
                <th>{t('wo.kind.planned')}</th>
                <th>{t('wo.status.open')}</th>
                <th className="num">{t('wo.response_time')}</th>
              </tr>
            </thead>
            <tbody>
              {(orders ?? []).map((o) => {
                const s = (sla ?? []).find((x) => x.id === o.id)
                return (
                  <tr key={o.id}>
                    <td><Link href={`/contractor/work-orders/${o.id}`}>
                      {new Date(o.opened_at).toLocaleString()}
                    </Link></td>
                    <td>{o.units?.code}</td>
                    <td>{t(`wo.kind.${o.kind}`)}</td>
                    <td>{t(`wo.status.${o.status}`)}</td>
                    <td className="num">
                      {s?.response_hours != null ? (
                        <span className={`badge ${s.within_sla ? 's-ok' : 's-alarm'}`}>
                          {Number(s.response_hours).toFixed(1)} h
                        </span>
                      ) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>{t('contractor.repeat_faults')}</h2>
        {repeat.length === 0 ? (
          <p className="dim">{t('maint.none')}</p>
        ) : (
          <table>
            <thead><tr><th>{t('report.site')}</th><th className="num">{t('hist.fault_count')}</th></tr></thead>
            <tbody>
              {repeat.map(([unitId, n]) => (
                <tr key={unitId}>
                  <td>{unitById.get(unitId)?.code ?? unitId}</td>
                  <td className="num">{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  )
}
