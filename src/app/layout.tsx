import type { Metadata } from 'next'
import Link from 'next/link'
import { getT } from '@/lib/i18n/server'
import { LocaleSwitch } from '@/components/LocaleSwitch'
import './globals.css'
import './print.css'

export const metadata: Metadata = {
  title: 'Freezing Point',
  description: 'Cold chain monitoring',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { locale, t } = await getT()

  return (
    <html lang={locale}>
      <body>
        <header className="topbar">
          <div>
            <strong>{t('app.name')}</strong>{' '}
            <span className="dim" style={{ fontSize: 12 }}>{t('app.tagline')}</span>
          </div>
          <nav>
            <Link href="/sites">{t('nav.sites')}</Link>
            <Link href="/chain">{t('nav.chain')}</Link>
            <Link href="/contractor">{t('nav.contractor')}</Link>
          </nav>
          <LocaleSwitch locale={locale} t={t} />
        </header>
        {children}
      </body>
    </html>
  )
}
