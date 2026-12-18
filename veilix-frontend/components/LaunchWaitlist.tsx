'use client'
import { useState, useSyncExternalStore } from 'react'
import { Button, ButtonLink } from '@/components/Button'
import { Checkbox, DeleteButton, EmailSubmitField } from '@/components/ui'
import { confirmLaunchList, leaveLaunchList } from '@/lib/api'
import { OPEN_DAY } from '@/lib/launch'
import { useLaunchSignup } from '@/components/useLaunchSignup'
import { T, type Lang } from '@/lib/translations'

const OFFERS = [
  'Essai gratuit de 14 jours, moyen de paiement requis',
  'Pro : 100 alias, 4,50 € par mois ou 36 € par an',
  'Pack de lancement : alias illimités, 49 € par an, limité à 100 exemplaires',
]

function subscribeToUrl() {
  return () => {}
}

function readLeaveToken() {
  return new URLSearchParams(window.location.search).get('retrait')
}

function readConfirmToken() {
  return new URLSearchParams(window.location.search).get('inscription')
}

function noTokenOnServer() {
  return null
}

function LeaveCard({ token }: { token: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')

  async function leave() {
    setState('sending')
    try {
      await leaveLaunchList(token)
      setState('done')
    } catch {
      setState('error')
    }
  }

  if (state === 'done') {
    return (
      <div className="wait-card wait-card--center" role="status">
        <p className="wait-card__title">Vous avez quitté la liste d&apos;attente</p>
        <p className="wait-card__text">Votre adresse a été effacée. Vous ne recevrez aucun message de notre part.</p>
      </div>
    )
  }

  return (
    <div className="wait-card wait-card--center">
      <p className="wait-card__title">Quitter la liste d&apos;attente</p>
      <p className="wait-card__text wait-card__text--spaced">Votre adresse sera effacée immédiatement et vous ne serez pas prévenu du lancement.</p>
      {state === 'error' && <p role="alert" className="wait-error wait-error--spaced">Ce lien est invalide ou a déjà été utilisé.</p>}
      <DeleteButton label="Effacer mon adresse" openWidth={200} loading={state === 'sending'} onClick={leave} />
    </div>
  )
}

function ConfirmCard({ token, lang }: { token: string; lang: Lang }) {
  const w = T[lang].waitlist
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')

  async function confirm() {
    setState('sending')
    try {
      await confirmLaunchList(token)
      setState('done')
    } catch {
      setState('error')
    }
  }

  if (state === 'done') {
    return (
      <div className="wait-card wait-card--center" role="status">
        <p className="wait-card__title">{w.confirmedTitle}</p>
        <p className="wait-card__text">{w.confirmedText}</p>
      </div>
    )
  }

  return (
    <div className="wait-card wait-card--center">
      <p className="wait-card__title">{w.confirmTitle}</p>
      <p className="wait-card__text wait-card__text--spaced">{w.confirmText}</p>
      {state === 'error' && <p role="alert" className="wait-error wait-error--spaced">{w.confirmFailed}</p>}
      <Button variant="primary" size="lg" action="confirm" loading={state === 'sending'} onClick={confirm}>
        {state === 'sending' ? w.confirmPending : w.confirmBtn}
      </Button>
    </div>
  )
}

export function LaunchWaitlist({ lang = 'fr' }: { lang?: Lang }) {
  const w = T[lang].waitlist
  const leaveToken = useSyncExternalStore(subscribeToUrl, readLeaveToken, noTokenOnServer)
  const confirmToken = useSyncExternalStore(subscribeToUrl, readConfirmToken, noTokenOnServer)
  const { email, setEmail, website, setWebsite, accepted, setAccepted, sending, sent, error, canSubmit, emailInvalid, touchEmail, submit: handleSubmit } = useLaunchSignup()

  return (
    <>
      <div className="wait-head">
        <span className="ui-tag">Bêta publique le {OPEN_DAY.fr}</span>
        <h1 className="ui-h1">Être prévenu de l&apos;ouverture de Veilix</h1>
        <p>
          Veilix ouvre à tous le {OPEN_DAY.fr} en bêta publique, avec un essai gratuit de 14 jours. Laissez votre adresse : nous vous écrirons ce jour-là, une seule fois, puis elle sera effacée.
        </p>
      </div>

      {leaveToken ? (
        <LeaveCard token={leaveToken} />
      ) : confirmToken ? (
        <ConfirmCard token={confirmToken} lang={lang} />
      ) : sent ? (
        <div className="wait-card wait-card--center" role="status">
          <p className="wait-card__title">{w.checkInboxTitle}</p>
          <p className="wait-card__text">{w.checkInboxText}</p>
        </div>
      ) : (
        <>
          <div className="wait-offers">
            <p className="wait-offers__title">Ce qui vous attend à l&apos;ouverture</p>
            <ul>
              {OFFERS.map(offer => <li key={offer}>{offer}</li>)}
            </ul>
          </div>

          <form onSubmit={handleSubmit} className="wait-card wait-form">
            <div className="launch-email">
              <label htmlFor="launch-email" className="launch-email__label">Votre adresse e-mail</label>
              <EmailSubmitField
                id="launch-email"
                label="Votre adresse e-mail"
                value={email}
                onChange={setEmail}
                onBlur={touchEmail}
                submitLabel="Être prévenu"
                pendingLabel="Envoi…"
                sending={sending}
                canSubmit={canSubmit}
                invalid={emailInvalid || !!error}
                describedBy={error ? 'launch-error' : emailInvalid ? 'launch-hint' : 'launch-consent-note'}
              />
              {emailInvalid && !error && <p id="launch-hint" className="launch-email__hint">Vérifiez l&apos;adresse : elle doit ressembler à nom@exemple.fr.</p>}
            </div>

            <div aria-hidden="true" className="wait-trap">
              <label htmlFor="launch-website">Site web</label>
              <input id="launch-website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
            </div>

            <Checkbox id="launch-accept" checked={accepted} onChange={e => setAccepted(e.target.checked)}>
              J&apos;accepte de recevoir un e-mail le jour de l&apos;ouverture de Veilix. Mon adresse est chiffrée et effacée après cet envoi (<a href="/confidentialite" target="_blank" rel="noopener" className="ui-link">confidentialité</a>).
            </Checkbox>

            {error && <p id="launch-error" role="alert" className="wait-error">{error}</p>}

            {!canSubmit && !sending && <p id="launch-consent-note" className="launch-email__note">{accepted ? 'Saisissez une adresse e-mail valide pour continuer.' : 'Cochez la case ci-dessus pour activer le bouton « Être prévenu ».'}</p>}
          </form>

        </>
      )}

      {!leaveToken && !confirmToken && (
        <div id="beta-privee" className="wait-card wait-private">
          <span className="ui-tag ui-tag--outline">Bêta privée, sur invitation</span>
          <p className="wait-card__title">Vous êtes testeur de la bêta privée ?</p>
          <ol className="wait-steps">
            <li>Ouvrez le lien reçu avec votre invitation et laissez votre adresse.</li>
            <li>Votre code personnel arrive par e-mail (VEILIX-PRIV-…).</li>
            <li>Saisissez-le ici pour créer votre clé.</li>
          </ol>
          <ButtonLink href="/access?mode=code" variant="secondary" size="md" action="key" block>J&apos;ai mon code d&apos;accès</ButtonLink>
        </div>
      )}
    </>
  )
}
