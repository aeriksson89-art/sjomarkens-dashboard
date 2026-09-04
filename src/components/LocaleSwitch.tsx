import { LOCALE_COOKIE } from '@/lib/i18n/server'
import { locales, type Locale, type T } from '@/lib/i18n'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'

const labels: Record<Locale, string> = { el: 'Ελληνικά', en: 'English' }

export function LocaleSwitch({ locale, t }: { locale: Locale; t: T }) {
  async function setLocale(formData: FormData) {
    'use server'
    const next = String(formData.get('locale'))
    const store = await cookies()
    store.set(LOCALE_COOKIE, next, { path: '/', maxAge: 60 * 60 * 24 * 365 })
    revalidatePath('/', 'layout')
  }

  return (
    <form action={setLocale} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <span className="dim" style={{ fontSize: 12 }}>{t('common.language')}</span>
      {locales.map((l) => (
        <button
          key={l}
          name="locale"
          value={l}
          type="submit"
          aria-current={l === locale ? 'true' : undefined}
          style={{
            border: '1px solid var(--border)',
            background: l === locale ? 'var(--bg)' : 'transparent',
            color: 'inherit',
            borderRadius: 6,
            padding: '2px 8px',
            cursor: 'pointer',
            fontSize: 12,
          }}
        >
          {labels[l]}
        </button>
      ))}
    </form>
  )
}
