'use client'
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import type { Alias } from './types'

const STORAGE_KEY = 'veilix.onboarding.hidden'

function readHidden() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

type GettingStartedProps = {
  mailboxReady: boolean
  aliases: Alias[]
  creating: boolean
  onCreate: () => void
  onCopy: (alias: Alias) => void
  lang?: Lang
}

export function GettingStarted({ mailboxReady, aliases, creating, onCreate, onCopy, lang = 'fr' }: GettingStartedProps) {
  const text = APP[lang].onboarding
  const [hidden, setHidden] = useState(readHidden)
  const firstAlias = aliases.find(alias => alias.status === 'active') ?? aliases[0]
  const received = aliases.some(alias => (alias.forwarded_count ?? 0) > 0)
  const steps = [
    {
      title: text.mailboxTitle,
      text: text.mailboxText,
      done: mailboxReady,
    },
    {
      title: text.aliasTitle,
      text: text.aliasText,
      done: aliases.length > 0,
      action: <Button size="sm" action="generate" loading={creating} pendingLabel={APP[lang].common.generating} onClick={onCreate}>{text.aliasAction}</Button>,
    },
    {
      title: text.mailTitle,
      text: text.mailText,
      done: received,
      action: firstAlias ? <Button size="sm" variant="secondary" action="copy" onClick={() => onCopy(firstAlias)}>{text.copy(aliases.length > 1)}</Button> : null,
    },
  ]
  const doneCount = steps.filter(step => step.done).length
  const current = steps.findIndex(step => !step.done)

  if (current === -1 || (hidden && aliases.length > 0)) return null

  function hide() {
    setHidden(true)
    try {
      window.localStorage.setItem(STORAGE_KEY, '1')
    } catch {
    }
  }

  return (
    <section className="onboarding" aria-labelledby="onboarding-title">
      <div className="onboarding__head">
        <div>
          <h2 id="onboarding-title" className="ui-h3">{text.title}</h2>
          <p className="onboarding__progress"><span className="ui-num">{doneCount}</span>{text.progress(doneCount)}</p>
        </div>
        {aliases.length > 0 && <Button variant="ghost" size="sm" onClick={hide}>{text.hide}</Button>}
      </div>
      <div className="onboarding__bar" aria-hidden><span style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      <ol className="onboarding__steps">
        {steps.map((step, index) => (
          <li key={step.title} className="onboarding__step" data-state={step.done ? 'done' : index === current ? 'current' : 'todo'} aria-current={index === current ? 'step' : undefined}>
            <span className="onboarding__marker" aria-hidden>{step.done ? <Check strokeWidth={2.6} /> : index + 1}</span>
            <div className="onboarding__body">
              <p className="onboarding__title">
                {step.title}
                {step.done && <span className="sr-only">{text.done}</span>}
              </p>
              {index === current && <p className="onboarding__text">{step.text}</p>}
              {index === current && step.action && <div className="onboarding__action">{step.action}</div>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
