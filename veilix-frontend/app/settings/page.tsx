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
import { Download, Eye } from 'lucide-react'
import { Container, CopyButton, Spinner } from '@/components/ui'
import '@/components/app/app.css'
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
  return <h2 className="ui-h3" style={{ marginBottom: 6 }}>{children}</h2>
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="ui-muted" style={{ fontSize: 'var(--t-sm)', lineHeight: 1.65, marginBottom: 16, maxWidth: '62ch' }}>{children}</p>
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

  if (!keyId) {
    return <div className="app-shell" style={{ display: 'grid', placeItems: 'center' }}><Spinner label="Chargement des paramètres" /></div>
  }

  const plan = account?.plan ?? ''
  const subscribed = ACTIVE_STATUSES.includes(billingStatus?.subscription_status ?? '')
  const periodEnd = billingStatus?.period_end ? new Date(`${billingStatus.period_end}Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null
  const statusLabel: Record<string, string> = { trialing: "Période d'essai", active: 'Actif', past_due: 'Paiement en retard', canceled: 'Résilié', unpaid: 'Impayé' }

  return (
    <div className="app-shell app-shell--flex">
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" rightSlot={<UserMenu plan={planLabel(account?.plan)} />} />
      <main id="contenu" className="app-main">
        <Container size="narrow">
        <div className="ui-page-header"><h1 className="ui-h1">Paramètres</h1></div>
        <div className="settings-layout">
        <div role="tablist" aria-label="Sections des paramètres" aria-orientation="vertical" className="settings-nav">
          {TABS.map(tab => (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              role="tab"
              type="button"
              aria-selected={activeTab === tab.id}
              aria-controls={`panel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={e => {
                const index = TABS.findIndex(item => item.id === tab.id)
                if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
                  e.preventDefault()
                  const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown'
                  const next = TABS[(index + (forward ? 1 : TABS.length - 1)) % TABS.length]
                  selectTab(next.id)
                  document.getElementById(`tab-${next.id}`)?.focus()
                }
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`} className="settings-body">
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
              <section className="ui-panel" aria-labelledby="device-title">
                <H2><span id="device-title">Cet appareil</span></H2>
                <P>Sur votre appareil personnel, restez connecté. Sur un ordinateur partagé ou public, Veilix vous déconnecte à la fermeture de l&apos;onglet et après 15 minutes d&apos;inactivité.</P>
                <div role="radiogroup" aria-labelledby="device-title" className="choice__options" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                  {([['personal', 'Appareil personnel : rester connecté'], ['shared', 'Appareil partagé ou public : déconnexion automatique']] as [DeviceMode, string][]).map(([value, label]) => (
                    <label key={value} htmlFor={`device-${value}`} className="choice__option">
                      <input id={`device-${value}`} type="radio" name="device" checked={device === value} onChange={() => changeDevice(value)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </section>
              <RecoveryPanel lang="fr" onToast={showToast} />
              {account && <ApiTokensPanel lang="fr" plan={plan} apiUrl={process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'} onToast={showToast} />}
              <section className="ui-panel" aria-labelledby="key-title">
                <H2><span id="key-title">Clé d&apos;accès</span></H2>
                <P>Votre clé donne un accès complet à votre compte. Vous n&apos;en avez normalement pas besoin : pour vous reconnecter, utilisez votre passkey, votre fichier ou votre phrase de 12 mots.</P>
                <Button variant="secondary" size="sm" icon={<Eye />} onClick={() => setShowKey(true)}>Afficher ma clé</Button>
              </section>
            </>
          )}

          {activeTab === 'abonnement' && (
            <>
              <section className="ui-panel" aria-labelledby="plan-title">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <H2><span id="plan-title">{account ? planLabel(account.plan) : 'Chargement…'}</span></H2>
                    {billingStatus?.subscription_status && (
                      <p className="ui-tag" style={{ marginBottom: 10 }}>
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
                    <Button variant="primary" size="md" loading={openingPortal} pendingLabel="Ouverture de Stripe…" onClick={handleManageSubscription}>Gérer mon abonnement</Button>
                  </>
                ) : billingStatus?.open && !subscribed ? (
                  <ButtonLink href="/pricing" size="md">Choisir une offre</ButtonLink>
                ) : (
                  <P>Le paiement en ligne n&apos;est pas encore ouvert pour votre compte. Rien ne vous sera prélevé sans votre accord.</P>
                )}
              </section>
              {account && account.badges.length > 0 && (
                <section className="ui-panel" aria-labelledby="badges-title">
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
              <section className="ui-panel" aria-labelledby="export-title">
                <H2><span id="export-title">Exporter mes données</span></H2>
                <P>Un fichier JSON avec vos alias, leurs notes et compteurs, vos boîtes de réception, vos expéditeurs bloqués, vos préférences et vos moyens de récupération (sans leur secret). Votre clé d&apos;accès n&apos;y figure pas.</P>
                <Button variant="secondary" size="sm" motion="download" icon={<Download />} loading={exporting} pendingLabel="Préparation…" onClick={handleExport}>Télécharger mes données (JSON)</Button>
              </section>
              <DeleteAccount />
              <p className="ui-muted" style={{ fontSize: 'var(--t-sm)' }}>
                Ce que Veilix conserve, et pourquoi : <Link href="/transparence" className="ui-link">page Transparence</Link>.
              </p>
            </>
          )}
        </div>
        </div>
        </Container>
      </main>
      <SiteFooter t={t} compact />

      {showKey && (
        <Modal
          title="Votre clé d'accès"
          tone="danger"
          onClose={() => setShowKey(false)}
          description="Quiconque possède cette clé accède à votre compte. Ne la communiquez jamais, ni par e-mail ni au support : Veilix ne vous la demandera jamais."
        >
          <div className="mono" style={{ fontSize: 13, background: 'var(--surface-sunken)', border: '1px solid var(--line)', borderRadius: 'var(--r-md)', padding: 12, wordBreak: 'break-all', marginBottom: 14 }}>{keyId}</div>
          <CopyButton value={keyId} appearance="button" size="md" label="Copier la clé" copiedLabel="Clé copiée" onError={() => showToast('Copie impossible : sélectionnez la clé à la main.', 'error')} />
        </Modal>
      )}
    </div>
  )
}
