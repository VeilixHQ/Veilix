'use client'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { isNetworkFailure, retryLater } from '@/lib/retry'
import { getAliases, getAccount, createAlias, disableAlias, enableAlias, deleteAlias, resendConfirmation, dismissLeak, getDomains, getMailboxes, addMailbox, moveAlias, resendMailbox, Account, ApiError, CustomDomain, Mailbox } from '@/lib/api'
import { reserveCopy } from '@/lib/clipboard'
import { getDeviceMode } from '@/lib/crypto'
import { BlockedSendersModal } from '@/components/BlockedSendersModal'
import { FT, errorMessage } from '@/lib/translations-features'
import { useAuth } from '@/hooks/useAuth'
import { useInactivityTimeout } from '@/hooks/useInactivityTimeout'
import { useHotkeys, useModifierLabel } from '@/hooks/useHotkeys'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { UserMenu } from '@/components/UserMenu'
import { InactivityWarning } from '@/components/InactivityWarning'
import { SessionExpiredModal } from '@/components/SessionExpiredModal'
import { UpgradeModal, UpgradeReason } from '@/components/UpgradeModal'
import { BetaPanel } from '@/components/BetaPanel'
import { Modal } from '@/components/Modal'
import { MoveDialog, moveTargets } from '@/components/app/MoveDialog'
import { AliasRow, AliasSkeleton, NOTE_MAX_LENGTH } from '@/components/dashboard/AliasRow'
import { GettingStarted } from '@/components/dashboard/GettingStarted'
import { CommandPalette } from '@/components/dashboard/CommandPalette'
import { ShortcutsDialog } from '@/components/dashboard/ShortcutsDialog'
import { aliasMatches, sortAliases, SORT_ORDERS, STATUS_FILTERS, type Alias, type SortOrder, type StatusFilter } from '@/components/dashboard/types'
import { Command, Inbox, Search } from 'lucide-react'
import { Button, ButtonLink, Container, DeleteButton, EmptyState, Input, Kbd, Meter, Notice, Segmented, Select, Spinner, Switch, Toast, useToast } from '@/components/ui'
import '@/components/app/app.css'
import '@/components/dashboard/dashboard.css'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { planLabel } from '@/lib/plans'
import { APP, type AppText } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

const UPGRADE_REASONS: Record<string, UpgradeReason> = {
  NO_CREDITS: 'credits',
  LIMIT_REACHED_PRO: 'quota',
  LIMIT_REACHED: 'quota',
}

const PAYMENT_CONFIRM_ATTEMPTS = 10
const PAYMENT_CONFIRM_DELAY_MS = 2000
const ACCOUNT_RETRY_ATTEMPTS = 3
const ACCOUNT_RETRY_DELAY_MS = 3000
const MAILBOX_POLL_MS = 5000
const LIVE_REFRESH_MS = 30000
const LIVE_REFRESH_GAP_MS = 2000
const TOOLBAR_THRESHOLD = 4
const LEAVE_MS = 200


type ToastFn = (message: string, type?: 'success' | 'error' | 'info') => void

function detailOf(result: unknown): string | null {
  if (result && typeof result === 'object' && 'detail' in result) {
    const detail = (result as { detail: unknown }).detail
    return typeof detail === 'string' ? detail : 'ERROR'
  }
  return null
}

function readParam<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = new URLSearchParams(window.location.search).get(name)
  return allowed.includes(value as T) ? (value as T) : fallback
}

