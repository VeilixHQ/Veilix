'use client'
import Link from 'next/link'
import { ArrowRight, ArrowUpRight, X } from 'lucide-react'
import { PageCta } from '@/components/content/PageCta'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { SectionNav } from '@/components/content/SectionNav'
import { ButtonLink, Container, Unbroken } from '@/components/ui'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { HOME } from '@/lib/translations-home'
import { useLang } from '@/hooks/useLang'
import { localizedHref } from '@/lib/i18n-routes'
import { StatusPanel } from '@/components/security/StatusPanel'
import { EmailFlow } from '@/components/security/EmailFlow'
import { KeyChain } from '@/components/security/KeyChain'
import '@/components/security/security.css'

function Block({ id, title, intro, children }: { id: string; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="sec-block">
      <div className="sec-block__head">
        <h2 id={`${id}-title`} className="sec-block__title"><Unbroken>{title}</Unbroken></h2>
        {intro && <p className="sec-block__intro">{intro}</p>}
      </div>
      {children}
    </section>
  )
}

function SecLink({ href, children, newTab }: { href: string; children: React.ReactNode; newTab?: string }) {
  if (newTab) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="ui-link sec-link">
        {children}<ArrowUpRight aria-hidden />
        <span className="sr-only"> ({newTab})</span>
      </a>
    )
  }
  return <Link href={href} className="ui-link sec-link">{children}<ArrowRight aria-hidden /></Link>
}

export default function Securite() {
  const [lang, setLang] = useLang()
  const t = T[lang]
  const s = PT[lang].securite
  const flow = HOME[lang].journey
  const toc = [
    { id: 'etat', label: s.status.title },
    { id: 'trajet', label: s.flow.title },
    { id: 'chiffrement', label: s.rest.title },
    { id: 'knows', label: s.knows.title },
    { id: 'does-not', label: s.doesNot.title },
    { id: 'key', label: s.key.title },
    { id: 'verify', label: s.verify.title },
    { id: 'infra', label: s.infra.title },
    { id: 'leaks', label: s.leaks.title },
    { id: 'report', label: s.report.title },
  ]

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" />

      <main id="contenu" className="sec-page">
        <Container>
          <header className="sec-head">
            <h1 className="ui-h1">{s.title}</h1>
            <p className="ui-lead">{s.sub}</p>
            <p className="sec-head__more">{s.more} <Link href={localizedHref('/transparence', lang)} className="ui-link">{s.moreLink}</Link>.</p>
            <p className="sec-head__meta">{s.updated}</p>
          </header>

          <div className="sec-grid">
            <SectionNav items={toc} label={s.nav} title={s.nav} />

            <div className="sec-blocks">
              <Block id="etat" title={s.status.title} intro={s.status.intro}>
                <StatusPanel text={s.status} newTab={s.newTab} lang={lang} />
              </Block>

              <Block id="trajet" title={s.flow.title} intro={s.flow.intro}>
                <EmailFlow steps={flow.steps} label={flow.label} detailed />
                <div className="sec-notes">
                  <p className="sec-notes__key">{s.flow.stored}</p>
                  <p>{s.flow.limit}</p>
                </div>
              </Block>

              <Block id="chiffrement" title={s.rest.title} intro={s.rest.intro}>
                <KeyChain text={s.rest} />
              </Block>

              <Block id="knows" title={s.knows.title}>
                <p className="sec-strong">{s.knows.lead}</p>
                <p className="sec-text">{s.knows.body}</p>
                <SecLink href={localizedHref('/confidentialite', lang)}>{s.knows.link}</SecLink>
              </Block>

              <Block id="does-not" title={s.doesNot.title}>
                <ul className="sec-list">
                  {s.doesNot.items.map(item => (
                    <li key={item}><span className="sec-mark" aria-hidden><X /></span>{item}</li>
                  ))}
                </ul>
              </Block>

              <Block id="key" title={s.key.title}>
                <ol className="sec-steps">
                  {s.key.steps.map((step, i) => (
                    <li key={step} data-last={i === s.key.steps.length - 1 || undefined}>{step}</li>
                  ))}
                </ol>
              </Block>

              <Block id="verify" title={s.verify.title}>
                <p className="sec-text">{s.verify.body}</p>
                <SecLink href="https://github.com/VeilixHQ/Veilix" newTab={s.newTab}>{s.verify.link}</SecLink>
              </Block>

              <Block id="infra" title={s.infra.title}>
                <p className="sec-strong">{s.infra.lead}</p>
                <dl className="sec-infra">
                  {s.infra.rows.map(row => (
                    <div key={row.name}>
                      <dt>{row.name}</dt>
                      <dd>{row.role}</dd>
                    </div>
                  ))}
                </dl>
                <SecLink href={localizedHref('/confidentialite', lang)}>{s.infra.link}</SecLink>
              </Block>

              <Block id="leaks" title={s.leaks.title}>
                <p className="sec-text">{s.leaks.body}</p>
                <div className="sec-links">
                  <SecLink href={localizedHref('/adresse-mail-piratee', lang)}>{s.leaks.mail}</SecLink>
                  <SecLink href={localizedHref('/mot-de-passe-compromis', lang)}>{s.leaks.password}</SecLink>
                </div>
              </Block>

              <Block id="report" title={s.report.title}>
                <p className="sec-text">{s.report.body}</p>
                <p className="sec-text sec-commitment">{s.report.pending}</p>
                <div className="sec-report">
                  <ButtonLink href="mailto:security@veilix.fr" variant="secondary">{s.report.cta}</ButtonLink>
                </div>
              </Block>
              <PageCta path="/securite" lang={lang} />
            </div>
          </div>
        </Container>
      </main>

      <SiteFooter t={t} />
    </div>
  )
}
