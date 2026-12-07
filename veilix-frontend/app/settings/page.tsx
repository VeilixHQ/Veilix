'use client'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { getIdentity } from '@/lib/crypto'
import { ApiError, BillingStatus, billing, verifyKey, getAliases } from '@/lib/api'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button } from '@/components/Button'
import { Toast, useToast } from '@/components/Toast'
import { T, Lang } from '@/lib/translations'
import { FT } from '@/lib/translations-features'
import { DomainsPanel } from '@/components/settings/DomainsPanel'
import { PgpPanel } from '@/components/settings/PgpPanel'
import { ApiTokensPanel } from '@/components/settings/ApiTokensPanel'
import { NotificationsPanel } from '@/components/settings/NotificationsPanel'
import { RecoveryPanel } from '@/components/settings/RecoveryPanel'
import { DeleteAccount } from '@/components/BetaPanel'

const TABS = ['billing', 'recovery', 'domains', 'pgp', 'security', 'privacy', 'danger'] as const
type TabType = typeof TABS[number]

function isTab(value: string): value is TabType {
  return (TABS as readonly string[]).includes(value)
}

export default function SettingsPage() {
  const router = useRouter()
  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useState<Lang>('fr')
  const t = T[lang]

  const [activeTab, setActiveTab] = useState<TabType>('billing')
  const [identity, setIdentity] = useState<{ keyId: string } | null>(null)
  const [plan, setPlan] = useState<string>('pro')
  const [activeAliasesCount, setActiveAliasesCount] = useState<number>(0)

  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null)
  const [openingPortal, setOpeningPortal] = useState(false)

  useEffect(() => {
    function syncTab() {
      const hash = window.location.hash.slice(1)
      if (isTab(hash)) setActiveTab(hash)
    }
    syncTab()
    window.addEventListener('hashchange', syncTab)
    return () => window.removeEventListener('hashchange', syncTab)
  }, [])

  function selectTab(tab: TabType) {
    setActiveTab(tab)
    window.history.replaceState(null, '', `#${tab}`)
  }


  useEffect(() => {
    getIdentity().then(id => {
      if (id) {
        setIdentity({ keyId: id.keyId })

        verifyKey(id.keyId).then(data => {
          if (data && data.exists && data.plan) {
            setPlan(data.plan)
          }
        }).catch(() => {})

        billing.status().then(setBillingStatus).catch(() => {})

        getAliases().then(aliases => {
          if (Array.isArray(aliases)) {
            const active = aliases.filter((a: { active?: boolean }) => a.active !== false).length
            setActiveAliasesCount(active)
          }
        }).catch(() => {})
      } else {
        router.push('/access')
      }
    })
  }, [router])

  async function handleExportData() {
    try {
      const currentIdentity = await getIdentity()
      if (!currentIdentity) {
        router.push('/access')
        return
      }

      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'
      const res = await fetch(`${apiUrl}/alias`, {
        headers: {
          'X-Veilix-Key-Id': currentIdentity.keyId,
          'X-Client-Source': 'veilix-web'
        }
      })

      let aliasesData = []
      if (res.ok) {
        aliasesData = await res.json()
      }

      const exportPayload = {
        exportDate: new Date().toISOString(),
        identityKey: currentIdentity.keyId,
        plan: plan,
        aliases: aliasesData
      }

      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const downloadAnchor = document.createElement('a')
      downloadAnchor.href = url
      downloadAnchor.download = `veilix-export-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(downloadAnchor)
      downloadAnchor.click()
      document.body.removeChild(downloadAnchor)
      URL.revokeObjectURL(url)

      showToast('Export JSON généré avec succès', 'success')
    } catch {
      showToast('Erreur lors de l export des données', 'error')
    }
  }

  function handleGoToPricing() {
    router.push('/pricing')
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

  if (!identity) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--c-060608)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-64748b)' }}>
        Chargement des paramètres...
      </div>
    )
  }

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'

  return (
    <div style={{ minHeight: '100vh', background: 'var(--c-060608)', color: 'var(--c-f1f5f9)', fontFamily: 'Inter, sans-serif' }}>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" />

      <main style={{ maxWidth: 840, margin: '0 auto', padding: '120px 24px 80px' }}>
        <h1 style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.6px', marginBottom: 6 }}>Paramètres</h1>
        <p style={{ fontSize: 14, color: 'var(--c-64748b)', marginBottom: 32 }}>
          Gérez votre abonnement, vos accès API et vos préférences de confidentialité.
        </p>

        <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid rgba(var(--ink),0.08)', marginBottom: 28, overflowX: 'auto' }}>
          {[
            { id: 'billing', label: 'Abonnement & Facturation' },
            { id: 'recovery', label: lang === 'fr' ? 'Récupération' : 'Recovery' },
            { id: 'domains', label: FT[lang].settings.domainsTab },
            { id: 'pgp', label: FT[lang].settings.pgpTab },
            { id: 'security', label: 'Développeurs & API' },
            { id: 'privacy', label: 'Confidentialité & Données' },
            { id: 'danger', label: FT[lang].settings.dangerTab }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => selectTab(tab.id as TabType)}
              style={{
                padding: '10px 16px',
                fontSize: 13,
                fontWeight: 600,
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === tab.id ? '2px solid var(--c-8b5cf6)' : '2px solid transparent',
                color: tab.id === 'danger' ? 'var(--c-f87171)' : activeTab === tab.id ? 'var(--c-f1f5f9)' : 'var(--c-64748b)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.2s'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'billing' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ background: 'linear-gradient(135deg, rgba(139,92,246,0.1) 0%, rgba(139,92,246,0.03) 100%)', border: '1px solid rgba(139,92,246,0.25)', borderRadius: 14, padding: '18px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: 'var(--c-c4b5fd)', marginBottom: 6 }}>Protection active</span>
                <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-f1f5f9)', margin: 0 }}>
                  Vous avez actuellement <span style={{ color: 'var(--c-8b5cf6)', fontWeight: 800 }}>{activeAliasesCount} alias actif{activeAliasesCount > 1 ? 's' : ''}</span> qui protègent votre boîte mail principale.
                </p>
              </div>
            </div>

            <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.06)', borderRadius: 14, padding: 24 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Formule active</h2>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(var(--ink),0.02)', padding: 16, borderRadius: 10, border: '1px solid rgba(var(--ink),0.05)', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, color: 'var(--c-8b5cf6)', background: 'rgba(139,92,246,0.1)', padding: '4px 8px', borderRadius: 6 }}>
                    {plan === 'pack' ? 'Pack de lancement' : 'Offre Pro'}
                  </span>
                  <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', marginTop: 8 }}>
                    {plan === 'pack'
                      ? 'Alias illimités, chiffrement PGP, domaines personnalisés bientôt disponibles (jusqu’à 3) et prix garanti tant que l’abonnement reste actif.'
                      : '100 alias actifs, pièces jointes, tags personnalisés et 3 boîtes de destination.'}
                  </p>
                </div>
                <Button variant="primary" size="sm" onClick={handleGoToPricing} style={{ background: 'var(--c-8b5cf6)', borderColor: 'var(--c-8b5cf6)' }}>
                  Changer de plan
                </Button>
              </div>
            </div>

            <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.06)', borderRadius: 14, padding: 24 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Abonnement et paiement</h2>
              {billingStatus?.can_manage ? (
                <>
                  <p style={{ fontSize: 13, color: 'var(--c-64748b)', marginBottom: 16, lineHeight: 1.6 }}>
                    Moyen de paiement, factures, changement d&apos;offre et résiliation se gèrent sur l&apos;espace sécurisé de Stripe, notre prestataire de paiement.
                    {billingStatus.period_end && <><br />Prochaine échéance : {new Date(`${billingStatus.period_end}Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</>}
                  </p>
                  <Button variant="secondary" size="sm" loading={openingPortal} onClick={handleManageSubscription}>
                    Gérer mon abonnement
                  </Button>
                </>
              ) : (
                <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.6 }}>
                  {billingStatus?.open
                    ? 'Aucun abonnement enregistré pour cette clé. Choisissez une offre depuis la page Tarifs.'
                    : 'Le paiement en ligne ouvre au lancement officiel de Veilix. Rien ne vous sera prélevé avant.'}
                </p>
              )}
            </div>
          </div>
        )}

        {activeTab === 'recovery' && (
          <RecoveryPanel lang={lang} onToast={showToast} />
        )}

        {activeTab === 'security' && (
          <ApiTokensPanel lang={lang} plan={plan} apiUrl={apiUrl} onToast={showToast} />
        )}

        {activeTab === 'domains' && (
          <DomainsPanel lang={lang} plan={plan} onToast={showToast} />
        )}

        {activeTab === 'danger' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.6 }}>{FT[lang].settings.dangerDesc}</p>
            <DeleteAccount />
          </div>
        )}

        {activeTab === 'pgp' && (
          <PgpPanel lang={lang} plan={plan} onToast={showToast} />
        )}

        {activeTab === 'privacy' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <NotificationsPanel lang={lang} plan={plan} onToast={showToast} />

            <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.06)', borderRadius: 14, padding: 24 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>Portabilité des données (RGPD)</h2>
              <p style={{ fontSize: 13, color: 'var(--c-64748b)', marginBottom: 16 }}>
                Téléchargez l intégralité de vos alias et configurations enregistrés.
              </p>
              <Button variant="secondary" size="sm" onClick={handleExportData}>
                Télécharger mes données (JSON)
              </Button>
            </div>
          </div>
        )}
      </main>

      <SiteFooter t={t} />
    </div>
  )
}