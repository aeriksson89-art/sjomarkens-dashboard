import { notFound, redirect } from 'next/navigation'
import { getT } from '@/lib/i18n/server'
import { supabaseServer } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/**
 * Kvittens, orsak och åtgärd.
 *
 * Kvittensen stoppar eskaleringen. Orsak och åtgärd är det rapporten senare
 * ska kunna visa — ett incident utan åtgärd är en avvikelse utan svar.
 */
export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { t } = await getT()
  const db = await supabaseServer()

  const { data: incident } = await db
    .from('incidents')
    .select('*, sites(name), incident_units(units(code, name_en))')
    .eq('id', id)
    .maybeSingle()
  if (!incident) notFound()

  async function save(formData: FormData) {
    'use server'
    const db = await supabaseServer()
    const {
      data: { user },
    } = await db.auth.getUser()

    await db
      .from('incidents')
      .update({
        ack_by: user?.id ?? null,
        ack_at: new Date().toISOString(),
        cause: String(formData.get('cause') ?? ''),
        action_taken: String(formData.get('action') ?? ''),
      })
      .eq('id', id)

    redirect(`/incidents/${id}`)
  }

  return (
    <main style={{ padding: 16, maxWidth: 720 }}>
      <h1>{t(`incident.kind.${incident.kind}`)}</h1>
      <p className="dim">
        {incident.sites?.name} · {t('incident.opened')}{' '}
        {new Date(incident.opened_at).toLocaleString()} ·{' '}
        {t('incident.units_n', { n: incident.incident_units?.length ?? 0 })}
      </p>

      <div className="card">
        <form action={save}>
          <label>
            <h3>{t('incident.cause')}</h3>
            <textarea name="cause" defaultValue={incident.cause ?? ''} rows={3} style={{ width: '100%' }} />
          </label>
          <label>
            <h3>{t('incident.action')}</h3>
            <textarea name="action" defaultValue={incident.action_taken ?? ''} rows={3} style={{ width: '100%' }} />
          </label>
          <button type="submit" style={{ marginTop: 12 }}>
            {incident.ack_at ? t('common.save') : t('incident.ack')}
          </button>
          {incident.ack_at && (
            <p className="dim" style={{ fontSize: 12 }}>
              {t('incident.acked_by')} {new Date(incident.ack_at).toLocaleString()}
            </p>
          )}
        </form>
      </div>
    </main>
  )
}
