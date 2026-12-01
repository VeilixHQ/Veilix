'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { getAliases, getAccount, createAlias, disableAlias, enableAlias, deleteAlias, resendConfirmation, dismissLeak, getDomains, getMailboxes, addMailbox, resendMailbox, updateAliasNote, Account, ApiError, CustomDomain, Mailbox } from '@/lib/api'
import { BlockedSendersModal } from '@/components/BlockedSendersModal'
import { FT, errorMessage } from '@/lib/translations-features'
import { useAuth } from '@/hooks/useAuth'
import { useInactivityTimeout } from '@/hooks/useInactivityTimeout'
import { Toast, useToast } from '@/components/Toast'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { UserMenu } from '@/components/UserMenu'
import { InactivityWarning } from '@/components/InactivityWarning'
import { SessionExpiredModal } from '@/components/SessionExpiredModal'
import { UpgradeModal, UpgradeReason } from '@/components/UpgradeModal'
import { BetaPanel } from '@/components/BetaPanel'
import { Button } from '@/components/Button'
import { Input } from '@/components/Input'
import { Modal } from '@/components/Modal'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { planLabel } from '@/lib/plans'

type Alias = {
  id: number
  alias_email: string
  destination_email: string
  label: string | null
  status: string
  domain_id?: number | null
  forwarded_count?: number
  blocked_count?: number
  leak_detected_at?: string | null
}

const UPGRADE_REASONS: Record<string, UpgradeReason> = {
  NO_CREDITS: 'credits',
  LIMIT_REACHED_PRO: 'quota',
  LIMIT_REACHED: 'quota',
}

const NOTE_MAX_LENGTH = 64
const PAYMENT_CONFIRM_ATTEMPTS = 10
const PAYMENT_CONFIRM_DELAY_MS = 2000
const MAILBOX_POLL_MS = 5000

const PANEL: React.CSSProperties = {
  background: 'var(--c-0d0d10)',
  border: '1px solid rgba(var(--ink),0.08)',
  borderRadius: 14,
  padding: 24,
}

function detailOf(result: unknown): string | null {
  if (result && typeof result === 'object' && 'detail' in result) {
    const detail = (result as { detail: unknown }).detail
    return typeof detail === 'string' ? detail : 'ERROR'
  }
  return null
}

function UsageLine({ account, mailboxes }: { account: Account | null; mailboxes: Mailbox[] }) {
  if (!account) return null
  const used = account.aliases_used
  const quota = account.alias_quota
  const ratio = quota ? Math.min(used / quota, 1) : 0
  const parts = [
    quota ? `${used} / ${quota} alias actifs` : `${used} alias actif${used > 1 ? 's' : ''}`,
    account.destination_limit ? `${mailboxes.length} / ${account.destination_limit} boîtes` : null,
  ].filter(Boolean)
  return (
    <div style={{ marginTop: 6 }}>
      <p style={{ fontSize: 13, color: 'var(--c-94a3b8)' }}>{parts.join(' · ')}</p>
      {quota !== null && quota > 0 && ratio >= 0.8 && (
        <div style={{ maxWidth: 260, marginTop: 8 }}>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={quota} aria-valuenow={used} aria-label="Alias actifs sur la limite de votre offre" style={{ height: 5, borderRadius: 4, background: 'rgba(var(--ink),0.08)', overflow: 'hidden' }}>
            <div style={{ width: `${ratio * 100}%`, height: '100%', background: ratio >= 1 ? 'var(--c-f87171)' : 'var(--c-fbbf24)' }} />
          </div>
          <p style={{ fontSize: 12, color: 'var(--c-fbbf24)', marginTop: 6 }}>
            {ratio >= 1 ? 'Limite atteinte : désactivez un alias inutilisé pour en créer un autre.' : 'Vous approchez de la limite de votre offre.'}
          </p>
        </div>
      )}
    </div>
  )
}

