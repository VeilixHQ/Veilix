'use client'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Check, Globe, Inbox, Mail, Paperclip } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { BackButton, Button, ButtonLink, Container, LogoMark, Unbroken, announce } from '@/components/ui'

const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'
const DOMAIN = '@alias.veilix.fr'

function randomLocal(length = 10) {
  const values = new Uint32Array(length)
  crypto.getRandomValues(values)
  return Array.from(values, v => CHARS[v % CHARS.length]).join('')
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

type Phase = 'idle' | 'busy' | 'done'

export function HowItWorks({ text, signupOpen, startHref }: { text: HomeText['how']; signupOpen: boolean; startHref: string }) {
  const id = useId()
  const [step, setStep] = useState(0)
  const [reached, setReached] = useState(0)
  const [local, setLocal] = useState<string | null>(null)
  const [display, setDisplay] = useState('')
  const [genPhase, setGenPhase] = useState<Phase>('idle')
  const [signPhase, setSignPhase] = useState<Phase>('idle')
  const [flowRun, setFlowRun] = useState(0)
  const timers = useRef<number[]>([])
  const stageRef = useRef<HTMLDivElement>(null)

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, prefersReducedMotion() ? Math.min(ms, 60) : ms))
  }, [])

  useEffect(() => () => { timers.current.forEach(t => window.clearTimeout(t)) }, [])

  const goTo = useCallback((next: number) => {
    setStep(next)
    setReached(r => Math.max(r, next))
    if (next === 2) setFlowRun(n => n + 1)
    window.requestAnimationFrame(() => stageRef.current?.focus({ preventScroll: true }))
  }, [])

  function generate() {
    const target = randomLocal()
    setGenPhase('busy')
    if (prefersReducedMotion()) {
      setDisplay(target)
    } else {
      let frame = 0
      const frames = 16
      const tick = () => {
        frame += 1
        const settled = Math.floor((target.length * frame) / frames)
        setDisplay(target.slice(0, settled) + randomLocal(target.length - settled))
        if (frame < frames) later(tick, 45)
      }
      tick()
    }
    later(() => {
      setDisplay(target)
      setLocal(target)
      setGenPhase('done')
      setSignPhase('idle')
      announce(`${target}${DOMAIN}`)
      later(() => goTo(1), 1100)
    }, 780)
  }

  function signup() {
    setSignPhase('busy')
    later(() => {
      setSignPhase('done')
      announce(text.signedUp)
      later(() => goTo(2), 1000)
    }, 850)
  }

  function restart() {
    timers.current.forEach(t => window.clearTimeout(t))
    timers.current = []
    setLocal(null)
    setDisplay('')
    setGenPhase('idle')
    setSignPhase('idle')
    setReached(0)
    setStep(0)
  }

  const address = local ? `${local}${DOMAIN}` : ''
  const progress = step / 2

  return (
    <section id="fonctionnement" className="home-section demo-section" aria-labelledby={`${id}-title`}>
      <Container>
        <h2 id={`${id}-title`} className="ui-h1 demo__title"><Unbroken>{text.title}</Unbroken></h2>

        <div className="demo">
          <ol className="demo__steps" aria-label={text.progress} style={{ ['--demo-p' as string]: progress }}>
            {text.steps.map((label, i) => {
              const state = i < step ? 'done' : i === step ? 'current' : 'todo'
              return (
                <li key={label} data-state={state}>
                  <button
                    type="button"
                    className="demo__step"
                    disabled={i > reached}
                    aria-current={i === step ? 'step' : undefined}
                    onClick={() => goTo(i)}
                  >
                    <span className="demo__dot" aria-hidden>{i < step ? <Check /> : i + 1}</span>
                    <span className="demo__step-label"><span className="sr-only">{text.stepLabel(i + 1)}</span><Unbroken>{label}</Unbroken></span>
                  </button>
                </li>
              )
            })}
          </ol>

          <div className="demo__stage" ref={stageRef} tabIndex={-1} aria-live="polite">
            {step === 0 && (
              <div className="demo__panel" key="s0">
                <div className="demo-card">
                  <div className="demo-card__bar">veilix.fr/dashboard</div>
                  <p className="demo-card__label">{text.generateTitle}</p>
                  <div className="demo-alias" data-phase={genPhase}>
                    {display ? <span className="mono">{display}<wbr />{DOMAIN}</span> : <span className="demo-alias__empty">{text.generateEmpty}</span>}
                    {genPhase === 'done' && <span className="demo-alias__ok" aria-hidden><Check /></span>}
                  </div>
                  {genPhase === 'done' ? (
                    <p className="demo-status" role="status"><Check aria-hidden />{text.generated}</p>
                  ) : (
                    <Button size="lg" block action="generate" loading={genPhase === 'busy'} pendingLabel={text.generating} onClick={generate}>{text.generate}</Button>
                  )}
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="demo__panel" key="s1">
                <div className="demo-card demo-card--site">
                  <div className="demo-card__bar"><Globe aria-hidden />{text.sender}</div>
                  <p className="ui-h3">{text.siteTitle}</p>
                  <div className="demo-field">
                    <span>{text.siteName}</span>
                    <div className="demo-input">{text.siteNameValue}</div>
                  </div>
                  <div className="demo-field">
                    <span>{text.siteEmail}</span>
                    <div className="demo-input demo-input--alias mono">{address}</div>
                  </div>
                  {signPhase === 'done' ? (
                    <p className="demo-status" role="status"><Check aria-hidden />{text.signedUp}</p>
                  ) : (
                    <Button size="lg" block action="signup" loading={signPhase === 'busy'} pendingLabel={text.signingUp} onClick={signup}>{text.signup}</Button>
                  )}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="demo__panel" key={`s2-${flowRun}`}>
                <p className="demo-card__label">{text.flowTitle}</p>
                <div className="demo-flow" aria-hidden>
                  <div className="demo-node" style={{ ['--d' as string]: 0 }}>
                    <span className="demo-node__icon"><Globe /></span>
                    <span className="demo-node__role">{text.senderRole}</span>
                    <span className="demo-node__value">{text.sender}</span>
                  </div>
                  <div className="demo-link" style={{ ['--d' as string]: 0 }}><span className="demo-link__mail"><Mail /></span></div>
                  <div className="demo-node demo-node--alias" style={{ ['--d' as string]: 1 }}>
                    <span className="demo-node__icon"><LogoMark size={18} /></span>
                    <span className="demo-node__role">{text.aliasRole}</span>
                    <span className="demo-node__value mono">{local}<wbr />{DOMAIN}</span>
                  </div>
                  <div className="demo-link" style={{ ['--d' as string]: 1 }}><span className="demo-link__mail"><Mail /></span></div>
                  <div className="demo-node" style={{ ['--d' as string]: 2 }}>
                    <span className="demo-node__icon"><Inbox /></span>
                    <span className="demo-node__role">{text.inboxRole}</span>
                    <span className="demo-node__value">{text.inboxValue}</span>
                  </div>
                </div>
                <div className="demo-mail">
                  <div className="demo-mail__head">
                    <strong>{text.sender}</strong>
                    <span className="ui-faint">09:41</span>
                  </div>
                  <p>{text.mailSubject} <Paperclip aria-hidden /></p>
                  <small>{text.mailVia} <span className="mono">{local}<wbr />{DOMAIN}</span></small>
                </div>
                <p className="demo-note">{text.flowNote}</p>
              </div>
            )}
          </div>

          <div className="demo__controls">
            {step > 0 ? <BackButton label={text.back} onClick={() => goTo(step - 1)} /> : <span />}
            {step === 2 ? (
              <Button variant="secondary" action="refresh" onClick={restart}>{text.restart}</Button>
            ) : step < reached ? (
              <Button variant="secondary" action="forward" onClick={() => goTo(step + 1)}>{text.next}</Button>
            ) : null}
          </div>
        </div>
        <div className="home-cta home-cta--center">
          {signupOpen
            ? <ButtonLink href={startHref} variant="secondary">{text.cta.create}</ButtonLink>
            : <ButtonLink href="#vitrine" variant="secondary" action="forward">{text.cta.tryDemo}</ButtonLink>}
        </div>
      </Container>
    </section>
  )
}
