'use client'
import { ArrowRight } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { ButtonLink, Container } from '@/components/ui'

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
