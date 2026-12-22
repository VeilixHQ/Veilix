'use client'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { ContentShell } from '@/components/content/ContentShell'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { useLang } from '@/hooks/useLang'
import { localizedHref } from '@/lib/i18n-routes'
import { ButtonLink } from '@/components/ui'

export default function APropos() {
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const pt = PT[lang].apropos

  return (
    <ContentShell breadcrumb={pt.kicker} lang={lang} setLang={setLang} article={false}>
      <div className="doc-head about-head">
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
            {pt.pillars.map(item => <li key={item}>{item}</li>)}
          </ul>
        </section>

        <section className="doc-card doc-card--accent">
          <h2 className="doc-card__title">{pt.ctaTitle}</h2>
          <p className="doc-body">{signupOpen ? pt.ctaSub : t.waitlist.sub}</p>
          <div>
            <ButtonLink href={startHref(signupOpen, lang)} iconEnd={<ArrowRight />}>{signupOpen ? t.cta1 : t.waitlist.cta}</ButtonLink>
          </div>
        </section>

        <p className="doc-body">
          {pt.next.before}
          <Link href={localizedHref('/feuille-de-route', lang)} className="ui-link">{pt.next.roadmap}</Link>
          {pt.next.middle}
          <Link href={localizedHref('/transparence', lang)} className="ui-link">{pt.next.transparency}</Link>
          .
        </p>

        <p className="doc-body">
          {pt.next.partners}
          <a href="mailto:partnership@veilix.fr" className="ui-link">partnership@veilix.fr</a>
          {pt.next.general}
          <a href="mailto:contact@veilix.fr" className="ui-link">contact@veilix.fr</a>
        </p>
      </div>
    </ContentShell>
  )
}
