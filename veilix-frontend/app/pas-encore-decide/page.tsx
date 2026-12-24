'use client'
import { useSyncExternalStore } from 'react'
import { ConfirmCard, LeaveCard } from '@/components/EmailList'
import { UndecidedForm } from '@/components/UndecidedForm'
import { StatusBlock, StatusShell } from '@/components/content/StatusShell'
import { ButtonLink } from '@/components/ui'
import { useLang } from '@/hooks/useLang'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { confirmInterestList, leaveInterestList } from '@/lib/api'
import { localizedHref } from '@/lib/i18n-routes'
import { readLinkToken } from '@/lib/linkToken'
import { T } from '@/lib/translations'

const subscribe = () => () => {}
const readLeaveToken = () => readLinkToken('retrait', 'interest')
const readConfirmToken = () => readLinkToken('inscription', 'interest')
const noToken = () => null

export default function UndecidedPage() {
  const [lang, setLang] = useLang()
  const signupOpen = useSignupOpen()
  const leaveToken = useSyncExternalStore(subscribe, readLeaveToken, noToken)
  const confirmToken = useSyncExternalStore(subscribe, readConfirmToken, noToken)
  const w = T[lang].undecided
  const waiting = !leaveToken && !confirmToken && !signupOpen
  return (
    <StatusShell lang={lang} setLang={setLang}>
      <StatusBlock title={w.title} actions={waiting ? <ButtonLink href={localizedHref('/beta', lang)} size="lg">{T[lang].waitlist.cta}</ButtonLink> : undefined}>
        <p>{waiting ? w.notOpen : w.intro}</p>
      </StatusBlock>
      {leaveToken ? (
        <LeaveCard token={leaveToken} text={w} leave={leaveInterestList} />
      ) : confirmToken ? (
        <ConfirmCard token={confirmToken} text={w} confirm={confirmInterestList} again={signupOpen ? <UndecidedForm lang={lang} /> : undefined} />
      ) : signupOpen ? (
        <UndecidedForm lang={lang} />
      ) : null}
    </StatusShell>
  )
}
