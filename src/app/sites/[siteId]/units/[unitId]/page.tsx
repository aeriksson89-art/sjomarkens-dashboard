import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getT } from '@/lib/i18n/server'
import { unitName } from '@/lib/i18n'
import { supabaseServer } from '@/lib/supabase/server'
import { TemperatureChart } from '@/components/TemperatureChart'
import { one } from '@/lib/supabase/relations'

export const dynamic = 'force-dynamic'

type Tab = 'temperature' | 'maintenance' | 'history'

export default async function UnitPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; unitId: string }>
  searchParams: Promise<{ tab?: string }>
}) {
  const { siteId, unitId } = await params
  const tab = ((await searchParams).tab ?? 'temperature') as Tab
  const { locale, t } = await getT()
  const db = await supabaseServer()
  const now = Date.now()
  const from = now - 24 * 3600_000

  const { data: unit } = await db.from('units').select('*').eq('id', unitId).maybeSingle()
  if (!unit) notFound()

  return (
    <main style={{ padding: 16 }}>
      <p style={{ marginTop: 0 }}>
        <Link href={`/sites/${siteId}`}>← {t('common.back')}</Link>
      </p>
      <h1>
        {unitName(locale, unit)} <span className="dim">{unit.code}</span>
      </h1>
      <p className="dim" style={{ marginTop: 0 }}>
        {t(`unit.kind.${unit.kind}`)} · {t('unit.setpoint')} {Number(unit.setpoint).toFixed(1)} °C ·{' '}
        {t('unit.limits')} {Number(unit.limit_low).toFixed(1)} … {Number(unit.limit_high).toFixed(1)} °C
      </p>

      <nav className="tabs">
        {(['temperature', 'maintenance', 'history'] as Tab[]).map((id) => (
          <Link
            key={id}
            href={`/sites/${siteId}/units/${unitId}?tab=${id}`}
            aria-current={tab === id ? 'page' : undefined}
          >
            {t(`tab.${id}`)}
          </Link>
        ))}
      </nav>

      {tab === 'temperature' && <TemperatureTab unitId={unitId} unit={unit} from={from} to={now} t={t} />}
      {tab === 'maintenance' && <MaintenanceTab unitId={unitId} unit={unit} t={t} />}
      {tab === 'history' && <HistoryTab unitId={unitId} t={t} />}
    </main>
  )
}

