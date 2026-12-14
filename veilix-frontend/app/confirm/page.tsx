'use client'
import { useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button } from '@/components/Button'
import { confirmDestination } from '@/lib/api'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'

type Phase = 'idle' | 'confirming' | 'done' | 'error'
type Step = 'loading' | 'ready' | 'missing' | Exclude<Phase, 'idle'>

const TEXTS = {
  fr: {
    kicker: 'Adresse de destination',
    readyTitle: 'Confirmer cette adresse',
    readyText: "Une demande a été faite pour transférer les e-mails d'un alias Veilix vers votre adresse. Confirmez uniquement si vous êtes à l'origine de cette demande.",
    confirm: "Confirmer l'adresse",
    doneTitle: 'Adresse confirmée',
    doneText: 'Les e-mails reçus par vos alias seront désormais transférés vers cette adresse.',
    errorTitle: 'Lien non valide',
    errorText: 'Ce lien est invalide, expiré ou déjà utilisé. Demandez un nouvel e-mail de confirmation depuis votre tableau de bord.',
    missingText: "Ce lien est incomplet. Ouvrez le lien reçu par e-mail dans son intégralité.",
    home: "Retour à l'accueil",
    dashboard: 'Revenir à mes alias',
  },
  en: {
    kicker: 'Destination address',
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
  const t = T[lang]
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
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" hideNavLinks />

      <main id="contenu" className="wait-shell wait-shell--full">
        {step !== 'loading' && (
          <div role={step === 'error' || step === 'missing' ? 'alert' : 'status'} className="wait-card wait-card--center confirm-card">
            <div className="doc-eyebrow">{text.kicker}</div>
            <h1 className="ui-h2 confirm-card__title">{title}</h1>
            <p className="confirm-card__body">{body}</p>

            {(step === 'ready' || step === 'confirming') && (
              <Button variant="primary" size="lg" action="confirm" loading={step === 'confirming'} onClick={handleConfirm} block>
                {text.confirm}
              </Button>
            )}

            {(step === 'done' || step === 'error' || step === 'missing') && (
              <Link href={step === 'done' ? '/dashboard' : '/'} className="doc-strong-link">{step === 'done' ? text.dashboard : text.home}</Link>
            )}
          </div>
        )}
      </main>

      <SiteFooter t={t} />
    </div>
  )
}
