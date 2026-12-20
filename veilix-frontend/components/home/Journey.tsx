'use client'
import { useEffect, useRef, useState } from 'react'
import { Check, Info, Pause, Play, X } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { Button, ButtonLink, Container, Unbroken } from '@/components/ui'
import { EmailFlow } from '@/components/security/EmailFlow'
import { useReducedMotion } from '@/hooks/useReducedMotion'

function token(name: string, fallback: number) {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const value = parseFloat(raw)
  if (!Number.isFinite(value)) return fallback
  return raw.endsWith('ms') ? value : raw.endsWith('s') ? value * 1000 : value
}

const PERIOD = 5000

type Choice = 'auto' | 'play' | 'pause'

export function Journey({ text }: { text: HomeText['journey'] }) {
  const trackRef = useRef<HTMLOListElement>(null)
  const last = text.steps.length - 1
  const [at, setAt] = useState(0)
  const [moving, setMoving] = useState(-1)
  const [visible, setVisible] = useState(false)
  const [pageVisible, setPageVisible] = useState(true)
  const [choice, setChoice] = useState<Choice>('auto')
  const reduce = useReducedMotion()
  const wants = choice === 'play' || (choice === 'auto' && !reduce)
  const running = wants && visible && pageVisible
  const reached = choice === 'auto' && reduce ? last : at

  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const observer = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1]
      if (entry) setVisible(entry.isIntersecting)
    }, { threshold: 0.35 })
    observer.observe(track)
    const onVisibility = () => setPageVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    if (!running) return
    const timers: number[] = []
    const travel = token('--dur-5', 720)
    const dwell = token('--dur-2', 200)
    const lead = token('--dur-3', 320)
    const cycle = () => {
      timers.splice(0)
      setMoving(-1)
      setAt(0)
      for (let i = 0; i < last; i++) {
        const start = lead + i * (travel + dwell)
        timers.push(window.setTimeout(() => setMoving(i), start))
        timers.push(window.setTimeout(() => { setAt(i + 1); setMoving(-1) }, start + travel))
      }
      timers.push(window.setTimeout(cycle, PERIOD))
    }
    timers.push(window.setTimeout(cycle, 0))
    return () => {
      timers.forEach(id => window.clearTimeout(id))
      setMoving(-1)
    }
  }, [running, last])

  return (
    <section id="trajet" className="home-section journey" aria-labelledby="home-journey" data-running={running ? 'true' : 'false'}>
      <Container>
        <div className="home-head">
          <h2 id="home-journey" className="ui-h1"><Unbroken>{text.title}</Unbroken></h2>
          <p>{text.sub}</p>
        </div>
        <EmailFlow steps={text.steps} label={text.label} reached={reached} moving={moving} animated trackRef={trackRef} />
        <div className="journey__controls">
          <Button variant="ghost" size="sm" icon={wants ? <Pause /> : <Play />} onClick={() => setChoice(wants ? 'pause' : 'play')}>
            {wants ? text.pause : text.play}
          </Button>
        </div>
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
