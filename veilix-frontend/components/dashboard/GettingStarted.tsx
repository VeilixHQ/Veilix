'use client'
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui'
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
}

export function GettingStarted({ mailboxReady, aliases, creating, onCreate, onCopy }: GettingStartedProps) {
  const [hidden, setHidden] = useState(readHidden)
  const firstAlias = aliases.find(alias => alias.status === 'active') ?? aliases[0]
  const received = aliases.some(alias => (alias.forwarded_count ?? 0) > 0)
  const steps = [
    {
      title: 'Confirmer votre boîte de réception',
      text: 'Les e-mails reçus par vos alias y sont transférés. Les sites ne la voient jamais.',
      done: mailboxReady,
    },
    {
      title: 'Créer votre premier alias',
      text: 'Un clic suffit : l’adresse est générée et copiée dans le presse-papiers.',
      done: aliases.length > 0,
      action: <Button size="sm" action="generate" loading={creating} pendingLabel="Génération…" onClick={onCreate}>Créer mon premier alias</Button>,
    },
    {
      title: 'Recevoir un premier e-mail',
      text: 'Collez l’alias sur un site à la place de votre adresse. Cette étape se coche toute seule dès que le premier e-mail arrive.',
      done: received,
      action: firstAlias ? <Button size="sm" variant="secondary" action="copy" onClick={() => onCopy(firstAlias)}>Copier {aliases.length > 1 ? 'un alias' : 'mon alias'}</Button> : null,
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
          <h2 id="onboarding-title" className="ui-h3">Bien démarrer</h2>
          <p className="onboarding__progress"><span className="ui-num">{doneCount}</span> étape{doneCount > 1 ? 's' : ''} sur 3 terminée{doneCount > 1 ? 's' : ''}</p>
        </div>
        {aliases.length > 0 && <Button variant="ghost" size="sm" onClick={hide}>Masquer</Button>}
      </div>
      <div className="onboarding__bar" aria-hidden><span style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      <ol className="onboarding__steps">
        {steps.map((step, index) => (
          <li key={step.title} className="onboarding__step" data-state={step.done ? 'done' : index === current ? 'current' : 'todo'} aria-current={index === current ? 'step' : undefined}>
            <span className="onboarding__marker" aria-hidden>{step.done ? <Check strokeWidth={2.6} /> : index + 1}</span>
            <div className="onboarding__body">
              <p className="onboarding__title">
                {step.title}
                {step.done && <span className="sr-only"> (terminé)</span>}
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
