import { notFound, redirect } from 'next/navigation'
import { getT } from '@/lib/i18n/server'
import { supabaseServer } from '@/lib/supabase/server'
import { one } from '@/lib/supabase/relations'

export const dynamic = 'force-dynamic'

/**
 * Prediktivt underhåll som kanal.
 *
 * En maintenance-post med kind = 'predicted' blir här en arbetsorder med samma
 * kind, riktad till den avtalade reparatören. Det är den enda vägen i systemet
 * som gör reparatören till vinnare i stället för till någon som får fler
 * nattsamtal.
 */
export default async function NewWorkOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ maintenance?: string; unit?: string }>
}) {
  const q = await searchParams
  const { t } = await getT()
  const db = await supabaseServer()

  const { data: maintenance } = q.maintenance
    ? await db
        .from('maintenance')
        .select('id, kind, notes, unit_id, units(id, code, name_en, site_id)')
        .eq('id', q.maintenance)
        .maybeSingle()
    : { data: null }

  const unitId = maintenance?.unit_id ?? q.unit
  if (!unitId) notFound()

  const { data: unit } = await db
    .from('units')
    .select('id, code, name_en, site_id')
    .eq('id', unitId)
    .maybeSingle()
  if (!unit) notFound()

  // Reparatören hämtas ur avtalet, inte ur ett fritextfält. Utan aktivt avtal
  // finns ingen att skicka ordern till.
  const { data: link } = await db
    .from('agreement_units')
    .select('service_agreements(id, contractor_id, contractors(name))')
    .eq('unit_id', unitId)
    .limit(1)
    .maybeSingle()

  const agreement = one(link?.service_agreements)
  const contractor = one(agreement?.contractors)

  async function create(formData: FormData) {
    'use server'
    const db = await supabaseServer()
    if (!agreement) return

    const { data: created, error } = await db
      .from('work_orders')
      .insert({
        unit_id: unit!.id,
        site_id: unit!.site_id,
        contractor_id: agreement.contractor_id,
        maintenance_id: maintenance?.id ?? null,
        kind: maintenance ? 'predicted' : 'planned',
        symptom: String(formData.get('symptom') ?? ''),
      })
      .select('id')
      .single()
    if (error || !created) return

    redirect(`/contractor/work-orders/${created.id}`)
  }

  return (
    <main style={{ padding: 16, maxWidth: 640 }}>
      <h1>{t('wo.title')}</h1>
      <p className="dim">
        {unit.code} · {contractor?.name ?? t('common.none')}
      </p>

      {!agreement ? (
        <p className="badge s-alarm">{t('maint.none')}</p>
      ) : (
        <div className="card">
          <form action={create}>
            <label>
              <h3>{t('wo.symptom')}</h3>
              <textarea
                name="symptom"
                rows={3}
                style={{ width: '100%' }}
                defaultValue={maintenance?.notes ?? ''}
              />
            </label>
            <button type="submit" style={{ marginTop: 12 }}>{t('common.save')}</button>
          </form>
        </div>
      )}
    </main>
  )
}
