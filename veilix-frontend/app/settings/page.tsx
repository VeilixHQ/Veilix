'use client'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, ArrowUpRight, Download } from 'lucide-react'
import { getIdentity } from '@/lib/crypto'
import { ApiError, BillingStatus, billing, verifyKey, getAccount } from '@/lib/api'
import { SiteNav } from '@/components/landing/SiteNav'
import { T, Lang } from '@/lib/translations'
import { FT } from '@/lib/translations-features'
import { DomainsPanel } from '@/components/settings/DomainsPanel'
import { PgpPanel } from '@/components/settings/PgpPanel'
import { ApiTokensPanel } from '@/components/settings/ApiTokensPanel'
import { NotificationsPanel } from '@/components/settings/NotificationsPanel'
import { RecoveryPanel } from '@/components/settings/RecoveryPanel'
import { DeleteAccount } from '@/components/BetaPanel'
import { UserMenu } from '@/components/UserMenu'
import { Button, ButtonLink, Container, PageHeader, Panel, Spinner, Toast, useActionState, useToast } from '@/components/ui'
import '@/components/app/app.css'

type TabType = 'billing' | 'recovery' | 'domains' | 'pgp' | 'security' | 'privacy' | 'danger'

const PLAN_NAMES: Record<string, string> = { pro: 'Pro', pack: 'Pack de lancement', premium: 'Premium', admin: 'Admin', credits: 'Sans abonnement' }