function MailboxSetup({ mailboxes, onChanged, onToast }: { mailboxes: Mailbox[]; onChanged: () => void; onToast: (message: string, type?: 'success' | 'error' | 'info') => void }) {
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
      onToast(errorMessage('fr', error instanceof ApiError ? error.message : null, "Ajout impossible. Vérifiez l'adresse et réessayez."), 'error')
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
      <section aria-labelledby="mailbox-title" style={{ ...PANEL, borderColor: 'rgba(124,58,237,0.3)', marginBottom: 24 }}>
        <h2 id="mailbox-title" style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Confirmez votre boîte de réception</h2>
        <p role="status" style={{ fontSize: 14, color: 'var(--c-cbd5e1)', lineHeight: 1.65 }}>
          Un lien vient d&apos;être envoyé à <strong>{pending.email}</strong>. Ouvrez-le pour activer la réception : cette page se met à jour toute seule. Vous pouvez déjà créer vos alias, ils s&apos;activeront à la confirmation.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
          <Button variant="secondary" size="sm" onClick={resend}>Renvoyer le lien</Button>
          <Link href="/settings" style={{ fontSize: 13, color: 'var(--c-a78bfa)', alignSelf: 'center' }}>Corriger l&apos;adresse</Link>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="mailbox-title" style={{ ...PANEL, borderColor: 'rgba(124,58,237,0.3)', marginBottom: 24 }}>
      <h2 id="mailbox-title" style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>Où voulez-vous recevoir vos e-mails ?</h2>
      <p style={{ fontSize: 14, color: 'var(--c-94a3b8)', lineHeight: 1.65, marginBottom: 16 }}>
        Indiquez votre adresse personnelle une seule fois. Les sites ne la verront jamais : ils ne connaîtront que vos alias. Elle est chiffrée avec une clé propre à votre compte.
      </p>
      <form onSubmit={submit} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 260px' }}>
          <Input label="Votre adresse e-mail" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@exemple.fr" autoComplete="email" required />
        </div>
        <Button type="submit" variant="primary" size="md" loading={busy} disabled={!email.trim()}>Recevoir le lien de confirmation</Button>
      </form>
    </section>
  )
}

