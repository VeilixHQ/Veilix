'use client'
import { EmailConsentForm } from '@/components/EmailList'
import { useLaunchSignup } from '@/components/useLaunchSignup'
import { joinInterestList } from '@/lib/api'
import { T, type Lang } from '@/lib/translations'

export function UndecidedForm({ lang }: { lang: Lang }) {
  const w = T[lang].undecided
  const signup = useLaunchSignup(w, joinInterestList)
  if (signup.sent) {
    return (
      <div className="wait-card wait-card--center" role="status">
        <p className="wait-card__title">{w.checkInboxTitle}</p>
        <p className="wait-card__text">{w.checkInboxText}</p>
      </div>
    )
  }
  return <EmailConsentForm id="undecided" lang={lang} text={w} signup={signup} />
}
