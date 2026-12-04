'use client'
import { useState, useSyncExternalStore } from 'react'
import { ButtonLink } from '@/components/Button'
import { DeleteButton, EmailSubmitField } from '@/components/ui'
import { leaveLaunchList } from '@/lib/api'
import { OPEN_DAY } from '@/lib/launch'
import { useLaunchSignup } from '@/components/useLaunchSignup'

const CARD: React.CSSProperties = { background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink-rgb),0.07)', borderRadius: 16, padding: 28 }
const NOTICE_TITLE: React.CSSProperties = { fontSize: 16, fontWeight: 700, marginBottom: 8 }
const NOTICE_TEXT: React.CSSProperties = { fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.7 }

const OFFERS = [
  'Essai gratuit de 14 jours, moyen de paiement requis',
  'Pro : 100 alias, dès 5,99 € par mois ou 53,88 € par an',
  'Pack de lancement : alias illimités, 82,80 € par an, limité à 100 exemplaires',
]

function subscribeToUrl() {
  return () => {}
}

function readLeaveToken() {
  return new URLSearchParams(window.location.search).get('retrait')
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
      <div style={{ ...CARD, textAlign: 'center' }} role="status">
        <p style={NOTICE_TITLE}>Vous avez quitté la liste d&apos;attente</p>
        <p style={NOTICE_TEXT}>Votre adresse a été effacée. Vous ne recevrez aucun message de notre part.</p>
      </div>
    )
  }

  return (
    <div style={{ ...CARD, textAlign: 'center' }}>
      <p style={NOTICE_TITLE}>Quitter la liste d&apos;attente</p>
      <p style={{ ...NOTICE_TEXT, marginBottom: 20 }}>Votre adresse sera effacée immédiatement et vous ne serez pas prévenu du lancement.</p>
      {state === 'error' && <p role="alert" style={{ fontSize: 13, color: 'var(--c-f87171)', marginBottom: 14 }}>Ce lien est invalide ou a déjà été utilisé.</p>}
      <DeleteButton label="Effacer mon adresse" openWidth={200} loading={state === 'sending'} onClick={leave} />
    </div>
  )
}

export function LaunchWaitlist() {
  const leaveToken = useSyncExternalStore(subscribeToUrl, readLeaveToken, noTokenOnServer)
  const { email, setEmail, website, setWebsite, accepted, setAccepted, sending, sent, error, canSubmit, emailInvalid, touchEmail, submit: handleSubmit } = useLaunchSignup()

  return (
    <>
      <div style={{ textAlign: 'center' }}>
        <div style={{ display: 'inline-flex', padding: '5px 14px', borderRadius: 100, background: 'rgba(var(--accent-rgb),0.08)', border: '1px solid rgba(var(--accent-rgb),0.2)', fontSize: 12, color: 'var(--c-a78bfa)', fontWeight: 600, marginBottom: 20 }}>
          Bêta publique le {OPEN_DAY.fr}
        </div>
        <h1 className="ui-h1" style={{ marginBottom: 12 }}>
          Être prévenu de l&apos;ouverture de Veilix
        </h1>
        <p style={{ fontSize: 14, color: 'var(--c-64748b)', lineHeight: 1.7, maxWidth: 420, margin: '0 auto' }}>
          Veilix ouvre à tous le {OPEN_DAY.fr} en bêta publique, avec un essai gratuit de 14 jours. Laissez votre adresse : nous vous écrirons ce jour-là, une seule fois, puis elle sera effacée.
        </p>
      </div>

      {leaveToken ? (
        <LeaveCard token={leaveToken} />
      ) : sent ? (
        <div style={{ ...CARD, textAlign: 'center' }} role="status">
          <p style={NOTICE_TITLE}>C&apos;est noté.</p>
          <p style={NOTICE_TEXT}>Un e-mail de confirmation vient de partir. Rendez-vous le {OPEN_DAY.fr}.</p>
        </div>
      ) : (
        <>
          <div style={{ padding: '16px 18px', borderRadius: 14, background: 'rgba(var(--accent-rgb),0.08)', border: '1px solid rgba(var(--accent-rgb),0.25)' }}>
            <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--c-c4b5fd)', marginBottom: 8 }}>Ce qui vous attend à l&apos;ouverture</p>
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, color: 'var(--c-a5a3c4)', lineHeight: 1.6 }}>
              {OFFERS.map(offer => <li key={offer}>{offer}</li>)}
            </ul>
          </div>

          <form onSubmit={handleSubmit} style={{ ...CARD, display: 'flex', flexDirection: 'column', gap: 18 }}>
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

            <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
              <label htmlFor="launch-website">Site web</label>
              <input id="launch-website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
            </div>

            <label htmlFor="launch-accept" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', fontSize: 13, color: 'var(--c-cbd5e1)', lineHeight: 1.5 }}>
              <input id="launch-accept" type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} style={{ marginTop: 3, accentColor: 'var(--ink)', width: 16, height: 16, flexShrink: 0 }} />
              <span>
                J&apos;accepte de recevoir un e-mail le jour de l&apos;ouverture de Veilix. Mon adresse est chiffrée et effacée après cet envoi (<a href="/confidentialite" target="_blank" rel="noopener" style={{ color: 'var(--c-a78bfa)' }}>confidentialité</a>).
              </span>
            </label>

            {error && <p id="launch-error" role="alert" style={{ fontSize: 13, color: 'var(--c-f87171)' }}>{error}</p>}

            {!canSubmit && !sending && <p id="launch-consent-note" className="launch-email__note">{accepted ? 'Saisissez une adresse e-mail valide pour continuer.' : 'Cochez la case ci-dessus pour activer le bouton « Être prévenu ».'}</p>}
          </form>

        </>
      )}

      {!leaveToken && (
        <div id="beta-privee" style={{ ...CARD, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'inline-flex', alignSelf: 'flex-start', padding: '4px 12px', borderRadius: 100, background: 'rgba(var(--accent-rgb),0.08)', border: '1px solid rgba(var(--accent-rgb),0.2)', fontSize: 11.5, color: 'var(--c-a78bfa)', fontWeight: 600 }}>
            Bêta privée · sur invitation
          </div>
          <p style={{ fontSize: 15, fontWeight: 700 }}>Vous êtes testeur de la bêta privée ?</p>
          <ol style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.6 }}>
            <li><strong style={{ color: 'var(--c-cbd5e1)' }}>1.</strong> Ouvrez le lien reçu avec votre invitation et laissez votre adresse.</li>
            <li><strong style={{ color: 'var(--c-cbd5e1)' }}>2.</strong> Votre code personnel arrive par e-mail (VEILIX-PRIV-…).</li>
            <li><strong style={{ color: 'var(--c-cbd5e1)' }}>3.</strong> Saisissez-le ici pour créer votre clé.</li>
          </ol>
          <ButtonLink href="/access?mode=code" variant="secondary" size="md" action="key" block>J&apos;ai mon code d&apos;accès</ButtonLink>
        </div>
      )}
    </>
  )
}
