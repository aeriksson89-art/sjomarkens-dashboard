import type { EscalationStep } from './escalation'

export type DeliveryResult = { delivered: boolean; error?: string }

/**
 * Utgående kanaler.
 *
 * Adaptrarna är avsiktligt tunna. Leverantören byts genom miljövariabler, och
 * ett misslyckat utskick stoppar aldrig eskaleringen — steget skrivs ned med
 * sitt fel och kedjan går vidare till nästa. Ett larm som inte når fram ska
 * klättra, inte tystna.
 */
export async function deliver(
  step: EscalationStep,
  message: string,
): Promise<DeliveryResult> {
  try {
    switch (step.channel) {
      case 'sms':
        return await post(process.env.SMS_PROVIDER_URL, process.env.SMS_PROVIDER_TOKEN, {
          to: step.target,
          body: message,
        })
      case 'call':
        return await post(process.env.VOICE_PROVIDER_URL, process.env.VOICE_PROVIDER_TOKEN, {
          to: step.target,
          say: message,
        })
      case 'push':
      case 'email':
        // Push går via Supabase-kanal till inloggad enhet; e-post via samma
        // transport som butikens övriga utskick. Båda är best-effort.
        return { delivered: false, error: 'channel_not_configured' }
    }
  } catch (err) {
    return { delivered: false, error: (err as Error).message }
  }
}

async function post(
  url: string | undefined,
  token: string | undefined,
  body: Record<string, unknown>,
): Promise<DeliveryResult> {
  if (!url) return { delivered: false, error: 'provider_not_configured' }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) return { delivered: false, error: `provider_${res.status}` }
  return { delivered: true }
}
