'use client'
import { Suspense, useCallback, useRef, useState, useEffect, useSyncExternalStore } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { DeviceMode, getDeviceMode, getIdentity, onDeviceModeChange, onIdentityChange, sessionHeld, setDeviceMode } from '@/lib/crypto'
import { clearCopiedSecretBeforeReload } from '@/lib/clipboard'
import { isNetworkFailure, retryLater } from '@/lib/retry'
import { Account, ApiError, BillingStatus, ChangementOffre, billing, exportAccount, getAccount } from '@/lib/api'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button, ButtonLink } from '@/components/Button'
import { Toast, useToast } from '@/components/Toast'
import { Modal } from '@/components/Modal'
import { InactivityWarning } from '@/components/InactivityWarning'
import { SessionExpiredModal } from '@/components/SessionExpiredModal'
import { UserMenu } from '@/components/UserMenu'
import { BadgeDefs, BadgeRow } from '@/components/Badges'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { useInactivityTimeout } from '@/hooks/useInactivityTimeout'
import { planLabel } from '@/lib/plans'
import { goToPayment } from '@/lib/payment'
import { APP } from '@/lib/translations-app'
import { localizedHref } from '@/lib/i18n-routes'
import { PgpPanel } from '@/components/settings/PgpPanel'
import { AppareilsExtension } from '@/components/extension/AppareilsExtension'
import { ApiTokensPanel } from '@/components/settings/ApiTokensPanel'
import { NotificationsPanel } from '@/components/settings/NotificationsPanel'
import { RecoveryPanel } from '@/components/settings/RecoveryPanel'
import { KeyRotationPanel } from '@/components/settings/KeyRotationPanel'
import { DomainsPanel } from '@/components/settings/DomainsPanel'
import { MailboxesPanel } from '@/components/settings/MailboxesPanel'
import { Container, CopyButton, Spinner } from '@/components/ui'
import { useConfirm } from '@/components/app/Confirm'
import '@/components/app/app.css'
import { AccountLeft, DeleteAccount } from '@/components/settings/DeleteAccount'
import { useLeaveAccount } from '@/hooks/useLeaveAccount'
import { usePageRestored } from '@/hooks/usePageRestored'
import { parseServerDate } from '@/lib/dates'

type TabType = 'boites' | 'securite' | 'abonnement' | 'donnees'

const TABS: TabType[] = ['boites', 'securite', 'abonnement', 'donnees']

const HELD_RECHECK_MS = 500

const ACTIVE_STATUSES = ['trialing', 'active', 'past_due']
const UNPAID_STATUSES = ['past_due', 'unpaid']

function subscribeNothing() {
  return () => {}
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="ui-h3 set-title">{children}</h2>
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="set-desc">{children}</p>
}

function readTab(): TabType {
  const value = new URLSearchParams(window.location.search).get('onglet')
  return TABS.includes(value as TabType) ? (value as TabType) : 'boites'
}

function TabFollower({ onChange }: { onChange: () => void }) {
  const requested = useSearchParams().get('onglet')
  useEffect(onChange, [requested, onChange])
  return null
}

