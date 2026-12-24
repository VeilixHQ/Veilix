'use client'
import { useState, type ReactNode } from 'react'
import { Button, Checkbox, DeleteButton, EmailSubmitField } from '@/components/ui'
import type { useLaunchSignup } from '@/components/useLaunchSignup'
import { ApiError } from '@/lib/api'
import { localizedHref } from '@/lib/i18n-routes'
import { T, type Lang } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'

type ListText = Record<
  | 'confirmTitle' | 'confirmText' | 'confirmBtn' | 'confirmPending' | 'confirmedTitle' | 'confirmedText' | 'confirmFailed'
  | 'leaveTitle' | 'leaveText' | 'leaveBtn' | 'leaveError' | 'leaveDoneTitle' | 'leaveDoneText'
  | 'emailLabel' | 'submit' | 'pending' | 'hint' | 'website' | 'consentBefore' | 'consentLink' | 'consentAfter' | 'noteEmail' | 'noteConsent' | 'tooMany' | 'unreachable', string>

type Failure = 'invalid' | 'tooMany' | 'unreachable'

function failureOf(error: unknown): Failure {
  if (error instanceof ApiError && error.status === 429) return 'tooMany'
  return error instanceof ApiError && (error.status === 404 || error.status === 422) ? 'invalid' : 'unreachable'
}

export function LeaveCard({ token, text: w, leave: request }: { token: string; text: ListText; leave: (token: string) => Promise<unknown> }) {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | Failure>('idle')

  async function leave() {
    setState('sending')
    try {
      await request(token)
      setState('done')
    } catch (error) {
      setState(failureOf(error))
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

  const failure = state === 'invalid' ? w.leaveError : state === 'tooMany' || state === 'unreachable' ? w[state] : ''

  return (
    <div className="wait-card wait-card--center">
      <p className="wait-card__title">{w.leaveTitle}</p>
      <p className="wait-card__text wait-card__text--spaced">{w.leaveText}</p>
      {failure && <p role="alert" className="wait-error wait-error--spaced">{failure}</p>}
      <DeleteButton label={w.leaveBtn} openWidth={200} loading={state === 'sending'} onClick={leave} />
    </div>
  )
}

export function ConfirmCard({ token, text: w, confirm: request, again }: { token: string; text: ListText; confirm: (token: string) => Promise<unknown>; again?: ReactNode }) {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | Failure>('idle')

  async function confirm() {
    setState('sending')
    try {
      await request(token)
      setState('done')
    } catch (error) {
      setState(failureOf(error))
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

  if (state === 'invalid' && again) {
    return (
      <>
        <p role="alert" className="wait-error wait-error--spaced">{w.confirmFailed}</p>
        {again}
      </>
    )
  }

  const failure = state === 'invalid' ? w.confirmFailed : state === 'tooMany' || state === 'unreachable' ? w[state] : ''

  return (
    <div className="wait-card wait-card--center">
      <p className="wait-card__title">{w.confirmTitle}</p>
      <p className="wait-card__text wait-card__text--spaced">{w.confirmText}</p>
      {failure && <p role="alert" className="wait-error wait-error--spaced">{failure}</p>}
      <Button variant="primary" size="lg" action="confirm" loading={state === 'sending'} onClick={confirm}>
        {state === 'sending' ? w.confirmPending : w.confirmBtn}
      </Button>
    </div>
  )
}

type FormProps = { id: string; lang: Lang; text: ListText; signup: ReturnType<typeof useLaunchSignup> }

export function EmailConsentForm({ id, lang, text: w, signup }: FormProps) {
  const { email, setEmail, website, setWebsite, accepted, setAccepted, sending, error, canSubmit, emailInvalid, touchEmail, submit } = signup
  return (
    <form onSubmit={submit} className="wait-card wait-form">
      <div className="launch-email">
        <label htmlFor={`${id}-email`} className="launch-email__label">{w.emailLabel}</label>
        <EmailSubmitField
          id={`${id}-email`}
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
          describedBy={error ? `${id}-error` : emailInvalid ? `${id}-hint` : `${id}-consent-note`}
        />
        {emailInvalid && !error && <p id={`${id}-hint`} className="launch-email__hint">{w.hint}</p>}
      </div>

      <div aria-hidden="true" className="wait-trap">
        <label htmlFor={`${id}-website`}>{w.website}</label>
        <input id={`${id}-website`} type="text" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
      </div>

      <Checkbox id={`${id}-accept`} checked={accepted} onChange={e => setAccepted(e.target.checked)}>
        {w.consentBefore}<a href={localizedHref('/confidentialite', lang)} target="_blank" rel="noopener" className="ui-link">{w.consentLink}<span className="sr-only"> ({T[lang].footerNewTab})</span></a>{w.consentAfter}
      </Checkbox>

      {error && <p id={`${id}-error`} role="alert" className="wait-error">{error}</p>}

      {!canSubmit && !sending && <p id={`${id}-consent-note`} className="launch-email__note">{accepted ? w.noteEmail : w.noteConsent}</p>}
    </form>
  )
}
