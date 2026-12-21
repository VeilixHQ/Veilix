'use client'
import { ButtonLink, Logo } from '@/components/ui'
import { LangSwitcher } from '@/components/landing/SiteNav'
import { T, type Lang } from '@/lib/translations'
import { APP } from '@/lib/translations-app'

export function EntetePaiement({ lang, setLang }: { lang: Lang; setLang: (lang: Lang) => void }) {
  return (
    <header className="pay-header">
      <div className="pay-header__inner">
        <Logo lang={lang} />
        <div className="pay-header__actions">
          <ButtonLink href="/pricing" variant="ghost" size="sm" action="back" className="pay-header__back"><span className="pay-header__back-text">{APP[lang].paiement.back}</span></ButtonLink>
          <LangSwitcher lang={lang} setLang={setLang} label={T[lang].nav.language} />
        </div>
      </div>
    </header>
  )
}

export function PiedPaiement({ lang }: { lang: Lang }) {
  const t = T[lang]
  const liens = t.footerLegal.filter(lien => lien.href !== '/politique-anti-abus')
  return (
    <footer className="pay-footer">
      <nav aria-label={t.footerLegalLabel}>
        <ul className="pay-footer__links">
          {liens.map(lien => (
            <li key={lien.href}><a href={lien.href} className="pay-footer__link">{lien.label}</a></li>
          ))}
        </ul>
      </nav>
      <p className="pay-footer__copy">{t.footerCopy}</p>
    </footer>
  )
}
