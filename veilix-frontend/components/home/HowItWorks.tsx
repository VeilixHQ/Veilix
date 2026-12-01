'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { Button, Container, Switch, Tag, announce } from '@/components/ui'

const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'
const DOMAIN = '@alias.veilix.fr'

function randomLocal(length = 10) {
  const values = new Uint32Array(length)
  crypto.getRandomValues(values)
  return Array.from(values, v => CHARS[v % CHARS.length]).join('')
}

function useScramble(initial: string) {
  const [value, setValue] = useState(initial)
  const [running, setRunning] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  function run(onDone: (v: string) => void) {
    const target = randomLocal()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      setValue(target)
      onDone(target)
      return
    }
    setRunning(true)
    let frame = 0
    const frames = 14
    const tick = () => {
      frame += 1
      const settled = Math.floor((target.length * frame) / frames)
      setValue(target.slice(0, settled) + randomLocal(target.length - settled))
      if (frame < frames) timer.current = setTimeout(tick, 42)
      else { setValue(target); setRunning(false); onDone(target) }
    }
    tick()
  }
  return { value, running, run }
}

export function HowItWorks({ text }: { text: HomeText['how'] }) {
  const [step, setStep] = useState(0)
  const [active, setActive] = useState(true)
  const alias = useScramble('x7k2m9pl4q')
  const id = useId()
  const address = `${alias.value}${DOMAIN}`

  return (
    <section id="fonctionnement" className="home-section" aria-labelledby={`${id}-title`}>
      <Container>
        <div className="home-head">
          <h2 id={`${id}-title`} className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <div className="how-frame">
          <ol className="how-steps" role="tablist" aria-orientation="vertical" aria-label={text.title}>
            {text.steps.map((s, i) => (
              <li key={s.title} role="presentation">
                <button
                  type="button"
                  role="tab"
                  id={`${id}-tab-${i}`}
                  aria-selected={step === i}
                  aria-controls={`${id}-panel`}
                  tabIndex={step === i ? 0 : -1}
                  className="how-step"
                  onClick={() => setStep(i)}
                  onKeyDown={e => {
                    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                    e.preventDefault()
                    const next = (i + (e.key === 'ArrowDown' ? 1 : -1) + text.steps.length) % text.steps.length
                    setStep(next)
                    document.getElementById(`${id}-tab-${next}`)?.focus()
                  }}
                >
                  <span className="how-step__n" aria-hidden>{i + 1}</span>
                  <span>
                    <span className="sr-only">{text.stepLabel} {i + 1} : </span>
                    <span className="how-step__title">{s.title}</span>
                    <span className="how-step__text">{s.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="how-stage" id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${step}`}>
            {step === 0 && (
              <div className="how-card" key="s0">
                <div className="how-card__bar">veilix.fr/dashboard</div>
                <Tag>{text.labelValue}</Tag>
                <div className="how-alias" aria-live="polite" aria-atomic="true">{address}</div>
                <Button
                  block
                  motion="create"
                  icon={<Plus />}
                  loading={alias.running}
                  pendingLabel={text.generating}
                  onClick={() => alias.run(v => announce(`${v}${DOMAIN}`))}
                >
                  {text.generate}
                </Button>
                <p className="how-note">{text.example}</p>
              </div>
            )}
            {step === 1 && (
              <div className="how-card" key="s1">
                <div className="how-card__bar">boutique.example</div>
                <div className="ui-h3">{text.siteTitle}</div>
                <div style={{ marginTop: 14, fontSize: 'var(--t-sm)', fontWeight: 500 }}>{text.siteEmail}</div>
                <div className="how-fake">{address}</div>
                <div className="how-fake-btn" aria-hidden>{text.siteSubmit}</div>
              </div>
            )}
            {step === 2 && (
              <div className="how-card" key="s2">
                <div className="how-card__bar" style={{ justifyContent: 'space-between' }}>
                  <span>{text.inbox}</span>
                  <Switch checked={active} onChange={setActive} label={text.toggle} />
                </div>
                {text.mails.map((mail, i) => (
                  <div className="how-mail" key={i} data-off={!active}>
                    <strong style={{ fontWeight: 600 }}>{text.shop}</strong>
                    <span className="ui-faint" style={{ fontSize: 'var(--t-xs)' }}>{mail.t}</span>
                    <span style={{ gridColumn: '1 / -1' }}>{mail.m}</span>
                    <small>{text.via} {address}</small>
                  </div>
                ))}
                <p className="how-note" role="status">{active ? text.active : text.inactive}</p>
              </div>
            )}
          </div>
        </div>
      </Container>
    </section>
  )
}
