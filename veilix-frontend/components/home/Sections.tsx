'use client'
import Link from 'next/link'
import { ArrowRight, Check, Info, X } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { ButtonLink, Container } from '@/components/ui'

export function Privacy({ text }: { text: HomeText['privacy'] }) {
  return (
    <section className="home-section privacy-band" aria-labelledby="home-privacy">
      <Container>
        <div className="home-head">
          <h2 id="home-privacy" className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <div className="privacy-frame">
          <div className="privacy-col privacy-col--drop">
            <h3>{text.dropTitle}</h3>
            <ul>
              {text.drop.map(row => (
                <li key={row.k}>
                  <span className="privacy-mark privacy-mark--drop"><X aria-hidden /></span>
                  <span><strong>{row.k}</strong>{row.v}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="privacy-col privacy-col--keep">
            <h3>{text.keepTitle}</h3>
            <ul>
              {text.keep.map(row => (
                <li key={row.k}>
                  <span className="privacy-mark"><Check aria-hidden /></span>
                  <span><strong>{row.k}</strong>{row.v}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="privacy-note"><Info aria-hidden /><span>{text.note}</span></p>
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

export function Figures({ text }: { text: HomeText['figures'] }) {
  return (
    <section className="home-section figures-band" aria-labelledby="home-figures">
      <Container>
        <div className="figures__head">
          <h2 id="home-figures" className="ui-h2">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <ul className="figures">
          {text.items.map(item => (
            <li key={item.l}>
              <span className="figures__n">{item.n}</span>
              <span className="figures__l">{item.l}</span>
              <Link href={item.href} className="figures__src" aria-label={`${text.verify} : ${item.n} ${item.l}`}>
                {text.verify}
                <ArrowRight aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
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
