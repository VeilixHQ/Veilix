'use client'
import { useState, useEffect, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { DeviceMode, getDeviceMode, getIdentity, setDeviceMode } from '@/lib/crypto'
import { Account, ApiError, BillingStatus, billing, exportAccount, getAccount } from '@/lib/api'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button, ButtonLink } from '@/components/Button'
import { Toast, useToast } from '@/components/Toast'
import { Modal } from '@/components/Modal'
import { UserMenu } from '@/components/UserMenu'
import { BadgeDefs, BadgeRow } from '@/components/Badges'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { planLabel } from '@/lib/plans'
import { PgpPanel } from '@/components/settings/PgpPanel'
import { ApiTokensPanel } from '@/components/settings/ApiTokensPanel'
import { NotificationsPanel } from '@/components/settings/NotificationsPanel'
import { RecoveryPanel } from '@/components/settings/RecoveryPanel'
import { DomainsPanel } from '@/components/settings/DomainsPanel'
import { MailboxesPanel } from '@/components/settings/MailboxesPanel'
import { CARD } from '@/components/settings/shared'
import { DeleteAccount } from '@/components/BetaPanel'

type TabType = 'boites' | 'securite' | 'abonnement' | 'donnees'

const TABS: { id: TabType; label: string }[] = [
  { id: 'boites', label: 'Boîtes de réception' },
  { id: 'securite', label: 'Sécurité et accès' },
  { id: 'abonnement', label: 'Abonnement' },
  { id: 'donnees', label: 'Données et compte' },
]

const PLAN_DESCRIPTIONS: Record<string, string> = {
  credits: "Aucun abonnement actif. Vos alias existants continuent de fonctionner ; choisissez une offre pour en créer d'autres.",
  pro: '100 alias actifs, 3 boîtes de réception, réponse depuis l’alias et blocage en un clic depuis l’e-mail.',
  pack: 'Alias illimités, 10 boîtes de réception, chiffrement PGP, API et signalement des expéditeurs inhabituels, avec un prix garanti tant que l’abonnement reste actif.',
  premium: 'Alias illimités, 10 boîtes de réception, chiffrement PGP, API et signalement des expéditeurs inhabituels.',
  admin: 'Compte administrateur, sans limite.',
}

const ACTIVE_STATUSES = ['trialing', 'active', 'past_due']

function subscribeNothing() {
  return () => {}
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 8, color: 'var(--c-f1f5f9)' }}>{children}</h2>
}

function P({ children }: { children: React.ReactNode }) {
  return <p style={{ fontSize: 13.5, color: 'var(--c-94a3b8)', lineHeight: 1.65, marginBottom: 16 }}>{children}</p>
}

function readTab(): TabType {
  const value = new URLSearchParams(window.location.search).get('onglet')
  return TABS.some(tab => tab.id === value) ? (value as TabType) : 'boites'
}

