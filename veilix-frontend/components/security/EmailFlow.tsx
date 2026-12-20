import type { Ref } from 'react'
import { Check, Globe, Inbox, Mail, Send, Server } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { LogoMark } from '@/components/ui'
import './email-flow.css'

export type FlowStep = HomeText['journey']['steps'][number]

const ICONS = [
  <Globe key="sender" />,
  <Server key="receive" />,
  <LogoMark key="relay" size={22} />,
  <Send key="deliver" />,
  <Inbox key="inbox" />,
]

const RELAY = 2

type Props = {
  steps: readonly FlowStep[]
  label: string
  detailed?: boolean
  reached?: number
  moving?: number
  animated?: boolean
  trackRef?: Ref<HTMLOListElement>
}

export function EmailFlow({ steps, label, detailed = false, reached, moving = -1, animated = false, trackRef }: Props) {
  const last = steps.length - 1
  const lit = reached ?? last
  return (
    <div className="journey__flow">
      <ol ref={trackRef} className="journey__track" aria-label={label} data-detailed={detailed ? 'true' : undefined}>
        {steps.map((step, i) => (
          <li key={step.who} className="journey__step" data-lit={i <= lit ? 'true' : 'false'} data-relay={i === RELAY ? 'true' : undefined}>
            <span className="journey__node" aria-hidden>{ICONS[i]}</span>
            {i < last && (
              <span className="journey__link" aria-hidden data-filled={lit > i ? 'true' : 'false'} data-moving={moving === i ? 'true' : 'false'}>
                <span className="journey__line" />
                <svg className="journey__arrow" viewBox="0 0 12 12" focusable="false"><path d="M4 1.5 8.5 6 4 10.5" /></svg>
                {animated && <span className="journey__env"><Mail /></span>}
              </span>
            )}
            <div className="journey__text">
              <div className="journey__head">
                <span className="journey__num" aria-hidden>{i + 1}</span>
                <strong className="journey__who">{step.who}</strong>
              </div>
              <span className="journey__where">{step.where}</span>
              <p className="journey__fact">{step.fact}</p>
              {detailed && step.detail && <p className="journey__detail">{step.detail}</p>}
              {detailed && step.checks.length > 0 && (
                <ul className="journey__checks">
                  {step.checks.map(check => <li key={check}><Check aria-hidden />{check}</li>)}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
