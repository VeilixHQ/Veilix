'use client'
import { useCallback, useEffect, useState } from 'react'
import { ApiError, CustomDomain, addDomain, deleteDomain, getAccount, getAliases, getDomains, setCatchAll, verifyDomain } from '@/lib/api'
import { FT, errorMessage } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { CopyButton, PackUpsell, isPack } from './shared'
import { LoadFailed } from './LoadFailed'
import { Button, DeleteButton, Notice, Status } from '@/components/ui'
import { useConfirm } from '@/components/app/Confirm'
import { APP } from '@/lib/translations-app'

type Notify = (message: string, type: 'success' | 'error' | 'info') => void

export function DomainsPanel({ lang, plan, onToast }: { lang: Lang; plan: string; onToast: Notify }) {
  const t = FT[lang].settings
  const [domains, setDomains] = useState<CustomDomain[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [destinations, setDestinations] = useState<string[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [choice, setChoice] = useState<Record<number, string>>({})
  const [available, setAvailable] = useState<boolean | null>(null)
  const [confirm, confirmation] = useConfirm(lang)
  const ask = APP[lang].confirm.domainDelete

  const fail = useCallback((error: unknown) => {
    onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, t.error), 'error')
  }, [lang, onToast, t.error])

  useEffect(() => {
    if (!isPack(plan)) return
    let alive = true
    getAccount().then(account => {
      if (!alive) return
      const enabled = Boolean(account.custom_domains_available)
      setAvailable(enabled)
      if (enabled) getDomains().then(list => { if (alive) setDomains(list) }).catch(() => { if (alive) setFailed(true) })
    }).catch(() => { if (alive) setFailed(true) })
    getAliases().then((list: { destination_email: string }[]) => {
      if (alive && Array.isArray(list)) setDestinations(Array.from(new Set(list.map(a => a.destination_email))))
    }).catch(() => {})
    return () => { alive = false }
  }, [plan, attempt])

  function retry() {
    setFailed(false)
    setAttempt(count => count + 1)
  }

  if (!isPack(plan)) return <PackUpsell lang={lang} title={t.domainsTitle} desc={t.domainsDesc} />

  if (failed) {
    return (
      <div className="ui-panel">
        <h2 className="ui-h3 set-title set-title--spaced">{t.domainsTitle}</h2>
        <LoadFailed lang={lang} onRetry={retry} />
      </div>
    )
  }

  if (available === null) return <p role="status" className="set-muted">{t.loading}</p>

  if (!available) {
    return (
      <div className="ui-panel set-soon">
        <span className="set-badge">{t.soonBadge}</span>
        <h2 className="ui-h3">{t.domainsTitle}</h2>
        <p>{t.soonDesc}</p>
      </div>
    )
  }

  function replace(updated: CustomDomain) {
    setDomains(prev => (prev || []).map(d => (d.id === updated.id ? updated : d)))
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy('add')
    try {
      const created = await addDomain(name.trim())
      setDomains(prev => [...(prev || []), created])
      setName('')
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function verify(domain: CustomDomain) {
    setBusy(`verify-${domain.id}`)
    try {
      const updated = await verifyDomain(domain.id)
      replace(updated)
      if (updated.verified && !updated.dns_failing) onToast(t.verifyOk, 'success')
      else onToast(verifyFeedback(updated), 'info')
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  function verifyFeedback(domain: CustomDomain) {
    if (domain.lookup_failed) return t.verifyLookupFailed
    const missing = [domain.ownership === false ? 'TXT' : null, domain.receiving === false ? 'MX' : null, domain.sending === false ? 'DKIM' : null].filter((record): record is string => record !== null)
    return missing.length ? t.verifyMissing(missing) : t.verifyKo
  }

  async function toggleCatchAll(domain: CustomDomain) {
    setBusy(`catch-${domain.id}`)
    try {
      const destination = choice[domain.id] || domain.catch_all_destination || destinations[0]
      replace(await setCatchAll(domain.id, !domain.catch_all, destination))
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function remove(domain: CustomDomain) {
    if (!(await confirm({ title: ask.title(domain.domain), description: ask.text, confirmLabel: ask.action, tone: 'danger' }))) return
    try {
      await deleteDomain(domain.id)
      setDomains(prev => (prev || []).filter(d => d.id !== domain.id))
      onToast(ask.done, 'success')
    } catch (error) {
      fail(error)
    }
  }

  return (
    <div className="set-stack">
      <div className="ui-panel">
        <h2 className="ui-h3 set-title">{t.domainsTitle}</h2>
        <p className="set-desc">{t.domainsDesc}</p>
        <form onSubmit={add} className="set-inline set-inline--last">
          <input value={name} onChange={e => setName(e.target.value)} placeholder={t.domainPlaceholder} aria-label={t.domainPlaceholder} className="ui-input ui-input--mono" />
          <Button variant="primary" size="sm" action="add" type="submit" disabled={busy === 'add' || !name.trim() || (domains?.length ?? 0) >= 3}>{t.addDomain}</Button>
        </form>
      </div>

      {domains === null ? (
        <p role="status" className="set-muted">{t.loading}</p>
      ) : domains.length === 0 ? (
        <p className="set-muted set-muted--center">{t.noDomains}</p>
      ) : domains.map(domain => (
        <div key={domain.id} className="ui-panel">
          <div className="set-split set-domain__head">
            <div>
              <h3 className="set-domain__name">{domain.domain}</h3>
              <div className="set-domain__count">{t.aliasesCount(domain.aliases)}</div>
            </div>
            {domain.dns_failing
              ? <Status tone="err">{t.dnsFailing}</Status>
              : <Status tone={domain.verified ? 'ok' : 'warn'}>{domain.verified ? t.verified : t.pending}</Status>}
          </div>

          {domain.dns_failing && (
            <Notice tone="err" role="alert">{t.dnsFailingDesc}</Notice>
          )}

          <div className="set-label">{t.records}</div>
          <div className="set-records">
            {domain.records.map((record, i) => (
              <div key={`${record.type}-${record.name}-${i}`} className="set-record">
                <span className="set-record__purpose">{t.purpose[record.purpose] ?? record.purpose}</span>
                <span className="set-record__type">{record.type}{record.priority ? ` ${record.priority}` : ''}</span>
                <div className="set-record__values">
                  <div className="set-record__line">
                    <span>{record.name}</span>
                    <CopyButton value={record.name} lang={lang} />
                  </div>
                  <div className="set-record__line set-record__line--value">
                    <span>{record.value}</span>
                    <CopyButton value={record.value} lang={lang} />
                  </div>
                </div>
              </div>
            ))}
          </div>
          {!domain.records.some(record => record.purpose === 'sending') && (
            <p className="set-note">{t.sendingAfterVerify}</p>
          )}

          <div className="set-actions">
            <Button variant={domain.verified ? 'secondary' : 'primary'} size="sm" action="refresh" type="button" onClick={() => verify(domain)} disabled={busy === `verify-${domain.id}`}>{t.verify}</Button>
            <DeleteButton size="sm" label={t.deleteDomain} openWidth={150} onClick={() => remove(domain)} />
          </div>

          {domain.verified && (
            <div className="set-catchall">
              <div className="set-catchall__title">{t.catchAll}</div>
              <p>{t.catchAllDesc}</p>
              <div className="set-actions">
                <select
                  aria-label={t.catchAllDestination}
                  value={choice[domain.id] ?? domain.catch_all_destination ?? destinations[0] ?? ''}
                  onChange={e => setChoice(prev => ({ ...prev, [domain.id]: e.target.value }))}
                  disabled={domain.catch_all}
                  className="ui-input"
                >
                  {destinations.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
                <Button variant={domain.catch_all ? 'secondary' : 'primary'} size="sm" type="button" onClick={() => toggleCatchAll(domain)} disabled={busy === `catch-${domain.id}` || destinations.length === 0}>{domain.catch_all ? t.disable : t.enable}</Button>
              </div>
            </div>
          )}
        </div>
      ))}
      {confirmation}
    </div>
  )
}
