'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Preferences, getPreferences, savePreferences } from '@/lib/api'
import { FT } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { isPack } from './shared'
import { Switch } from '@/components/ui'

type PreferenceKey = 'leak_alerts' | 'weekly_digest' | 'receive_suspected_spam'

export function NotificationsPanel({ lang, plan, onToast }: { lang: Lang; plan: string; onToast: (message: string, type: 'success' | 'error' | 'info') => void }) {
  const t = FT[lang].settings
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [saving, setSaving] = useState<PreferenceKey | null>(null)

  useEffect(() => {
    let alive = true
    getPreferences().then(value => { if (alive) setPrefs(value) }).catch(() => { if (alive) setPrefs({ leak_alerts: true, weekly_digest: false, receive_suspected_spam: false, digest_sent_at: null }) })
    return () => { alive = false }
  }, [])

  async function toggle(key: PreferenceKey, next: boolean) {
    if (!prefs || saving) return
    const previous = prefs
    const updated = { ...prefs, [key]: next }
    setPrefs(updated)
    setSaving(key)
    try {
      setPrefs(await savePreferences({ leak_alerts: updated.leak_alerts, weekly_digest: updated.weekly_digest, receive_suspected_spam: updated.receive_suspected_spam }))
      onToast(t.notifSaved, 'success')
    } catch {
      setPrefs(previous)
      onToast(t.notifFailed, 'error')
    } finally {
      setSaving(null)
    }
  }

  const pack = isPack(plan)
  return (
    <section className="ui-panel" aria-labelledby="notif-title">
      <h2 id="notif-title" className="ui-h3 set-title set-title--spaced">{t.notifTitle}</h2>
      {prefs === null ? (
        <p role="status" className="set-muted">{t.loading}</p>
      ) : (
        <div className="ui-pref-list">
          <div className="ui-pref" data-locked={!pack || undefined}>
            <label htmlFor="pref-leak-alerts" className="ui-pref__text">{t.leakAlerts}</label>
            {!pack && <Link href="/pricing" className="ui-tag ui-tag--outline ui-pref__tag">{t.packBadge}</Link>}
            <Switch id="pref-leak-alerts" checked={pack && prefs.leak_alerts} disabled={!pack} busy={saving === 'leak_alerts'} label={t.leakAlerts} onChange={next => { void toggle('leak_alerts', next) }} />
          </div>
          <div className="ui-pref">
            <label htmlFor="pref-weekly-digest" className="ui-pref__text">{t.weeklyDigest}</label>
            <Switch id="pref-weekly-digest" checked={prefs.weekly_digest} busy={saving === 'weekly_digest'} label={t.weeklyDigest} onChange={next => { void toggle('weekly_digest', next) }} />
          </div>
          <div className="ui-pref">
            <div className="ui-pref__body">
              <label htmlFor="pref-suspected-spam" className="ui-pref__text">{t.suspectedSpam}</label>
              <p id="pref-suspected-spam-hint" className="ui-pref__hint">{t.suspectedSpamHint}</p>
            </div>
            <Switch id="pref-suspected-spam" checked={prefs.receive_suspected_spam} busy={saving === 'receive_suspected_spam'} label={t.suspectedSpam} describedBy="pref-suspected-spam-hint" onChange={next => { void toggle('receive_suspected_spam', next) }} />
          </div>
        </div>
      )}
    </section>
  )
}
