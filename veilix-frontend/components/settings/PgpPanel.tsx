'use client'
import { useEffect, useState } from 'react'
import { ApiError, PgpStatus, deletePgp, getPgp, savePgpKey, setPgpProtectHeaders, togglePgp } from '@/lib/api'
import { FT, errorMessage } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { PackUpsell, isPack } from './shared'
import { LoadFailed } from './LoadFailed'
import { Button, DeleteButton, Switch } from '@/components/ui'
import { useConfirm } from '@/components/app/Confirm'
import { APP } from '@/lib/translations-app'
import { parseServerDate } from '@/lib/dates'

export function PgpPanel({ lang, plan, onToast }: { lang: Lang; plan: string; onToast: (message: string, type: 'success' | 'error' | 'info') => void }) {
  const t = FT[lang].settings
  const [status, setStatus] = useState<PgpStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [armored, setArmored] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, confirmation] = useConfirm(lang)
  const ask = APP[lang].confirm.pgpRemove

  useEffect(() => {
    let alive = true
    getPgp().then(value => { if (alive) setStatus(value) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [attempt])

  function retry() {
    setFailed(false)
    setAttempt(count => count + 1)
  }

  async function run(action: () => Promise<PgpStatus>, success?: string) {
    setBusy(true)
    try {
      setStatus(await action())
      if (success) onToast(success, 'success')
    } catch (error) {
      onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, t.error), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (await confirm({ title: ask.title, description: ask.text, confirmLabel: ask.action, tone: 'danger' })) await run(deletePgp, ask.done)
  }

  const fingerprint = status?.fingerprint?.toUpperCase().match(/.{1,4}/g)?.join(' ')

  if (!isPack(plan)) {
    return (
      <div className="set-stack set-stack--sm">
        <PackUpsell lang={lang} title={t.pgpTitle} desc={t.pgpDesc} />
        {failed && <div className="ui-panel"><LoadFailed lang={lang} onRetry={retry} /></div>}
        {status?.configured && (
          <div className="ui-panel set-split">
            <span className="set-muted">{t.pgpKept}</span>
            <DeleteButton size="sm" label={t.pgpRemove} openWidth={150} disabled={busy} onClick={remove} />
          </div>
        )}
        {confirmation}
      </div>
    )
  }

  return (
    <div className="ui-panel">
      <h2 className="ui-h3 set-title">{t.pgpTitle}</h2>
      <p className="set-desc set-desc--tight">{t.pgpDesc}</p>
      {!failed && !status?.configured && <p className="set-note">{t.pgpProtectHeadersDefault}</p>}

      {failed ? (
        <LoadFailed lang={lang} onRetry={retry} />
      ) : status === null ? (
        <p role="status" className="set-muted">{t.loading}</p>
      ) : status.configured ? (
        <div>
          <p className="set-state" data-tone={status.enabled ? 'ok' : 'warn'}>{status.enabled ? t.pgpActive : t.pgpPaused}</p>
          <div className="set-dl">
            {status.user_ids.map(uid => (
              <p key={uid} className="set-dl__head">{uid}</p>
            ))}
            <dl>
              <div className="set-dl__row">
                <dt>{t.pgpFingerprint}</dt>
                <dd className="set-dl__mono">{fingerprint}</dd>
              </div>
              {status.expires_at && (
                <div className="set-dl__row">
                  <dt>{t.pgpExpires}</dt>
                  <dd>{parseServerDate(status.expires_at).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB')}</dd>
                </div>
              )}
            </dl>
          </div>
          <div className="ui-pref-list">
            <div className="ui-pref">
              <label htmlFor="pgp-protect-headers" className="ui-pref__text">{t.pgpProtectHeaders}</label>
              <Switch
                id="pgp-protect-headers"
                checked={status.protect_headers}
                busy={busy}
                label={t.pgpProtectHeaders}
                describedBy="pgp-protect-headers-desc"
                onChange={protect => run(() => setPgpProtectHeaders(protect), protect ? t.pgpProtectHeadersEnabled : t.pgpProtectHeadersDisabled)}
              />
            </div>
          </div>
          <p id="pgp-protect-headers-desc" className="set-note">{status.protect_headers ? t.pgpProtectHeadersOn : t.pgpProtectHeadersOff}</p>
          <div className="set-actions">
            <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => run(() => togglePgp(!status.enabled))}>{status.enabled ? t.pgpPause : t.pgpResume}</Button>
            <DeleteButton size="sm" label={t.pgpRemove} openWidth={150} disabled={busy} onClick={remove} />
          </div>
        </div>
      ) : (
        <form className="set-stack set-stack--sm set-form" onSubmit={e => { e.preventDefault(); if (armored.trim()) run(() => savePgpKey(armored.trim()), t.pgpSaved) }}>
          <textarea
            value={armored}
            onChange={e => setArmored(e.target.value)}
            placeholder={t.pgpPlaceholder}
            aria-label={t.pgpTitle}
            rows={8}
            spellCheck={false}
            className="ui-input set-textarea"
          />
          <Button variant="primary" size="sm" action="save" type="submit" disabled={busy || !armored.trim()}>{t.pgpSave}</Button>
        </form>
      )}
      {confirmation}
    </div>
  )
}