export default function SettingsPage() {
  const router = useRouter()
  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const text = APP[lang].settings
  const common = APP[lang].common
  const initialTab = useSyncExternalStore(subscribeNothing, readTab, () => 'boites' as TabType)
  const [chosenTab, setChosenTab] = useState<TabType | null>(null)
  const activeTab = chosenTab ?? initialTab
  const tabsHeld = useRef(false)
  const followAddress = useCallback(() => { if (!tabsHeld.current) setChosenTab(readTab()) }, [])
  const pageLifetime = useRef(new AbortController())
  const [keyId, setKeyId] = useState<string | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null)
  const [unpaid, setUnpaid] = useState(false)
  const [dataOnly, setDataOnly] = useState(false)
  const [changement, setChangement] = useState<ChangementOffre | null>(null)
  const [openingPortal, setOpeningPortal] = useState<'manage' | 'cancel' | null>(null)
  usePageRestored(() => setOpeningPortal(null))
  const [exporting, setExporting] = useState(false)
  const [device, setDevice] = useState<DeviceMode>('personal')
  const [showKey, setShowKey] = useState(false)
  const [confirm, confirmation] = useConfirm(lang)
  const [recoveryVersion, setRecoveryVersion] = useState(0)
  const leave = useLeaveAccount(lang, keyId)
  const leaving = leave.working || leave.receipt !== null
  const holdTabs = leave.working || (leave.receipt !== null && (dataOnly || unpaid))
  const leavingNow = useRef(false)
  useEffect(() => {
    leavingNow.current = leaving
    tabsHeld.current = holdTabs
  }, [leaving, holdTabs])
  const { showWarning, countdown, stayConnected, sessionExpired, endReason } = useInactivityTimeout({
    shared: device === 'shared',
    onExpire: () => {
      setShowKey(false)
      setKeyId(null)
    },
  })

  useEffect(() => {
    let alive = true
    let stopRetry = () => {}
    getIdentity().then(id => {
      if (!alive) return
      if (!id) {
        router.push(readTab() === 'abonnement' ? '/access?mode=restore&retour=abonnement' : '/access?mode=restore')
        return
      }
      setKeyId(id.keyId)
      setDevice(getDeviceMode())
      const statusRequest = billing.status()
      const keepUnpaid = async () => {
        const status = await statusRequest.catch(() => null)
        if (!alive) return
        if (status?.can_manage && UNPAID_STATUSES.includes(status.subscription_status ?? '')) setUnpaid(true)
        else if (readTab() === 'donnees') setDataOnly(true)
        else router.push('/pricing?paiement=requis')
      }
      const loadAccount = (attempt: number) => getAccount().then(setAccount).catch(error => {
        if (error instanceof ApiError && error.status === 402) void keepUnpaid()
        else if (isNetworkFailure(error) && attempt < 3 && alive) stopRetry = retryLater(() => loadAccount(attempt + 1), 3000 * (attempt + 1))
      })
      loadAccount(0)
      statusRequest
        .then(status => {
          if (!alive) return null
          setBillingStatus(status)
          return status.open && [...ACTIVE_STATUSES, ...UNPAID_STATUSES].includes(status.subscription_status ?? '') ? billing.changement() : null
        })
        .then(lu => { if (alive && lu) setChangement(lu) })
        .catch(() => {})
    })
    return () => {
      alive = false
      stopRetry()
    }
  }, [router])

  useEffect(() => {
    const lifetime = new AbortController()
    pageLifetime.current = lifetime
    return () => lifetime.abort()
  }, [])

  useEffect(() => onDeviceModeChange(() => setDevice(getDeviceMode())), [])

  useEffect(() => {
    if (!keyId) return
    let alive = true
    const stopListening = onIdentityChange(async () => {
      const leavingOnArrival = leavingNow.current
      while (alive && sessionHeld()) await new Promise(resolve => setTimeout(resolve, HELD_RECHECK_MS))
      const current = await getIdentity()
      if (!alive || !current || current.keyId === keyId) return
      setShowKey(false)
      setKeyId(null)
      const stay = leavingOnArrival || leavingNow.current
      const signal = pageLifetime.current.signal
      await clearCopiedSecretBeforeReload(signal)
      if (!stay && !signal.aborted) window.location.reload()
    })
    return () => {
      alive = false
      stopListening()
    }
  }, [keyId])

  function selectTab(id: TabType) {
    setChosenTab(id)
    window.history.replaceState(null, '', `/settings?onglet=${id}`)
  }

  async function handleExport() {
    const ask = APP[lang].confirm.sharedExport
    if (getDeviceMode() === 'shared' && !(await confirm({ title: ask.title, description: ask.text, confirmLabel: ask.action, action: 'download' }))) return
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
      showToast(text.exported, 'success')
    } catch {
      showToast(text.exportFailed, 'error')
    } finally {
      setExporting(false)
    }
  }

  async function openPortal(reason: 'manage' | 'cancel') {
    setOpeningPortal(reason)
    try {
      const { url } = await billing.portal(reason === 'cancel')
      goToPayment(url)
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : text.portalFailed, 'error')
      setOpeningPortal(null)
    }
  }

  async function revealKey() {
    const current = await getIdentity()
    if (!current) {
      setShowKey(false)
      setKeyId(null)
      router.push('/access?mode=restore')
      return
    }
    setKeyId(current.keyId)
    setShowKey(true)
  }

  async function changeDevice(mode: DeviceMode) {
    try {
      await setDeviceMode(mode)
    } catch {
      setDevice(getDeviceMode())
      showToast(text.deviceFailed, 'error')
      return
    }
    setDevice(mode)
    showToast(mode === 'shared' ? text.deviceShared : text.devicePersonal, 'success')
  }

  useEffect(() => {
    if (activeTab === 'donnees' || (unpaid && activeTab === 'abonnement')) return
    if (unpaid || dataOnly) router.push('/pricing?paiement=requis')
  }, [unpaid, dataOnly, activeTab, router])

  const signedOut = sessionExpired || !keyId
  const stopped = leave.receipt !== null || (leave.failed && !sessionExpired)
  const left = endReason !== 'idle' && (leave.step === 'deleted' || (signedOut && stopped && !leave.working))
  if (left) {
    return (
      <div className="app-shell app-shell--flex">
        <SiteNav t={t} lang={lang} setLang={setLang} />
        <main id="contenu" className="app-main">
          <Container size="narrow"><AccountLeft leave={leave} lang={lang} /></Container>
        </main>
        <SiteFooter t={t} compact />
      </div>
    )
  }

  if (sessionExpired) {
    return <div className="app-shell set-loading"><SessionExpiredModal reason={endReason} lang={lang} /></div>
  }

  if (!keyId) {
    return <div className="app-shell set-loading"><Spinner label={text.loading} /></div>
  }

  const plan = account?.plan ?? ''
  const subscribed = ACTIVE_STATUSES.includes(billingStatus?.subscription_status ?? '')
  const resilie = (subscribed || unpaid) && changement?.resumes === true
  const changementTextes = APP[lang].changement
  const changementLien = changement?.target && !changement.blocked ? (
    <ButtonLink href="/paiement/offre" external variant={changement.target === 'pack' ? 'primary' : 'secondary'} size="md">
      {changement.target === 'pack' ? changementTextes.toPack : changement.scheduled ? changementTextes.keepPack : changementTextes.toPro}
    </ButtonLink>
  ) : null
  const periodEnd = billingStatus?.period_end ? parseServerDate(billingStatus.period_end).toLocaleDateString(common.locale, { day: 'numeric', month: 'long', year: 'numeric' }) : null

  return (
    <div className="app-shell app-shell--flex">
      <Suspense fallback={null}><TabFollower onChange={followAddress} /></Suspense>
      {showWarning && <InactivityWarning countdown={countdown} onStay={stayConnected} lang={lang} />}
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} title={toast.title} onClose={hideToast} lang={lang} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="app" rightSlot={<UserMenu plan={planLabel(account?.plan, lang)} lang={lang} />} />
      <main id="contenu" className="app-main">
        <Container size="narrow">
        <div className="ui-page-header"><h1 className="ui-h1">{text.title}</h1></div>
        <div className="settings-layout">
        <div role="tablist" aria-label={text.sections} aria-orientation="vertical" className="settings-nav">
          {TABS.map(tab => (
            <button
              key={tab}
              id={`tab-${tab}`}
              role="tab"
              type="button"
              aria-selected={activeTab === tab}
              aria-controls={`panel-${tab}`}
              tabIndex={activeTab === tab ? 0 : -1}
              disabled={holdTabs}
              onClick={() => selectTab(tab)}
              onKeyDown={e => {
                const index = TABS.indexOf(tab)
                if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
                  e.preventDefault()
                  const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown'
                  const next = TABS[(index + (forward ? 1 : TABS.length - 1)) % TABS.length]
                  selectTab(next)
                  document.getElementById(`tab-${next}`)?.focus()
                }
              }}
            >
              {text.tabs[tab]}
            </button>
          ))}
        </div>

        <div id={`panel-${activeTab}`} role="tabpanel" tabIndex={-1} aria-labelledby={`tab-${activeTab}`} className="settings-body">
          {activeTab === 'boites' && (
            <>
              <MailboxesPanel limit={account?.destination_limit} onToast={showToast} lang={lang} />
              {account && <NotificationsPanel lang={lang} plan={plan} onToast={showToast} />}
              {account && <PgpPanel lang={lang} plan={plan} onToast={showToast} />}
              {account?.custom_domains_available && <DomainsPanel lang={lang} plan={plan} onToast={showToast} />}
            </>
          )}

          {activeTab === 'securite' && (
            <>
              <section className="ui-panel" aria-labelledby="device-title">
                <H2><span id="device-title">{text.deviceTitle}</span></H2>
                <P>{text.deviceText}</P>
                <div role="radiogroup" aria-labelledby="device-title" className="choice__options choice__options--column">
                  {([['personal', text.devicePersonalOption], ['shared', text.deviceSharedOption]] as [DeviceMode, string][]).map(([value, label]) => (
                    <label key={value} htmlFor={`device-${value}`} className="choice__option">
                      <input id={`device-${value}`} type="radio" name="device" checked={device === value} onChange={() => changeDevice(value)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </section>
              <RecoveryPanel key={recoveryVersion} lang={lang} onToast={showToast} />
              {account && <AppareilsExtension lang={lang} onToast={showToast} />}
              {account && <ApiTokensPanel lang={lang} plan={plan} apiUrl={process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'} onToast={showToast} />}
              <section className="ui-panel" aria-labelledby="key-title">
                <H2><span id="key-title">{text.keyTitle}</span></H2>
                <P>{text.keyText}</P>
                <Button variant="secondary" size="sm" action="reveal" onClick={revealKey}>{text.showKey}</Button>
              </section>
              <KeyRotationPanel
                lang={lang}
                onToast={showToast}
                onRotated={next => { setKeyId(next); setRecoveryVersion(version => version + 1) }}
                onRecoveryCreated={() => setRecoveryVersion(version => version + 1)}
              />
            </>
          )}

          {activeTab === 'abonnement' && (
            <>
              <section className="ui-panel" aria-labelledby="plan-title">
                <div className="set-split set-split--top">
                  <div>
                    <H2><span id="plan-title">{account ? planLabel(account.plan, lang) : unpaid ? text.unpaidTitle : common.loading}</span></H2>
                    {billingStatus?.subscription_status && (
                      <p className="ui-tag set-plan-tag">
                        {text.subscription[billingStatus.subscription_status] ?? billingStatus.subscription_status}
                        {periodEnd && !resilie && !unpaid ? text.nextPayment(periodEnd) : ''}
                      </p>
                    )}
                  </div>
                </div>
                {account && <P>{text.plans[account.plan] ?? ''}</P>}
                {billingStatus?.can_manage ? (
                  <>
                    {unpaid && <P>{resilie ? text.unpaidCanceled : text.unpaidText}</P>}
                    <P>{text.portalText}</P>
                    {subscribed && <P>{text.withdrawalText}<Link href="/retractation" className="ui-link">{text.withdrawalLink}</Link>.</P>}
                    {resilie && periodEnd && <P>{changementTextes.canceled(periodEnd)}</P>}
                    {subscribed && !resilie && !unpaid && <P>{text.cancelText}</P>}
                    {!resilie && changement?.scheduled && changement.effective_on && <P>{changementTextes.planned(parseServerDate(`${changement.effective_on}T12:00:00`).toLocaleDateString(common.locale, { day: 'numeric', month: 'long', year: 'numeric' }))}</P>}
                    <div className="set-actions">
                    {changementLien}
                    <Button variant={changement?.target === 'pack' ? 'secondary' : 'primary'} size="md" action="external" progress loading={openingPortal === 'manage'} disabled={openingPortal === 'cancel'} pendingLabel={text.openingStripe} onClick={() => openPortal('manage')}>{text.manage}</Button>
                    {(subscribed || unpaid) && !resilie && <Button variant="secondary" size="md" action="external" progress loading={openingPortal === 'cancel'} disabled={openingPortal === 'manage'} pendingLabel={text.openingStripe} onClick={() => openPortal('cancel')}>{text.cancel}</Button>}
                    </div>
                  </>
                ) : billingStatus?.open && !subscribed ? (
                  <ButtonLink href="/pricing" size="md">{text.choosePlan}</ButtonLink>
                ) : (
                  <P>{text.notOpen}</P>
                )}
              </section>
              {account && account.badges.length > 0 && (
                <section className="ui-panel" aria-labelledby="badges-title">
                  <H2><span id="badges-title">{text.badgesTitle}</span></H2>
                  <P>{text.badgesText}</P>
                  <BadgeDefs />
                  <BadgeRow badges={account.badges} />
                </section>
              )}
            </>
          )}

          {activeTab === 'donnees' && (
            <>
              <section className="ui-panel" aria-labelledby="export-title">
                <H2><span id="export-title">{text.exportTitle}</span></H2>
                <P>{text.exportText}</P>
                <Button variant="secondary" size="sm" action="download" loading={exporting} pendingLabel={text.preparing} onClick={handleExport}>{text.exportButton}</Button>
              </section>
              <DeleteAccount leave={leave} lang={lang} />
              <p className="set-desc set-desc--flush">
                {text.transparencyBefore}<Link href={localizedHref('/transparence', lang)} className="ui-link">{text.transparencyLink}</Link>.
              </p>
            </>
          )}
        </div>
        </div>
        </Container>
      </main>
      <SiteFooter t={t} compact />
      {confirmation}

      {showKey && (
        <Modal
          title={text.keyModalTitle}
          tone="danger"
          onClose={() => setShowKey(false)}
          closeLabel={common.close}
          description={text.keyModalText}
        >
          <div className="set-code">{keyId}</div>
          {device === 'shared'
            ? <p className="set-desc set-desc--flush">{text.keySharedNoCopy}</p>
            : <CopyButton value={keyId} appearance="button" size="md" sensitive label={text.copyKey} copiedLabel={text.keyCopied} onError={() => showToast(text.copyKeyFailed, 'error')} />}
        </Modal>
      )}
    </div>
  )
}
