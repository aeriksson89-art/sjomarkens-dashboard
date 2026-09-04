// TODO: kandidat för delat paket — uppslagningen och makeT är generiska;
// ordlistan i dictionary.ts är det inte.
import { dictionary, defaultLocale, locales, type Locale, type TranslationKey } from './dictionary'

export { locales, defaultLocale }
export type { Locale, TranslationKey }

/**
 * Slår upp text. Saknad nyckel returnerar nyckeln själv — en synlig
 * `unit.foo` i gränssnittet är lättare att upptäcka än en tom sträng.
 */
export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const entry = dictionary[key]
  if (!entry) return key
  const text = entry[locale] ?? entry[defaultLocale]
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  )
}

/**
 * Nycklar som byggs ur data — incidenttyp, enhetstyp, arbetsorderstatus.
 * De är avgränsade till sina prefix så att en godtycklig sträng fortfarande
 * inte går att skicka in.
 */
export type DynamicKey =
  | `incident.kind.${string}`
  | `unit.kind.${string}`
  | `wo.status.${string}`
  | `wo.kind.${string}`
  | `status.${string}`
  | `tab.${string}`

export type T = (
  key: TranslationKey | DynamicKey,
  params?: Record<string, string | number>,
) => string

export function makeT(locale: Locale): T {
  return (key, params) => translate(locale, key as TranslationKey, params)
}

export function parseLocale(value: string | undefined | null): Locale {
  return locales.includes(value as Locale) ? (value as Locale) : defaultLocale
}

/** Enhetsnamnet är tvåspråkigt i databasen, inte i ordlistan. */
export function unitName(locale: Locale, unit: { name_el: string; name_en: string }): string {
  return locale === 'el' ? unit.name_el : unit.name_en
}
