'use client'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import type { Lang } from '@/lib/translations'
import type { HomeText } from '@/lib/translations-home'
import { ButtonLink, Container } from '@/components/ui'
import { VeilScene } from '@/components/home/VeilScene'
import { localizedHref } from '@/lib/i18n-routes'

export function Hero({ text, veil, lang, startHref, startLabel, note }: { text: HomeText['hero']; veil: HomeText['veil']; lang: Lang; startHref: string; startLabel: string; note: string }) {
  return (
    <section className="home-hero" aria-labelledby="home-title">
      <Container>
        <div className="home-hero__grid">
          <div>
            <h1 id="home-title" className="ui-display">
              {text.title.map(line => <span key={line}>{line}</span>)}
            </h1>
            <p className="home-hero__sub">{text.sub}</p>
            <div className="home-hero__ctas">
              <ButtonLink href={startHref} size="lg" iconEnd={<ArrowRight />}>{startLabel}</ButtonLink>
              <ButtonLink href="#fonctionnement" size="lg" variant="secondary" motion="none">{text.how}</ButtonLink>
            </div>
            <p className="home-hero__price"><strong>{text.price}</strong> {note}</p>
            <dl className="home-hero__facts">
              {text.facts.map(f => (
                <div key={f.k}>
                  <dt>{f.k}</dt>
                  <dd>{f.v}{'link' in f && f.link && <> <Link href={localizedHref(f.link.href, lang)} className="ui-link">{f.link.label}</Link></>}</dd>
                </div>
              ))}
            </dl>
          </div>
          <VeilScene text={veil} lang={lang} />
        </div>
      </Container>
    </section>
  )
}