export default function SettingsPage() {
  const router = useRouter()
  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useState<Lang>('fr')
  const t = T[lang]
  const [activeTab, setActiveTab] = useState<TabType>('billing')
  const [identity, setIdentity] = useState<{ keyId: string } | null>(null)
  const [plan, setPlan] = useState<string>('pro')
  const [domainsAvailable, setDomainsAvailable] = useState(false)
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null)
  const [openingPortal, setOpeningPortal] = useState(false)
  const exportState = useActionState()

  useEffect(() => {
    getIdentity().then(id => {
      if (id) {
        setIdentity({ keyId: id.keyId })
        verifyKey(id.keyId).then(data => {
          if (data && data.exists && data.plan) setPlan(data.plan)
        }).catch(() => {})
        billing.status().then(setBillingStatus).catch(() => {})
        getAccount().then(account => setDomainsAvailable(Boolean(account.custom_domains_available))).catch(() => {})
      } else {
        router.push('/access')
      }
    })
  }, [router])

  async function handleExportData() {
    const currentIdentity = await getIdentity()
    if (!currentIdentity) {
      router.push('/access')
      return
    }
    await exportState.run(async () => {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'
      const res = await fetch(`${apiUrl}/alias`, {
        headers: {
          'X-Veilix-Key-Id': currentIdentity.keyId,
          'X-Client-Source': 'veilix-web',
        },
      })
      const aliasesData = res.ok ? await res.json() : []
      const exportPayload = {
        exportDate: new Date().toISOString(),
        plan,
        aliases: aliasesData,
      }
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `veilix-export-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      URL.revokeObjectURL(url)
    }).then(() => showToast('Export téléchargé', 'success')).catch(() => showToast('Erreur lors de l’export des données', 'error'))
  }

  async function handleManageSubscription() {
    setOpeningPortal(true)
    try {
      const { url } = await billing.portal()
      window.location.assign(url)
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : 'Espace de paiement indisponible pour le moment', 'error')
      setOpeningPortal(false)
    }
  }

  const tabs: { id: TabType; label: string; tone?: 'danger' }[] = [
    { id: 'billing', label: 'Abonnement' },
    { id: 'recovery', label: lang === 'fr' ? 'Récupération' : 'Recovery' },
    ...(domainsAvailable ? [{ id: 'domains' as TabType, label: FT[lang].settings.domainsTab }] : []),
    { id: 'pgp', label: FT[lang].settings.pgpTab },
    { id: 'security', label: 'Développeurs et API' },
    { id: 'privacy', label: 'Confidentialité et données' },
    { id: 'danger', label: FT[lang].settings.dangerTab, tone: 'danger' },
  ]

  if (!identity) {
    return <div className="app-shell" style={{ display: 'grid', placeItems: 'center' }}><Spinner label="Chargement des paramètres" /></div>
  }

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'

  return (
    <div className="app-shell">
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} onClose={hideToast} />}
      <SiteNav
        t={t}
        lang={lang}
        setLang={setLang}
        mode="app"
        rightSlot={<UserMenu plan={PLAN_NAMES[plan] ?? 'Pro'} keyIdShort={`K-${identity.keyId.slice(0, 4).toUpperCase()}…${identity.keyId.slice(-4).toUpperCase()}`} fullKeyId={identity.keyId} />}
      />
      <main id="contenu" className="app-main">
        <Container size="narrow">
          <PageHeader title="Paramètres" description="Abonnement, récupération de votre clé, accès API et confidentialité." />
          <div className="settings-layout">
            <div className="settings-nav" role="tablist" aria-orientation="vertical" aria-label="Sections des paramètres">
              {tabs.map((tab, i) => (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  aria-controls="settings-panel"
                  tabIndex={activeTab === tab.id ? 0 : -1}
                  data-tone={tab.tone}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={e => {
                    const keys = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft']
                    if (!keys.includes(e.key)) return
                    e.preventDefault()
                    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
                    const next = tabs[(i + step + tabs.length) % tabs.length]
                    setActiveTab(next.id)
                    document.getElementById(`tab-${next.id}`)?.focus()
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="settings-body" id="settings-panel" role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
              {activeTab === 'billing' && (
                <>
                  <Panel
                    title="Formule active"
                    description={plan === 'pack'
                      ? 'Alias illimités, chiffrement PGP, clés API, domaines personnalisés bientôt disponibles (jusqu’à 3) et prix garanti tant que l’abonnement reste actif.'
                      : '100 alias, pièces jointes, libellés et 3 boîtes de destination.'}
                    actions={<span className="ui-tag">{PLAN_NAMES[plan] ?? 'Pro'}</span>}
                  >
                    {!billingStatus?.can_manage && (
                      <ButtonLink href="/pricing" variant="secondary" size="sm" iconEnd={<ArrowRight />}>Voir les offres</ButtonLink>
                    )}
                  </Panel>
                  <Panel title="Abonnement et paiement">
                    {billingStatus?.can_manage ? (
                      <>
                        <p className="ui-muted" style={{ fontSize: 'var(--t-sm)', marginBottom: 16, lineHeight: 1.6 }}>
                          Moyen de paiement, factures, changement d’offre et résiliation se gèrent sur l’espace sécurisé de Stripe, notre prestataire de paiement.
                          {billingStatus.period_end && <><br />Prochaine échéance : {new Date(`${billingStatus.period_end}Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</>}
                        </p>
                        <Button variant="secondary" size="sm" iconEnd={<ArrowUpRight />} loading={openingPortal} pendingLabel="Ouverture de Stripe…" onClick={handleManageSubscription}>
                          Gérer mon abonnement
                        </Button>
                      </>
                    ) : (
                      <p className="ui-muted" style={{ fontSize: 'var(--t-sm)', lineHeight: 1.6 }}>
                        {billingStatus?.open
                          ? 'Aucun abonnement enregistré pour cette clé. Choisissez une offre depuis la page Tarifs.'
                          : 'Le paiement en ligne ouvre au lancement officiel de Veilix. Rien ne vous sera prélevé avant.'}
                      </p>
                    )}
                  </Panel>
                </>
              )}
              {activeTab === 'recovery' && <RecoveryPanel lang={lang} onToast={showToast} />}
              {activeTab === 'security' && <ApiTokensPanel lang={lang} plan={plan} apiUrl={apiUrl} onToast={showToast} />}
              {activeTab === 'domains' && domainsAvailable && <DomainsPanel lang={lang} plan={plan} onToast={showToast} />}
              {activeTab === 'danger' && (
                <>
                  <p className="ui-muted" style={{ fontSize: 'var(--t-sm)', lineHeight: 1.6 }}>{FT[lang].settings.dangerDesc}</p>
                  <DeleteAccount />
                </>
              )}
              {activeTab === 'pgp' && <PgpPanel lang={lang} plan={plan} onToast={showToast} />}
              {activeTab === 'privacy' && (
                <>
                  <NotificationsPanel lang={lang} plan={plan} onToast={showToast} />
                  <Panel title="Portabilité des données" description="Téléchargez vos alias et leurs réglages au format JSON. Le fichier ne contient pas votre clé d’accès.">
                    <Button
                      variant="secondary"
                      size="sm"
                      motion="download"
                      icon={<Download />}
                      state={exportState.state}
                      pendingLabel="Préparation…"
                      successLabel="Fichier téléchargé"
                      errorLabel="Réessayer"
                      onClick={handleExportData}
                    >
                      Télécharger mes données
                    </Button>
                  </Panel>
                </>
              )}
            </div>
          </div>
        </Container>
      </main>
    </div>
  )
}
