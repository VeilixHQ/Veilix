'use client'
import { useEffect, useState } from 'react'
import { ApiError, PgpStatus, deletePgp, getPgp, savePgpKey, togglePgp } from '@/lib/api'
import { FT, errorMessage } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { PackUpsell, isPack } from './shared'
import { Button, DeleteButton } from '@/components/ui'

export function PgpPanel({ lang, plan, onToast }: { lang: Lang; plan: string; onToast: (message: string, type: 'success' | 'error' | 'info') => void }) {
  const t = FT[lang].settings
  const [status, setStatus] = useState<PgpStatus | null>(null)
  const [armored, setArmored] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    getPgp().then(value => { if (alive) setStatus(value) }).catch(() => { if (alive) setStatus({ configured: false, enabled: false, fingerprint: null, user_ids: [], expires_at: null }) })
    return () => { alive = false }
  }, [])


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

  const fingerprint = status?.fingerprint?.toUpperCase().match(/.{1,4}/g)?.join(' ')

  if (!isPack(plan)) {
    return (
      <div className="set-stack set-stack--sm">
        <PackUpsell lang={lang} title={t.pgpTitle} desc={t.pgpDesc} />
        {status?.configured && (
          <div className="ui-panel set-split">
            <span className="set-muted">{t.pgpKept}</span>
            <DeleteButton size="sm" label={t.pgpRemove} openWidth={150} disabled={busy} onClick={() => run(deletePgp)} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="ui-panel">
      <h2 className="ui-h3 set-title">{t.pgpTitle}</h2>
      <p className="set-desc set-desc--tight">{t.pgpDesc}</p>
      <p className="set-note">{t.pgpSubjectNote}</p>

      {status === null ? (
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
                  <dd>{new Date(status.expires_at).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB')}</dd>
                </div>
              )}
            </dl>
          </div>
          <div className="set-actions">
            <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => run(() => togglePgp(!status.enabled))}>{status.enabled ? t.pgpPause : t.pgpResume}</Button>
            <DeleteButton size="sm" label={t.pgpRemove} openWidth={150} disabled={busy} onClick={() => run(deletePgp)} />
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
    </div>
  )
}
