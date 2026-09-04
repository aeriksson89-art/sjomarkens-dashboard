import { notFound, redirect } from 'next/navigation'
import { getT } from '@/lib/i18n/server'
import { supabaseServer } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const NEXT: Record<string, string | null> = {
  open: 'dispatched',
  dispatched: 'on_site',
  on_site: 'completed',
  completed: 'verified',
  verified: null,
}

/**
 * Arbetsorder.
 *
 * Tidsstämpel på varje övergång sätts i databasen, inte här — klienten får
 * aldrig bestämma när en tekniker kom fram. Tillståndsmaskinen ligger i en
 * trigger av samma skäl.
 */
export default async function WorkOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { t } = await getT()
  const db = await supabaseServer()

  const { data: wo } = await db
    .from('work_orders')
    .select('*, units(code, name_en), sites(name), contractors(name), wo_attachments(*)')
    .eq('id', id)
    .maybeSingle()
  if (!wo) notFound()

  const { data: techs } = await db
    .from('contractor_users')
    .select('id, name, role')
    .eq('contractor_id', wo.contractor_id)

  async function advance(formData: FormData) {
    'use server'
    const db = await supabaseServer()
    const {
      data: { user },
    } = await db.auth.getUser()

    const next = String(formData.get('next_status'))
    const patch: Record<string, unknown> = { status: next }

    if (next === 'dispatched') patch.assigned_to = String(formData.get('assigned_to'))
    if (next === 'completed') {
      patch.diagnosis = String(formData.get('diagnosis') ?? '')
      patch.work_done = String(formData.get('work_done') ?? '')
      patch.follow_up_needed = formData.get('follow_up') === 'on'
    }
    // Verifieringen görs av butiken, av någon annan än den som utförde
    // arbetet. Databasen avvisar försöket om det är samma person.
    if (next === 'verified') patch.verified_by = user?.id ?? null

    await db.from('work_orders').update(patch).eq('id', id)
    redirect(`/contractor/work-orders/${id}`)
  }

  const next = NEXT[wo.status]

  return (
    <main style={{ padding: 16, maxWidth: 760 }}>
      <h1>{t('wo.title')} · {wo.units?.code}</h1>
      <p className="dim">
        {wo.sites?.name} · {t(`wo.kind.${wo.kind}`)} ·{' '}
        <span className="badge s-ok">{t(`wo.status.${wo.status}`)}</span>
      </p>

      <div className="card">
        <table>
          <tbody>
            <tr><th>{t('incident.opened')}</th><td>{fmt(wo.opened_at)}</td></tr>
            <tr><th>{t('wo.status.dispatched')}</th><td>{fmt(wo.dispatched_at)}</td></tr>
            <tr><th>{t('wo.status.on_site')}</th><td>{fmt(wo.arrived_at)}</td></tr>
            <tr><th>{t('wo.status.completed')}</th><td>{fmt(wo.completed_at)}</td></tr>
            <tr><th>{t('wo.status.verified')}</th><td>{fmt(wo.verified_at)}</td></tr>
            <tr><th>{t('wo.symptom')}</th><td>{wo.symptom ?? '—'}</td></tr>
            <tr><th>{t('wo.diagnosis')}</th><td>{wo.diagnosis ?? '—'}</td></tr>
            <tr><th>{t('wo.work_done')}</th><td>{wo.work_done ?? '—'}</td></tr>
          </tbody>
        </table>
      </div>

      {next && (
        <div className="card" style={{ marginTop: 16 }}>
          <form action={advance}>
            <input type="hidden" name="next_status" value={next} />

            {next === 'dispatched' && (
              <label>
                <h3>{t('wo.assign')}</h3>
                <select name="assigned_to" required>
                  {(techs ?? []).map((tech) => (
                    <option key={tech.id} value={tech.id}>{tech.name} ({tech.role})</option>
                  ))}
                </select>
              </label>
            )}

            {next === 'completed' && (
              <>
                <label>
                  <h3>{t('wo.diagnosis')}</h3>
                  <textarea name="diagnosis" required rows={3} style={{ width: '100%' }} />
                </label>
                <label>
                  <h3>{t('wo.work_done')}</h3>
                  <textarea name="work_done" required rows={3} style={{ width: '100%' }} />
                </label>
                <label style={{ display: 'block', margin: '8px 0' }}>
                  <input type="checkbox" name="follow_up" /> {t('wo.kind.planned')}
                </label>
              </>
            )}

            {next === 'verified' && <p className="dim">{t('wo.verify_other')}</p>}

            <button type="submit" style={{ marginTop: 12 }}>
              → {t(`wo.status.${next}`)}
            </button>
          </form>
        </div>
      )}

      <div className="card" style={{ marginTop: 16 }}>
        <h2>{t('wo.attachments')}</h2>
        {(wo.wo_attachments ?? []).length === 0 ? (
          <p className="dim">{t('common.none')}</p>
        ) : (
          <table>
            <thead><tr><th>{t('wo.attachments')}</th><th>{t('report.ts_server')}</th></tr></thead>
            <tbody>
              {wo.wo_attachments.map((a: { id: string; kind: string; uploaded_at: string }) => (
                <tr key={a.id}>
                  <td>{a.kind}</td>
                  {/* Serverstämpel vid uppladdning. Filen kan inte bytas ut
                      i efterhand — samma append-only-princip som överallt. */}
                  <td>{fmt(a.uploaded_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  )
}

function fmt(value: string | null): string {
  return value ? new Date(value).toLocaleString() : '—'
}
