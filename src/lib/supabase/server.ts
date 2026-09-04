// TODO: kandidat för delat paket
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

/**
 * Klient bunden till inloggad användare. All läsning i gränssnittet går genom
 * den här, så att RLS gäller — särskilt för contractor, som bara ser enheter
 * under aktivt avtal.
 */
export async function supabaseServer() {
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
            // Anropad från en Server Component; sessionen förnyas i middleware.
          }
        },
      },
    },
  )
}
