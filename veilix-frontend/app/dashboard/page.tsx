'use client'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { getAliases, getAccount, createAlias, disableAlias, enableAlias, deleteAlias, resendConfirmation, dismissLeak, getDomains, getMailboxes, addMailbox, resendMailbox, Account, ApiError, CustomDomain, Mailbox } from '@/lib/api'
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
import { AliasRow, AliasSkeleton, NOTE_MAX_LENGTH } from '@/components/dashboard/AliasRow'
import { GettingStarted } from '@/components/dashboard/GettingStarted'
import { CommandPalette } from '@/components/dashboard/CommandPalette'
import { ShortcutsDialog } from '@/components/dashboard/ShortcutsDialog'
import { aliasMatches, sortAliases, SORT_ORDERS, STATUS_FILTERS, type Alias, type SortOrder, type StatusFilter } from '@/components/dashboard/types'
import { Command, Inbox, Search } from 'lucide-react'
import { Button, ButtonLink, Container, DeleteButton, EmptyState, Input, Kbd, Meter, Notice, Segmented, Select, Spinner, Toast, useToast } from '@/components/ui'
import '@/components/app/app.css'
import '@/components/dashboard/dashboard.css'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { planLabel } from '@/lib/plans'

const UPGRADE_REASONS: Record<string, UpgradeReason> = {
  NO_CREDITS: 'credits',
  LIMIT_REACHED_PRO: 'quota',
  LIMIT_REACHED: 'quota',
}

const PAYMENT_CONFIRM_ATTEMPTS = 10
const PAYMENT_CONFIRM_DELAY_MS = 2000
const MAILBOX_POLL_MS = 5000
const TOOLBAR_THRESHOLD = 4
const LEAVE_MS = 200

const STATUS_LABELS: Record<StatusFilter, string> = { all: 'Tous', active: 'Actifs', disabled: 'Désactivés', pending: 'En attente' }
const SORT_LABELS: Record<SortOrder, string> = { recent: 'Plus récents', forwarded: 'Plus d’e-mails transférés', blocked: 'Plus d’envois bloqués' }
const EMPTY_FILTER: Record<Exclude<StatusFilter, 'all'>, string> = {
  active: 'Aucun alias actif pour le moment.',
  disabled: 'Aucun alias désactivé : tous vos alias reçoivent leurs e-mails.',
  pending: 'Aucun alias en attente : votre boîte de réception est confirmée.',
}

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

function UsageLine({ account, mailboxes }: { account: Account | null; mailboxes: Mailbox[] }) {
  if (!account) return <div className="quota quota--loading" aria-hidden><span className="ui-skeleton quota__skeleton" /></div>
  const used = account.aliases_used
  const quota = account.alias_quota
  const ratio = quota ? Math.min(used / quota, 1) : 0
  return (
    <div className="quota">
      <div className="quota__main">
        <strong className="ui-num">{quota ? `${used} / ${quota} alias actifs` : `${used} alias actif${used > 1 ? 's' : ''}`}</strong>
        {quota !== null && quota > 0 && <Meter value={used} max={quota} label="Alias actifs sur la limite de votre offre" />}
      </div>
      <div className="quota__side">
        {account.destination_limit ? <span className="ui-num">{mailboxes.length} / {account.destination_limit} boîtes de réception</span> : null}
      </div>
      {quota !== null && quota > 0 && ratio >= 0.8 && (
        <p className="quota__warn" role="status">
          {ratio >= 1 ? 'Limite atteinte : désactivez un alias inutilisé pour en créer un autre.' : 'Vous approchez de la limite de votre offre.'}
        </p>
      )}
    </div>
  )
}

