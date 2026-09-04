import { cookies } from 'next/headers'
import { makeT, parseLocale, type Locale, type T } from './index'

export const LOCALE_COOKIE = 'fp_locale'

/**
 * Språket följer användaren, inte butiken. Personalen i en butik kan ha olika
 * arbetsspråk, och revisorn läser samma data på engelska.
 */
export async function getLocale(): Promise<Locale> {
  const store = await cookies()
  return parseLocale(store.get(LOCALE_COOKIE)?.value)
}

export async function getT(): Promise<{ locale: Locale; t: T }> {
  const locale = await getLocale()
  return { locale, t: makeT(locale) }
}
