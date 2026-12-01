'use client'
import { useState } from 'react'
import { ArrowRight, Lock } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { Button, ButtonLink, Container } from '@/components/ui'

export function VeilScene({ text }: { text: HomeText['veil'] }) {
  const [veiled, setVeiled] = useState(true)
  return (
    <figure className="veil-scene">
      <figcaption>{text.caption}</figcaption>
      <div className="veil-mail">
        <dl>
          <div className="veil-mail__row"><dt>{text.from}</dt><dd>{text.sender}</dd></div>
          <div className="veil-mail__row"><dt>{text.to}</dt><dd className="mono">x7k2m9pl4q@alias.veilix.fr</dd></div>
        </dl>
        <h3>{text.subject}</h3>
        <p>{text.body}</p>
      </div>
      <div className="veil-under" data-veiled={veiled} id="veil-under">
        <div className="veil-under__label">{text.relayed}</div>
        <div className="veil-under__real" aria-hidden={veiled}>{text.real}</div>
        <div className="veil-cover ui-glass" aria-hidden={!veiled}>
          <Lock aria-hidden />
          {text.hidden}
        </div>
      </div>
      <div className="veil-toggle">
        <Button variant="secondary" size="sm" aria-pressed={!veiled} aria-controls="veil-under" onClick={() => setVeiled(v => !v)}>
          {veiled ? text.show : text.hide}
        </Button>
      </div>
    </figure>
  )
}

export function Hero({ text, veil, startHref, startLabel }: { text: HomeText['hero']; veil: HomeText['veil']; startHref: string; startLabel: string }) {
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
          <VeilScene text={veil} />
        </div>
      </Container>
    </section>
  )
}