function MailboxSetup({ mailboxes, onChanged, onToast }: { mailboxes: Mailbox[]; onChanged: () => void; onToast: ToastFn }) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = mailboxes.find(m => !m.verified)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await addMailbox(email.trim())
      onToast(`Lien de confirmation envoyé à ${email.trim()}`, 'success')
      setEmail('')
      onChanged()
    } catch (error) {
      onToast(errorMessage('fr', error instanceof ApiError ? error.message : null, 'Ajout impossible. Vérifiez l’adresse et réessayez.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    if (!pending) return
    try {
      await resendMailbox(pending.id)
      onToast(`Nouveau lien envoyé à ${pending.email}`, 'success')
    } catch (error) {
      onToast(errorMessage('fr', error instanceof ApiError ? error.message : null, 'Envoi impossible pour le moment.'), 'error')
    }
  }

  if (pending && mailboxes.length === 1) {
    return (
      <section aria-labelledby="mailbox-title" className="mailbox-setup">
        <div className="mailbox-setup__icon" aria-hidden><span className="ui-spinner" /></div>
        <div>
          <h2 id="mailbox-title" className="ui-h3">Confirmez votre boîte de réception</h2>
          <p role="status">
            Un lien vient d’être envoyé à <strong>{pending.email}</strong>. Ouvrez-le pour activer la réception : cette page se met à jour toute seule. Vous pouvez déjà créer vos alias, ils s’activeront à la confirmation.
          </p>
          <div className="mailbox-setup__actions">
            <Button variant="secondary" size="sm" action="send" onClick={resend}>Renvoyer le lien</Button>
            <ButtonLink href="/settings" variant="ghost" size="sm" action="edit">Corriger l’adresse</ButtonLink>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="mailbox-title" className="mailbox-setup">
      <div className="mailbox-setup__icon" aria-hidden><Inbox /></div>
      <div>
        <h2 id="mailbox-title" className="ui-h2">Où voulez-vous recevoir vos e-mails ?</h2>
        <p>Indiquez votre adresse personnelle une seule fois. Les sites ne la verront jamais : ils ne connaîtront que vos alias. Elle est chiffrée avec une clé propre à votre compte.</p>
        <form onSubmit={submit} className="mailbox-setup__form">
          <div className="mailbox-setup__field">
            <Input label="Votre adresse e-mail" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@exemple.fr" autoComplete="email" required />
          </div>
          <Button type="submit" action="send" loading={busy} pendingLabel="Envoi…" disabled={!email.trim()} className="mailbox-setup__submit">Recevoir le lien de confirmation</Button>
        </form>
      </div>
    </section>
  )
}

export default function Dashboard() {
  const { showWarning, countdown, stayConnected, sessionExpired, setSessionExpired } = useInactivityTimeout()
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const ft = FT.fr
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
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null)
  const [sendersFor, setSendersFor] = useState<Alias | null>(null)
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
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!authLoading && !user) router.push('/access?mode=restore')
  }, [user, authLoading, router])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const set = (name: string, value: string, fallback: string) => (value && value !== fallback ? params.set(name, value) : params.delete(name))
    set('q', search.trim(), '')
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
          showToast('Abonnement activé. Bienvenue sur Veilix !', 'success')
        }
      })
      .catch(error => {
        setAccount(null)
        if (!(error instanceof ApiError && error.status === 402)) return
        const justPaid = new URLSearchParams(window.location.search).get('paiement') === 'ok'
        if (justPaid && attempt < PAYMENT_CONFIRM_ATTEMPTS) {
          setActivating(true)
          return new Promise<void>(resolve => window.setTimeout(resolve, PAYMENT_CONFIRM_DELAY_MS)).then(() => load(attempt + 1))
        }
        router.push('/pricing?paiement=requis')
      })
    return load(0)
  }, [router, showToast])

  const fetchAliases = useCallback(() => getAliases()
    .then(data => { if (Array.isArray(data)) setAliases(data) })
    .catch(() => showToast('Impossible de charger vos alias. Vérifiez votre connexion puis rechargez la page.', 'error'))
    .finally(() => setLoading(false)), [showToast])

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

  const create = useCallback(async (options: { destination_id?: string | null; label?: string; domain_id?: number | null; local_part?: string } = {}) => {
    setCreating(true)
    try {
      const result = await createAlias(options.label || '', options)
      const detail = detailOf(result)
      if (detail) {
        const reason = UPGRADE_REASONS[detail]
        if (reason) {
          setOptionsOpen(false)
          setUpgradeReason(reason)
          fetchAccount()
          return
        }
        showToast(errorMessage('fr', detail, 'Création impossible. Réessayez dans un instant.'), 'error')
        return
      }
      setOptionsOpen(false)
      setOptionNote('')
      setOptionLocalPart('')
      setSearch('')
      setStatusFilter('all')
      setAliases(list => [result as Alias, ...list.filter(a => a.id !== result.id)])
      const copiedOk = await copy(result.alias_email)
      setHighlight(result.id)
      if (copiedOk) setCopied(result.id)
      showToast(
        result.status === 'pending'
          ? `Alias créé${copiedOk ? ' et copié' : ''}. Il s’activera dès la confirmation de votre boîte de réception.`
          : `Alias créé${copiedOk ? ' et copié dans le presse-papiers' : ''} : ${result.alias_email}`,
        result.status === 'pending' ? 'info' : 'success'
      )
      window.setTimeout(() => setCopied(null), 2500)
      refresh()
    } catch {
      showToast('Création impossible. Vérifiez votre connexion et réessayez.', 'error')
    } finally {
      setCreating(false)
    }
  }, [copy, fetchAccount, refresh, showToast])

  const setBusy = useCallback((id: number, busy: boolean) => {
    if (busy) busyRef.current.add(id)
    else busyRef.current.delete(id)
    setBusyIds([...busyRef.current])
  }, [])

  const patchAlias = useCallback((id: number, patch: Partial<Alias>) => {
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
        else showToast(errorMessage('fr', detail, 'Action impossible pour le moment.'), 'error')
        return
      }
      const nextStatus = typeof result?.status === 'string' ? result.status : wasActive ? 'disabled' : 'active'
      patchAlias(alias.id, { status: nextStatus })
      if (wasActive) {
        showToast(`${alias.alias_email} ne transfère plus aucun e-mail.`, 'info', 'Alias désactivé', { label: 'Annuler', onClick: () => { toggle({ ...alias, status: nextStatus }) } })
      } else if (nextStatus === 'pending') {
        showToast('Il fonctionnera dès la confirmation de la boîte de réception.', 'info', 'Alias réactivé')
      } else {
        showToast(`${alias.alias_email} transfère de nouveau vos e-mails.`, 'success', 'Alias activé')
      }
      fetchAccount()
    } catch {
      patchAlias(alias.id, { status: alias.status })
      showToast('Action impossible. Vérifiez votre connexion et réessayez.', 'error')
    } finally {
      setBusy(alias.id, false)
    }
  }, [fetchAccount, patchAlias, setBusy, showToast])

  async function handleResend(alias: Alias) {
    try {
      const result = await resendConfirmation(alias.id)
      const detail = detailOf(result)
      if (detail) {
        showToast(errorMessage('fr', detail, 'Envoi impossible pour le moment.'), 'error')
        return
      }
      showToast(`Lien de confirmation renvoyé à ${alias.destination_email}`, 'success')
    } catch {
      showToast('Envoi impossible. Vérifiez votre connexion et réessayez.', 'error')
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
    setAliases(list => list.filter(a => a.id !== alias.id))
    setLeavingIds(ids => ids.filter(id => id !== alias.id))
    const failure = await removal
    if (failure) {
      setAliases(list => (list.some(a => a.id === alias.id) ? list : [...list, alias]))
      showToast(failure === 'NETWORK' ? 'Suppression impossible. Vérifiez votre connexion et réessayez.' : errorMessage('fr', failure, 'Suppression impossible. Réessayez dans un instant.'), 'error')
      return
    }
    showToast(`${alias.alias_email} a été supprimé définitivement.`, 'info', 'Alias supprimé')
    fetchAccount()
  }

  async function handleDismissLeak(alias: Alias) {
    const previous = alias.leak_detected_at
    patchAlias(alias.id, { leak_detected_at: null })
    try {
      await dismissLeak(alias.id)
    } catch {
      patchAlias(alias.id, { leak_detected_at: previous })
      showToast('Action impossible pour le moment.', 'error')
    }
  }

  const handleCopy = useCallback(async (alias: Alias, announceToast = false) => {
    if (await copy(alias.alias_email)) {
      setCopied(alias.id)
      window.setTimeout(() => setCopied(current => (current === alias.id ? null : current)), 2000)
      if (announceToast) showToast(alias.alias_email, 'success', 'Adresse copiée')
    } else {
      showToast('Copie impossible : sélectionnez l’adresse et copiez-la à la main.', 'error')
    }
  }, [copy, showToast])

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

  if (authLoading) {
    return <div className="app-shell app-shell--center"><Spinner /></div>
  }
  if (!user) return null

  const needsMailbox = mailboxes !== null && (mailboxes.length === 0 || waitingConfirmation)
  const multipleDestinations = new Set(aliases.map(a => a.destination_email)).size > 1
  const showToolbar = aliases.length >= TOOLBAR_THRESHOLD
  const filtering = search.trim() !== '' || statusFilter !== 'all'
  const statusOptions = STATUS_FILTERS.filter(status => status === 'all' || counts[status] > 0 || status === statusFilter)
    .map(status => ({ value: status, label: STATUS_LABELS[status], count: counts[status] }))

  function clearFilters() {
    setSearch('')
    setStatusFilter('all')
  }

  return (
    <div className="app-shell app-shell--flex">
      {showWarning && <InactivityWarning countdown={countdown} onStay={stayConnected} />}
      {sessionExpired && <SessionExpiredModal onClose={() => setSessionExpired(false)} />}
      {upgradeReason && <UpgradeModal reason={upgradeReason} onClose={() => setUpgradeReason(null)} />}
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} title={toast.title} action={toast.action} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" rightSlot={<UserMenu plan={planLabel(account?.plan)} />} />

      <main id="contenu" className="app-main">
        <Container size="narrow">
          {activating && (
            <div className="dash-notice">
              <Notice role="status"><span className="ui-spinner dash-notice__spinner" aria-hidden />Activation de votre abonnement en cours… Cela prend généralement quelques secondes.</Notice>
            </div>
          )}

          <div className="dash-head">
            <div className="dash-head__title">
              <h1 className="ui-h1">Mes alias</h1>
            </div>
            {canCreate && (
              <div className="dash-head__actions">
                <Button variant="secondary" action="filter" onClick={openOptions}>Créer avec options</Button>
                <Button action="generate" loading={creating} pendingLabel="Génération…" onClick={() => create()}>Nouvel alias</Button>
              </div>
            )}
          </div>

          <UsageLine account={account} mailboxes={mailboxes || []} />

          <BetaPanel onFeedbackSent={refresh} />

          {needsMailbox && <MailboxSetup mailboxes={mailboxes || []} onChanged={() => { fetchMailboxes(); fetchAccount() }} onToast={showToast} />}

          {!loading && !needsMailbox && canCreate && (
            <GettingStarted mailboxReady={verifiedMailboxes.length > 0} aliases={aliases} creating={creating} onCreate={() => create()} onCopy={alias => handleCopy(alias, true)} />
          )}

          {showToolbar && (
            <div className="dash-toolbar">
              <div className="dash-toolbar__search">
                <Input ref={searchRef} type="search" aria-label="Filtrer par adresse, note ou boîte de réception" placeholder="Filtrer les alias…" value={search} onChange={e => setSearch(e.target.value)} leading={<Search aria-hidden />} />
              </div>
              <div className="dash-toolbar__end">
                <select className="ui-input dash-toolbar__sort" aria-label="Trier les alias" value={sortOrder} onChange={e => setSortOrder(e.target.value as SortOrder)}>
                  {SORT_ORDERS.map(order => <option key={order} value={order}>{SORT_LABELS[order]}</option>)}
                </select>
                <button type="button" className="cmdk-trigger" onClick={() => setPaletteOpen(true)} aria-label={`Actions rapides : rechercher un alias ou une action (${modifier} K)`}>
                  <Command aria-hidden />Actions rapides<Kbd>{modifier} K</Kbd>
                </button>
              </div>
              <div className="dash-toolbar__filters">
                <Segmented label="Statut des alias" value={statusFilter} onChange={setStatusFilter} options={statusOptions} />
              </div>
            </div>
          )}

          {showToolbar && filtering && filtered.length > 0 && (
            <p className="dash-results" role="status">
              <span className="ui-num">{filtered.length}</span> alias sur {aliases.length}
              <button type="button" onClick={clearFilters}>Tout afficher</button>
            </p>
          )}

          {loading ? (
            <AliasSkeleton />
          ) : aliases.length === 0 ? (
            !canCreate && !needsMailbox ? (
              <EmptyState icon={<Inbox />} title="Ajoutez une boîte de réception">Indiquez où recevoir vos e-mails pour créer vos premiers alias.</EmptyState>
            ) : null
          ) : filtered.length === 0 ? (
            <EmptyState icon={<Search />} title="Aucun alias à afficher" action={<Button variant="secondary" action="close" onClick={clearFilters}>Tout afficher</Button>}>
              {search.trim() ? `Aucun alias ne correspond à « ${search.trim()} »${statusFilter !== 'all' ? ` parmi les alias « ${STATUS_LABELS[statusFilter].toLowerCase()} »` : ''}.` : statusFilter !== 'all' ? EMPTY_FILTER[statusFilter] : null}
            </EmptyState>
          ) : (
            <ul className="alias-list" aria-label="Vos alias">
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
                  onDelete={() => setDeleting(alias)}
                  onNoteSaved={note => patchAlias(alias.id, { label: note })}
                  onToast={showToast}
                />
              ))}
            </ul>
          )}

          {!loading && aliases.length > 0 && (
            <p className="dash-hint">
              Astuce : <Kbd>{modifier} K</Kbd> pour retrouver et copier un alias au clavier. <button type="button" onClick={() => setShortcutsOpen(true)}>Tous les raccourcis</button>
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
        />
      )}

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} modifier={modifier} />

      {sendersFor && (
        <BlockedSendersModal lang="fr" aliasId={sendersFor.id} aliasEmail={sendersFor.alias_email} onClose={() => { setSendersFor(null); fetchAliases() }} onToast={showToast} />
      )}

      {deleting && (
        <Modal
          title="Supprimer cet alias ?"
          tone="danger"
          onClose={() => setDeleting(null)}
          description={
            <>
              <span className="mono dash-delete__addr">{deleting.alias_email}</span> sera supprimé définitivement et ne pourra pas être recréé. Le site qui le connaît ne pourra plus vous écrire, y compris pour une facture ou un mot de passe oublié.
              {deleting.status === 'active' && <><br /><br />Pour simplement ne plus rien recevoir, désactivez-le : vous pourrez le réactiver plus tard.</>}
            </>
          }
        >
          <div className="modal-actions">
            <DeleteButton label="Supprimer définitivement" openWidth={220} open onClick={() => confirmDelete(deleting, 'delete')} />
            <div className="modal-actions__end">
              <Button variant="ghost" onClick={() => setDeleting(null)}>Annuler</Button>
              {deleting.status === 'active' && <Button action="confirm" onClick={() => confirmDelete(deleting, 'disable')}>Désactiver plutôt</Button>}
            </div>
          </div>
        </Modal>
      )}

      {optionsOpen && (
        <Modal title="Nouvel alias" description="Choisissez la boîte de réception et ajoutez une note pour vous souvenir du site." onClose={() => setOptionsOpen(false)} maxWidth={460}>
          <form
            onSubmit={e => {
              e.preventDefault()
              create({ destination_id: optionMailbox || null, label: optionNote.trim(), domain_id: optionDomain, local_part: optionLocalPart.trim() })
            }}
            className="form-stack"
          >
            <div className="ui-field">
              <Select label="Boîte de réception" value={optionMailbox} onChange={e => setOptionMailbox(e.target.value)}>
                {(mailboxes || []).map(m => (
                  <option key={m.id} value={m.id}>{m.email}{m.is_default ? ' (par défaut)' : ''}{m.verified ? '' : ' – à confirmer'}</option>
                ))}
              </Select>
              <Link href="/settings?onglet=boites" className="ui-link dash-options__link">Ajouter une autre boîte</Link>
            </div>
            <Input label="Note" optional="facultatif" hint="Par exemple le site où vous utilisez cet alias." value={optionNote} onChange={e => setOptionNote(e.target.value.slice(0, NOTE_MAX_LENGTH))} placeholder="ex. amazon.fr" autoFocus />
            {domains.some(d => d.verified) && (
              <div className="form-row">
                <Select label={ft.dashboard.domainLabel} value={optionDomain ?? ''} onChange={e => setOptionDomain(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">{ft.dashboard.defaultDomain}</option>
                  {domains.filter(d => d.verified).map(d => <option key={d.id} value={d.id}>@{d.domain}</option>)}
                </Select>
                {optionDomain && <Input label={ft.dashboard.localPart} hint={ft.dashboard.localPartHint} value={optionLocalPart} onChange={e => setOptionLocalPart(e.target.value.slice(0, 64))} placeholder="boutique" mono />}
              </div>
            )}
            <div className="dash-options__actions">
              <Button variant="ghost" onClick={() => setOptionsOpen(false)}>Annuler</Button>
              <Button type="submit" action="generate" loading={creating} pendingLabel="Génération…" disabled={verifiedMailboxes.length === 0 && (mailboxes || []).length === 0}>Créer l’alias</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
