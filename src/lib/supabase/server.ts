// TODO: kandidat för delat paket
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabaseAdmin } from './admin'

/**
 * Utvecklingsläge utan inloggning.
 *
 * Alla RLS-policyer bygger på auth.uid(). Utan inloggad användare returnerar
 * varje fråga tom lista, och gränssnittet ser trasigt ut fast det fungerar.
 * Den här flaggan låter utvecklingsservern läsa förbi RLS medan
 * inloggningen ännu inte finns.
 *
 * Kommer flaggan med i en produktionsbyggnad kastar första förfrågan i
 * stället för att tyst servera data förbi behörighetsmodellen. Modellen är
 * inte avstängd, den är bara inte tillämpad än, och skillnaden får inte hinna
 * suddas ut.
 */
export function devBypassRequested(value = process.env.FP_DEV_NO_AUTH): boolean {
  return value === '1'
}

/** Exporterad för att spärren ska gå att testa utan att starta servern. */
export function assertDevBypassIsSafe(nodeEnv = process.env.NODE_ENV): void {
  if (nodeEnv === 'production') {
    throw new Error(
      'FP_DEV_NO_AUTH är satt i en produktionsbyggnad. Den läser förbi all ' +
        'behörighet, inklusive contractor-avgränsningen. Ta bort variabeln ' +
        'eller bygg utan NODE_ENV=production.',
    )
  }
}

let warned = false

/**
 * Klient bunden till inloggad användare. All läsning i gränssnittet går genom
 * den här, så att RLS gäller — särskilt för contractor, som bara ser enheter
 * under aktivt avtal.
 */
export async function supabaseServer() {
  if (devBypassRequested()) {
    assertDevBypassIsSafe()
    if (!warned) {
      warned = true
      console.warn(
        '[freezing-point] FP_DEV_NO_AUTH=1 — läser med service_role förbi RLS. ' +
          'Endast för utveckling utan inloggning.',
      )
    }
    return supabaseAdmin()
  }

  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list) => {
          try {
            for (const { name, value, options } of list) {
              cookieStore.set(name, value, options)
            }
          } catch {
            // Anropad från en Server Component, där cookies är skrivskyddade.
            // Sessionsförnyelsen hör hemma i en middleware och byggs samtidigt
            // som inloggningen.
          }
        },
      },
    },
  )
}
