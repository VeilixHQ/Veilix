'use client'
import { useEffect, useRef, useState } from 'react'
import type { Lang } from '@/lib/translations'
import type { HomeText } from '@/lib/translations-home'
import type { Veil, VeilStep } from '@/components/home/veil/engine'
import { Button } from '@/components/ui'
import { useReducedMotion } from '@/hooks/useReducedMotion'

export function VeilScene({ text, lang }: { text: HomeText['veil']; lang: Lang }) {
  const stage = useRef<HTMLDivElement>(null)
  const engine = useRef<Veil | null>(null)
  const wanted = useRef(false)
  const [blocked, setBlocked] = useState(false)
  const [step, setStep] = useState<VeilStep>('ready')
  const [live, setLive] = useState(false)
  const [failed, setFailed] = useState(false)
  const [touched, setTouched] = useState(false)
  const [refused, setRefused] = useState(false)
  const [pulled, setPulled] = useState(false)
  const still = useReducedMotion() || failed
  const shown = still ? (blocked ? 'stopped' : 'done') : step
  const pose = live ? 'start' : shown === 'done' ? 'delivered' : shown === 'stopped' ? 'blocked' : 'start'
  const mail = text.mail

  useEffect(() => {
    const host = stage.current
    if (!host || still) return
    const cancel = new AbortController()
    const near = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      near.disconnect()
      import('@/components/home/veil/engine')
        .then(({ startVeil }) => startVeil(host, {
          text: mail,
          blocked: wanted.current,
          signal: cancel.signal,
          onLive: setLive,
          onPull: () => setPulled(true),
          onStep: next => {
            setStep(next)
            if (next === 'stopped') setRefused(true)
          },
        }))
        .then(veil => {
          if (cancel.signal.aborted) veil.stop()
          else engine.current = veil
        })
        .catch(() => { if (!cancel.signal.aborted) setFailed(true) })
    }, { rootMargin: '300px' })
    near.observe(host)
    return () => {
      cancel.abort()
      near.disconnect()
      engine.current?.stop()
      engine.current = null
      setLive(false)
      setStep('ready')
    }
  }, [mail, still])

  const toggle = () => {
    const next = !blocked
    wanted.current = next
    setTouched(true)
    setBlocked(next)
    engine.current?.block(next)
  }

  const replay = () => {
    setTouched(true)
    engine.current?.replay()
  }

  return (
    <div className="veil-scene">
      <div ref={stage} className="veil-stage" data-live={live} role="img" aria-label={text.scene}>
        <div className="veil-stage__poster" data-pose={pose} data-lang={lang} />
        <p className="veil-stage__hint" data-shown={live && refused && !pulled} aria-hidden>{text.hint}</p>
      </div>
      <p className="veil-status" aria-live={touched ? 'polite' : 'off'}>{text.steps[shown]}</p>
      <div className="veil-actions">
        <span className="veil-call" data-calling={shown === 'done' && !touched && !still}>
          <Button variant="secondary" action={blocked ? 'unblock' : 'block'} onClick={toggle}>
            {blocked ? text.unblock : text.block}
          </Button>
        </span>
        {!still && <Button variant="ghost" action="refresh" onClick={replay}>{text.replay}</Button>}
      </div>
      <p className="veil-note">{text.note}</p>
    </div>
  )
}
