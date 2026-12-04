'use client'
import { useId } from 'react'
import { ButtonLink, EmailSubmitField } from '@/components/ui'
import { useLaunchSignup } from '@/components/useLaunchSignup'
import { OPEN_DAY, startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'

export function InlineWaitlist({ pitch }: { pitch?: string }) {
  const signupOpen = useSignupOpen()
  const id = useId()
  const signup = useLaunchSignup()

  if (signupOpen) {
    return (
      <div className="inline-waitlist">
        <p>{pitch ?? 'Un alias par site : votre adresse personnelle reste privée, et vous coupez celui qui fuite.'} Essai gratuit de 14 jours, moyen de paiement requis.</p>
        <ButtonLink href={startHref(signupOpen)}>Essayer 14 jours</ButtonLink>
      </div>
    )
  }

  if (signup.sent) {
    return (
      <div className="inline-waitlist" role="status">
        <p><strong>C&apos;est noté.</strong> Un e-mail de confirmation vient de partir. Rendez-vous le {OPEN_DAY.fr}.</p>
      </div>
    )
  }

  return (
    <form className="inline-waitlist" onSubmit={signup.submit}>
      <p>{pitch ?? 'Un alias par site : votre adresse personnelle reste privée, et vous coupez celui qui fuite.'} Veilix ouvre à tous le {OPEN_DAY.fr} en bêta publique, avec 14 jours d&apos;essai gratuit : laissez votre adresse pour être prévenu, une seule fois.</p>
      <EmailSubmitField
        id={`${id}-email`}
        label="Votre adresse e-mail"
        value={signup.email}
        onChange={signup.setEmail}
        onBlur={signup.touchEmail}
        submitLabel="Être prévenu"
        pendingLabel="Envoi…"
        sending={signup.sending}
        canSubmit={signup.canSubmit}
        invalid={signup.emailInvalid || !!signup.error}
        describedBy={signup.error ? `${id}-error` : signup.emailInvalid ? `${id}-hint` : undefined}
      />
      {signup.emailInvalid && !signup.error && <p id={`${id}-hint`} className="inline-waitlist-hint">Vérifiez l&apos;adresse : elle doit ressembler à nom@exemple.fr.</p>}
      <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
        <label htmlFor={`${id}-website`}>Site web</label>
        <input id={`${id}-website`} type="text" tabIndex={-1} autoComplete="off" value={signup.website} onChange={e => signup.setWebsite(e.target.value)} />
      </div>
      <label htmlFor={`${id}-accept`} className="inline-waitlist-consent">
        <input id={`${id}-accept`} type="checkbox" checked={signup.accepted} onChange={e => signup.setAccepted(e.target.checked)} />
        <span>J&apos;accepte de recevoir un e-mail le jour de l&apos;ouverture. Mon adresse est chiffrée, puis effacée après cet envoi (<a href="/confidentialite" target="_blank" rel="noopener">confidentialité</a>).</span>
      </label>
      {signup.error && <p id={`${id}-error`} role="alert" className="inline-waitlist-error">{signup.error}</p>}
    </form>
  )
}
