'use client'
import { useState, useSyncExternalStore } from 'react'
import { StatusShell, StatusBlock } from '@/components/content/StatusShell'
import { Button, ButtonLink } from '@/components/ui'
import { confirmDestination } from '@/lib/api'
import { useLang } from '@/hooks/useLang'

type Phase = 'idle' | 'confirming' | 'done' | 'error'
type Step = 'loading' | 'ready' | 'missing' | Exclude<Phase, 'idle'>

const TEXTS = {
  fr: {
    readyTitle: 'Confirmer cette adresse',
    readyText: 'Une demande a été faite pour transférer les e-mails d’un alias Veilix vers votre adresse. Confirmez uniquement si vous êtes à l’origine de cette demande.',
    confirm: 'Confirmer l’adresse',
    doneTitle: 'Adresse confirmée',
    doneText: 'Les e-mails reçus par vos alias seront désormais transférés vers cette adresse.',
    errorTitle: 'Lien non valide',
    errorText: 'Ce lien est invalide, expiré ou déjà utilisé. Demandez un nouvel e-mail de confirmation depuis votre tableau de bord.',
    missingText: 'Ce lien est incomplet. Ouvrez le lien reçu par e-mail dans son intégralité.',
    home: 'Retour à l’accueil',
    dashboard: 'Revenir à mes alias',
  },
  en: {
    readyTitle: 'Confirm this address',
    readyText: 'A request was made to forward emails from a Veilix alias to your address. Confirm only if you made this request.',
    confirm: 'Confirm address',
    doneTitle: 'Address confirmed',
    doneText: 'Emails received by your aliases will now be forwarded to this address.',
    errorTitle: 'Invalid link',
    errorText: 'This link is invalid, expired or already used. Request a new confirmation email from your dashboard.',
    missingText: 'This link is incomplete. Open the full link you received by email.',
    home: 'Back to home',
    dashboard: 'Back to my aliases',
  },
}

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function readHash(): string {
  return window.location.hash
}

function readServerHash(): null {
  return null
}

export default function ConfirmDestination() {
  const [lang, setLang] = useLang()
  const text = TEXTS[lang]
  const [phase, setPhase] = useState<Phase>('idle')
  const hash = useSyncExternalStore<string | null>(subscribeToHash, readHash, readServerHash)
  const token = hash === null ? '' : new URLSearchParams(hash.replace(/^#/, '')).get('token') || ''
  const step: Step = phase !== 'idle' ? phase : hash === null ? 'loading' : token ? 'ready' : 'missing'

  async function handleConfirm() {
    setPhase('confirming')
    try {
      const ok = await confirmDestination(token)
      if (ok) {
        window.history.replaceState(null, '', window.location.pathname)
      }
      setPhase(ok ? 'done' : 'error')
    } catch {
      setPhase('error')
    }
  }

  const title =
    step === 'done' ? text.doneTitle :
    step === 'error' || step === 'missing' ? text.errorTitle :
    text.readyTitle

  const body =
    step === 'done' ? text.doneText :
    step === 'error' ? text.errorText :
    step === 'missing' ? text.missingText :
    text.readyText

  return (
    <StatusShell lang={lang} setLang={setLang}>
      {step !== 'loading' && (
        <StatusBlock
          role={step === 'error' || step === 'missing' ? 'alert' : 'status'}
          title={title}
          actions={
            step === 'ready' || step === 'confirming'
              ? <Button variant="primary" size="lg" action="confirm" loading={step === 'confirming'} onClick={handleConfirm}>{text.confirm}</Button>
              : <ButtonLink href={step === 'done' ? '/dashboard' : '/'} size="lg">{step === 'done' ? text.dashboard : text.home}</ButtonLink>
          }
        >
          <p>{body}</p>
        </StatusBlock>
      )}
    </StatusShell>
  )
}
