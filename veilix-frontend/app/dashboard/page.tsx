'use client'
import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Inbox, Plus, Search, ShieldAlert, Trash2 } from 'lucide-react'
import { getAliases, getAccount, createAlias, disableAlias, enableAlias, deleteAlias, resendConfirmation, dismissLeak, getDomains, Account, ApiError, CustomDomain } from '@/lib/api'
import { BlockedSendersModal } from '@/components/BlockedSendersModal'
import { FT, errorMessage } from '@/lib/translations-features'
import { getIdentity } from '@/lib/crypto'
import { useAuth } from '@/hooks/useAuth'
import { useInactivityTimeout } from '@/hooks/useInactivityTimeout'
import { SiteNav } from '@/components/landing/SiteNav'
import { UserMenu } from '@/components/UserMenu'
import { InactivityWarning } from '@/components/InactivityWarning'
import { SessionExpiredModal } from '@/components/SessionExpiredModal'
import { UpgradeModal, UpgradeReason } from '@/components/UpgradeModal'
import { BetaPanel } from '@/components/BetaPanel'
import { Button, ConfirmButton, Container, CopyButton, Dialog, EmptyState, Input, Meter, PageHeader, Segmented, Select, Spinner, Status, Switch, Tag, Toast, useToast } from '@/components/ui'
import { T, Lang } from '@/lib/translations'
import '@/components/app/app.css'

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

const LABELS = ['shopping', 'gaming', 'travail', 'newsletter', 'social', 'autre']
const TAG_MAX_LENGTH = 24
const ALL = '__all__'

const PLAN_LABELS: Record<string, string> = {
  credits: 'Sans abonnement',
  pro: 'Pro',
  pack: 'Pack de lancement',
  premium: 'Premium',
  admin: 'Admin',
}

const UPGRADE_REASONS: Record<string, UpgradeReason> = {
  NO_CREDITS: 'credits',
  LIMIT_REACHED_PRO: 'quota',
  LIMIT_REACHED: 'quota',
}

const PAYMENT_CONFIRM_ATTEMPTS = 10
const PAYMENT_CONFIRM_DELAY_MS = 2000

function planLabel(plan: string | undefined) {
  return (plan && PLAN_LABELS[plan]) || 'Pro'
}

function normalizeTag(raw: string) {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, TAG_MAX_LENGTH)
}

function QuotaLine({ account, active, inactive, destinationsLabel }: { account: Account | null; active: number; inactive: number; destinationsLabel: (used: number, limit: number | null | undefined) => string }) {
  const used = account?.aliases_used ?? active + inactive
  const quota = account?.alias_quota ?? null
  return (
    <div className="quota">
      <div className="quota__main">
        <strong className="ui-num">
          {used} alias{quota === null ? '' : quota === 0 ? '' : ` sur ${quota}`}
        </strong>
        {quota !== null && quota > 0 && <Meter value={used} max={quota} label="Alias utilisés sur le quota du plan" />}
        <span>
          <Status tone="ok">{active} actif{active > 1 ? 's' : ''}</Status>
          <span className="ui-faint"> · {inactive} inactif{inactive > 1 ? 's' : ''}</span>
        </span>
      </div>
      <div className="quota__side">
        {account && quota === 0 && <span className="ui-num">{account.credits} crédit{account.credits > 1 ? 's' : ''}, 1 par nouvel alias</span>}
        {account && account.destinations_used !== undefined && <span>{destinationsLabel(account.destinations_used, account.destination_limit)}</span>}
        {account && <Link href="/pricing">Plan {planLabel(account.plan)}</Link>}
      </div>
    </div>
  )
}

function AliasSkeleton() {
  return (
    <ul className="alias-list" aria-hidden>
      {[0, 1, 2].map(i => (
        <li key={i} className="alias-row" style={{ minHeight: 76 }}>
          <span className="ui-skeleton" style={{ width: 40, height: 24, borderRadius: 999 }} />
          <span>
            <span className="ui-skeleton" style={{ display: 'block', width: '60%', height: 14 }} />
            <span className="ui-skeleton" style={{ display: 'block', width: '35%', height: 12, marginTop: 10 }} />
          </span>
        </li>
      ))}
    </ul>
  )
}

