/**
 * Eskalering, schemalagd varje minut.
 *
 * Tätare än detektionen: ett okvitterat kritiskt larm ska klättra på minuten,
 * inte vänta på nästa detektionsvarv.
 */
export default async () => {
  const res = await fetch(`${process.env.URL}/api/cron/escalate`, {
    method: 'POST',
    headers: { 'x-cron-secret': process.env.CRON_SECRET ?? '' },
  })
  return new Response(await res.text(), { status: res.status })
}

export const config = { schedule: '* * * * *' }
