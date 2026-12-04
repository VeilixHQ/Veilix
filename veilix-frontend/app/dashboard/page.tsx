'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { getAliases, getAccount, createAlias, disableAlias, enableAlias, deleteAlias, resendConfirmation, dismissLeak, getDomains, getMailboxes, addMailbox, resendMailbox, updateAliasNote, Account, ApiError, CustomDomain, Mailbox } from '@/lib/api'
import { BlockedSendersModal } from '@/components/BlockedSendersModal'
import { FT, errorMessage } from '@/lib/translations-features'
import { useAuth } from '@/hooks/useAuth'
import { useInactivityTimeout } from '@/hooks/useInactivityTimeout'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { UserMenu } from '@/components/UserMenu'
import { InactivityWarning } from '@/components/InactivityWarning'
import { SessionExpiredModal } from '@/components/SessionExpiredModal'
import { UpgradeModal, UpgradeReason } from '@/components/UpgradeModal'
import { BetaPanel } from '@/components/BetaPanel'
import { Modal } from '@/components/Modal'
import { Check, Copy, Inbox, MoreHorizontal, Search, ShieldAlert, Trash2, Ban } from 'lucide-react'
import { Button, ButtonLink, Container, DeleteButton, EmptyState, Input, Meter, Notice, Popover, Select, Spinner, Status, Switch, Toast, useToast } from '@/components/ui'
import '@/components/app/app.css'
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
          <div style={{ flex: '1 1 260px' }}>
            <Input label="Votre adresse e-mail" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@exemple.fr" autoComplete="email" required />
          </div>
          <Button type="submit" action="send" loading={busy} pendingLabel="Envoi…" disabled={!email.trim()} style={{ height: 44 }}>Recevoir le lien de confirmation</Button>
        </form>
      </div>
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
        className="ui-input alias-note__input"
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
      />
    )
  }
  return (
    <button
      type="button"
      className="alias-note"
      data-empty={!alias.label || undefined}
      onClick={() => setEditing(true)}
      aria-label={alias.label ? `Modifier la note : ${alias.label}` : `Ajouter une note à ${alias.alias_email}`}
    >
      {alias.label || '+ Ajouter une note (ex. le site)'}
    </button>
  )
}