/** Temperatur över 24 timmar med gränsband och luckor synliga. */
async function TemperatureTab({
  unitId, unit, from, to, t,
}: {
  unitId: string
  unit: Record<string, unknown>
  from: number
  to: number
  t: Awaited<ReturnType<typeof getT>>['t']
}) {
  const db = await supabaseServer()
  const [{ data: hourly }, { data: suppressed }] = await Promise.all([
    db
      .from('readings_hourly')
      .select('bucket, avg_c, min_c, max_c, sample_count')
      .eq('unit_id', unitId)
      .gte('bucket', new Date(from).toISOString())
      .order('bucket'),
    db
      .from('suppressed_alerts')
      .select('would_have_fired_at, reason')
      .eq('unit_id', unitId)
      .gte('would_have_fired_at', new Date(from).toISOString())
      .order('would_have_fired_at', { ascending: false }),
  ])

  const points = (hourly ?? []).map((h) => ({ ts: new Date(h.bucket).getTime(), c: Number(h.avg_c) }))

  return (
    <div className="card">
      <TemperatureChart
        points={points}
        limitLow={Number(unit.limit_low)}
        limitHigh={Number(unit.limit_high)}
        from={from}
        to={to}
        t={t}
        expectedIntervalMin={60}
      />

      <h2 style={{ marginTop: 24 }}>{t('suppressed.title')}</h2>
      {(suppressed ?? []).length === 0 ? (
        <p className="dim">{t('suppressed.none')}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{t('incident.opened')}</th>
              <th>{t('suppressed.reason')}</th>
            </tr>
          </thead>
          <tbody>
            {(suppressed ?? []).map((s, i) => (
              <tr key={i}>
                <td>{new Date(s.would_have_fired_at).toLocaleString()}</td>
                <td>{s.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

/** Modell, garanti, serviceföretag och telefonnummer — det personalen behöver klockan tre på natten. */
async function MaintenanceTab({
  unitId, unit, t,
}: {
  unitId: string
  unit: Record<string, unknown>
  t: Awaited<ReturnType<typeof getT>>['t']
}) {
  const db = await supabaseServer()
  const [{ data: records }, { data: agreements }, { data: windows }] = await Promise.all([
    db
      .from('maintenance')
      .select('*, contractors(name, phone, email)')
      .eq('unit_id', unitId)
      .order('created_at', { ascending: false })
      .limit(20),
    db
      .from('agreement_units')
      .select('service_agreements(response_time_hours, contractors(name, phone, email))')
      .eq('unit_id', unitId),
    db.from('defrost_windows').select('*').eq('unit_id', unitId),
  ])

  const agreement = one(agreements?.[0]?.service_agreements)
  const contractor = one(agreement?.contractors)

  return (
    <div className="card">
      <table>
        <tbody>
          <tr><th>{t('maint.model')}</th><td>{String(unit.model ?? '—')}</td></tr>
          <tr><th>{t('maint.installed')}</th><td>{String(unit.installed_at ?? '—')}</td></tr>
          <tr><th>{t('maint.warranty')}</th><td>{String(unit.warranty_until ?? '—')}</td></tr>
          <tr><th>{t('maint.contractor')}</th><td>{contractor?.name ?? '—'}</td></tr>
          <tr><th>{t('maint.phone')}</th><td>{contractor?.phone ?? '—'}</td></tr>
        </tbody>
      </table>

      <h2 style={{ marginTop: 24 }}>{t('defrost.title')}</h2>
      {(windows ?? []).length === 0 ? (
        <p className="badge s-alarm">{t('defrost.missing')}</p>
      ) : (
        <table>
          <thead><tr><th>Cron</th><th>min</th><th>{t('defrost.confirmed_by')}</th></tr></thead>
          <tbody>
            {(windows ?? []).map((w) => (
              <tr key={w.id}>
                <td className="mono">{w.cron}</td>
                <td className="num">{w.duration_min} + {w.recovery_min}</td>
                <td>
                  {w.source === 'manual' || w.confirmed_by
                    ? (w.confirmed_by ?? t('common.none'))
                    : <span className="badge s-warning">{t('defrost.unconfirmed')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 style={{ marginTop: 24 }}>{t('tab.maintenance')}</h2>
      {(records ?? []).length === 0 ? (
        <p className="dim">{t('maint.none')}</p>
      ) : (
        <table>
          <thead>
            <tr><th>{t('report.period')}</th><th>{t('wo.kind.planned')}</th><th>{t('wo.work_done')}</th></tr>
          </thead>
          <tbody>
            {(records ?? []).map((m) => (
              <tr key={m.id}>
                <td>{new Date(m.created_at).toLocaleDateString()}</td>
                <td>
                  {m.kind === 'predicted'
                    ? <span className="badge s-warning">{t('maint.predicted')}</span>
                    : m.kind}
                </td>
                <td>{m.notes ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

/** Drifttid, antal fel och tidigare incidenter med åtgärd. */
async function HistoryTab({
  unitId, t,
}: {
  unitId: string
  t: Awaited<ReturnType<typeof getT>>['t']
}) {
  const db = await supabaseServer()
  const { data: links } = await db
    .from('incident_units')
    .select('incidents(id, kind, severity, opened_at, closed_at, cause, action_taken, verified_by)')
    .eq('unit_id', unitId)

  const incidents = (links ?? [])
    .map((l) => one(l.incidents))
    .filter((i) => i !== null)
    .sort((a, b) => new Date(b.opened_at).getTime() - new Date(a.opened_at).getTime())

  const faults = incidents.filter((i) => i.severity !== 'warning').length
  // Drifttid räknas som andel av de senaste 30 dygnen utan öppet incident.
  const windowMs = 30 * 24 * 3600_000
  const since = Date.now() - windowMs
  const downMs = incidents.reduce((sum, i) => {
    const start = Math.max(new Date(i.opened_at).getTime(), since)
    const end = i.closed_at ? new Date(i.closed_at).getTime() : Date.now()
    return sum + Math.max(end - start, 0)
  }, 0)
  const uptime = Math.max(0, 100 - (downMs / windowMs) * 100)

  return (
    <div className="card">
      <table style={{ maxWidth: 420, marginBottom: 24 }}>
        <tbody>
          <tr><th>{t('hist.uptime')}</th><td className="num">{uptime.toFixed(2)} %</td></tr>
          <tr><th>{t('hist.fault_count')}</th><td className="num">{faults}</td></tr>
        </tbody>
      </table>

      <h2>{t('hist.past_incidents')}</h2>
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
            {incidents.map((i) => (
              <tr key={i.id}>
                <td>{new Date(i.opened_at).toLocaleString()}</td>
                <td>{t(`incident.kind.${i.kind}`)}</td>
                <td>{i.cause ?? '—'}</td>
                <td>{i.action_taken ?? '—'}</td>
                <td>{i.verified_by ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
