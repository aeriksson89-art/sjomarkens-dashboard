import Link from 'next/link'
import type { T } from '@/lib/i18n'

export type FeedIncident = {
  id: string
  kind: string
  severity: 'warning' | 'alarm' | 'critical'
  openedAt: string
  ackAt: string | null
  unitCount: number
}

/**
 * Incidentflödet i sidopanelen.
 *
 * Ett strömavbrott som slog ut fyrtio enheter visas som en rad med "40
 * enheter", aldrig som fyrtio rader. Personalen ska se ett fel, inte en vägg.
 */
export function IncidentFeed({ incidents, t }: { incidents: FeedIncident[]; t: T }) {
  if (incidents.length === 0) {
    return <p className="dim">{t('incident.none')}</p>
  }

  return (
    <div>
      {incidents.map((i) => (
        <div key={i.id} className={`feed-item s-${i.severity}`}>
          <div>
            <strong>{t(`incident.kind.${i.kind}`)}</strong>{' '}
            {i.unitCount > 1 && <span className="dim">{t('incident.units_n', { n: i.unitCount })}</span>}
          </div>
          <div className="when">
            {t('incident.opened')} {new Date(i.openedAt).toLocaleString()}
            {i.ackAt && ` · ${t('incident.acked_by')}`}
          </div>
          <Link href={`/incidents/${i.id}`} style={{ fontSize: 12 }}>
            {t('incident.ack')}
          </Link>
        </div>
      ))}
    </div>
  )
}
