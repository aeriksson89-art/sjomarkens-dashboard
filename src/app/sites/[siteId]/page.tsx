import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getT } from '@/lib/i18n/server'
import { unitName } from '@/lib/i18n'
import { supabaseServer } from '@/lib/supabase/server'
import { unitStatus, type UnitStatus } from '@/lib/status'
import { StatusBadge } from '@/components/StatusBadge'
import { Sparkline } from '@/components/Sparkline'
import { IncidentFeed, type FeedIncident } from '@/components/IncidentFeed'
import { checkSuppression, type DefrostWindow } from '@/lib/alarm/suppression'

export const dynamic = 'force-dynamic'

export default async function SitePage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params
  const { locale, t } = await getT()
  const db = await supabaseServer()
  const now = Date.now()

  const { data: site } = await db
    .from('sites')
    .select('id, name, timezone')
    .eq('id', siteId)
    .maybeSingle()
  if (!site) notFound()

  const [{ data: units }, { data: latest }, { data: hourly }, { data: incidents }, { data: windows }, { data: sensors }] =
    await Promise.all([
      db.from('units').select('*').eq('site_id', siteId).order('zone').order('code'),
      db.from('unit_latest').select('*'),
      // Aggregat, aldrig råtabellen.
      db
        .from('readings_hourly')
        .select('unit_id, bucket, avg_c')
        .gte('bucket', new Date(now - 24 * 3600_000).toISOString())
        .order('bucket'),
      db
        .from('incidents')
        .select('id, kind, severity, opened_at, ack_at, incident_units(unit_id)')
        .eq('site_id', siteId)
        .is('closed_at', null)
        .order('opened_at', { ascending: false }),
      db.from('defrost_windows').select('*'),
      db.from('sensors').select('unit_id, silence_timeout_min'),
    ])

  const latestByUnit = new Map((latest ?? []).map((r) => [r.unit_id, r]))
  const timeoutByUnit = new Map((sensors ?? []).map((s) => [s.unit_id, s.silence_timeout_min]))

  const seriesByUnit = new Map<string, { ts: number; c: number }[]>()
  for (const h of hourly ?? []) {
    const list = seriesByUnit.get(h.unit_id) ?? []
    list.push({ ts: new Date(h.bucket).getTime(), c: Number(h.avg_c) })
    seriesByUnit.set(h.unit_id, list)
  }

  const windowsByUnit = new Map<string, DefrostWindow[]>()
  for (const w of windows ?? []) {
    const list = windowsByUnit.get(w.unit_id) ?? []
    list.push({
      id: w.id, unitId: w.unit_id, cron: w.cron,
      durationMin: w.duration_min, recoveryMin: w.recovery_min,
      source: w.source, confirmedBy: w.confirmed_by,
    })
    windowsByUnit.set(w.unit_id, list)
  }

  const severityByUnit = new Map<string, 'warning' | 'alarm' | 'critical'>()
  for (const i of incidents ?? []) {
    for (const iu of i.incident_units ?? []) {
      severityByUnit.set(iu.unit_id, i.severity)
    }
  }

  const zones = new Map<string, typeof units>()
  for (const u of units ?? []) {
    const zone = u.zone ?? '—'
    const list = zones.get(zone) ?? []
    list.push(u)
    zones.set(zone, list)
  }

  const feed: FeedIncident[] = (incidents ?? []).map((i) => ({
    id: i.id,
    kind: i.kind,
    severity: i.severity,
    openedAt: i.opened_at,
    ackAt: i.ack_at,
    unitCount: i.incident_units?.length ?? 0,
  }))

  return (
    <div className="shell">
      <main>
        <h1>{site.name}</h1>
        <p className="dim" style={{ marginTop: 0 }}>
          <Link href={`/report/${siteId}`}>{t('nav.report')}</Link>
        </p>

        {[...zones.entries()].map(([zone, list]) => (
          <section key={zone} className="zone">
            <h3>{t('unit.zone')}: {zone}</h3>
            <div className="unit-grid">
              {(list ?? []).map((u) => {
                const l = latestByUnit.get(u.id)
                const suppression = checkSuppression(
                  windowsByUnit.get(u.id) ?? [], site.timezone, now,
                )
                const status: UnitStatus = unitStatus({
                  isLive: u.is_live,
                  lastReadingAt: l ? new Date(l.ts_server).getTime() : null,
                  lastValueC: l ? Number(l.value_c) : null,
                  limitLow: Number(u.limit_low),
                  limitHigh: Number(u.limit_high),
                  silenceTimeoutMin: timeoutByUnit.get(u.id) ?? 45,
                  inDefrost: suppression.suppressed,
                  openSeverity: severityByUnit.get(u.id) ?? null,
                  now,
                })
                return (
                  <Link
                    key={u.id}
                    href={`/sites/${siteId}/units/${u.id}`}
                    className={`unit-card s-${status}`}
                  >
                    <div className="code">{u.code}</div>
                    <div className="name">{unitName(locale, u)}</div>
                    <div className={`temp ${status === 'silent' ? 'stale' : ''}`}>
                      {l ? `${Number(l.value_c).toFixed(1)} °C` : t('unit.no_data')}
                    </div>
                    <StatusBadge status={status} t={t} />
                    <div style={{ marginTop: 8, color: 'var(--text-dim)' }}>
                      <Sparkline
                        points={seriesByUnit.get(u.id) ?? []}
                        limitLow={Number(u.limit_low)}
                        limitHigh={Number(u.limit_high)}
                        expectedIntervalMin={60}
                      />
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        ))}
      </main>

      <aside className="card">
        <h2>{t('nav.incidents')}</h2>
        <IncidentFeed incidents={feed} t={t} />
      </aside>
    </div>
  )
}
