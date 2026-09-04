/**
 * Detektionsmotorn, schemalagd var femte minut.
 *
 * Måste vara tidsstyrd. Ett system som bara reagerar på inkommande data kan
 * per definition inte se att data uteblir — och tystnad är ett larm.
 */
export default async () => {
  const res = await fetch(`${process.env.URL}/api/cron/detect`, {
    method: 'POST',
    headers: { 'x-cron-secret': process.env.CRON_SECRET ?? '' },
  })
  return new Response(await res.text(), { status: res.status })
}

export const config = { schedule: '*/5 * * * *' }
