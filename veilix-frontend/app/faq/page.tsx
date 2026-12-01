'use client'
import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Accordion, ButtonLink, Container, Notice } from '@/components/ui'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T, Lang } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'

export default function FAQPage() {
  const [lang, setLang] = useState<Lang>('fr')
  const t = T[lang]
  const pt = PT[lang].faq

  return (
    <div className="content-shell" lang={lang}>
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" />
      <main id="contenu">
        <Container>
          <div className="faq-page">
            <header className="faq-page__head">
              <h1 className="ui-h1">{pt.title}</h1>
              <p className="ui-lead">{pt.sub}</p>
            </header>
            <nav className="faq-page__nav" aria-label={pt.kicker}>
              {pt.categories.map((cat, ci) => (
                <a key={ci} href={`#faq-${ci}`}>{cat.category}</a>
              ))}
            </nav>
            <div className="faq-page__body">
              {pt.categories.map((cat, ci) => (
                <section key={ci} id={`faq-${ci}`} aria-labelledby={`faq-${ci}-title`}>
                  <h2 id={`faq-${ci}-title`} className="ui-h3">{cat.category}</h2>
                  <Accordion items={cat.items} />
                </section>
              ))}
              <Notice title={pt.notFound} actions={<ButtonLink href="/contact" size="sm" iconEnd={<ArrowRight />}>{pt.contactUs}</ButtonLink>} />
            </div>
          </div>
        </Container>
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
