'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/Button'
import { adminBeta } from '@/lib/api'
import { formatDate, isPast } from '@/lib/beta'
import { getIdentity } from '@/lib/crypto'
import '@/components/app/admin.css'
import { LangSwitcher } from '@/components/landing/SiteNav'
import { InactivityWarning } from '@/components/InactivityWarning'
import { SessionExpiredModal } from '@/components/SessionExpiredModal'
import { useInactivityTimeout } from '@/hooks/useInactivityTimeout'
import { useLang } from '@/hooks/useLang'
import { localizedHref } from '@/lib/i18n-routes'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

type Phase = { open: boolean; capacity: number | null; seats_taken: number; waiting: number; invited: number; registered: number; ends_at: string | null; opens_at: string | null; invite_url: string | null }
type Launch = { at: string | null; opens_at: string | null; stage: 'closed' | 'public_beta' | 'launched'; waitlist: number; notify_enabled: boolean; billing_ready: boolean; signup_open: boolean }
type PublicBeta = { at: string | null; ends_at: string | null; open: boolean; signups: number; awaiting_card: number; trialing: number; paying: number; ended: number; with_alias: number; aliases: number }
type Tester = { code_id: number; phase: string; code_status: string; created_at: string; expires_at: string; used_at: string | null; contact: string | null; key_id: number | null; key_status: string | null; suspension_reason: string | null; feedback_due_at: string | null; reminded_at: string | null; feedback_count: number; aliases: number }
type Feedback = { id: number; key_id: number; submitted_at: string; is_final: boolean; answers: Record<string, unknown> }
type Overview = { privateBeta: Phase | null; publicBeta: PublicBeta | null; launch: Launch | null; metrics: [string, number][]; testers: Tester[] }

type AdminText = (typeof APP)['fr']['admin']

type Raw = Record<string, unknown>

function record(value: unknown): Raw | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Raw : null
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function text(value: unknown) {
  return typeof value === 'string' && value ? value : null
}

function toPhase(value: unknown): Phase | null {
  const raw = record(value)
  if (!raw) return null
  return {
    open: raw.open === true,
    capacity: typeof raw.capacity === 'number' ? raw.capacity : null,
    seats_taken: count(raw.seats_taken),
    waiting: count(raw.waiting),
    invited: count(raw.invited),
    registered: count(raw.registered),
    ends_at: text(raw.ends_at),
    opens_at: text(raw.opens_at),
    invite_url: text(raw.invite_url),
  }
}

function toPublicBeta(value: unknown): PublicBeta | null {
  const raw = record(value)
  if (!raw) return null
  return {
    at: text(raw.at),
    ends_at: text(raw.ends_at),
    open: raw.open === true,
    signups: count(raw.signups),
    awaiting_card: count(raw.awaiting_card),
    trialing: count(raw.trialing),
    paying: count(raw.paying),
    ended: count(raw.ended),
    with_alias: count(raw.with_alias),
    aliases: count(raw.aliases),
  }
}

function toLaunch(value: unknown): Launch | null {
  const raw = record(value)
  if (!raw) return null
  const stage = raw.stage === 'public_beta' || raw.stage === 'launched' ? raw.stage : 'closed'
  return {
    at: text(raw.at),
    opens_at: text(raw.opens_at),
    stage,
    waitlist: count(raw.waitlist),
    notify_enabled: raw.notify_enabled === true,
    billing_ready: raw.billing_ready === true,
    signup_open: raw.signup_open === true,
  }
}

function toOverview(value: unknown): Overview {
  const raw = record(value) ?? {}
  const metrics = record(raw.metrics) ?? {}
  return {
    privateBeta: toPhase(record(raw.phases)?.private),
    publicBeta: toPublicBeta(raw.public_beta),
    launch: toLaunch(raw.launch),
    metrics: Object.entries(metrics).filter((entry): entry is [string, number] => typeof entry[1] === 'number'),
    testers: Array.isArray(raw.testers) ? raw.testers.filter((item): item is Tester => record(item) !== null && typeof (item as Raw).code_id === 'number') : [],
  }
}

function toFeedback(value: unknown): Feedback[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Feedback => record(item) !== null && typeof (item as Raw).id === 'number').map(item => ({ ...item, answers: record(item.answers) ?? {} }))
}

function stateOf(t: Tester, text: AdminText['states']) {
  if (t.key_status === 'suspended') return t.suspension_reason === 'fraud' ? text.revoked : text.suspended
  if (t.key_status === 'pending_payment') return text.pendingPayment
  if (t.key_status === 'active') return t.reminded_at ? text.reminded : text.active
  if (t.code_status === 'unused') return text.invited
  if (t.code_status === 'released') return text.released
  return t.code_status || '-'
}

function formatters(lang: Lang) {
  const numbers = new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB')
  const percent = new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { style: 'percent', maximumFractionDigits: 0 })
  return {
    n: (value: number) => numbers.format(value),
    pct: (value: number) => percent.format(value),
    d: (value: string | null | undefined) => value ? formatDate(value, lang) : '-',
  }
}