function NoteField({ alias, onSaved, onToast }: { alias: Alias; onSaved: (note: string | null) => void; onToast: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(alias.label || '')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  async function save() {
    const note = value.trim()
    setEditing(false)
    if (note === (alias.label || '')) return
    try {
      await updateAliasNote(alias.id, note)
      onSaved(note || null)
    } catch {
      setValue(alias.label || '')
      onToast('Note non enregistrée. Réessayez.', 'error')
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={value}
        maxLength={NOTE_MAX_LENGTH}
        onChange={e => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={e => {
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') { setValue(alias.label || ''); setEditing(false) }
        }}
        aria-label={`Note de l'alias ${alias.alias_email}`}
        placeholder="ex. amazon.fr"
        style={{ width: '100%', maxWidth: 280, padding: '6px 10px', borderRadius: 7, border: '1px solid rgba(124,58,237,0.4)', background: 'var(--c-060608)', color: 'var(--c-f1f5f9)', fontSize: 13, fontFamily: 'Inter, sans-serif' }}
      />
    )
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      aria-label={alias.label ? `Modifier la note : ${alias.label}` : `Ajouter une note à ${alias.alias_email}`}
      style={{ background: 'none', border: 'none', padding: '4px 0', cursor: 'pointer', fontSize: 13, fontFamily: 'Inter, sans-serif', color: alias.label ? 'var(--c-e2e8f0)' : 'var(--c-94a3b8)', textAlign: 'left', fontStyle: alias.label ? 'normal' : 'italic' }}
    >
      {alias.label || '+ Ajouter une note (ex. le site)'}
    </button>
  )
}

function RowMenu({ alias, onSenders, onDelete }: { alias: Alias; onSenders: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const item: React.CSSProperties = { display: 'block', width: '100%', padding: '10px 12px', border: 'none', background: 'transparent', textAlign: 'left', fontSize: 13, fontFamily: 'Inter, sans-serif', cursor: 'pointer', borderRadius: 7 }
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="icon-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Plus d'actions pour ${alias.alias_email}`} onClick={() => setOpen(o => !o)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {open && (
        <div role="menu" style={{ position: 'absolute', right: 0, top: '100%', marginTop: 6, zIndex: 50, width: 210, padding: 5, background: 'var(--c-111118)', border: '1px solid rgba(var(--ink),0.1)', borderRadius: 10, boxShadow: '0 16px 40px rgba(0,0,0,0.5)' }}>
          <button role="menuitem" type="button" style={{ ...item, color: 'var(--c-cbd5e1)' }} onClick={() => { setOpen(false); onSenders() }}>Expéditeurs bloqués</button>
          <button role="menuitem" type="button" style={{ ...item, color: 'var(--c-f87171)' }} onClick={() => { setOpen(false); onDelete() }}>Supprimer l&apos;alias…</button>
        </div>
      )}
    </div>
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
  const [search, setSearch] = useState('')
  const [copied, setCopied] = useState<number | null>(null)
  const [highlight, setHighlight] = useState<number | null>(null)

  useEffect(() => {
    if (!authLoading && !user) router.push('/access?mode=restore')
  }, [user, authLoading, router])

  const fetchAccount = useCallback(() => {
    const load = (attempt: number): Promise<void> => getAccount()
      .then(next => {
        setAccount(next)
        setActivating(false)
        if (new URLSearchParams(window.location.search).get('paiement') === 'ok') {
          window.history.replaceState(null, '', window.location.pathname)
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

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }

  async function create(options: { destination_id?: string | null; label?: string; domain_id?: number | null; local_part?: string } = {}) {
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
      const copiedOk = await copy(result.alias_email)
      setHighlight(result.id)
      if (copiedOk) setCopied(result.id)
      showToast(
        result.status === 'pending'
          ? `Alias créé${copiedOk ? ' et copié' : ''}. Il s'activera dès la confirmation de votre boîte de réception.`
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
  }

  async function handleToggle(alias: Alias) {
    try {
      const result = alias.status === 'active' ? await disableAlias(alias.id) : await enableAlias(alias.id)
      const detail = detailOf(result)
      if (detail) {
        const reason = UPGRADE_REASONS[detail]
        if (reason) setUpgradeReason(reason)
        else showToast(errorMessage('fr', detail, 'Action impossible pour le moment.'), 'error')
        return
      }
      if (alias.status === 'active') showToast('Alias désactivé : plus aucun e-mail ne sera transféré.', 'info')
      else if (result.status === 'pending') showToast('Alias réactivé : il fonctionnera dès la confirmation de la boîte de réception.', 'info')
      else showToast('Alias activé', 'success')
      fetchAliases()
      fetchAccount()
    } catch {
      showToast('Action impossible. Vérifiez votre connexion et réessayez.', 'error')
    }
  }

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
    try {
      await deleteAlias(alias.id)
      showToast('Alias supprimé définitivement', 'info')
      refresh()
    } catch {
      showToast('Suppression impossible. Réessayez dans un instant.', 'error')
    }
  }

  async function handleDismissLeak(alias: Alias) {
    try {
      await dismissLeak(alias.id)
      fetchAliases()
    } catch {
      showToast('Action impossible pour le moment.', 'error')
    }
  }

  async function handleCopy(alias: Alias) {
    if (await copy(alias.alias_email)) {
      setCopied(alias.id)
      window.setTimeout(() => setCopied(null), 2000)
    } else {
      showToast("Copie impossible : sélectionnez l'adresse et copiez-la à la main.", 'error')
    }
  }

  if (authLoading) {
    return (
      <div role="status" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--c-080808)', color: 'var(--c-94a3b8)', fontSize: 14 }}>
        Chargement…
      </div>
    )
  }
  if (!user) return null

  const verifiedMailboxes = (mailboxes || []).filter(m => m.verified)
  const defaultMailbox = (mailboxes || []).find(m => m.is_default)
  const needsMailbox = mailboxes !== null && (mailboxes.length === 0 || waitingConfirmation)
  const multipleDestinations = new Set(aliases.map(a => a.destination_email)).size > 1
  const q = search.trim().toLowerCase()
  const filtered = [...aliases]
    .sort((a, b) => b.id - a.id)
    .filter(a => !q || a.alias_email.toLowerCase().includes(q) || (a.label || '').toLowerCase().includes(q))
  const canCreate = mailboxes !== null && mailboxes.length > 0

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--c-080808)', color: 'var(--c-f1f5f9)', fontFamily: 'Inter, sans-serif' }}>
      <style>{`
        .alias-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px 20px;align-items:center;padding:14px 18px;background:var(--c-0d0d10);border:1px solid rgba(var(--ink),0.07);border-radius:12px}
        .alias-row.is-new{border-color:rgba(124,58,237,0.5)}
        .alias-controls{display:flex;align-items:center;gap:10px}
        .copy-btn{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;min-height:30px;border-radius:7px;border:1px solid rgba(var(--ink),0.1);background:transparent;color:var(--c-a78bfa);font-size:12px;font-weight:600;font-family:inherit;cursor:pointer}
        @media(max-width:640px){
          .alias-row{grid-template-columns:1fr}
          .alias-controls{justify-content:space-between}
          .dash-header{flex-direction:column;align-items:stretch!important}
        }
      `}</style>
      {showWarning && <InactivityWarning countdown={countdown} onStay={stayConnected} />}
      {sessionExpired && <SessionExpiredModal onClose={() => setSessionExpired(false)} />}
      {upgradeReason && <UpgradeModal reason={upgradeReason} onClose={() => setUpgradeReason(null)} />}
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" rightSlot={<UserMenu plan={planLabel(account?.plan)} />} />

      <main style={{ flex: 1, width: '100%', maxWidth: 960, margin: '0 auto', padding: '96px 20px 64px' }}>
        {activating && (
          <p role="status" style={{ ...PANEL, padding: '14px 18px', marginBottom: 20, fontSize: 14, color: 'var(--c-cbd5e1)' }}>
            Activation de votre abonnement en cours… Cela prend généralement quelques secondes.
          </p>
        )}

        <div className="dash-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 24 }}>
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.8px' }}>Mes alias</h1>
            <UsageLine account={account} mailboxes={mailboxes || []} />
          </div>
          {canCreate && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button variant="primary" size="lg" loading={creating} onClick={() => create()}>+ Nouvel alias</Button>
              <Button variant="secondary" size="lg" onClick={() => { setOptionMailbox(defaultMailbox?.id || ''); setOptionsOpen(true) }}>Options…</Button>
            </div>
          )}
        </div>

        <BetaPanel onFeedbackSent={refresh} />

        {needsMailbox && <MailboxSetup mailboxes={mailboxes || []} onChanged={() => { fetchMailboxes(); fetchAccount() }} onToast={showToast} />}

        {aliases.length > 5 && (
          <div style={{ marginBottom: 16, maxWidth: 360 }}>
            <Input label="Rechercher" placeholder="Adresse ou note…" value={search} onChange={e => setSearch(e.target.value)} type="search" />
          </div>
        )}

        {loading ? (
          <p role="status" style={{ fontSize: 14, color: 'var(--c-94a3b8)' }}>Chargement de vos alias…</p>
        ) : aliases.length === 0 ? (
          canCreate && (
            <div style={{ ...PANEL, textAlign: 'center', padding: '40px 24px' }}>
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Créez votre premier alias</h2>
              <p style={{ fontSize: 14, color: 'var(--c-94a3b8)', lineHeight: 1.65, maxWidth: 440, margin: '0 auto 18px' }}>
                Un clic suffit : l&apos;adresse est générée et copiée. Collez-la sur le site à la place de votre adresse personnelle.
              </p>
              <Button variant="primary" size="lg" loading={creating} onClick={() => create()}>+ Créer un alias</Button>
            </div>
          )
        ) : filtered.length === 0 ? (
          <p role="status" style={{ fontSize: 14, color: 'var(--c-94a3b8)' }}>Aucun alias ne correspond à « {search} ».</p>
        ) : (
          <ul aria-label="Vos alias" style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filtered.map(alias => (
              <li key={alias.id} className={`alias-row${highlight === alias.id ? ' is-new' : ''}`}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: 14, color: alias.status === 'disabled' ? 'var(--c-94a3b8)' : 'var(--c-f1f5f9)', overflowWrap: 'anywhere' }}>{alias.alias_email}</span>
                    <button type="button" className="copy-btn" onClick={() => handleCopy(alias)} aria-label={`Copier ${alias.alias_email}`}>
                      {copied === alias.id ? '✓ Copié' : 'Copier'}
                    </button>
                    {alias.status === 'pending' && (
                      <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 999, color: 'var(--c-c4b5fd)', background: 'rgba(124,58,237,0.12)', border: '1px solid rgba(124,58,237,0.3)' }}>En attente de confirmation</span>
                    )}
                  </div>
                  <NoteField alias={alias} onToast={showToast} onSaved={note => setAliases(list => list.map(a => a.id === alias.id ? { ...a, label: note } : a))} />
                  <div style={{ fontSize: 12, color: 'var(--c-94a3b8)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <span>{ft.dashboard.stats(alias.forwarded_count ?? 0, alias.blocked_count ?? 0)}</span>
                    {multipleDestinations && <span>→ {alias.destination_email}</span>}
                  </div>
                  {alias.leak_detected_at && (
                    <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--c-fbbf24)' }}>
                      <span>{ft.dashboard.leak} : {ft.dashboard.leakTitle}</span>
                      <button type="button" className="copy-btn" style={{ color: 'var(--c-94a3b8)' }} onClick={() => handleDismissLeak(alias)}>{ft.dashboard.dismiss}</button>
                    </div>
                  )}
                </div>
                <div className="alias-controls">
                  {alias.status === 'pending' ? (
                    <Button variant="secondary" size="sm" onClick={() => handleResend(alias)}>Renvoyer le lien</Button>
                  ) : (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--c-94a3b8)', cursor: 'pointer' }}>
                      <button
                        type="button"
                        role="switch"
                        className="switch"
                        aria-checked={alias.status === 'active'}
                        aria-label={`${alias.status === 'active' ? 'Désactiver' : 'Activer'} ${alias.alias_email}`}
                        onClick={() => handleToggle(alias)}
                      />
                      <span aria-hidden>{alias.status === 'active' ? 'Actif' : 'Désactivé'}</span>
                    </label>
                  )}
                  <RowMenu alias={alias} onSenders={() => setSendersFor(alias)} onDelete={() => setDeleting(alias)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      <SiteFooter t={t} compact />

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
              <span style={{ fontFamily: 'ui-monospace, Menlo, monospace', color: 'var(--c-e2e8f0)', overflowWrap: 'anywhere' }}>{deleting.alias_email}</span> sera supprimé définitivement et ne pourra pas être recréé. Le site qui le connaît ne pourra plus vous écrire, y compris pour une facture ou un mot de passe oublié.
              {deleting.status === 'active' && <><br /><br />Pour simplement ne plus rien recevoir, désactivez-le : vous pourrez le réactiver plus tard.</>}
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {deleting.status === 'active' && <Button variant="primary" size="md" onClick={() => confirmDelete(deleting, 'disable')} style={{ width: '100%' }}>Désactiver plutôt</Button>}
            <Button variant="danger" size="md" onClick={() => confirmDelete(deleting, 'delete')} style={{ width: '100%' }}>Supprimer définitivement</Button>
            <Button variant="secondary" size="md" onClick={() => setDeleting(null)} style={{ width: '100%' }}>Annuler</Button>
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
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label htmlFor="option-mailbox" style={{ fontSize: 13, color: 'var(--c-94a3b8)', fontWeight: 500 }}>Boîte de réception</label>
              <select id="option-mailbox" value={optionMailbox} onChange={e => setOptionMailbox(e.target.value)} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--c-0d0d0d)', border: '1px solid rgba(var(--ink),0.12)', color: 'var(--c-f1f5f9)', fontSize: 14, fontFamily: 'Inter, sans-serif' }}>
                {(mailboxes || []).map(m => (
                  <option key={m.id} value={m.id}>{m.email}{m.is_default ? ' (par défaut)' : ''}{m.verified ? '' : ' – à confirmer'}</option>
                ))}
              </select>
              <Link href="/settings" style={{ fontSize: 12.5, color: 'var(--c-a78bfa)' }}>Ajouter une autre boîte</Link>
            </div>
            <Input label="Note (facultatif)" hint="Par exemple le site où vous utilisez cet alias." value={optionNote} onChange={e => setOptionNote(e.target.value.slice(0, NOTE_MAX_LENGTH))} placeholder="ex. amazon.fr" />
            {domains.some(d => d.verified) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor="option-domain" style={{ fontSize: 13, color: 'var(--c-94a3b8)', fontWeight: 500 }}>{ft.dashboard.domainLabel}</label>
                <select id="option-domain" value={optionDomain ?? ''} onChange={e => setOptionDomain(e.target.value ? Number(e.target.value) : null)} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--c-0d0d0d)', border: '1px solid rgba(var(--ink),0.12)', color: 'var(--c-f1f5f9)', fontSize: 14, fontFamily: 'Inter, sans-serif' }}>
                  <option value="">{ft.dashboard.defaultDomain}</option>
                  {domains.filter(d => d.verified).map(d => <option key={d.id} value={d.id}>@{d.domain}</option>)}
                </select>
                {optionDomain && <Input label={ft.dashboard.localPart} hint={ft.dashboard.localPartHint} value={optionLocalPart} onChange={e => setOptionLocalPart(e.target.value.slice(0, 64))} placeholder="boutique" />}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <Button type="button" variant="secondary" size="md" onClick={() => setOptionsOpen(false)}>Annuler</Button>
              <Button type="submit" variant="primary" size="md" loading={creating} disabled={verifiedMailboxes.length === 0 && (mailboxes || []).length === 0}>Créer l&apos;alias</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