function RowMenu({ alias, onSenders, onDelete }: { alias: Alias; onSenders: () => void; onDelete: () => void }) {
  return (
    <Popover
      label={`Actions pour ${alias.alias_email}`}
      width={220}
      trigger={props => (
        <button type="button" className="icon-btn" aria-label={`Plus d'actions pour ${alias.alias_email}`} {...props}>
          <MoreHorizontal aria-hidden size={18} />
        </button>
      )}
    >
      {close => (
        <>
          <button role="menuitem" type="button" className="ui-menu-item" onClick={() => { close(); onSenders() }}><Ban aria-hidden />Expéditeurs bloqués</button>
          <button role="menuitem" type="button" className="ui-menu-item ui-menu-item--danger" onClick={() => { close(); onDelete() }}><Trash2 aria-hidden />Supprimer l’alias…</button>
        </>
      )}
    </Popover>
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
    return <div className="app-shell" style={{ display: 'grid', placeItems: 'center' }}><Spinner /></div>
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
    <div className="app-shell app-shell--flex">
      {showWarning && <InactivityWarning countdown={countdown} onStay={stayConnected} />}
      {sessionExpired && <SessionExpiredModal onClose={() => setSessionExpired(false)} />}
      {upgradeReason && <UpgradeModal reason={upgradeReason} onClose={() => setUpgradeReason(null)} />}
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} title={toast.title} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" rightSlot={<UserMenu plan={planLabel(account?.plan)} />} />

      <main id="contenu" className="app-main">
        <Container size="narrow">
          {activating && (
            <div style={{ marginBottom: 20 }}>
              <Notice role="status"><span className="ui-spinner" style={{ display: 'inline-block', verticalAlign: '-2px', marginRight: 8 }} aria-hidden />Activation de votre abonnement en cours… Cela prend généralement quelques secondes.</Notice>
            </div>
          )}

          <div className="ui-page-header">
            <div style={{ minWidth: 0 }}>
              <h1 className="ui-h1">Mes alias</h1>
            </div>
            {canCreate && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button variant="secondary" action="filter" onClick={() => { setOptionMailbox(defaultMailbox?.id || ''); setOptionsOpen(true) }}>Options</Button>
                <Button action="generate" loading={creating} pendingLabel="Génération…" onClick={() => create()}>Nouvel alias</Button>
              </div>
            )}
          </div>

          <UsageLine account={account} mailboxes={mailboxes || []} />

          <BetaPanel onFeedbackSent={refresh} />

          {needsMailbox && <MailboxSetup mailboxes={mailboxes || []} onChanged={() => { fetchMailboxes(); fetchAccount() }} onToast={showToast} />}

          {aliases.length > 5 && (
            <div className="toolbar">
              <div className="toolbar__search">
                <Input type="search" aria-label="Rechercher un alias ou une note" placeholder="Adresse ou note…" value={search} onChange={e => setSearch(e.target.value)} leading={<Search aria-hidden />} />
              </div>
            </div>
          )}

          {loading ? (
            <Spinner label="Chargement de vos alias" />
          ) : aliases.length === 0 ? (
            canCreate && (
              <EmptyState
                icon={<Inbox />}
                title="Créez votre premier alias"
                action={<Button size="lg" action="generate" loading={creating} pendingLabel="Génération…" onClick={() => create()}>Créer un alias</Button>}
              >
                Un clic suffit : l’adresse est générée et copiée. Collez-la sur le site à la place de votre adresse personnelle.
              </EmptyState>
            )
          ) : filtered.length === 0 ? (
            <EmptyState icon={<Search />} title="Aucun résultat" action={<Button variant="secondary" action="close" onClick={() => setSearch('')}>Effacer la recherche</Button>}>
              Aucun alias ne correspond à « {search} ».
            </EmptyState>
          ) : (
            <ul className="alias-list" aria-label="Vos alias">
              {filtered.map(alias => {
                const isActive = alias.status === 'active'
                return (
                  <li key={alias.id} className="alias-row alias-row--compact" data-status={alias.status} data-new={highlight === alias.id || undefined}>
                    <div className="alias-row__main">
                      <div className="alias-row__top">
                        <span className="alias-row__addr">{alias.alias_email}</span>
                        <button type="button" className="ui-copy" data-copied={copied === alias.id} onClick={() => handleCopy(alias)} aria-label={`Copier ${alias.alias_email}`}>
                          <span className="ui-swap" aria-hidden><Copy /><Check /></span>
                          <span>{copied === alias.id ? 'Copié' : 'Copier'}</span>
                        </button>
                        {alias.status === 'pending' && <Status tone="warn">En attente de confirmation</Status>}
                      </div>
                      <NoteField alias={alias} onToast={showToast} onSaved={note => setAliases(list => list.map(a => a.id === alias.id ? { ...a, label: note } : a))} />
                      <div className="alias-row__meta">
                        <span className="ui-num">{ft.dashboard.stats(alias.forwarded_count ?? 0, alias.blocked_count ?? 0)}</span>
                        {multipleDestinations && <span>vers {alias.destination_email}</span>}
                      </div>
                      {alias.leak_detected_at && (
                        <div className="alias-row__leak alias-row__leak--warn">
                          <ShieldAlert aria-hidden />
                          <span><strong>{ft.dashboard.leak}</strong> : {ft.dashboard.leakTitle}</span>
                          <button type="button" onClick={() => handleDismissLeak(alias)}>{ft.dashboard.dismiss}</button>
                        </div>
                      )}
                    </div>
                    <div className="alias-row__actions">
                      {alias.status === 'pending' ? (
                        <Button variant="secondary" size="sm" action="send" onClick={() => handleResend(alias)}>Renvoyer le lien</Button>
                      ) : (
                        <div className="alias-row__toggle">
                          <Switch id={`alias-toggle-${alias.id}`} size="sm" checked={isActive} onChange={() => handleToggle(alias)} label={`${isActive ? 'Désactiver' : 'Activer'} ${alias.alias_email}`} />
                          <label htmlFor={`alias-toggle-${alias.id}`} aria-hidden>{isActive ? 'Actif' : 'Désactivé'}</label>
                        </div>
                      )}
                      <RowMenu alias={alias} onSenders={() => setSendersFor(alias)} onDelete={() => setDeleting(alias)} />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Container>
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
              <span className="mono" style={{ color: 'var(--ink)', overflowWrap: 'anywhere' }}>{deleting.alias_email}</span> sera supprimé définitivement et ne pourra pas être recréé. Le site qui le connaît ne pourra plus vous écrire, y compris pour une facture ou un mot de passe oublié.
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
              <Link href="/settings" className="ui-link" style={{ fontSize: 'var(--t-xs)', width: 'fit-content' }}>Ajouter une autre boîte</Link>
            </div>
            <Input label="Note" optional="facultatif" hint="Par exemple le site où vous utilisez cet alias." value={optionNote} onChange={e => setOptionNote(e.target.value.slice(0, NOTE_MAX_LENGTH))} placeholder="ex. amazon.fr" />
            {domains.some(d => d.verified) && (
              <div className="form-row">
                <Select label={ft.dashboard.domainLabel} value={optionDomain ?? ''} onChange={e => setOptionDomain(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">{ft.dashboard.defaultDomain}</option>
                  {domains.filter(d => d.verified).map(d => <option key={d.id} value={d.id}>@{d.domain}</option>)}
                </Select>
                {optionDomain && <Input label={ft.dashboard.localPart} hint={ft.dashboard.localPartHint} value={optionLocalPart} onChange={e => setOptionLocalPart(e.target.value.slice(0, 64))} placeholder="boutique" mono />}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <Button variant="ghost" onClick={() => setOptionsOpen(false)}>Annuler</Button>
              <Button type="submit" action="generate" loading={creating} pendingLabel="Génération…" disabled={verifiedMailboxes.length === 0 && (mailboxes || []).length === 0}>Créer l’alias</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
