'use client'
import Link from 'next/link'
import { ArrowRight, CircleCheck, CircleSlash } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import type { Translations } from '@/lib/translations'
import { Accordion, ButtonLink, Container, Tag } from '@/components/ui'

export function Features({ text }: { text: HomeText['features'] }) {
  return (
    <section className="home-section" aria-labelledby="home-features" style={{ paddingTop: 0 }}>
      <Container>
        <div className="features">
          <div className="features__intro">
            <h2 id="home-features" className="ui-h1">{text.title}</h2>
            <p>{text.sub}</p>
          </div>
          <ul className="features__list">
            {text.items.map(item => (
              <li key={item.title}>
                <h3>
                  {item.title}
                  {'pack' in item && item.pack && <Tag outline>{text.pack}</Tag>}
                </h3>
                <p>{item.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  )
}

export function Privacy({ text }: { text: HomeText['privacy'] }) {
  return (
    <section className="home-section privacy-band" aria-labelledby="home-privacy">
      <Container>
        <div className="home-head">
          <h2 id="home-privacy" className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <div className="privacy-frame">
          <div className="privacy-col">
            <h3><CircleCheck aria-hidden />{text.keepTitle}</h3>
            <dl>
              {text.keep.map(row => (
                <div key={row.k}><dt>{row.k}</dt><dd>{row.v}</dd></div>
              ))}
            </dl>
          </div>
          <div className="privacy-col">
            <h3><CircleSlash aria-hidden />{text.dropTitle}</h3>
            <dl>
              {text.drop.map(row => (
                <div key={row.k}><dt>{row.k}</dt><dd>{row.v}</dd></div>
              ))}
            </dl>
          </div>
        </div>
        <div className="privacy-links">
          {text.links.map(link => (
            <Link key={link.href} href={link.href} className="ui-link">
              {link.label}
              <ArrowRight aria-hidden />
            </Link>
          ))}
        </div>
      </Container>
    </section>
  )
}

export function Story({ text }: { text: HomeText['story'] }) {
  return (
    <section className="home-section story-band" aria-labelledby="home-story">
      <Container>
        <div className="story">
          <h2 id="home-story" className="ui-h1 story__title">{text.title}</h2>
          <div className="story__text">
            {text.paragraphs.map(p => <p key={p}>{p}</p>)}
            <Link href="/a-propos" className="ui-link">{text.more}</Link>
          </div>
        </div>
      </Container>
    </section>
  )
}

export function Figures({ text }: { text: HomeText['figures'] }) {
  return (
    <section className="home-section--tight" aria-labelledby="home-figures">
      <Container>
        <div className="figures" style={{ paddingTop: 'clamp(48px, 6vw, 72px)' }}>
          <h2 id="home-figures">{text.title}</h2>
          <dl>
            {text.items.map(item => (
              <div key={item.l}>
                <dt>{item.n}</dt>
                <dd>{item.l}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Container>
    </section>
  )
}

export function PricingTeaser({ t }: { t: Translations }) {
  return (
    <section className="home-section" aria-labelledby="home-pricing">
      <Container>
        <div className="home-head">
          <h2 id="home-pricing" className="ui-h1">{t.pricingTitle}</h2>
          <p>{t.trialNote}</p>
        </div>
        <div className="teaser">
          {t.pricingPlans.map((plan, i) => (
            <article key={plan.name} className="teaser__plan" data-highlight={i === 1 || undefined}>
              <h3 className="ui-h3">{plan.name}</h3>
              <div className="teaser__price"><span>{plan.price}</span><span className="ui-muted">{plan.period}</span></div>
              <p className="ui-muted">{plan.detail}</p>
              <p className="teaser__points">{plan.points}</p>
            </article>
          ))}
        </div>
        <div style={{ marginTop: 24 }}>
          <ButtonLink href="/pricing" variant="secondary" iconEnd={<ArrowRight />}>{t.pricingLink}</ButtonLink>
        </div>
      </Container>
    </section>
  )
}

export function Questions({ text, faqs }: { text: HomeText['questions']; faqs: readonly { readonly q: string; readonly a: string }[] }) {
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  }
  return (
    <section className="home-section" aria-labelledby="home-questions">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <Container>
        <div className="questions">
          <div className="questions__intro">
            <h2 id="home-questions" className="ui-h1">{text.title}</h2>
            <p>{text.sub}</p>
            <div>
              <ButtonLink href="/faq" variant="secondary" iconEnd={<ArrowRight />}>{text.all}</ButtonLink>
              <ButtonLink href="/contact" variant="ghost" motion="none">{text.contact}</ButtonLink>
            </div>
          </div>
          <Accordion items={faqs} />
        </div>
      </Container>
    </section>
  )
}

export function FinalCta({ text, startHref, startLabel, sub }: { text: HomeText['final']; startHref: string; startLabel: string; sub: string }) {
  return (
    <section className="final" aria-labelledby="home-final">
      <Container>
        <div className="final__inner">
          <div>
            <h2 id="home-final" className="ui-h1">{text.title}</h2>
            <p>{sub}</p>
          </div>
          <ButtonLink href={startHref} size="lg" iconEnd={<ArrowRight />}>{startLabel}</ButtonLink>
        </div>
      </Container>
    </section>
  )
}