export default function AdminPage() {
  const [lang, setLang] = useLang()
  const t = APP[lang].admin
  const { n, pct, d } = formatters(lang)
  const [data, setData] = useState<Overview | null>(null)
  const [feedback, setFeedback] = useState<Feedback[]>([])
  const [denied, setDenied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const expired = useRef(false)
  const { showWarning, countdown, stayConnected, sessionExpired, endReason } = useInactivityTimeout({
    shared: signedIn ? undefined : false,
    onExpire: () => {
      expired.current = true
      setData(null)
      setFeedback([])
      setNotice('')
    },
  })

  async function copyInvite(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setNotice(t.copyFailed)
    }
  }

  const load = useCallback(() => {
    return Promise.all([adminBeta.overview(), adminBeta.feedback()])
      .then(([overview, list]) => {
        if (expired.current) return
        setData(toOverview(overview))
        setFeedback(toFeedback(list))
      })
      .catch(() => setDenied(true))
  }, [])

  useEffect(() => {
    let alive = true
    void getIdentity().then(identity => { if (alive && identity) setSignedIn(true) })
    Promise.all([adminBeta.overview(), adminBeta.feedback()])
      .then(([overview, list]) => {
        if (!alive || expired.current) return
        setData(toOverview(overview))
        setFeedback(toFeedback(list))
      })
      .catch(() => { if (alive) setDenied(true) })
    return () => { alive = false }
  }, [])

  async function act(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      setNotice(done)
      await load()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t.refused)
    } finally {
      setBusy(false)
    }
  }

  if (sessionExpired) {
    return <main id="contenu" className="admin admin--center"><SessionExpiredModal reason={endReason} lang={lang} /></main>
  }

  if (denied) {
    return (
      <main id="contenu" className="admin admin--center">
        <div className="admin__denied">
          <p className="admin__denied-title">{t.notFound}</p>
          <Link href={localizedHref('/', lang)} className="ui-link">{t.home}</Link>
        </div>
      </main>
    )
  }

  const privateBeta = data?.privateBeta ?? null
  const publicBeta = data?.publicBeta ?? null
  const launch = data?.launch ?? null
  const launched = launch?.stage === 'launched'
  const conversion = publicBeta && publicBeta.signups > 0 ? publicBeta.paying / publicBeta.signups : null

  return (
    <main id="contenu" className="admin">
      {showWarning && <InactivityWarning countdown={countdown} onStay={stayConnected} lang={lang} />}
      <div className="admin__inner">
        <header className="admin__head">
          <div>
            <h1 className="admin__title">{t.title}</h1>
            <p className="admin__lead">{t.lead}</p>
          </div>
          <div className="admin__head-actions">
            {notice && <span role="status" className="admin__notice">{notice}</span>}
            <Button variant="secondary" size="sm" action="refresh" loading={busy} onClick={() => act(adminBeta.tick, t.tasksDone)}>{t.runTasks}</Button>
            <LangSwitcher lang={lang} setLang={setLang} label={t.language} />
          </div>
        </header>

        {!data ? (
          <p role="status" className="admin__muted">{t.loading}</p>
        ) : (
          <>
            <section className="admin__cards" aria-label={t.overview}>
              {privateBeta ? (
                <div className="admin-card">
                  <div className="admin-card__head">
                    <h2 className="admin-card__title">{t.privateTitle}</h2>
                    <span className="admin-card__state" data-tone={privateBeta.open ? 'ok' : undefined}>{privateBeta.open ? t.open : t.closed}</span>
                  </div>
                  <p className="admin-card__figure">
                    {n(privateBeta.seats_taken)}<span className="admin-card__unit">{t.seats(privateBeta.capacity === null ? '-' : n(privateBeta.capacity))}</span>
                  </p>
                  <p className="admin-card__text">
                    {t.privateCounts(n(privateBeta.waiting), n(privateBeta.invited), n(privateBeta.registered))}
                    {privateBeta.ends_at && <><br />{t.closes(d(privateBeta.ends_at))}</>}
                  </p>
                  <div className="admin-card__invite">
                    <p className="admin-card__label">{t.inviteLabel}</p>
                    {privateBeta.invite_url ? (
                      <div className="admin-card__copy">
                        <code className="admin-card__code">{privateBeta.invite_url}</code>
                        <Button variant="secondary" size="sm" action={copied ? 'confirm' : 'copy'} onClick={() => copyInvite(privateBeta.invite_url as string)}>{copied ? t.copied : t.copy}</Button>
                      </div>
                    ) : (
                      <p className="admin-card__text" data-tone="err">{t.noInvite}</p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="admin-card">
                  <h2 className="admin-card__title">{t.privateTitle}</h2>
                  <p className="admin-card__text">{t.unavailable}</p>
                </div>
              )}
              {publicBeta && (
                <div className="admin-card">
                  <div className="admin-card__head">
                    <h2 className="admin-card__title">{t.publicTitle}</h2>
                    <span className="admin-card__state" data-tone={publicBeta.open ? 'ok' : launched ? undefined : 'info'}>
                      {publicBeta.open ? t.open : launched ? t.ended : isPast(publicBeta.at) ? t.awaitingBilling : t.upcoming}
                    </span>
                  </div>
                  <p className="admin-card__figure">
                    {n(publicBeta.signups)}<span className="admin-card__unit">{t.signups(publicBeta.signups)}</span>
                  </p>
                  <p className="admin-card__text">
                    {t.publicCounts(n(publicBeta.awaiting_card), n(publicBeta.trialing), n(publicBeta.paying), n(publicBeta.ended))}
                    <br />
                    {t.withAlias(n(publicBeta.with_alias), n(publicBeta.aliases))}
                    {conversion !== null && <><br />{t.conversion(pct(conversion))}</>}
                  </p>
                  <p className="admin-card__text">
                    {publicBeta.at ? t.opensOn(d(publicBeta.at)) : t.noPublicDate}
                    {publicBeta.ends_at && t.endsOn(d(publicBeta.ends_at))}
                    <br />
                    {t.publicRule}
                  </p>
                </div>
              )}
              {launch && (
                <div className="admin-card">
                  <div className="admin-card__head">
                    <h2 className="admin-card__title">{t.launchTitle}</h2>
                    <span className="admin-card__state" data-tone={launched ? 'ok' : 'info'}>{launched ? t.launchedState : launch.stage === 'public_beta' ? t.publicRunning : isPast(launch.at) ? t.awaitingBilling : t.upcoming}</span>
                  </div>
                  <p className="admin-card__figure admin-card__figure--date">{launch.at ? d(launch.at) : t.noDate}</p>
                  <p className="admin-card__text">
                    {t.waitlist(n(launch.waitlist))}
                    <br />
                    {launch.notify_enabled ? t.notified(launch.opens_at ? d(launch.opens_at) : null) : t.notifyOff}
                  </p>
                  <p className="admin-card__text" data-tone={launch.billing_ready ? 'ok' : 'err'}>
                    {launch.billing_ready ? t.billingReady : t.billingMissing}
                  </p>
                </div>
              )}
              <div className="admin-card">
                <h2 className="admin-card__title">{t.metricsTitle}</h2>
                {data.metrics.length === 0 ? (
                  <p className="admin-card__text">{t.noMetrics}</p>
                ) : (
                  <dl className="admin-metrics">
                    {data.metrics.map(([k, v]) => (
                      <div key={k} className="admin-metrics__row">
                        <dt>{t.metrics[k] || k}</dt>
                        <dd>{n(v)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </section>

            <section className="admin-card admin-card--flush" aria-labelledby="admin-testers">
              <h2 id="admin-testers" className="admin-section__title admin-section__title--inset">{t.testersTitle}</h2>
              {data.testers.length === 0 ? (
                <p className="admin-card__text admin-card__text--inset">{t.noTesters}</p>
              ) : (
                <div className="admin-table__scroll" tabIndex={0} role="region" aria-label={t.testersTable}>
                  <table className="admin-table">
                    <thead>
                      <tr>
                        {t.columns.map(h => <th key={h} scope="col">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {data.testers.map(tester => (
                        <tr key={tester.code_id}>
                          <td>#{tester.code_id}</td>
                          <td>{tester.contact || '-'}</td>
                          <td>{stateOf(tester, t.states)}</td>
                          <td>{d(tester.created_at)}</td>
                          <td>{d(tester.used_at)}</td>
                          <td>{d(tester.feedback_due_at)}</td>
                          <td className="admin-table__num">{n(count(tester.feedback_count))}</td>
                          <td className="admin-table__num">{n(count(tester.aliases))}</td>
                          <td>
                            <div className="admin-table__actions">
                              {tester.code_status !== 'revoked' && tester.code_status !== 'released' && (
                                <Button variant="danger" size="sm" action="block" disabled={busy} onClick={() => act(() => adminBeta.revoke(tester.code_id), t.revoked(tester.code_id))}>{t.revoke}</Button>
                              )}
                              {tester.key_id && tester.key_status === 'suspended' && (
                                <Button variant="secondary" size="sm" action="unblock" disabled={busy} onClick={() => act(() => adminBeta.reactivate(tester.key_id as number), t.reactivated)}>{t.reactivate}</Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="admin-section" aria-labelledby="admin-feedback">
              <h2 id="admin-feedback" className="admin-section__title">{t.feedbackTitle}</h2>
              {feedback.length === 0 && <p className="admin__muted">{t.noFeedback}</p>}
              {feedback.map(f => (
                <article key={f.id} className="admin-card">
                  <p className="admin-card__meta">
                    {t.feedbackMeta(f.key_id, d(f.submitted_at), f.is_final)}
                  </p>
                  <dl className="admin-answers">
                    {Object.entries(f.answers).map(([k, v]) => (
                      <div key={k} className="admin-answers__row">
                        <dt>{k}</dt>
                        <dd>{Array.isArray(v) ? v.join(', ') : String(v || '-')}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </section>
          </>
        )}
      </div>
    </main>
  )
}
