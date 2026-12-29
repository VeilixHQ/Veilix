'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, ButtonLink, DeleteButton, Dialog, Notice, Panel, Textarea } from '@/components/ui'
import { ApiError, BetaFeedback, BetaKeyStatus, deleteMyAccount, getMyBetaStatus, sendBetaFeedback } from '@/lib/api'
import { TRUSTPILOT_REVIEW_URL, formatDate, isPast } from '@/lib/beta'
import { clearCopiedSecret } from '@/lib/clipboard'
import { forgetIdentity, getIdentity } from '@/lib/crypto'
import { localizedHref } from '@/lib/i18n-routes'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

const RELOAD_DELAY_MS = 3000

const FEATURES = ['creation', 'transfert', 'reponse', 'desactivation', 'suppression', 'tags', 'tableau_de_bord']

const EMPTY: BetaFeedback = {
  features_tried: [],
  alias_lifecycle: 'oui',
  forwarding_ok: 'oui',
  problem: '',
  unclear: '',
  recommend: 8,
  recommend_why: '',
}

function Choice({ name, legend, value, options, onChange }: { name: string; legend: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <fieldset className="choice">
      <legend className="ui-label">{legend}</legend>
      <div className="choice__options">
        {options.map(([id, label]) => (
          <label key={id} className="choice__option">
            <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function FeedbackForm({ status, onClose, onSent, lang }: { status: BetaKeyStatus; onClose: () => void; onSent: (s: BetaKeyStatus) => void; lang: Lang }) {
  const text = APP[lang].beta
  const common = APP[lang].common
  const [form, setForm] = useState<BetaFeedback>(EMPTY)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  function toggleFeature(id: string) {
    setForm(f => ({ ...f, features_tried: f.features_tried.includes(id) ? f.features_tried.filter(x => x !== id) : [...f.features_tried, id] }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    try {
      onSent(await sendBetaFeedback(form))
    } catch (err) {
      setError(err instanceof Error ? err.message : text.sendFailed)
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      closeLabel={common.close}
      title={status.final_window ? text.finalTitle : text.title}
      description={text.description}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>{common.cancel}</Button>
          <Button type="submit" form="beta-feedback-form" action="send" loading={sending} pendingLabel={common.sending}>{text.send}</Button>
        </>
      )}
    >
      <form id="beta-feedback-form" onSubmit={submit} className="form-stack">
        <fieldset className="choice">
          <legend className="ui-label">{text.tried}</legend>
          <div className="choice__options">
            {FEATURES.map(id => (
              <label key={id} className="choice__option">
                <input type="checkbox" checked={form.features_tried.includes(id)} onChange={() => toggleFeature(id)} />
                <span>{text.features[id]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Choice name="lifecycle" legend={text.lifecycle} value={form.alias_lifecycle} options={[['oui', text.yes], ['partiel', text.partly], ['non', text.no]]} onChange={v => setForm(f => ({ ...f, alias_lifecycle: v as BetaFeedback['alias_lifecycle'] }))} />
        <Choice name="forwarding" legend={text.forwarding} value={form.forwarding_ok} options={[['oui', text.yes], ['partiel', text.notAlways], ['non', text.no], ['pas_teste', text.notTested]]} onChange={v => setForm(f => ({ ...f, forwarding_ok: v as BetaFeedback['forwarding_ok'] }))} />
        <Textarea label={text.problem} maxLength={2000} value={form.problem} onChange={e => setForm(f => ({ ...f, problem: e.target.value }))} />
        <Textarea label={text.unclear} maxLength={2000} value={form.unclear} onChange={e => setForm(f => ({ ...f, unclear: e.target.value }))} />
        <div className="ui-field">
          <label htmlFor="feedback-recommend" className="ui-label">{text.recommend}<span className="ui-num feedback-score">{form.recommend} / 10</span></label>
          <input id="feedback-recommend" type="range" min={0} max={10} value={form.recommend} onChange={e => setForm(f => ({ ...f, recommend: Number(e.target.value) }))} className="range" />
          <Textarea aria-label={text.why} placeholder={text.why} maxLength={1000} value={form.recommend_why} onChange={e => setForm(f => ({ ...f, recommend_why: e.target.value }))} className="feedback-why" />
        </div>
        {error && <Notice tone="err" role="alert">{error}</Notice>}
      </form>
    </Dialog>
  )
}

export function BetaPanel({ onFeedbackSent, onboarding = false, lang = 'fr' }: { onFeedbackSent: () => void; onboarding?: boolean; lang?: Lang }) {
  const text = APP[lang].beta
  const [status, setStatus] = useState<BetaKeyStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [thanks, setThanks] = useState(false)
  const [invited, setInvited] = useState(false)

  useEffect(() => {
    let alive = true
    const params = new URLSearchParams(window.location.search)
    const fromEmail = params.get('retour') === '1'
    getMyBetaStatus()
      .then(next => {
        if (!alive) return
        setStatus(next)
        if (fromEmail) {
          setInvited(true)
          params.delete('retour')
          const query = params.toString()
          window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
          if (next.phase && !next.final_sent) setOpen(true)
        }
      })
      .catch(() => { if (alive) setStatus(null) })
    return () => { alive = false }
  }, [])

  if (!status || !status.phase) return null
  if (status.ends_at && isPast(status.ends_at) && !status.suspended_for_feedback) return null

  const phaseLabel = status.phase === 'private' ? text.private : text.public
  let tone: 'info' | 'ok' | 'warn' | 'err' = 'info'
  let message = status.feedback_due_at ? text.nextDue(formatDate(status.feedback_due_at, lang)) : text.thanks
  if (status.final_sent) {
    tone = 'ok'
    message = text.finalReceived
  } else if (status.suspended_for_feedback) {
    tone = 'err'
    message = text.suspended
  } else if (status.overdue) {
    tone = 'warn'
    message = `${text.overdue(formatDate(status.feedback_due_at, lang))}${status.reminded ? text.reminded : ''}`
  } else if (status.final_window && status.ends_at) {
    message = text.finalDue(formatDate(status.ends_at, lang))
  }

  if (onboarding && tone === 'info' && !status.final_window && !invited && !thanks) return null

  return (
    <>
      {tone === 'info' && !thanks ? (
        <div className="beta-strip">
          <span className="beta-strip__phase">{phaseLabel}</span>
          <span className="beta-strip__msg" role="status">{message}</span>
          <Button size="sm" variant="ghost" action="edit" onClick={() => setOpen(true)}>{text.give}</Button>
        </div>
      ) : (
        <div className="beta-status">
          <Notice
            tone={tone}
            title={phaseLabel}
            actions={!status.final_sent ? <Button size="sm" action="edit" onClick={() => setOpen(true)}>{text.give}</Button> : undefined}
          >
            <span role="status">{thanks ? text.sent : message}</span>
          </Notice>
          {status.final_sent && (
            <Notice
              title={text.shareTitle}
              actions={<ButtonLink href={TRUSTPILOT_REVIEW_URL} variant="secondary" size="sm" action="external">{text.trustpilot}</ButtonLink>}
            >
              {text.shareText}
            </Notice>
          )}
        </div>
      )}
      {open && (
        <FeedbackForm
          status={status}
          lang={lang}
          onClose={() => setOpen(false)}
          onSent={next => {
            setStatus(next)
            setOpen(false)
            setThanks(true)
            onFeedbackSent()
          }}
        />
      )}
    </>
  )
}

export function DeleteAccount({ lang = 'fr' }: { lang?: Lang }) {
  const text = APP[lang].beta
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const shown = useRef<ReturnType<typeof getIdentity> | null>(null)
  const reload = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    shown.current = getIdentity()
    return () => clearTimeout(reload.current)
  }, [])

  async function remove() {
    setDeleting(true)
    setError('')
    try {
      const [opened, current] = await Promise.all([shown.current, getIdentity()])
      if (!opened || opened.keyId !== current?.keyId) {
        setError(text.accountChanged)
        reload.current = setTimeout(() => { void clearCopiedSecret().finally(() => window.location.reload()) }, RELOAD_DELAY_MS)
        return
      }
      await deleteMyAccount()
      await forgetIdentity()
      router.push('/')
    } catch (err) {
      setError(err instanceof ApiError && err.status === 502 ? text.deleteLater : err instanceof Error ? err.message : text.deleteFailed)
      setDeleting(false)
    }
  }

  return (
    <Panel
      tone="danger"
      title={text.leaveTitle}
      description={text.leaveText}
    >
      {confirming ? (
        <div className="leave-confirm">
          <p className="leave-confirm__note">{text.leaveSubscription} <Link href={localizedHref('/retractation', lang)} className="ui-link">{text.leaveWithdrawal}</Link></p>
          <span className="leave-confirm__warning">{text.irreversible}</span>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>{APP[lang].common.cancel}</Button>
          <DeleteButton size="sm" label={text.deleteForever} openWidth={210} open loading={deleting} onClick={remove} />
        </div>
      ) : (
        <DeleteButton label={text.deleteAll} openWidth={lang === 'fr' ? 300 : 250} onClick={() => setConfirming(true)} />
      )}
      {error && <div className="leave-error"><Notice tone="err" role="alert">{error}</Notice></div>}
    </Panel>
  )
}
