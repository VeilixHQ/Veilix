'use client'
import { useState, useSyncExternalStore } from 'react'
import { Button, ButtonLink, Checkbox, DeleteButton, EmailSubmitField } from '@/components/ui'
import { confirmLaunchList, leaveLaunchList } from '@/lib/api'
import { StatusBlock } from '@/components/content/StatusShell'
import { useLaunchSignup } from '@/components/useLaunchSignup'
import { T, type Lang } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { localizedHref } from '@/lib/i18n-routes'

function subscribeToUrl() {
  return () => {}
}

const captured: { retrait: string | null; inscription: string | null } = { retrait: null, inscription: null }

function readLinkToken(name: 'retrait' | 'inscription') {
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const query = new URLSearchParams(window.location.search)
  const fresh = fragment.get(name) ?? query.get(name)
  if (fresh) {
    captured[name] = fresh
    fragment.delete(name)
    query.delete(name)
    const rest = `${query.size ? `?${query}` : ''}${fragment.size ? `#${fragment}` : ''}`
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest}`)
  }
  return captured[name]
}

function readLeaveToken() {
  return readLinkToken('retrait')
}

function readConfirmToken() {
  return readLinkToken('inscription')
}

function noTokenOnServer() {
  return null
}

function LeaveCard({ token, lang }: { token: string; lang: Lang }) {
  const w = T[lang].waitlist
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
        <p className="wait-card__title">{w.leaveDoneTitle}</p>
        <p className="wait-card__text">{w.leaveDoneText}</p>
      </div>
    )
  }

  return (
    <div className="wait-card wait-card--center">
      <p className="wait-card__title">{w.leaveTitle}</p>
      <p className="wait-card__text wait-card__text--spaced">{w.leaveText}</p>
      {state === 'error' && <p role="alert" className="wait-error wait-error--spaced">{w.leaveError}</p>}
      <DeleteButton label={w.leaveBtn} openWidth={200} loading={state === 'sending'} onClick={leave} />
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
  const { email, setEmail, website, setWebsite, accepted, setAccepted, sending, sent, error, canSubmit, emailInvalid, touchEmail, submit: handleSubmit } = useLaunchSignup(w)

  return (
    <>
      <StatusBlock title={w.title}>
        <p>{w.intro}</p>
      </StatusBlock>

      {leaveToken ? (
        <LeaveCard token={leaveToken} lang={lang} />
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
            <p className="wait-offers__title">{w.offersTitle}</p>
            <ul>
              {w.offers.map(offer => <li key={offer}>{offer}</li>)}
            </ul>
          </div>

          <form onSubmit={handleSubmit} className="wait-card wait-form">
            <div className="launch-email">
              <label htmlFor="launch-email" className="launch-email__label">{w.emailLabel}</label>
              <EmailSubmitField
                id="launch-email"
                label={w.emailLabel}
                placeholder={PT[lang].beta.emailPlaceholder}
                value={email}
                onChange={setEmail}
                onBlur={touchEmail}
                submitLabel={w.submit}
                pendingLabel={w.pending}
                sending={sending}
                canSubmit={canSubmit}
                invalid={emailInvalid || !!error}
                describedBy={error ? 'launch-error' : emailInvalid ? 'launch-hint' : 'launch-consent-note'}
              />
              {emailInvalid && !error && <p id="launch-hint" className="launch-email__hint">{w.hint}</p>}
            </div>

            <div aria-hidden="true" className="wait-trap">
              <label htmlFor="launch-website">{w.website}</label>
              <input id="launch-website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
            </div>

            <Checkbox id="launch-accept" checked={accepted} onChange={e => setAccepted(e.target.checked)}>
              {w.consentBefore}<a href={localizedHref('/confidentialite', lang)} target="_blank" rel="noopener" className="ui-link">{w.consentLink}<span className="sr-only"> ({T[lang].footerNewTab})</span></a>{w.consentAfter}
            </Checkbox>

            {error && <p id="launch-error" role="alert" className="wait-error">{error}</p>}

            {!canSubmit && !sending && <p id="launch-consent-note" className="launch-email__note">{accepted ? w.noteEmail : w.noteConsent}</p>}
          </form>

        </>
      )}

      {!leaveToken && !confirmToken && (
        <div id="beta-privee" className="wait-card wait-private">
          <p className="wait-card__title">{w.privateTitle}</p>
          <ol className="wait-steps">
            {w.privateSteps.map(step => <li key={step}>{step}</li>)}
          </ol>
          <ButtonLink href="/access?mode=code" variant="secondary" size="md" action="key" block>{w.privateCta}</ButtonLink>
        </div>
      )}
    </>
  )
}
