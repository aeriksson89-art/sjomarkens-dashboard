/**
 * Förseglar gårdagens hashkedjelänk per butik, varje natt.
 *
 * Kedjan måste förseglas löpande. Görs den i efterhand när rapporten begärs
 * bevisar den ingenting — den skulle då räknas fram ur samma data den ska
 * skydda.
 */
export default async () => {
  const res = await fetch(`${process.env.URL}/api/cron/seal`, {
    method: 'POST',
    headers: { 'x-cron-secret': process.env.CRON_SECRET ?? '' },
  })
  return new Response(await res.text(), { status: res.status })
}

export const config = { schedule: '20 1 * * *' }