function UsageLine({ account, mailboxes, text }: { account: Account | null; mailboxes: Mailbox[]; text: AppText['dashboard'] }) {
  if (!account) return <div className="quota quota--loading" aria-hidden><span className="ui-skeleton quota__skeleton" /></div>
  const used = account.aliases_used
  const quota = account.alias_quota
  const ratio = quota ? Math.min(used / quota, 1) : 0
  return (
    <div className="quota">
      <div className="quota__main">
        <strong className="ui-num">{quota ? text.quotaUsed(used, quota) : text.activeCount(used)}</strong>
        {quota !== null && quota > 0 && <Meter value={used} max={quota} label={text.quotaMeter} />}
      </div>
      <div className="quota__side">
        {account.destination_limit ? <span className="ui-num">{text.inboxCount(mailboxes.length, account.destination_limit)}</span> : null}
      </div>
      {quota !== null && quota > 0 && ratio >= 0.8 && (
        <p className="quota__warn" role="status">
          {ratio >= 1 ? text.limitReached : text.nearLimit}
        </p>
      )}
    </div>
  )
}

function MailboxSetup({ mailboxes, onChanged, onToast, lang }: { mailboxes: Mailbox[]; onChanged: () => void; onToast: ToastFn; lang: Lang }) {
  const text = APP[lang].dashboard
  const common = APP[lang].common
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = mailboxes.find(m => !m.verified)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await addMailbox(email.trim())
      onToast(text.linkSent(email.trim()), 'success')
      setEmail('')
      onChanged()
    } catch (error) {
      onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, text.addFailed), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    if (!pending) return
    try {
      await resendMailbox(pending.id)
      onToast(text.newLinkSent(pending.email), 'success')
    } catch (error) {
      onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, text.sendFailed), 'error')
    }
  }

  if (pending && mailboxes.length === 1) {
    return (
      <section aria-labelledby="mailbox-title" className="mailbox-setup">
        <div className="mailbox-setup__icon" aria-hidden><span className="ui-spinner" /></div>
        <div>
          <h2 id="mailbox-title" className="ui-h3">{text.confirmTitle}</h2>
          <p role="status">
            {text.confirmBefore}<strong>{pending.email}</strong>{text.confirmAfter}
          </p>
          <div className="mailbox-setup__actions">
            <Button variant="secondary" size="sm" action="send" onClick={resend}>{text.resendLink}</Button>
            <ButtonLink href="/settings" variant="ghost" size="sm" action="edit">{text.fixAddress}</ButtonLink>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="mailbox-title" className="mailbox-setup">
      <div className="mailbox-setup__icon" aria-hidden><Inbox /></div>
      <div>
        <h2 id="mailbox-title" className="ui-h2">{text.askTitle}</h2>
        <p>{text.askText}</p>
        <form onSubmit={submit} className="mailbox-setup__form">
          <div className="mailbox-setup__field">
            <Input label={text.emailLabel} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={common.emailPlaceholder} autoComplete="email" required />
          </div>
          <Button type="submit" action="send" loading={busy} pendingLabel={common.sending} disabled={!email.trim()} className="mailbox-setup__submit">{text.askSubmit}</Button>
        </form>
      </div>
    </section>
  )
}