export default function Dashboard() {
  const { showWarning, countdown, stayConnected, sessionExpired, setSessionExpired } = useInactivityTimeout()

  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useState<Lang>('fr')
  const t = T[lang]
  const ft = FT[lang]
  const [domains, setDomains] = useState<CustomDomain[]>([])
  const [newDomainId, setNewDomainId] = useState<number | null>(null)
  const [newLocalPart, setNewLocalPart] = useState('')
  const [sendersFor, setSendersFor] = useState<Alias | null>(null)

  const [keyId, setKeyId] = useState<string | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [aliases, setAliases] = useState<Alias[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null)
  const [newDest, setNewDest] = useState('')
  const [newLabel, setNewLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [activeTag, setActiveTag] = useState<string>(ALL)
  const [toggling, setToggling] = useState<number | null>(null)
  const [resending, setResending] = useState<number | null>(null)
  const [leaving, setLeaving] = useState<number | null>(null)

  useEffect(() => {
    if (!authLoading && !user) router.push('/access')
  }, [user, authLoading, router])

  useEffect(() => {
    if (!authLoading && user) {
      getIdentity().then(id => {
        if (id) setKeyId(id.keyId)
      })
    }
  }, [authLoading, user])

  const fetchAccount = useCallback(() => {
    const load = (attempt: number): Promise<void> => getAccount()
      .then(setAccount)
      .catch(error => {
        setAccount(null)
        if (!(error instanceof ApiError && error.status === 402)) return
        const justPaid = new URLSearchParams(window.location.search).get('paiement') === 'ok'
        if (justPaid && attempt < PAYMENT_CONFIRM_ATTEMPTS) {
          return new Promise<void>(resolve => window.setTimeout(resolve, PAYMENT_CONFIRM_DELAY_MS)).then(() => load(attempt + 1))
        }
        router.push('/pricing?paiement=requis')
      })
    return load(0)
  }, [router])

  const fetchAliases = useCallback(() => getAliases()
    .then(data => { if (Array.isArray(data)) setAliases(data) })
    .catch(() => showToast('Erreur lors du chargement', 'error'))
    .finally(() => setLoading(false)), [showToast])

  const refresh = useCallback(() => {
    fetchAliases()
    fetchAccount()
  }, [fetchAliases, fetchAccount])

  useEffect(() => {
    if (!authLoading && user) refresh()
  }, [authLoading, user, refresh])

  useEffect(() => {
    if (!authLoading && user && account && ['pack', 'premium', 'admin'].includes(account.plan)) {
      getDomains().then(setDomains).catch(() => setDomains([]))
    }
  }, [authLoading, user, account])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setCreating(true)
    try {
      const result = await createAlias(newDest, normalizeTag(newLabel), { domain_id: newDomainId, local_part: newLocalPart.trim() })

      if (result.detail) {
        const reason = typeof result.detail === 'string' ? UPGRADE_REASONS[result.detail] : undefined
        if (reason) {
          setShowModal(false)
          setUpgradeReason(reason)
          fetchAccount()
          return
        }
        showToast(errorMessage(lang, result.detail, 'Erreur lors de la création'), 'error')
        return
      }
      setNewLocalPart('')

      setShowModal(false)
      setNewDest('')
      setNewLabel('')
      if (result.status === 'pending') {
        showToast(
          result.confirmation_sent
            ? `Alias créé. Confirmez l'adresse via l'e-mail envoyé à ${result.destination_email}.`
            : 'Alias créé. E-mail de confirmation non envoyé : utilisez « Renvoyer ».',
          'info'
        )
      } else {
        showToast(result.alias_email ? `Alias créé : ${result.alias_email}` : 'Alias créé', 'success')
      }
      refresh()
    } catch {
      showToast('Erreur lors de la création', 'error')
    } finally {
      setCreating(false)
    }
  }

  async function handleToggle(alias: Alias) {
    setToggling(alias.id)
    try {
      if (alias.status === 'active') {
        await disableAlias(alias.id)
        showToast('Alias désactivé : plus aucun e-mail relayé', 'info')
      } else {
        const result = await enableAlias(alias.id)
        if (result.status === 'pending') {
          showToast('Adresse de destination à confirmer par e-mail', 'info')
        } else {
          showToast('Alias activé', 'success')
        }
      }
      await fetchAliases()
    } catch {
      showToast('Erreur', 'error')
    } finally {
      setToggling(null)
    }
  }

  async function handleResend(alias: Alias) {
    setResending(alias.id)
    try {
      const result = await resendConfirmation(alias.id)
      if (result.detail) {
        showToast(typeof result.detail === 'string' ? result.detail : 'Erreur', 'error')
        return
      }
      showToast(`E-mail de confirmation envoyé à ${alias.destination_email}`, 'success')
    } catch {
      showToast('Erreur', 'error')
    } finally {
      setResending(null)
    }
  }

  async function handleDelete(id: number) {
    try {
      await deleteAlias(id)
      setLeaving(id)
      showToast('Alias supprimé', 'info')
      window.setTimeout(() => { setLeaving(null); refresh() }, 220)
    } catch {
      showToast('Erreur', 'error')
    }
  }

  async function handleDismissLeak(alias: Alias) {
    try {
      await dismissLeak(alias.id)
      fetchAliases()
    } catch {
      showToast(ft.settings.error, 'error')
    }
  }

  if (authLoading) {
    return <div className="app-shell" style={{ display: 'grid', placeItems: 'center' }}><Spinner /></div>
  }

  if (!user) return null

  const q = search.toLowerCase()
  const tagCounts = new Map<string, number>()
  aliases.forEach(a => {
    const tag = (a.label || '').trim().toLowerCase()
    if (tag) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
  })
  const userTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const suggestedTags = [...userTags.map(([name]) => name), ...LABELS.filter(l => !tagCounts.has(l))]
  const currentTag = normalizeTag(newLabel)
  const isNewTag = currentTag.length > 0 && !suggestedTags.includes(currentTag)
  const effectiveTag = activeTag !== ALL && tagCounts.has(activeTag) ? activeTag : ALL

  const filtered = aliases.filter(a => {
    const label = (a.label || '').toLowerCase()
    const matchSearch = a.alias_email.toLowerCase().includes(q) || label.includes(q)
    const matchTag = effectiveTag === ALL || label === effectiveTag
    return matchSearch && matchTag
  })
  const activeCount = aliases.filter(a => a.status === 'active').length

  return (
    <div className="app-shell">
      {showWarning && <InactivityWarning countdown={countdown} onStay={stayConnected} />}
      {sessionExpired && <SessionExpiredModal onClose={() => setSessionExpired(false)} />}
      {upgradeReason && <UpgradeModal reason={upgradeReason} onClose={() => setUpgradeReason(null)} />}
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} onClose={hideToast} />}

      <SiteNav
        t={t}
        lang={lang}
        setLang={setLang}
        mode="app"
        rightSlot={
          keyId && (
            <UserMenu
              plan={planLabel(account?.plan)}
              keyIdShort={`K-${keyId.slice(0, 4).toUpperCase()}…${keyId.slice(-4).toUpperCase()}`}
              fullKeyId={keyId}
              badges={account?.badges ?? []}
            />
          )
        }
      />

      <main id="contenu" className="app-main">
        <Container size="narrow">
          <PageHeader
            title="Vos alias"
            description={`${aliases.length} alias enregistré${aliases.length > 1 ? 's' : ''}`}
            actions={<Button motion="create" icon={<Plus />} onClick={() => setShowModal(true)}>Nouvel alias</Button>}
          />

          <BetaPanel onFeedbackSent={refresh} />

          <QuotaLine
            destinationsLabel={ft.dashboard.destinations}
            account={account}
            active={activeCount}
            inactive={aliases.length - activeCount}
          />

          {aliases.length > 0 && (
            <div className="toolbar">
              {aliases.length > 2 && (
                <div className="toolbar__search">
                  <Input
                    type="search"
                    aria-label="Rechercher un alias ou un libellé"
                    placeholder="Rechercher un alias ou un libellé"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    leading={<Search aria-hidden />}
                  />
                </div>
              )}
              {userTags.length > 0 && (
                <div className="toolbar__filters">
                  <Segmented
                    label="Filtrer par libellé"
                    value={effectiveTag}
                    onChange={setActiveTag}
                    options={[{ value: ALL, label: 'Tous', count: aliases.length }, ...userTags.map(([name, count]) => ({ value: name, label: name, count }))]}
                  />
                </div>
              )}
            </div>
          )}

          {loading ? (
            <AliasSkeleton />
          ) : aliases.length === 0 ? (
            <EmptyState
              icon={<Inbox />}
              title="Aucun alias pour l’instant"
              action={<Button motion="create" icon={<Plus />} onClick={() => setShowModal(true)}>Créer mon premier alias</Button>}
            >
              Créez une adresse pour le prochain site où vous vous inscrivez. Les e-mails arriveront dans votre boîte habituelle.
            </EmptyState>
          ) : filtered.length === 0 ? (
            <EmptyState icon={<Search />} title="Aucun résultat" action={<Button variant="secondary" onClick={() => { setSearch(''); setActiveTag(ALL) }}>Effacer la recherche</Button>}>
              Aucun alias ne correspond à « {search || effectiveTag} ».
            </EmptyState>
          ) : (
            <ul className="alias-list" aria-label="Liste des alias">
              {filtered.map(alias => {
                const isActive = alias.status === 'active'
                const isPending = alias.status === 'pending'
                const tag = alias.label?.toLowerCase()
                return (
                  <li key={alias.id} className="alias-row" data-status={alias.status} data-leaving={leaving === alias.id || undefined}>
                    <div className="alias-row__lead">
                      <Switch
                        checked={isActive}
                        busy={toggling === alias.id}
                        disabled={isPending}
                        onChange={() => handleToggle(alias)}
                        label={`${isActive ? 'Désactiver' : 'Activer'} ${alias.alias_email}`}
                      />
                    </div>
                    <div className="alias-row__main">
                      <div className="alias-row__top">
                        <span className="alias-row__addr">{alias.alias_email}</span>
                        <CopyButton value={alias.alias_email} ariaLabel={`Copier ${alias.alias_email}`} onError={() => showToast('Impossible de copier l’adresse', 'error')} />
                      </div>
                      <div className="alias-row__meta">
                        {isPending ? <Status tone="warn">À confirmer</Status> : !isActive && <Status tone="off">Désactivé</Status>}
                        {alias.label && tag && <Tag onClick={() => setActiveTag(effectiveTag === tag ? ALL : tag)} pressed={effectiveTag === tag}>{alias.label}</Tag>}
                        <span className="ui-num">{ft.dashboard.stats(alias.forwarded_count ?? 0, alias.blocked_count ?? 0)}</span>
                      </div>
                      {alias.leak_detected_at && (
                        <div className="alias-row__leak" title={ft.dashboard.leakTitle}>
                          <ShieldAlert aria-hidden />
                          <span>{ft.dashboard.leak}</span>
                          <button type="button" onClick={() => handleDismissLeak(alias)}>{ft.dashboard.dismiss}</button>
                        </div>
                      )}
                    </div>
                    <div className="alias-row__dest" title={alias.destination_email}>
                      <small>Relayé vers</small>
                      {alias.destination_email}
                    </div>
                    <div className="alias-row__actions">
                      {isPending && (
                        <Button variant="secondary" size="sm" motion="send" loading={resending === alias.id} pendingLabel="Envoi…" onClick={() => handleResend(alias)}>
                          Renvoyer
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setSendersFor(alias)}>{ft.dashboard.senders}</Button>
                      <ConfirmButton
                        icon={<Trash2 />}
                        iconOnly
                        ariaLabel={`Supprimer ${alias.alias_email}`}
                        confirmLabel="Supprimer"
                        pendingLabel="Suppression…"
                        onConfirm={() => handleDelete(alias.id)}
                      >
                        Supprimer
                      </ConfirmButton>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Container>
      </main>

      {sendersFor && (
        <BlockedSendersModal lang={lang} aliasId={sendersFor.id} aliasEmail={sendersFor.alias_email} onClose={() => { setSendersFor(null); fetchAliases() }} onToast={showToast} />
      )}

      <Dialog
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Nouvel alias"
        description="Une adresse aléatoire est générée pour le site de votre choix."
      >
        <form id="new-alias" onSubmit={handleCreate} className="form-stack">
          <Input label="E-mail de destination" type="email" autoComplete="email" value={newDest} onChange={e => setNewDest(e.target.value)} placeholder="vous@exemple.fr" required help="Les messages reçus sur l’alias y seront relayés." />
          {domains.some(d => d.verified) && (
            <div className="form-row">
              <Select label={ft.dashboard.domainLabel} value={newDomainId ?? ''} onChange={e => setNewDomainId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">{ft.dashboard.defaultDomain}</option>
                {domains.filter(d => d.verified).map(d => <option key={d.id} value={d.id}>@{d.domain}</option>)}
              </Select>
              {newDomainId && (
                <Input label={ft.dashboard.localPart} value={newLocalPart} onChange={e => setNewLocalPart(e.target.value.slice(0, 64))} placeholder="boutique" mono help={ft.dashboard.localPartHint} />
              )}
            </div>
          )}
          <div>
            <Input
              label="Libellé"
              optional="facultatif"
              value={newLabel}
              onChange={e => setNewLabel(e.target.value.slice(0, TAG_MAX_LENGTH))}
              placeholder="Choisissez ou créez un libellé"
              help={isNewTag ? `Nouveau libellé : ${currentTag}` : undefined}
            />
            <div className="tag-suggest">
              {suggestedTags.map(tag => (
                <Tag key={tag} onClick={() => setNewLabel(currentTag === tag ? '' : tag)} pressed={currentTag === tag}>{tag}</Tag>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap', paddingTop: 4 }}>
            <Button variant="ghost" onClick={() => setShowModal(false)}>Annuler</Button>
            <Button type="submit" motion="create" icon={<Plus />} loading={creating} pendingLabel="Création…">Créer l’alias</Button>
          </div>
        </form>
      </Dialog>
    </div>
  )
}
