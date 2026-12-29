'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { StatusShell, StatusBlock } from '@/components/content/StatusShell'
import { LaunchLeaveCard, LaunchWaitlist, useLeaveToken } from '@/components/LaunchWaitlist'
import { Button, ButtonLink } from '@/components/ui'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { Input } from '@/components/Input'
import { Checkbox } from '@/components/ui'
import { ApiError, BetaPublicStatus, getBetaStatus, joinBeta } from '@/lib/api'
import { BETA_RIGHTS, BETA_RIGHTS_EN, BETA_TERMS, BETA_TERMS_EN, EMAIL_PATTERN, betaRhythm, betaView, formatDate, formatLastDay, isPast } from '@/lib/beta'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { PAGE_FORMATS } from '@/lib/formats-pages'
import { useLang } from '@/hooks/useLang'
import { localizedHref } from '@/lib/i18n-routes'

function subscribeToUrl(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

function readInvitation() {
  return new URLSearchParams(window.location.hash.slice(1)).get('invitation') ?? new URLSearchParams(window.location.search).get('invitation')
}

function noInvitationOnServer() {
  return null
}


export default function BetaPage() {
  const invitation = useSyncExternalStore(subscribeToUrl, readInvitation, noInvitationOnServer)
  const isPrivate = Boolean(invitation)
  const signupOpen = useSignupOpen()
  const leaveToken = useLeaveToken()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const b = PT[lang].beta
  const bf = PAGE_FORMATS[lang].beta

  const [status, setStatus] = useState<BetaPublicStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isPrivate) return
    getBetaStatus().then(setStatus).catch(() => setFailed(true))
  }, [isPrivate])

  const view = betaView(status, failed, isPrivate)
  const shown = isPrivate ? 'private' : view === 'form' || view === 'closed' ? 'public' : null
  const phase = shown && status ? status[shown] : null
  const showPrivate = isPrivate && (!signupOpen || (view === 'form' && !isPast(phase?.signups_close_at ?? null)))
  const launchLine = status?.public_beta_at && !isPast(status.public_beta_at)
    ? bf.launchPublic(formatDate(status.public_beta_at, lang))
    : status?.launch_at && !isPast(status.launch_at)
    ? bf.launchOfficial(formatDate(status.launch_at, lang))
    : b.launchThanks
  const canSubmit = view === 'form' && accepted && EMAIL_PATTERN.test(email.trim())
  const codeAside = (
    <p className="wait-aside">
      {b.alreadyCode} <Link href="/access?mode=code" className="ui-link">{b.createKey}</Link>
    </p>
  )

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSending(true)
    setError('')
    try {
      await joinBeta(email.trim(), invitation, website)
      setSent(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(b.tooMany)
      } else if (err instanceof ApiError && (err.status === 403 || err.status === 409 || err.status === 400)) {
        setError(err.message)
      } else {
        setError(b.unreachable)
      }
    } finally {
      setSending(false)
    }
  }

  function privateContent() {
    if (sent) {
      return (
        <StatusBlock role="status" title={b.sentTitle} actions={<ButtonLink href="/access?mode=code" size="lg" action="key">{b.haveCode}</ButtonLink>}>
          <p>{b.sentText}</p>
        </StatusBlock>
      )
    }
    if (view === 'loading') return <StatusBlock role="status" title={b.loading} />
    if (view === 'unavailable') return <StatusBlock role="alert" title={b.unavailableTitle}><p>{b.unavailableText}</p></StatusBlock>
    if (view === 'invitation') return <StatusBlock title={b.invitationTitle}><p>{b.invitationText}</p>{codeAside}</StatusBlock>
    if (view === 'paused') return <StatusBlock title={b.pausedTitle}><p>{launchLine}</p></StatusBlock>
    if (view === 'upcoming') return <StatusBlock title={bf.upcomingTitle(shown ?? 'private', formatDate(phase?.opens_at ?? null, lang))}><p>{b.upcomingText}</p>{offers}</StatusBlock>
    if (view === 'closed') return <StatusBlock title={bf.closedTitle(shown ?? 'private')}><p>{launchLine}</p></StatusBlock>
    return (
      <>
        <StatusBlock title={b.title}>
          <p>{isPrivate ? b.introPrivate : b.introPublic}</p>
          {dates}
        </StatusBlock>
        {offers}
        <form onSubmit={handleSubmit} className="wait-card wait-form">
          <Input
            id="beta-email"
            type="email"
            label={b.emailLabel}
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder={b.emailPlaceholder}
            autoComplete="email"
            required
          />

          <div aria-hidden="true" className="wait-trap">
            <label htmlFor="beta-website">{b.website}</label>
            <input id="beta-website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
          </div>

          <div>
            <p id="beta-terms-title" className="wait-terms__title">{b.termsTitle}</p>
            <div className="wait-terms" tabIndex={0} role="region" aria-labelledby="beta-terms-title">
              <p>{lang === 'en' ? BETA_TERMS_EN : BETA_TERMS}</p>
              <p>{betaRhythm(isPrivate ? 'private' : 'public', lang)}</p>
              <p>{lang === 'en' ? BETA_RIGHTS_EN : BETA_RIGHTS}</p>
              <p>{b.emailUse}</p>
            </div>
          </div>

          <Checkbox id="beta-accept" checked={accepted} onChange={e => setAccepted(e.target.checked)}>
            {b.acceptBefore}<a href={localizedHref('/conditions-utilisation#beta', lang)} target="_blank" rel="noopener" className="ui-link">{b.acceptLink}<span className="sr-only"> ({t.footerNewTab})</span></a>{b.acceptAfter}
          </Checkbox>

          {error && <p role="alert" className="wait-error">{error}</p>}

          <Button type="submit" variant="primary" size="lg" action="signup" block loading={sending} disabled={!canSubmit}>
            {b.submit}
          </Button>
          {codeAside}
        </form>
      </>
    )
  }

  const dates = phase?.opens_at && phase.ends_at ? (
    <p className="wait-dates">
      {bf.dates(formatDate(phase.opens_at, lang), formatLastDay(phase.ends_at, lang))}
      {isPrivate && phase.signups_close_at && phase.signups_close_at !== phase.ends_at && (
        <span>{bf.signupsUntil(formatLastDay(phase.signups_close_at, lang))}</span>
      )}
    </p>
  ) : null

  const offers = shown === 'private' && (view === 'form' || view === 'upcoming') ? (
    <div className="wait-offers">
      <p className="wait-offers__title">{b.offersTitle}</p>
      <p className="wait-card__text">{bf.offersText(status?.launch_at ? formatDate(status.launch_at, lang) : '')}</p>
    </div>
  ) : null

  return (
    <StatusShell lang={lang} setLang={setLang}>
      {showPrivate ? privateContent() : signupOpen && leaveToken ? (
        <>
          <h1 className="sr-only">{t.waitlist.leaveTitle}</h1>
          <LaunchLeaveCard lang={lang} token={leaveToken} />
        </>
      ) : signupOpen ? (
        <StatusBlock role="status" title={b.openTitle} actions={<ButtonLink href="/access?mode=new" size="lg">{t.cta1}</ButtonLink>}>
          <p>{b.openText}</p>
        </StatusBlock>
      ) : <LaunchWaitlist lang={lang} />}
    </StatusShell>
  )
}
