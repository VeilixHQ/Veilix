'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Preferences, getPreferences, savePreferences } from '@/lib/api'
import { FT } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { isPack } from './shared'
import { Button, Switch } from '@/components/ui'

export function NotificationsPanel({ lang, plan, onToast }: { lang: Lang; plan: string; onToast: (message: string, type: 'success' | 'error' | 'info') => void }) {
  const t = FT[lang].settings
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    getPreferences().then(value => { if (alive) setPrefs(value) }).catch(() => { if (alive) setPrefs({ leak_alerts: true, weekly_digest: false, receive_suspected_spam: false, digest_sent_at: null }) })
    return () => { alive = false }
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!prefs) return
    setBusy(true)
    try {
      setPrefs(await savePreferences({ leak_alerts: prefs.leak_alerts, weekly_digest: prefs.weekly_digest, receive_suspected_spam: prefs.receive_suspected_spam }))
      onToast(t.saved, 'success')
    } catch {
      onToast(t.error, 'error')
    } finally {
      setBusy(false)
    }
  }

  const pack = isPack(plan)
  return (
    <form onSubmit={save} className="ui-panel">
      <h2 className="ui-h3 set-title set-title--spaced">{t.notifTitle}</h2>
      {prefs === null ? (
        <p role="status" className="set-muted">{t.loading}</p>
      ) : (
        <div className="ui-pref-list">
          <div className="ui-pref" data-locked={!pack || undefined}>
            <label htmlFor="pref-leak-alerts" className="ui-pref__text">{t.leakAlerts}</label>
            {!pack && <Link href="/pricing" className="ui-tag ui-tag--outline ui-pref__tag">{t.packBadge}</Link>}
            <Switch id="pref-leak-alerts" checked={pack && prefs.leak_alerts} disabled={!pack} label={t.leakAlerts} onChange={next => setPrefs({ ...prefs, leak_alerts: next })} />
          </div>
          <div className="ui-pref">
            <label htmlFor="pref-weekly-digest" className="ui-pref__text">{t.weeklyDigest}</label>
            <Switch id="pref-weekly-digest" checked={prefs.weekly_digest} label={t.weeklyDigest} onChange={next => setPrefs({ ...prefs, weekly_digest: next })} />
          </div>
          <div className="ui-pref">
            <div className="ui-pref__body">
              <label htmlFor="pref-suspected-spam" className="ui-pref__text">{t.suspectedSpam}</label>
              <p id="pref-suspected-spam-hint" className="ui-pref__hint">{t.suspectedSpamHint}</p>
            </div>
            <Switch id="pref-suspected-spam" checked={prefs.receive_suspected_spam} label={t.suspectedSpam} describedBy="pref-suspected-spam-hint" onChange={next => setPrefs({ ...prefs, receive_suspected_spam: next })} />
          </div>
        </div>
      )}
      <Button variant="secondary" size="sm" action="save" type="submit" disabled={busy || prefs === null}>{t.save}</Button>
    </form>
  )
}