export default function Dashboard() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const ft = FT[lang]
  const text = APP[lang].dashboard
  const common = APP[lang].common
  const modifier = useModifierLabel()
  const [account, setAccount] = useState<Account | null>(null)
  const [aliases, setAliases] = useState<Alias[]>([])
  const [mailboxes, setMailboxes] = useState<Mailbox[] | null>(null)
  const [domains, setDomains] = useState<CustomDomain[]>([])
  const [loading, setLoading] = useState(true)
  const [activating, setActivating] = useState(false)
  const [creating, setCreating] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [optionMailbox, setOptionMailbox] = useState('')
  const [optionNote, setOptionNote] = useState('')
  const [optionDomain, setOptionDomain] = useState<number | null>(null)
  const [optionLocalPart, setOptionLocalPart] = useState('')
  const [optionShort, setOptionShort] = useState(false)
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null)
  const [sendersFor, setSendersFor] = useState<Alias | null>(null)
  const [moving, setMoving] = useState<Alias | null>(null)
  const [deleting, setDeleting] = useState<Alias | null>(null)
  const [search, setSearch] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('q') ?? ''))
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() => (typeof window === 'undefined' ? 'all' : readParam('statut', STATUS_FILTERS, 'all')))
  const [sortOrder, setSortOrder] = useState<SortOrder>(() => (typeof window === 'undefined' ? 'recent' : readParam('tri', SORT_ORDERS, 'recent')))
  const [copied, setCopied] = useState<number | null>(null)
  const [highlight, setHighlight] = useState<number | null>(null)
  const [busyIds, setBusyIds] = useState<number[]>([])
  const [leavingIds, setLeavingIds] = useState<number[]>([])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const busyRef = useRef(new Set<number>())
  const aliasGeneration = useRef(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const { showWarning, countdown, stayConnected, sessionExpired, endReason } = useInactivityTimeout({
    onExpire: () => {
      setAliases([])
      setSearch('')
      setMailboxes(null)
      setAccount(null)
      setDomains([])
      setSendersFor(null)
      setDeleting(null)
      setUpgradeReason(null)
      setPaletteOpen(false)
      setShortcutsOpen(false)
      setOptionNote('')
    },
  })

  useEffect(() => {
    if (!authLoading && !user) router.push('/access?mode=restore')
  }, [user, authLoading, router])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const set = (name: string, value: string, fallback: string) => (value && value !== fallback ? params.set(name, value) : params.delete(name))
    set('q', getDeviceMode() === 'shared' ? '' : search.trim(), '')
    set('statut', statusFilter, 'all')
    set('tri', sortOrder, 'recent')
    const next = params.toString()
    if (next !== window.location.search.replace(/^\?/, '')) window.history.replaceState(null, '', `${window.location.pathname}${next ? `?${next}` : ''}`)
  }, [search, statusFilter, sortOrder])

  const fetchAccount = useCallback(() => {
    const load = (attempt: number): Promise<void> => getAccount()
      .then(next => {
        setAccount(next)
        setActivating(false)
        if (new URLSearchParams(window.location.search).get('paiement') === 'ok') {
          const params = new URLSearchParams(window.location.search)
          params.delete('paiement')
          window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`)
          showToast(text.subscribed, 'success')
        }
      })
      .catch(error => {
        setAccount(current => (isNetworkFailure(error) ? current : null))
        if (isNetworkFailure(error) && attempt < ACCOUNT_RETRY_ATTEMPTS) {
          return new Promise<void>(resolve => { retryLater(resolve, ACCOUNT_RETRY_DELAY_MS * (attempt + 1)) }).then(() => load(attempt + 1))
        }
        if (!(error instanceof ApiError && error.status === 402)) return
        const justPaid = new URLSearchParams(window.location.search).get('paiement') === 'ok'
        if (justPaid && attempt < PAYMENT_CONFIRM_ATTEMPTS) {
          setActivating(true)
          return new Promise<void>(resolve => window.setTimeout(resolve, PAYMENT_CONFIRM_DELAY_MS)).then(() => load(attempt + 1))
        }
        router.push('/pricing?paiement=requis')
      })
    return load(0)
  }, [router, showToast, text])

  const fetchAliases = useCallback((quiet = false) => {
    const generation = ++aliasGeneration.current
    return getAliases()
    .then(data => { if (generation === aliasGeneration.current && Array.isArray(data)) setAliases(data) })
    .catch(() => { if (!quiet) showToast(text.loadFailed, 'error') })
    .finally(() => setLoading(false))
  }, [showToast, text])

  const fetchMailboxes = useCallback(() => getMailboxes()
    .then(setMailboxes)
    .catch(() => setMailboxes(current => current ?? [])), [])

  const refresh = useCallback(() => {
    fetchAliases()
    fetchAccount()
    fetchMailboxes()
  }, [fetchAliases, fetchAccount, fetchMailboxes])

  useEffect(() => {
    if (!authLoading && user) refresh()
  }, [authLoading, user, refresh])

  useEffect(() => {
    if (authLoading || !user) return
    const onOnline = () => refresh()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [authLoading, user, refresh])

  useEffect(() => {
    if (authLoading || !user) return
    let last = Date.now()
    const live = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < LIVE_REFRESH_GAP_MS) return
      last = Date.now()
      fetchAliases(true)
    }
    const timer = window.setInterval(live, LIVE_REFRESH_MS)
    document.addEventListener('visibilitychange', live)
    window.addEventListener('focus', live)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', live)
      window.removeEventListener('focus', live)
    }
  }, [authLoading, user, fetchAliases])

  useEffect(() => {
    if (!account?.custom_domains_available || !['pack', 'premium', 'admin'].includes(account.plan)) return
    getDomains().then(setDomains).catch(() => setDomains([]))
  }, [account])

  const waitingConfirmation = mailboxes !== null && mailboxes.length > 0 && mailboxes.every(m => !m.verified)
  useEffect(() => {
    if (!waitingConfirmation) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMailboxes()
        fetchAliases()
      }
    }, MAILBOX_POLL_MS)
    const onFocus = () => { fetchMailboxes(); fetchAliases() }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [waitingConfirmation, fetchMailboxes, fetchAliases])

  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }, [])

  const create = useCallback(async (options: { destination_id?: string | null; label?: string; domain_id?: number | null; local_part?: string; short?: boolean } = {}) => {
    setCreating(true)
    const reserved = reserveCopy()
    try {
      const result = await createAlias(options.label || '', options)
      const detail = detailOf(result)
      if (detail) {
        void reserved?.fill(null)
        const reason = UPGRADE_REASONS[detail]
        if (reason) {
          setOptionsOpen(false)
          setUpgradeReason(reason)
          fetchAccount()
          return
        }
        showToast(errorMessage(lang, detail, text.createFailed), 'error')
        return
      }
      setOptionsOpen(false)
      setOptionNote('')
      setOptionLocalPart('')
      setOptionShort(false)
      setSearch('')
      setStatusFilter('all')
      aliasGeneration.current++
      setAliases(list => [result as Alias, ...list.filter(a => a.id !== result.id)])
      const copiedOk = reserved ? await reserved.fill(result.alias_email) : await copy(result.alias_email)
      setHighlight(result.id)
      if (copiedOk) setCopied(result.id)
      showToast(
        result.status === 'pending'
          ? text.createdPending(copiedOk)
          : text.created(copiedOk, result.alias_email),
        result.status === 'pending' ? 'info' : 'success'
      )
      window.setTimeout(() => setCopied(null), 2500)
      refresh()
    } catch {
      void reserved?.fill(null)
      showToast(text.createNetwork, 'error')
    } finally {
      setCreating(false)
    }
  }, [copy, fetchAccount, refresh, showToast, lang, text])

  const setBusy = useCallback((id: number, busy: boolean) => {
    if (busy) busyRef.current.add(id)
    else busyRef.current.delete(id)
    setBusyIds([...busyRef.current])
  }, [])

  const patchAlias = useCallback((id: number, patch: Partial<Alias>) => {
    aliasGeneration.current++
    setAliases(list => list.map(a => (a.id === id ? { ...a, ...patch } : a)))
  }, [])

  const handleToggle = useCallback(async function toggle(alias: Alias) {
    if (busyRef.current.has(alias.id)) return
    const wasActive = alias.status === 'active'
    setBusy(alias.id, true)
    patchAlias(alias.id, { status: wasActive ? 'disabled' : 'active' })
    try {
      const result = wasActive ? await disableAlias(alias.id) : await enableAlias(alias.id)
      const detail = detailOf(result)
      if (detail) {
        patchAlias(alias.id, { status: alias.status })
        const reason = UPGRADE_REASONS[detail]
        if (reason) setUpgradeReason(reason)
        else showToast(errorMessage(lang, detail, text.actionFailed), 'error')
        return
      }
      const nextStatus = typeof result?.status === 'string' ? result.status : wasActive ? 'disabled' : 'active'
      patchAlias(alias.id, { status: nextStatus })
      if (wasActive) {
        showToast(text.disabledText(alias.alias_email), 'info', text.disabledTitle, { label: text.undo, onClick: () => { toggle({ ...alias, status: nextStatus }) } })
      } else if (nextStatus === 'pending') {
        showToast(text.reenabledPending, 'info', text.reenabledTitle)
      } else {
        showToast(text.enabledText(alias.alias_email), 'success', text.enabledTitle)
      }
      fetchAccount()
    } catch {
      patchAlias(alias.id, { status: alias.status })
      showToast(text.actionNetwork, 'error')
    } finally {
      setBusy(alias.id, false)
    }
  }, [fetchAccount, patchAlias, setBusy, showToast, lang, text])

  async function handleResend(alias: Alias) {
    try {
      const result = await resendConfirmation(alias.id)
      const detail = detailOf(result)
      if (detail) {
        showToast(errorMessage(lang, detail, text.sendFailed), 'error')
        return
      }
      showToast(text.linkResent(alias.destination_email), 'success')
    } catch {
      showToast(text.sendNetwork, 'error')
    }
  }

  async function confirmDelete(alias: Alias, mode: 'delete' | 'disable') {
    setDeleting(null)
    if (mode === 'disable') {
      if (alias.status === 'active') await handleToggle(alias)
      return
    }
    setLeavingIds(ids => [...ids, alias.id])
    const removal = deleteAlias(alias.id).then(detailOf, () => 'NETWORK')
    await new Promise(resolve => window.setTimeout(resolve, LEAVE_MS))
    aliasGeneration.current++
    setAliases(list => list.filter(a => a.id !== alias.id))
    setLeavingIds(ids => ids.filter(id => id !== alias.id))
    const failure = await removal
    if (failure) {
      setAliases(list => (list.some(a => a.id === alias.id) ? list : [...list, alias]))
      showToast(failure === 'NETWORK' ? text.deleteNetwork : errorMessage(lang, failure, text.deleteFailed), 'error')
      return
    }
    showToast(text.deletedText(alias.alias_email), 'info', text.deletedTitle)
    fetchAccount()
  }

  async function handleDismissLeak(alias: Alias) {
    const previous = alias.leak_detected_at
    patchAlias(alias.id, { leak_detected_at: null })
    try {
      await dismissLeak(alias.id)
    } catch {
      patchAlias(alias.id, { leak_detected_at: previous })
      showToast(text.actionFailed, 'error')
    }
  }

  const handleCopy = useCallback(async (alias: Alias, announceToast = false) => {
    if (await copy(alias.alias_email)) {
      setCopied(alias.id)
      window.setTimeout(() => setCopied(current => (current === alias.id ? null : current)), 2000)
      if (announceToast) showToast(alias.alias_email, 'success', text.copiedTitle)
    } else {
      showToast(text.copyFailed, 'error')
    }
  }, [copy, showToast, text])

  const verifiedMailboxes = (mailboxes || []).filter(m => m.verified)
  const defaultMailbox = (mailboxes || []).find(m => m.is_default)
  const canCreate = mailboxes !== null && mailboxes.length > 0
  const ready = Boolean(user) && !authLoading

  const openOptions = useCallback(() => {
    setOptionMailbox(defaultMailbox?.id || '')
    setOptionsOpen(true)
  }, [defaultMailbox?.id])

  const navigate = useCallback((href: string) => router.push(href), [router])
  const createDefault = useCallback(() => { create() }, [create])
  const copyFromPalette = useCallback((alias: Alias) => { handleCopy(alias, true) }, [handleCopy])
  const closePalette = useCallback(() => setPaletteOpen(false), [])
  const showShortcuts = useCallback(() => setShortcutsOpen(true), [])

  useHotkeys({
    'mod+k': () => setPaletteOpen(open => !open),
    '/': () => (searchRef.current ? searchRef.current.focus() : setPaletteOpen(true)),
    n: () => { if (canCreate) openOptions() },
    '?': () => setShortcutsOpen(true),
  }, ready)

  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = { all: aliases.length, active: 0, disabled: 0, pending: 0 }
    for (const alias of aliases) if (alias.status in result) result[alias.status as StatusFilter] += 1
    return result
  }, [aliases])

  const filtered = useMemo(
    () => sortAliases(aliases.filter(a => (statusFilter === 'all' || a.status === statusFilter) && aliasMatches(a, search)), sortOrder),
    [aliases, statusFilter, search, sortOrder],
  )

  if (sessionExpired) {
    return <div className="app-shell app-shell--center"><SessionExpiredModal reason={endReason} lang={lang} /></div>
  }
  if (authLoading) {
    return <div className="app-shell app-shell--center"><Spinner label={common.loading} /></div>
  }
  if (!user) return null

  const needsMailbox = mailboxes !== null && (mailboxes.length === 0 || waitingConfirmation)
  const multipleDestinations = new Set(aliases.map(a => a.destination_email)).size > 1
  const showToolbar = aliases.length >= TOOLBAR_THRESHOLD
  const filtering = search.trim() !== '' || statusFilter !== 'all'
  const statusOptions = STATUS_FILTERS.filter(status => status === 'all' || counts[status] > 0 || status === statusFilter)
    .map(status => ({ value: status, label: text.status[status], count: counts[status] }))

  async function handleMove(alias: Alias, target: Mailbox) {
    try {
      const { destination_email, status } = await moveAlias(alias.id, target.id)
      patchAlias(alias.id, { destination_email, status })
      fetchMailboxes()
      fetchAccount()
      showToast(APP[lang].mailboxes.moved(1, target.email), 'success')
      return true
    } catch (error) {
      showToast(errorMessage(lang, error instanceof ApiError ? error.message : null, APP[lang].mailboxes.actionFailed), 'error')
      return false
    }
  }

  function clearFilters() {
    setSearch('')
    setStatusFilter('all')
  }

  return (
    <div className="app-shell app-shell--flex">
      {showWarning && <InactivityWarning countdown={countdown} onStay={stayConnected} lang={lang} />}
      {upgradeReason && <UpgradeModal reason={upgradeReason} onClose={() => setUpgradeReason(null)} lang={lang} />}
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} title={toast.title} action={toast.action} onClose={hideToast} lang={lang} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" rightSlot={<UserMenu plan={planLabel(account?.plan, lang)} lang={lang} />} />

      <main id="contenu" className="app-main">
        <Container size="narrow">
          {activating && (
            <div className="dash-notice">
              <Notice role="status"><span className="ui-spinner dash-notice__spinner" aria-hidden />{text.activating}</Notice>
            </div>
          )}

          <div className="dash-head">
            <div className="dash-head__title">
              <h1 className="ui-h1">{text.title}</h1>
            </div>
            {canCreate && (
              <div className="dash-head__actions">
                <Button variant="secondary" action="filter" onClick={openOptions}>{text.createWithOptions}</Button>
                <Button action="generate" loading={creating} pendingLabel={common.generating} onClick={() => create()}>{text.newAlias}</Button>
              </div>
            )}
          </div>

          <UsageLine account={account} mailboxes={mailboxes || []} text={text} />

          <BetaPanel onFeedbackSent={refresh} lang={lang} />

          {needsMailbox && <MailboxSetup mailboxes={mailboxes || []} onChanged={() => { fetchMailboxes(); fetchAccount() }} onToast={showToast} lang={lang} />}

          {!loading && !needsMailbox && canCreate && (
            <GettingStarted mailboxReady={verifiedMailboxes.length > 0} aliases={aliases} creating={creating} onCreate={() => create()} onCopy={alias => handleCopy(alias, true)} lang={lang} />
          )}

          {showToolbar && (
            <div className="dash-toolbar">
              <div className="dash-toolbar__search">
                <Input ref={searchRef} type="search" aria-label={text.filterLabel} placeholder={text.filterPlaceholder} value={search} onChange={e => setSearch(e.target.value)} leading={<Search aria-hidden />} />
              </div>
              <div className="dash-toolbar__end">
                <select className="ui-input dash-toolbar__sort" aria-label={text.sortLabel} value={sortOrder} onChange={e => setSortOrder(e.target.value as SortOrder)}>
                  {SORT_ORDERS.map(order => <option key={order} value={order}>{text.sort[order]}</option>)}
                </select>
                <button type="button" className="cmdk-trigger" onClick={() => setPaletteOpen(true)} aria-label={text.quickLabel(modifier)}>
                  <Command aria-hidden />{text.quick}<Kbd>{modifier} K</Kbd>
                </button>
              </div>
              <div className="dash-toolbar__filters">
                <Segmented label={text.statusLabel} value={statusFilter} onChange={setStatusFilter} options={statusOptions} />
              </div>
            </div>
          )}

          {showToolbar && filtering && filtered.length > 0 && (
            <p className="dash-results" role="status">
              <span className="ui-num">{filtered.length}</span>{text.resultsOf(aliases.length)}
              <button type="button" onClick={clearFilters}>{text.showAll}</button>
            </p>
          )}

          {loading ? (
            <AliasSkeleton label={text.loadingAliases} />
          ) : aliases.length === 0 ? (
            !canCreate && !needsMailbox ? (
              <EmptyState icon={<Inbox />} title={text.addInboxTitle}>{text.addInboxText}</EmptyState>
            ) : null
          ) : filtered.length === 0 ? (
            <EmptyState icon={<Search />} title={text.noneTitle} action={<Button variant="secondary" action="close" onClick={clearFilters}>{text.showAll}</Button>}>
              {search.trim() ? text.noMatch(search.trim(), statusFilter !== 'all' ? text.status[statusFilter].toLowerCase() : null) : statusFilter !== 'all' ? text.emptyFilter[statusFilter] : null}
            </EmptyState>
          ) : (
            <ul className="alias-list" aria-label={text.listLabel}>
              {filtered.map(alias => (
                <AliasRow
                  key={alias.id}
                  alias={alias}
                  copied={copied === alias.id}
                  highlighted={highlight === alias.id}
                  leaving={leavingIds.includes(alias.id)}
                  busy={busyIds.includes(alias.id)}
                  showDestination={multipleDestinations}
                  onCopy={() => handleCopy(alias)}
                  onToggle={() => handleToggle(alias)}
                  onResend={() => handleResend(alias)}
                  onDismissLeak={() => handleDismissLeak(alias)}
                  onSenders={() => setSendersFor(alias)}
                  onMove={moveTargets(mailboxes || [], alias.destination_email).length > 0 ? () => setMoving(alias) : undefined}
                  onDelete={() => setDeleting(alias)}
                  onNoteSaved={note => patchAlias(alias.id, { label: note })}
                  onToast={showToast}
                  lang={lang}
                />
              ))}
            </ul>
          )}

          {!loading && aliases.length > 0 && (
            <p className="dash-hint">
              {text.tipBefore}<Kbd>{modifier} K</Kbd>{text.tipAfter}<button type="button" onClick={() => setShortcutsOpen(true)}>{text.allShortcuts}</button>
            </p>
          )}
        </Container>
      </main>

      <SiteFooter t={t} compact />

      {paletteOpen && (
        <CommandPalette
          open
          onClose={closePalette}
          aliases={aliases}
          canCreate={canCreate}
          onCreate={createDefault}
          onCreateWithOptions={openOptions}
          onCopyAlias={copyFromPalette}
          onShowShortcuts={showShortcuts}
          onNavigate={navigate}
          lang={lang}
        />
      )}

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} modifier={modifier} lang={lang} />

      {sendersFor && (
        <BlockedSendersModal lang={lang} aliasId={sendersFor.id} aliasEmail={sendersFor.alias_email} onClose={() => { setSendersFor(null); fetchAliases() }} onToast={showToast} />
      )}

      {moving && (
        <MoveDialog
          lang={lang}
          description={APP[lang].mailboxes.moveOne(moving.alias_email)}
          targets={moveTargets(mailboxes || [], moving.destination_email)}
          onMove={target => handleMove(moving, target)}
          onClose={() => setMoving(null)}
        />
      )}

      {deleting && (
        <Modal
          title={text.deleteTitle}
          tone="danger"
          onClose={() => setDeleting(null)}
          closeLabel={common.close}
          wide
          footer={(
            <>
              <Button variant="secondary" onClick={() => setDeleting(null)}>{common.cancel}</Button>
              {deleting.status === 'active' && <Button variant="secondary" action="confirm" onClick={() => confirmDelete(deleting, 'disable')}>{text.disableInstead}</Button>}
              <DeleteButton label={text.deleteForever} openWidth={220} open onClick={() => confirmDelete(deleting, 'delete')} />
            </>
          )}
          description={
            <>
              <span className="mono dash-delete__addr">{deleting.alias_email}</span>{text.deleteText}
              {deleting.status === 'active' && <><br /><br />{text.deleteHint}</>}
            </>
          }
        />
      )}

      {optionsOpen && (
        <Modal
          title={text.optionsTitle}
          description={text.optionsText}
          onClose={() => setOptionsOpen(false)}
          closeLabel={common.close}
          footer={(
            <>
              <Button variant="secondary" onClick={() => setOptionsOpen(false)}>{common.cancel}</Button>
              <Button type="submit" form="dash-options-form" action="generate" loading={creating} pendingLabel={common.generating} disabled={verifiedMailboxes.length === 0 && (mailboxes || []).length === 0}>{text.createAlias}</Button>
            </>
          )}
        >
          <form
            id="dash-options-form"
            onSubmit={e => {
              e.preventDefault()
              create({ destination_id: optionMailbox || null, label: optionNote.trim(), domain_id: optionDomain, local_part: optionLocalPart.trim(), short: optionShort })
            }}
            className="form-stack"
          >
            <div className="ui-field">
              <Select label={text.inbox} value={optionMailbox} onChange={e => setOptionMailbox(e.target.value)}>
                {(mailboxes || []).map(m => (
                  <option key={m.id} value={m.id}>{m.email}{m.is_default ? text.byDefault : ''}{m.verified ? '' : text.toConfirm}</option>
                ))}
              </Select>
              <Link href="/settings?onglet=boites" className="ui-link dash-options__link">{text.addAnother}</Link>
            </div>
            <Input label={text.note} optional={text.optional} hint={text.noteHint} value={optionNote} onChange={e => setOptionNote(e.target.value.slice(0, NOTE_MAX_LENGTH))} placeholder={text.notePlaceholder} autoFocus />
            {domains.some(d => d.verified) && (
              <div className="form-row">
                <Select label={ft.dashboard.domainLabel} value={optionDomain ?? ''} onChange={e => setOptionDomain(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">{ft.dashboard.defaultDomain}</option>
                  {domains.filter(d => d.verified).map(d => <option key={d.id} value={d.id}>@{d.domain}</option>)}
                </Select>
                {optionDomain && <Input label={ft.dashboard.localPart} hint={ft.dashboard.localPartHint} value={optionLocalPart} onChange={e => setOptionLocalPart(e.target.value.slice(0, 64))} placeholder={text.localPlaceholder} mono />}
              </div>
            )}
            {!(optionDomain && optionLocalPart.trim()) && (
              <div className="device-choice">
                <label htmlFor="alias-short" className="device-choice__text">
                  {ft.dashboard.shortLabel}
                  <span id="alias-short-help">{ft.dashboard.shortHint}</span>
                </label>
                <Switch id="alias-short" checked={optionShort} onChange={setOptionShort} label={ft.dashboard.shortLabel} describedBy="alias-short-help" />
              </div>
            )}
          </form>
        </Modal>
      )}
    </div>
  )
}
