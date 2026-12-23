'use client'
import { useEffect, useState } from 'react'
import { API_TOKEN_LIFETIMES, ApiError, ApiToken, ApiTokenLifetime, createApiToken, getApiTokens, revokeApiToken } from '@/lib/api'
import { FT, errorMessage } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { CopyButton, PackUpsell, isPack } from './shared'
import { LoadFailed } from './LoadFailed'
import { Button, DeleteButton, Notice } from '@/components/ui'
import { useConfirm } from '@/components/app/Confirm'
import { APP } from '@/lib/translations-app'
import { parseServerDate } from '@/lib/dates'

export function ApiTokensPanel({ lang, plan, apiUrl, onToast }: { lang: Lang; plan: string; apiUrl: string; onToast: (message: string, type: 'success' | 'error' | 'info') => void }) {
  const t = FT[lang].settings
  const [tokens, setTokens] = useState<ApiToken[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [name, setName] = useState('')
  const [lifetime, setLifetime] = useState<ApiTokenLifetime>(90)
  const [created, setCreated] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, confirmation] = useConfirm(lang)
  const ask = APP[lang].confirm.apiRevoke

  useEffect(() => {
    if (!isPack(plan)) return
    let alive = true
    getApiTokens().then(list => { if (alive) setTokens(list) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [plan, attempt])

  function retry() {
    setFailed(false)
    setAttempt(count => count + 1)
  }

  if (!isPack(plan)) return <PackUpsell lang={lang} title={t.apiTitle} desc={t.apiDesc} />

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      const { token: secret, ...token } = await createApiToken(name.trim(), lifetime)
      setTokens(prev => [token, ...(prev || [])])
      setCreated(secret ?? null)
      setName('')
    } catch (error) {
      onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, t.error), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(token: ApiToken) {
    const id = token.id
    if (!(await confirm({ title: ask.title(token.name), description: ask.text, confirmLabel: ask.action, tone: 'danger' }))) return
    try {
      await revokeApiToken(id)
      setTokens(prev => (prev || []).filter(token => token.id !== id))
      onToast(t.apiRevoked, 'info')
    } catch {
      onToast(t.error, 'error')
    }
  }

  const formatDay = (value: string) => parseServerDate(value).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB')

  const example = `curl ${apiUrl}/alias \\\n  -H "Authorization: Bearer vlx_..."`

  return (
    <div className="ui-panel">
      <h2 className="ui-h3 set-title">{t.apiTitle}</h2>
      <p className="set-desc">{t.apiDesc}</p>
      {!failed && <form onSubmit={create} className="set-inline">
        <input value={name} onChange={e => setName(e.target.value.slice(0, 64))} placeholder={t.apiNamePlaceholder} aria-label={t.apiName} className="ui-input" />
        <select value={lifetime} onChange={e => setLifetime(Number(e.target.value) as ApiTokenLifetime)} aria-label={t.apiLifetime} className="ui-input">
          {API_TOKEN_LIFETIMES.map(days => <option key={days} value={days}>{t.apiLifetimeDays(days)}</option>)}
        </select>
        <Button variant="primary" size="sm" action="key" type="submit" disabled={busy || !name.trim()}>{t.apiCreate}</Button>
      </form>}
      {created && (
        <div className="set-reveal">
          <Notice tone="warn" role="status">
            {t.apiCreated}
            <div className="set-secret">
              <code>{created}</code>
              <CopyButton value={created} lang={lang} sensitive />
            </div>
            <Button variant="ghost" size="sm" action="confirm" onClick={() => setCreated(null)}>{t.apiHide}</Button>
          </Notice>
        </div>
      )}
      {failed ? (
        <div className="set-actions--spaced"><LoadFailed lang={lang} onRetry={retry} /></div>
      ) : tokens === null ? (
        <p role="status" className="set-muted set-muted--spaced">{t.loading}</p>
      ) : tokens.length === 0 ? (
        <p className="set-muted set-muted--spaced">{t.apiEmpty}</p>
      ) : (
        <ul className="set-list">
          {tokens.map(token => (
            <li key={token.id}>
              <div className="set-list__main">
                <div className="set-list__name">{token.name}</div>
                <div className="set-list__meta"><span className="set-list__meta--mono">{token.prefix}…</span>, {lang === 'fr' ? 'créé le' : 'created'} {formatDay(token.created_at)}, {parseServerDate(token.expires_at) <= new Date() ? t.apiExpired : `${t.apiExpires} ${formatDay(token.expires_at)}`}, {token.last_used_on ? `${t.apiLastUsed} ${formatDay(token.last_used_on)}` : t.apiNeverUsed}</div>
              </div>
              <DeleteButton size="sm" label={t.apiRevoke} openWidth={150} onClick={() => revoke(token)} />
            </li>
          ))}
        </ul>
      )}
      <div className="set-label">{t.apiExample}</div>
      <pre className="set-pre">{example}</pre>
      {confirmation}
    </div>
  )
}
