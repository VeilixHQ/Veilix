'use client'
import Link from 'next/link'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { useLang } from '@/hooks/useLang'
import { ButtonLink } from '@/components/ui'

export default function APropos() {
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const pt = PT[lang].apropos

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" hideNavLinks />

      <main id="contenu" className="page-wrap doc">
        <div className="doc-head about-head">
          <div className="doc-eyebrow">{pt.kicker}</div>
          <h1 className="ui-h1">{pt.title}</h1>
          <p className="doc-body doc-body--lg">{pt.intro}</p>
        </div>

        <div className="doc-sections">
          <section className="doc-card">
            <h2 className="doc-card__title">{pt.origin.title}</h2>
            <p className="doc-body">{pt.origin.content}</p>
          </section>

          <section className="doc-card">
            <h2 className="doc-card__title">{pt.philosophy.title}</h2>
            <p className="doc-body">{pt.philosophy.content}</p>
            <ul className="about-pillars">
              {[
                { label: lang === 'fr' ? 'Sans compte : ni e-mail de connexion ni mot de passe' : 'No account: no login email, no password', tone: 'blue' },
                { label: lang === 'fr' ? 'Sans archive\u00a0: vos e-mails sont relayés, puis effacés' : 'No archive: your emails are relayed, then erased', tone: 'white' },
                { label: lang === 'fr' ? 'Open source\u00a0: tout le code du service est public' : 'Open source: all the code of the service is public', tone: 'red' },
              ].map(item => (
                <li key={item.tone} data-tone={item.tone}>{item.label}</li>
              ))}
            </ul>
          </section>

          <section className="doc-card doc-card--accent about-cta">
            <h2 className="doc-card__title">{pt.ctaTitle}</h2>
            <p className="doc-body">{signupOpen ? pt.ctaSub : t.waitlist.sub}</p>
            <ButtonLink href={startHref(signupOpen)} action={signupOpen ? 'signup' : 'send'}>{signupOpen ? pt.ctaBtn : t.waitlist.cta}</ButtonLink>
          </section>

          <p className="doc-body about-center">
            {lang === 'fr' ? 'Ce que nous construisons ensuite\u00a0: la ' : 'What we are building next: the '}
            <Link href="/feuille-de-route" className="doc-strong-link">{lang === 'fr' ? 'feuille de route' : 'roadmap'}</Link>
            {lang === 'fr' ? '. Ce que nous stockons, et ce que nous ne stockons pas : la page ' : '. What we store, and what we do not: the '}
            <Link href="/transparence" className="doc-strong-link">{lang === 'fr' ? 'Transparence' : 'Transparency page'}</Link>
            .
          </p>

          <p className="doc-meta about-center">
            {lang === 'fr' ? 'Partenariats : ' : 'Partnerships: '}
            <a href="mailto:partnership@veilix.fr" className="doc-strong-link">partnership@veilix.fr</a>
            {lang === 'fr' ? '. Questions générales : ' : '. General enquiries: '}
            <a href="mailto:contact@veilix.fr" className="doc-strong-link">contact@veilix.fr</a>
          </p>
        </div>
      </main>

      <SiteFooter t={t} />
    </div>
  )
}