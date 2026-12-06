'use client'
import { useEffect, useRef, useState } from 'react'
import { Check, Globe, Inbox, Info, Mail, Send, Server, X } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { ButtonLink, Container, LogoMark } from '@/components/ui'
import { useReducedMotion } from '@/hooks/useReducedMotion'

const ICONS = [
  <Globe key="sender" aria-hidden />,
  <Server key="receive" aria-hidden />,
  <LogoMark key="relay" size={22} />,
  <Send key="deliver" aria-hidden />,
  <Inbox key="inbox" aria-hidden />,
]

function token(name: string, fallback: number) {
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name))
  return Number.isFinite(value) ? value : fallback
}

export function Journey({ text }: { text: HomeText['journey'] }) {
  const rootRef = useRef<HTMLElement>(null)
  const last = text.steps.length - 1
  const [at, setAt] = useState(-1)
  const [moving, setMoving] = useState(-1)
  const [started, setStarted] = useState(false)
  const reduce = useReducedMotion()
  const reached = reduce ? last : at
  const played = reduce || started

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const timers: ReturnType<typeof setTimeout>[] = []
    if (reduce) return
    const play = () => {
      const travel = token('--dur-4', 480)
      const dwell = token('--dur-2', 200)
      setStarted(true)
      setAt(0)
      for (let i = 0; i < last; i++) {
        const start = dwell + i * (travel + dwell)
        timers.push(setTimeout(() => setMoving(i), start))
        timers.push(setTimeout(() => { setAt(i + 1); setMoving(-1) }, start + travel))
      }
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect()
        play()
      }
    }, { threshold: 0.35 })
    const track = root.querySelector('.journey__track')
    if (track) observer.observe(track)
    return () => {
      observer.disconnect()
      timers.forEach(clearTimeout)
    }
  }, [last, reduce])

  return (
    <section ref={rootRef} id="trajet" className="home-section journey" aria-labelledby="home-journey" data-played={played ? 'true' : 'false'}>
      <Container>
        <div className="home-head">
          <h2 id="home-journey" className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <ol className="journey__track" aria-label={text.label}>
          {text.steps.map((step, i) => (
            <li key={step.who} className="journey__step" data-lit={i <= reached ? 'true' : 'false'} data-relay={i === 2 ? 'true' : undefined}>
              <span className="journey__node" aria-hidden>{ICONS[i]}</span>
              {i < last && (
                <span className="journey__link" aria-hidden data-filled={reached > i ? 'true' : 'false'} data-moving={!reduce && moving === i ? 'true' : 'false'}>
                  <span className="journey__env"><Mail /></span>
                </span>
              )}
              <div className="journey__text">
                <strong className="journey__who">{step.who}</strong>
                <span className="journey__where">{step.where}</span>
                <p className="journey__fact">{step.fact}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="journey__lists">
          <div className="journey__col journey__col--drop">
            <h3>{text.dropTitle}</h3>
            <ul>
              {text.drop.map(row => (
                <li key={row.k}>
                  <span className="journey__mark journey__mark--drop"><X aria-hidden /></span>
                  <span><strong>{row.k}</strong>{row.v}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="journey__col journey__col--keep">
            <h3>{text.keepTitle}</h3>
            <ul>
              {text.keep.map(row => (
                <li key={row.k}>
                  <span className="journey__mark"><Check aria-hidden /></span>
                  <span><strong>{row.k}</strong>{row.v}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="journey__note"><Info aria-hidden /><span>{text.note}</span></p>
        <div className="home-cta">
          <ButtonLink href={text.cta.href} variant="secondary" action="forward">{text.cta.label}</ButtonLink>
        </div>
      </Container>
    </section>
  )
}
