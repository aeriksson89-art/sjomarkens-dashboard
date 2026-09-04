import { notFound } from 'next/navigation'
import { getT } from '@/lib/i18n/server'
import { unitName } from '@/lib/i18n'
import { supabaseServer } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/**
 * Rapporten.
 *
 * Biprodukt av larmmotorn, inte en egen produkt. Den ska gå att lämna till en
 * revisor utan följebrev: varje avvikelse med orsak, åtgärd och verifierande
 * person, varje lucka öppet deklarerad, varje undertryckt larm redovisat, och
 * en integritetskontroll av hashkedjan.
 */
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>
  searchParams: Promise<{ from?: string; to?: string }>
}) {
  const { siteId } = await params
  const q = await searchParams
  const { locale, t } = await getT()
  const db = await supabaseServer()

  const to = q.to ? new Date(q.to) : new Date()
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * 24 * 3600_000)

  const { data: site } = await db.from('sites').select('id, name, address, timezone').eq('id', siteId).maybeSingle()
  if (!site) notFound()

  const [{ data: units }, { data: daily }, { data: incidents }, { data: suppressed }, { data: chain }, { data: lateRows }] =
    await Promise.all([
      db.from('units').select('*').eq('site_id', siteId).order('zone').order('code'),
      db
        .from('readings_daily')
        .select('unit_id, day, min_c, max_c, avg_c, sample_count')
        .gte('day', from.toISOString())
        .lte('day', to.toISOString())
        .order('day'),
      db
        .from('incidents')
        .select('*, incident_units(unit_id)')
        .eq('site_id', siteId)
        .gte('opened_at', from.toISOString())
        .lte('opened_at', to.toISOString())
        .order('opened_at'),
      db
        .from('suppressed_alerts')
        .select('*, units!inner(site_id, code, name_el, name_en)')
        .eq('units.site_id', siteId)
        .gte('would_have_fired_at', from.toISOString())
        .lte('would_have_fired_at', to.toISOString())
        .order('would_have_fired_at'),
      db.rpc('verify_chain', { p_site_id: siteId }),
      db
        .from('unit_latest')
        .select('unit_id, ts_server, ts_device')
        .order('ts_server', { ascending: false }),
    ])

  const unitById = new Map((units ?? []).map((u) => [u.id, u]))

  // Luckor räknas per enhet ur dygnsaggregatet: färre mätvärden än väntat är
  // en lucka, och den redovisas som en lucka — den fylls inte.
  const expectedPerDay = 24 * 4
  const gapsByUnit = new Map<string, { day: string; missing: number }[]>()
  for (const d of daily ?? []) {
    if (d.sample_count >= expectedPerDay * 0.95) continue
    const list = gapsByUnit.get(d.unit_id) ?? []
    list.push({ day: d.day, missing: Math.max(expectedPerDay - d.sample_count, 0) })
    gapsByUnit.set(d.unit_id, list)
  }

  const chainRows = (chain ?? []) as {
    period: string
    sealed_at: string
    expected: string
    actual: string
    ok: boolean
  }[]
  const broken = chainRows.find((r) => !r.ok)

  // Efterlevererad datalogg: ts_device långt före ts_server.
  const late = (lateRows ?? []).filter((r) => {
    if (!unitById.has(r.unit_id)) return false
    return new Date(r.ts_server).getTime() - new Date(r.ts_device).getTime() > 30 * 60_000
  })

  return (
    <main style={{ padding: 16, maxWidth: 960 }}>
      <div className="no-print" style={{ marginBottom: 12 }}>
        <form>
          <input type="date" name="from" defaultValue={from.toISOString().slice(0, 10)} />
          <input type="date" name="to" defaultValue={to.toISOString().slice(0, 10)} />
          <button type="submit">{t('report.period')}</button>
        </form>
      </div>

      <h1>{t('report.title')}</h1>
      <p className="dim">
        {t('report.site')}: {site.name} · {site.address} · {site.timezone}
        <br />
        {t('report.period')}: {from.toISOString().slice(0, 10)} – {to.toISOString().slice(0, 10)}
      </p>

      <section className="card report-row">
        <h2>{t('report.integrity')}</h2>
        {chainRows.length === 0 ? (
          <p className="dim">{t('common.none')}</p>
        ) : broken ? (
          <p className="badge s-critical">
            {t('report.integrity_broken', { period: broken.period })}
          </p>
        ) : (
          <p className="badge s-ok">{t('report.integrity_ok')}</p>
        )}
        <table>
          <thead>
            <tr><th>{t('report.period')}</th><th>{t('incident.closed')}</th><th>hash</th></tr>
          </thead>
          <tbody>
            {chainRows.map((r) => (
              <tr key={r.period}>
                <td>{r.period}</td>
                <td>{new Date(r.sealed_at).toLocaleString()}</td>
                <td className="mono">{r.actual.slice(0, 16)}…{r.ok ? ' ✓' : ' ✗'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card report-row" style={{ marginTop: 16 }}>
        <h2>{t('tab.temperature')}</h2>
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>{t('unit.zone')}</th>
                <th>{t('report.site')}</th>
                <th className="num">min</th>
                <th className="num">max</th>
                <th className="num">{t('unit.setpoint')}</th>
                <th className="num">n</th>
              </tr>
            </thead>
            <tbody>
              {(units ?? []).map((u) => {
                const rows = (daily ?? []).filter((d) => d.unit_id === u.id)
                if (rows.length === 0) {
                  return (
                    <tr key={u.id} className="report-row">
                      <td>{u.zone ?? '—'}</td>
                      <td>{u.code} {unitName(locale, u)}</td>
                      <td colSpan={4} className="dim">{t('unit.no_data')}</td>
                    </tr>
                  )
                }
                return (
                  <tr key={u.id} className="report-row">
                    <td>{u.zone ?? '—'}</td>
                    <td>{u.code} {unitName(locale, u)}</td>
                    <td className="num">{Math.min(...rows.map((r) => Number(r.min_c))).toFixed(1)}</td>
                    <td className="num">{Math.max(...rows.map((r) => Number(r.max_c))).toFixed(1)}</td>
                    <td className="num">{Number(u.setpoint).toFixed(1)}</td>
                    <td className="num">{rows.reduce((s, r) => s + Number(r.sample_count), 0)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card report-row" style={{ marginTop: 16 }}>
        <h2>{t('report.deviation')}</h2>
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>{t('incident.opened')}</th>
                <th>{t('incident.kind.over_limit')}</th>
                <th>{t('incident.cause')}</th>
                <th>{t('incident.action')}</th>
                <th>{t('incident.verified_by')}</th>
              </tr>
            </thead>
            <tbody>
              {(incidents ?? []).length === 0 && (
                <tr><td colSpan={5} className="dim">{t('incident.none')}</td></tr>
              )}
              {(incidents ?? []).map((i) => (
                <tr key={i.id} className="report-row">
                  <td>
                    {new Date(i.opened_at).toLocaleString()}
                    <div className="dim" style={{ fontSize: 11 }}>
                      {t('incident.units_n', { n: i.incident_units?.length ?? 0 })}
                    </div>
                  </td>
                  <td>{t(`incident.kind.${i.kind}`)}</td>
                  {/* Ett tomt fält är ett tomt fält. Rapporten hittar inte på
                      en orsak som ingen har skrivit. */}
                  <td>{i.cause ?? '—'}</td>
                  <td>{i.action_taken ?? '—'}</td>
                  <td>{i.verified_by ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card report-row" style={{ marginTop: 16 }}>
        <h2>{t('report.gaps')}</h2>
        {gapsByUnit.size === 0 ? (
          <p className="badge s-ok">{t('report.gaps_none')}</p>
        ) : (
          <table>
            <thead><tr><th>{t('report.site')}</th><th>{t('report.gaps')}</th></tr></thead>
            <tbody>
              {[...gapsByUnit.entries()].map(([unitId, list]) => {
                const u = unitById.get(unitId)
                return (
                  <tr key={unitId} className="gap-row">
                    <td>{u ? `${u.code} ${unitName(locale, u)}` : unitId}</td>
                    <td>
                      {list.map((g) => (
                        <div key={g.day}>
                          {t('report.gap_row', {
                            start: g.day.slice(0, 10),
                            end: g.day.slice(0, 10),
                            n: g.missing,
                          })}
                        </div>
                      ))}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="card report-row" style={{ marginTop: 16 }}>
        <h2>{t('suppressed.title')}</h2>
        {(suppressed ?? []).length === 0 ? (
          <p className="dim">{t('suppressed.none')}</p>
        ) : (
          <table>
            <thead>
              <tr><th>{t('incident.opened')}</th><th>{t('report.site')}</th><th>{t('suppressed.reason')}</th></tr>
            </thead>
            <tbody>
              {(suppressed ?? []).map((s) => (
                <tr key={s.id} className="report-row">
                  <td>{new Date(s.would_have_fired_at).toLocaleString()}</td>
                  <td>{s.units?.code}</td>
                  <td>{s.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {late.length > 0 && (
        <section className="card report-row" style={{ marginTop: 16 }}>
          <h2>{t('report.late_data')}</h2>
          <table>
            <thead>
              <tr><th>{t('report.site')}</th><th>{t('report.ts_device')}</th><th>{t('report.ts_server')}</th></tr>
            </thead>
            <tbody>
              {late.map((r) => (
                <tr key={r.unit_id}>
                  <td>{unitById.get(r.unit_id)?.code}</td>
                  <td>{new Date(r.ts_device).toLocaleString()}</td>
                  <td>{new Date(r.ts_server).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  )
}
