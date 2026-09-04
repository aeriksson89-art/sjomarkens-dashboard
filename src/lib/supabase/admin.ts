// TODO: kandidat för delat paket
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Serverklient med service_role. Används av intag, detektionsmotor och
 * eskalering — aldrig i något som når webbläsaren.
 */
let cached: SupabaseClient | null = null

export function supabaseAdmin(): SupabaseClient {
  if (cached) return cached
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY måste vara satta')
  }
  cached = createClient(url, key, { auth: { persistSession: false } })
  return cached
}
