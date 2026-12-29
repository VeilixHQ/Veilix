'use client'
import { useSyncExternalStore } from 'react'
import { ButtonLink } from '@/components/ui'
import { confirmLaunchList, joinLaunchList, leaveLaunchList } from '@/lib/api'
import { StatusBlock } from '@/components/content/StatusShell'
import { ConfirmCard, EmailConsentForm, LeaveCard } from '@/components/EmailList'
import { useLaunchSignup } from '@/components/useLaunchSignup'
import { T, type Lang } from '@/lib/translations'
import { readLinkToken } from '@/lib/linkToken'

function subscribeToUrl() {
  return () => {}
}

const readLeaveToken = () => readLinkToken('retrait', 'launch')
const readConfirmToken = () => readLinkToken('inscription', 'launch')

function noTokenOnServer() {
  return null
}

export function useLeaveToken() {
  return useSyncExternalStore(subscribeToUrl, readLeaveToken, noTokenOnServer)
}

export function LaunchLeaveCard({ lang, token }: { lang: Lang; token: string }) {
  return <LeaveCard token={token} text={T[lang].waitlist} leave={leaveLaunchList} />
}

export function LaunchWaitlist({ lang = 'fr' }: { lang?: Lang }) {
  const w = T[lang].waitlist
  const leaveToken = useLeaveToken()
  const confirmToken = useSyncExternalStore(subscribeToUrl, readConfirmToken, noTokenOnServer)
  const signup = useLaunchSignup(w, joinLaunchList)

  return (
    <>
      <StatusBlock title={w.title}>
        <p>{w.intro}</p>
      </StatusBlock>

      {leaveToken ? (
        <LaunchLeaveCard token={leaveToken} lang={lang} />
      ) : confirmToken ? (
        <ConfirmCard token={confirmToken} text={w} confirm={confirmLaunchList} />
      ) : signup.sent ? (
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

          <EmailConsentForm id="launch" lang={lang} text={w} signup={signup} />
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