export default function SettingsPage() {
  const router = useRouter()
  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const initialTab = useSyncExternalStore(subscribeNothing, readTab, () => 'boites' as TabType)
  const [chosenTab, setChosenTab] = useState<TabType | null>(null)
  const activeTab = chosenTab ?? initialTab
  const [keyId, setKeyId] = useState<string | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null)
  const [openingPortal, setOpeningPortal] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [device, setDevice] = useState<DeviceMode>('personal')
  const [showKey, setShowKey] = useState(false)
  const [keyCopied, setKeyCopied] = useState(false)

  useEffect(() => {
    getIdentity().then(id => {
      if (!id) {
        router.push('/access?mode=restore')
        return
      }
      setKeyId(id.keyId)
      setDevice(getDeviceMode())
      getAccount().then(setAccount).catch(error => {
        if (error instanceof ApiError && error.status === 402) router.push('/pricing?paiement=requis')
      })
      billing.status().then(setBillingStatus).catch(() => {})
    })
  }, [router])

  function selectTab(id: TabType) {
    setChosenTab(id)
    window.history.replaceState(null, '', `/settings?onglet=${id}`)
  }

  async function handleExport() {
    setExporting(true)
    try {
      const data = await exportAccount()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `veilix-export-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      URL.revokeObjectURL(url)
      showToast('Export téléchargé', 'success')
    } catch {
      showToast('Export impossible pour le moment. Réessayez dans un instant.', 'error')
    } finally {
      setExporting(false)
    }
  }

  async function handleManageSubscription() {
    setOpeningPortal(true)
    try {
      const { url } = await billing.portal()
      window.location.assign(url)
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : 'Espace de paiement indisponible pour le moment.', 'error')
      setOpeningPortal(false)
    }
  }

  function changeDevice(mode: DeviceMode) {
    setDeviceMode(mode)
    setDevice(mode)
    showToast(mode === 'shared' ? 'Appareil partagé : déconnexion à la fermeture de l’onglet et après 15 minutes.' : 'Vous restez connecté sur cet appareil.', 'success')
  }

  async function copyKey() {
    if (!keyId) return
    try {
      await navigator.clipboard.writeText(keyId)
      setKeyCopied(true)
      window.setTimeout(() => setKeyCopied(false), 2000)
    } catch {
      showToast('Copie impossible : sélectionnez la clé à la main.', 'error')
    }
  }

  if (!keyId) {
    return (
      <div role="status" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--c-080808)', color: 'var(--c-94a3b8)', fontSize: 14 }}>
        Chargement des paramètres…
      </div>
    )
  }

  const plan = account?.plan ?? ''
  const subscribed = ACTIVE_STATUSES.includes(billingStatus?.subscription_status ?? '')
  const periodEnd = billingStatus?.period_end ? new Date(`${billingStatus.period_end}Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null
  const statusLabel: Record<string, string> = { trialing: "Période d'essai", active: 'Actif', past_due: 'Paiement en retard', canceled: 'Résilié', unpaid: 'Impayé' }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--c-080808)', color: 'var(--c-f1f5f9)', fontFamily: 'Inter, sans-serif' }}>
      <style>{`
        .settings-tabs{display:flex;gap:4px;overflow-x:auto;border-bottom:1px solid rgba(var(--ink),0.08);margin-bottom:28px}
        .settings-tab{padding:12px 14px;font-size:13.5px;font-weight:600;background:transparent;border:none;border-bottom:2px solid transparent;color:var(--c-94a3b8);cursor:pointer;white-space:nowrap;font-family:inherit}
        .settings-tab[aria-selected="true"]{color:var(--c-f1f5f9);border-bottom-color:var(--c-8b5cf6)}
      `}</style>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" rightSlot={<UserMenu plan={planLabel(account?.plan)} />} />
      <main style={{ flex: 1, width: '100%', maxWidth: 860, margin: '0 auto', padding: '96px 20px 64px' }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.8px', marginBottom: 20 }}>Paramètres</h1>

        <div role="tablist" aria-label="Sections des paramètres" className="settings-tabs">
          {TABS.map(tab => (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              role="tab"
              type="button"
              className="settings-tab"
              aria-selected={activeTab === tab.id}
              aria-controls={`panel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={e => {
                const index = TABS.findIndex(item => item.id === tab.id)
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault()
                  const next = TABS[(index + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]
                  selectTab(next.id)
                  document.getElementById(`tab-${next.id}`)?.focus()
                }
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {activeTab === 'boites' && (
            <>
              <MailboxesPanel limit={account?.destination_limit} onToast={showToast} />
              {account && <NotificationsPanel lang="fr" plan={plan} onToast={showToast} />}
              {account && <PgpPanel lang="fr" plan={plan} onToast={showToast} />}
              {account?.custom_domains_available && <DomainsPanel lang="fr" plan={plan} onToast={showToast} />}
            </>
          )}

          {activeTab === 'securite' && (
            <>
              <section style={CARD} aria-labelledby="device-title">
                <H2><span id="device-title">Cet appareil</span></H2>
                <P>Sur votre appareil personnel, restez connecté. Sur un ordinateur partagé ou public, Veilix vous déconnecte à la fermeture de l&apos;onglet et après 15 minutes d&apos;inactivité.</P>
                <div role="radiogroup" aria-labelledby="device-title" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {([['personal', 'Appareil personnel : rester connecté'], ['shared', 'Appareil partagé ou public : déconnexion automatique']] as [DeviceMode, string][]).map(([value, label]) => (
                    <label key={value} htmlFor={`device-${value}`} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: 'var(--c-cbd5e1)', cursor: 'pointer' }}>
                      <input id={`device-${value}`} type="radio" name="device" checked={device === value} onChange={() => changeDevice(value)} style={{ accentColor: '#7c3aed', width: 16, height: 16 }} />
                      {label}
                    </label>
                  ))}
                </div>
              </section>
              <RecoveryPanel lang="fr" onToast={showToast} />
              {account && <ApiTokensPanel lang="fr" plan={plan} apiUrl={process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'} onToast={showToast} />}
              <section style={CARD} aria-labelledby="key-title">
                <H2><span id="key-title">Clé d&apos;accès</span></H2>
                <P>Votre clé donne un accès complet à votre compte. Vous n&apos;en avez normalement pas besoin : pour vous reconnecter, utilisez votre passkey, votre fichier ou votre phrase de 12 mots.</P>
                <Button variant="secondary" size="sm" onClick={() => setShowKey(true)}>Afficher ma clé</Button>
              </section>
            </>
          )}

          {activeTab === 'abonnement' && (
            <>
              <section style={CARD} aria-labelledby="plan-title">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <H2><span id="plan-title">{account ? planLabel(account.plan) : 'Chargement…'}</span></H2>
                    {billingStatus?.subscription_status && (
                      <p style={{ fontSize: 12.5, color: 'var(--c-a78bfa)', fontWeight: 600, marginBottom: 8 }}>
                        {statusLabel[billingStatus.subscription_status] ?? billingStatus.subscription_status}
                        {periodEnd ? ` · prochaine échéance le ${periodEnd}` : ''}
                      </p>
                    )}
                  </div>
                </div>
                {account && <P>{PLAN_DESCRIPTIONS[account.plan] ?? ''}</P>}
                {billingStatus?.can_manage ? (
                  <>
                    <P>Moyen de paiement, factures, changement d&apos;offre et résiliation se gèrent dans l&apos;espace sécurisé de Stripe, notre prestataire de paiement.</P>
                    <Button variant="primary" size="md" loading={openingPortal} onClick={handleManageSubscription}>Gérer mon abonnement</Button>
                  </>
                ) : billingStatus?.open && !subscribed ? (
                  <ButtonLink href="/pricing" size="md">Choisir une offre</ButtonLink>
                ) : (
                  <P>Le paiement en ligne n&apos;est pas encore ouvert pour votre compte. Rien ne vous sera prélevé sans votre accord.</P>
                )}
              </section>
              {account && account.badges.length > 0 && (
                <section style={CARD} aria-labelledby="badges-title">
                  <H2><span id="badges-title">Vos badges</span></H2>
                  <P>Merci d&apos;avoir soutenu Veilix dès ses débuts.</P>
                  <BadgeDefs />
                  <BadgeRow badges={account.badges} />
                </section>
              )}
            </>
          )}

          {activeTab === 'donnees' && (
            <>
              <section style={CARD} aria-labelledby="export-title">
                <H2><span id="export-title">Exporter mes données</span></H2>
                <P>Un fichier JSON avec vos alias, leurs notes et compteurs, vos boîtes de réception, vos expéditeurs bloqués, vos préférences et vos moyens de récupération (sans leur secret). Votre clé d&apos;accès n&apos;y figure pas.</P>
                <Button variant="secondary" size="sm" loading={exporting} onClick={handleExport}>Télécharger mes données (JSON)</Button>
              </section>
              <section style={{ ...CARD, borderColor: 'rgba(248,113,113,0.25)' }}>
                <DeleteAccount />
              </section>
              <p style={{ fontSize: 13, color: 'var(--c-94a3b8)' }}>
                Ce que Veilix conserve, et pourquoi : <Link href="/transparence" style={{ color: 'var(--c-a78bfa)' }}>page Transparence</Link>.
              </p>
            </>
          )}
        </div>
      </main>
      <SiteFooter t={t} compact />

      {showKey && (
        <Modal
          title="Votre clé d'accès"
          tone="danger"
          onClose={() => setShowKey(false)}
          description="Quiconque possède cette clé accède à votre compte. Ne la communiquez jamais, ni par e-mail ni au support : Veilix ne vous la demandera jamais."
        >
          <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12.5, color: 'var(--c-e2e8f0)', background: 'var(--c-060608)', border: '1px solid rgba(var(--ink),0.08)', borderRadius: 8, padding: 12, wordBreak: 'break-all', marginBottom: 14 }}>{keyId}</div>
          <Button variant="secondary" size="md" onClick={copyKey} style={{ width: '100%' }}>{keyCopied ? 'Copiée' : 'Copier la clé'}</Button>
        </Modal>
      )}
    </div>
  )
}
