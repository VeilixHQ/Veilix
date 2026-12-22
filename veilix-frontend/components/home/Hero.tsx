'use client'
import { ArrowRight } from 'lucide-react'
import type { Lang } from '@/lib/translations'
import type { HomeText } from '@/lib/translations-home'
import { ButtonLink, Container } from '@/components/ui'
import { VeilScene } from '@/components/home/VeilScene'

export function Hero({ text, veil, lang, startHref, startLabel }: { text: HomeText['hero']; veil: HomeText['veil']; lang: Lang; startHref: string; startLabel: string }) {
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
            <dl className="home-hero__facts">
              {text.facts.map(f => (
                <div key={f.k}>
                  <dt>{f.k}</dt>
                  <dd>{f.v}</dd>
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
