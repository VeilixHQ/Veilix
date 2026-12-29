'use client'
import { useState, useEffect, useRef, useSyncExternalStore, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { sessionRevoked, useAuth } from '@/hooks/useAuth'
import '@/components/app/app.css'
import { Toast, useToast } from '@/components/Toast'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button } from '@/components/Button'
import { BackButton, Checkbox, Notice, Switch } from '@/components/ui'
import { ClipboardPaste } from 'lucide-react'
import '@/components/app/payment.css'
import '@/components/app/access.css'
import { InAppNotice } from '@/components/app/InAppNotice'
import { RecoveryPhrase } from '@/components/app/RecoveryPhrase'
import { Input } from '@/components/Input'
import {
  generateIdentity,
  getDeviceMode,
  restoreIdentityFromSeed,
  saveIdentity,
  type VeilixIdentity,
} from '@/lib/crypto'
import { ApiError, BetaPhase, RecoveryPayload, billing, checkAccessCode, getBetaStatus, getPackAvailability, getRecoveryMethods, registerKey, verifyKey } from '@/lib/api'
import { PasskeyFinishRequired, createPasskey, createRecoveryFile, discardRecovery, passkeyLabel, prepareRecoveryChallenge, recoveryErrorMessage, saveFile, unlockWithFile, unlockWithPasskey } from '@/lib/recovery'
import { usePasskeyAvailable } from '@/hooks/usePasskeyAvailable'
import { useIdleConcealed } from '@/hooks/useIdleConcealed'
import { usePageRestored } from '@/hooks/usePageRestored'
import { detailsOffre, lienPaiement, offreDepuisInscription, planEtIntervalle, type OffreId } from '@/lib/offres'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { T } from '@/lib/translations'
import { EMAIL_PATTERN, betaRhythm, betaRights, betaTerms, isPast } from '@/lib/beta'
import { useLang } from '@/hooks/useLang'
import { useInAppBrowser } from '@/lib/inapp'

type Step = 'choice' | 'open' | 'code' | 'generating' | 'method' | 'passkey' | 'file' | 'reveal' | 'confirm' | 'contact' | 'restore'

const subscribeDeviceMode = () => () => {}
const readSharedDevice = () => getDeviceMode() === 'shared'
const serverSharedDevice = () => false

function DeviceChoice({ lang, shared, onChange }: { lang: 'fr' | 'en'; shared: boolean; onChange: (value: boolean) => void }) {
  const title = lang === 'fr' ? 'Appareil partagé ou public' : 'Shared or public device'
  return (
    <div className="device-choice">
      <label htmlFor="shared-device" className="device-choice__text">
        {title}
        <span id="shared-device-help">
          {lang === 'fr'
            ? "Déconnexion à la fermeture de l’onglet et après 15 minutes d’inactivité. Sur votre appareil personnel, laissez désactivé\u00a0: vous restez connecté."
            : 'Signed out when the tab closes and after 15 minutes of inactivity. On your own device, leave it off: you stay signed in.'}
        </span>
      </label>
      <Switch id="shared-device" checked={shared} onChange={onChange} label={title} describedBy="shared-device-help" />
    </div>
  )
}


function AccessContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const mode = searchParams.get('mode')
  const destination = searchParams.get('retour') === 'abonnement' ? '/settings?onglet=abonnement' : '/dashboard'
  const requestedPlan = searchParams.get('plan')
  const requestedOffre = offreDepuisInscription(requestedPlan, searchParams.get('billing'))
  const deviceAlreadyShared = useSyncExternalStore(subscribeDeviceMode, readSharedDevice, serverSharedDevice)
  const [sharedChoice, setSharedDevice] = useState<boolean | null>(null)
  const sharedDevice = sharedChoice ?? deviceAlreadyShared
  const [packLeft, setPackLeft] = useState<boolean | null>(null)
  const [privateBetaRunning, setPrivateBetaRunning] = useState(false)
  const [codeRequested, setCodeRequested] = useState(mode === 'code')
  const [showAllMethods, setShowAllMethods] = useState(false)
  const signupOpen = useSignupOpen()
  const [openSignup, setOpenSignup] = useState(false)
  const [cguAccepted, setCguAccepted] = useState(false)

  const { user, loading: authLoading } = useAuth()

  useEffect(() => {
    if (!authLoading && user) {
      router.push(destination)
    }
  }, [authLoading, user, router, destination])

  const { toast, showToast, hideToast } = useToast()
  usePageRestored(() => setLoading(false))
  const [lang, setLang] = useLang()
  const t = T[lang]

  useEffect(() => {
    if (mode !== 'restore' || !sessionRevoked()) return
    showToast(lang === 'fr' ? 'La clé de ce navigateur n’ouvre plus votre compte (renouvelée ou supprimée sur un autre appareil). Restaurez votre accès avec votre moyen de récupération.' : 'The key in this browser no longer opens your account (renewed or deleted on another device). Restore your access with your recovery method.', 'warning')
  }, [mode, lang, showToast])

  const [step, setStep] = useState<Step>(mode === 'restore' ? 'restore' : mode === 'code' ? 'code' : mode === 'new' ? 'open' : 'choice')
  const [identity, setIdentity] = useState<VeilixIdentity | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [confirmWords, setConfirmWords] = useState<Record<number, string>>({})
  const [phraseIdle, showPhraseAgain] = useIdleConcealed(sharedDevice && identity !== null && revealed)
  const [checkIndices, setCheckIndices] = useState<number[]>([])
  const [contactEmail, setContactEmail] = useState('')
  const [accessCode, setAccessCode] = useState('')
  const [codePhase, setCodePhase] = useState<BetaPhase | null>(null)
  const [needsContact, setNeedsContact] = useState(true)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [checkingCode, setCheckingCode] = useState(false)
  const [restoreWords, setRestoreWords] = useState<string[]>(Array(12).fill(''))
  const [restoreIdle, resumeRestore] = useIdleConcealed(sharedDevice && step === 'restore')
  const restoreInputRefs = useRef<(HTMLInputElement | null)[]>([])
  const backspaceHandled = useRef(false)
  const boundInputs = useRef(new WeakSet<HTMLInputElement>())
  const [loading, setLoading] = useState(false)
  const [pendingRecovery, setPendingRecovery] = useState<RecoveryPayload | null>(null)
  const [additionalRecovery, setAdditionalRecovery] = useState<RecoveryPayload | null>(null)
  const [fileDownloaded, setFileDownloaded] = useState(false)
  const [fileStored, setFileStored] = useState(false)
  const [registered, setRegistered] = useState(false)
  const recoverySavedRef = useRef<boolean | 'unknown'>(true)
  const recoveryFileRef = useRef<{ keyId: string; payload: RecoveryPayload; file: Blob; filename: string } | null>(null)
  const canPasskey = usePasskeyAvailable()
  const inApp = useInAppBrowser()
  const [passkeyFinish, setPasskeyFinish] = useState<(() => Promise<RecoveryPayload>) | null>(null)
  useEffect(() => {
    if (step === 'restore' && canPasskey) void prepareRecoveryChallenge()
  }, [step, canPasskey])
  const restoreFileRef = useRef<HTMLInputElement | null>(null)
  const termsPhase = accessCode.startsWith('VEILIX-PUB') ? 'public' : 'private'

  useEffect(() => {
    getBetaStatus().then(status => {
      setPrivateBetaRunning(Boolean(status.private) && !isPast(status.private.ends_at))
    }).catch(() => {})
    getPackAvailability().then(pack => {
      setPackLeft(pack.remaining > 0)
    }).catch(() => {})
  }, [])

  const packSoldOut = requestedOffre === 'pack' && packLeft === false
  const offre: OffreId = packSoldOut ? 'pro-annuel' : requestedOffre
  const offreDetails = detailsOffre(offre, lang)

  const [seenMode, setSeenMode] = useState(mode)
  if (mode !== seenMode) {
    setSeenMode(mode)
    if (mode === 'restore') setStep('restore')
    if (mode === 'code') {
      setCodeRequested(true)
      setStep('code')
    }
  }

  if (step === 'code' && signupOpen && !codeRequested && !accessCode) setStep('open')

  if (phraseIdle && step === 'confirm') {
    setConfirmWords({})
    setStep('reveal')
  }
  const [restoreEmptied, setRestoreEmptied] = useState(false)
  if (restoreIdle !== restoreEmptied) {
    setRestoreEmptied(restoreIdle)
    if (restoreIdle) setRestoreWords(Array(12).fill(''))
  }

  async function handleGenerate() {
    setStep('generating')
    try {
      const id = await generateIdentity()
      setIdentity(id)
      const words = id.seedPhrase.split(' ')
      const indices = new Set<number>()
      while (indices.size < 3) indices.add(Math.floor(Math.random() * words.length))
      setCheckIndices(Array.from(indices).sort((a, b) => a - b))
      setStep('method')
    } catch {
      showToast(lang === 'fr' ? 'Erreur lors de la génération de la clé' : 'Error generating key', 'error')
      setStep('choice')
    }
  }

  function handleConfirmSubmit() {
    if (!identity) return
    const words = identity.seedPhrase.split(' ')
    const allCorrect = checkIndices.every(i => confirmWords[i]?.trim().toLowerCase() === words[i])
    if (!allCorrect) {
      showToast(lang === 'fr' ? 'Mots incorrects, vérifiez votre sauvegarde' : 'Incorrect words, check your backup', 'error')
      return
    }
    if (needsContact && !registered) {
      setStep('contact')
    } else {
      handleFinalize()
    }
  }

  async function handleCheckCode() {
    if (!accessCode.trim() || !termsAccepted) return
    setCheckingCode(true)
    try {
      const result = await checkAccessCode(accessCode.trim())
      if (!result.valid || !result.phase) {
        showToast(lang === 'fr' ? 'Code invalide, expiré ou déjà utilisé.' : 'Invalid, expired or already used code.', 'error')
        return
      }
      setCodePhase(result.phase)
      setNeedsContact(result.needs_contact)
      await handleGenerate()
    } catch (error) {
      const tooMany = error instanceof ApiError && error.status === 429
      showToast(
        tooMany
          ? (lang === 'fr' ? 'Trop de tentatives. Réessayez dans une heure.' : 'Too many attempts. Try again in an hour.')
          : (lang === 'fr' ? 'Serveur inaccessible. Réessayez plus tard.' : 'Server unreachable. Try again later.'),
        'error'
      )
    } finally {
      setCheckingCode(false)
    }
  }

  async function handleOpenStart() {
    if (!cguAccepted) return
    setOpenSignup(true)
    setNeedsContact(false)
    await handleGenerate()
  }

  function recoveryLabel() {
    return passkeyLabel(lang === 'fr' ? 'fr-FR' : 'en-GB')
  }

  function continueWith(recovery: RecoveryPayload | null) {
    const kept = recovery && pendingRecovery && pendingRecovery.kind !== recovery.kind ? pendingRecovery : additionalRecovery
    setPendingRecovery(recovery)
    setAdditionalRecovery(kept)
    if (needsContact) setStep('contact')
    else handleFinalize(recovery, kept)
  }

  async function handlePasskeySetup() {
    if (!identity) return
    setLoading(true)
    try {
      const recovery = passkeyFinish ? await passkeyFinish() : await createPasskey(identity.keyId, recoveryLabel())
      setPasskeyFinish(null)
      showToast(lang === 'fr' ? 'Passkey créée' : 'Passkey created', 'success')
      continueWith(recovery)
    } catch (error) {
      if (error instanceof PasskeyFinishRequired) {
        setPasskeyFinish(() => error.finish)
        showToast(t.access.passkeyFinish, 'info')
      } else {
        setPasskeyFinish(null)
        showToast(recoveryErrorMessage(error, lang), 'error')
      }
    } finally {
      setLoading(false)
    }
  }

  async function handleFileDownload() {
    if (!identity) return
    if (recoveryFileRef.current?.keyId !== identity.keyId) {
      recoveryFileRef.current = { keyId: identity.keyId, ...(await createRecoveryFile(identity.keyId, recoveryLabel())) }
    }
    const { payload, file, filename } = recoveryFileRef.current
    saveFile(file, filename)
    setPendingRecovery(payload)
    setFileDownloaded(true)
  }

  async function keyAlreadyRegistered(keyId: string): Promise<boolean> {
    try {
      return (await verifyKey(keyId))?.exists === true
    } catch {
      return false
    }
  }

  async function registerOnce(keyId: string, recovery: RecoveryPayload | null, additional: RecoveryPayload | null): Promise<boolean | 'unknown'> {
    try {
      const result = await registerKey(keyId, openSignup ? null : accessCode.trim(), needsContact ? contactEmail.trim() : undefined, recovery, additional)
      return result.recovery_saved !== false
    } catch (error) {
      const retryable = !(error instanceof ApiError) || error.status === 409 || error.status === 422 || error.status >= 500
      if (retryable && (await keyAlreadyRegistered(keyId))) return 'unknown'
      throw error
    }
  }

  async function recoveryStored(sent: RecoveryPayload[]): Promise<boolean> {
    try {
      const kinds = (await getRecoveryMethods()).map(method => method.kind)
      return sent.every(method => kinds.includes(method.kind))
    } catch {
      return false
    }
  }

  async function handleFinalize(recoveryOverride?: RecoveryPayload | null, additionalOverride?: RecoveryPayload | null) {
    if (!identity || (needsContact && !EMAIL_PATTERN.test(contactEmail.trim()))) return
    const recovery = recoveryOverride === undefined ? pendingRecovery : recoveryOverride
    const additional = additionalOverride === undefined ? additionalRecovery : additionalOverride
    setLoading(true)
    try {
      const registeredNow = !registered
      if (registeredNow) {
        recoverySavedRef.current = await registerOnce(identity.keyId, recovery, additional)
        setRegistered(true)
      }
      try {
        await saveIdentity({ keyId: identity.keyId, createdAt: identity.createdAt }, sharedDevice ? 'shared' : 'personal')
      } catch {
        showToast(t.access.keyNotStored, 'error')
        return
      }
      if (registeredNow) showToast(lang === 'fr' ? 'Clé créée avec succès' : 'Key created successfully', 'success')
      if (recovery && recoverySavedRef.current !== true) {
        const sent = additional ? [recovery, additional] : [recovery]
        const stored = recoverySavedRef.current === 'unknown' && (await recoveryStored(sent))
        recoverySavedRef.current = true
        if (!stored) {
          showToast(t.access.recoveryNotSaved, 'warning')
          setRevealed(false)
          setConfirmWords({})
          setStep('reveal')
          return
        }
      }
      setIdentity(null)
      setRevealed(false)
      setConfirmWords({})
      recoveryFileRef.current = null
      if (openSignup) {
        const { plan, interval } = planEtIntervalle(offre)
        billing.prepare(plan, interval, lang)
        window.location.assign(lienPaiement(offre))
        return
      }
      router.push(codePhase === 'public' ? '/pricing?paiement=requis' : '/dashboard')
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        discardRecovery(recovery)
        discardRecovery(additional)
        showToast(t.access.recoveryRefused, 'error')
        recoveryFileRef.current = null
        setPendingRecovery(null)
        setAdditionalRecovery(null)
        setFileDownloaded(false)
        setFileStored(false)
        setStep('method')
      } else if (error instanceof ApiError && error.status === 403) {
        showToast(error.message, 'error')
        setIdentity(null)
        setRevealed(false)
        setConfirmWords({})
        setPendingRecovery(null)
        setAdditionalRecovery(null)
        setFileDownloaded(false)
        setFileStored(false)
        setStep('code')
      } else if (error instanceof ApiError && error.status === 429) {
        showToast(lang === 'fr' ? 'Trop d’inscriptions en ce moment. Réessayez dans une heure.' : 'Too many signups right now. Try again in an hour.', 'error')
      } else if (error instanceof ApiError && (error.status === 409 || error.status === 400)) {
        showToast(error.message, 'error')
      } else {
        showToast(lang === 'fr' ? 'Serveur inaccessible. Réessayez plus tard.' : 'Server unreachable. Try again later.', 'error')
      }
    } finally {
      setLoading(false)
    }
  }

  async function finishRestore(keyId: string) {
    const check = await verifyKey(keyId)
    if (!check || check.exists !== true) {
      showToast(lang === 'fr' ? 'Aucun compte associé à ce moyen de récupération' : 'No account linked to this recovery method', 'error')
      return
    }
    await saveIdentity({ keyId, createdAt: Date.now() }, sharedDevice ? 'shared' : 'personal')
    showToast(lang === 'fr' ? 'Accès restauré' : 'Access restored', 'success')
    router.push(destination)
  }

  async function handlePasskeyRestore() {
    setLoading(true)
    try {
      await finishRestore(await unlockWithPasskey())
    } catch (error) {
      showToast(recoveryErrorMessage(error, lang), 'error')
    } finally {
      setLoading(false)
    }
  }

  async function handleFileRestore(file: File | undefined) {
    if (!file) return
    setLoading(true)
    try {
      await finishRestore(await unlockWithFile(file))
    } catch (error) {
      showToast(recoveryErrorMessage(error, lang), 'error')
    } finally {
      setLoading(false)
      if (restoreFileRef.current) restoreFileRef.current.value = ''
    }
  }

  async function handleRestore() {
    const phrase = restoreWords.map(w => w.trim().toLowerCase()).join(' ')
    if (restoreWords.some(w => !w.trim())) {
      showToast(lang === 'fr' ? 'Veuillez remplir les 12 mots' : 'Please fill in all 12 words', 'error')
      return
    }
    setLoading(true)
    try {
      const restored = await restoreIdentityFromSeed(phrase)
      if (!restored) {
        showToast(lang === 'fr' ? 'Phrase de récupération invalide' : 'Invalid recovery phrase', 'error')
        setLoading(false)
        return
      }
      const check = await verifyKey(restored.keyId)
      if (!check || check.exists !== true) {
        showToast(lang === 'fr' ? 'Aucune clé associée à cette phrase de récupération' : 'No key associated with this seed phrase', 'error')
        setLoading(false)
        return
      }
      await saveIdentity(restored, sharedDevice ? 'shared' : 'personal')
      setRestoreWords(Array(12).fill(''))
      showToast(lang === 'fr' ? 'Clé restaurée avec succès' : 'Key restored successfully', 'success')
      router.push(destination)
    } catch (error) {
      showToast(recoveryErrorMessage(error, lang), 'error')
    } finally {
      setLoading(false)
    }
  }

  function handleWordChange(index: number, value: string) {
    resumeRestore()
    if (/\s/.test(value)) {
      const words = value.trim().split(/\s+/).filter(Boolean)
      if (words.length > 1) {
        fillWords(index, words)
        return
      }
      setRestoreWords(prev => {
        const next = [...prev]
        next[index] = words[0] || ''
        return next
      })
      restoreInputRefs.current[index + 1]?.focus()
      return
    }
    setRestoreWords(prev => {
      const next = [...prev]
      next[index] = value
      return next
    })
  }

  function fillWords(index: number, words: string[]) {
    resumeRestore()
    setRestoreWords(prev => {
      const next = [...prev]
      words.slice(0, 12).forEach((w, i) => { if (index + i < 12) next[index + i] = w.toLowerCase() })
      return next
    })
    const lastFilled = Math.min(index + words.length - 1, 11)
    setTimeout(() => restoreInputRefs.current[lastFilled]?.focus(), 0)
  }

  function handleWordPaste(index: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const words = e.clipboardData.getData('text').trim().split(/\s+/).filter(Boolean)
    if (words.length > 1) {
      e.preventDefault()
      fillWords(index, words)
    }
  }

  function handlePasteFieldChange(value: string) {
    const words = value.trim().split(/\s+/).filter(Boolean)
    if (words.length > 1) fillWords(0, words)
  }

  function handleWordBeforeInput(index: number, e: InputEvent) {
    const input = e.currentTarget as HTMLInputElement
    if (e.inputType === 'deleteContentBackward' && !input.value && index > 0 && !backspaceHandled.current) {
      e.preventDefault()
      restoreInputRefs.current[index - 1]?.focus()
    }
  }

  function bindWordInput(index: number, el: HTMLInputElement | null) {
    restoreInputRefs.current[index] = el
    if (!el || boundInputs.current.has(el)) return
    boundInputs.current.add(el)
    el.addEventListener('beforeinput', e => handleWordBeforeInput(index, e as InputEvent))
  }

  function handleWordKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !restoreWords[index] && index > 0) {
      backspaceHandled.current = true
      setTimeout(() => { backspaceHandled.current = false }, 0)
      restoreInputRefs.current[index - 1]?.focus()
    } else if (e.key === 'ArrowRight' && index < 11) {
      restoreInputRefs.current[index + 1]?.focus()
    } else if (e.key === 'ArrowLeft' && index > 0) {
      restoreInputRefs.current[index - 1]?.focus()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (index < 11) restoreInputRefs.current[index + 1]?.focus()
      else handleRestore()
    }
  }

  return (
    <div className="access-shell">
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} title={toast.title} lang={lang} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="auth" />

      <main id="contenu" className="access-main">

        <div className="access-inner">
          {(step === 'choice' || step === 'open' || step === 'code') && <InAppNotice lang={lang} />}

          {step === 'choice' && (
            <div className="step-enter access-intro">
              <div className="ui-tag ui-tag--outline">
                {t.access.badge}
              </div>

              <h1 className="ui-h1">
                {t.access.title}
              </h1>
              <p className="access-sub pre-line">
                {t.access.subtitle}
              </p>

              <div className="access-card">
                <p className="access-lead">{t.access.keyWhy}</p>
                <div className="access-buttons">
                  <Button variant="primary" size="lg" action="generate" block onClick={() => setStep(signupOpen ? 'open' : 'code')}>
                    {t.access.generateBtn}
                  </Button>
                  <Button variant="secondary" size="lg" action="key" block onClick={() => setStep('restore')}>
                    {t.access.restoreBtn}
                  </Button>
                </div>
                {signupOpen && privateBetaRunning && (
                  <button type="button" className="access-text-btn" onClick={() => { setCodeRequested(true); setStep('code') }}>
                    {lang === 'fr' ? 'J’ai un code d’accès bêta' : 'I have a beta access code'}
                  </button>
                )}

                <ul className="access-bullets">
                  {t.access.bullets.map((txt, i) => <li key={i}>{txt}</li>)}
                </ul>
              </div>
            </div>
          )}

          {step === 'open' && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {lang === 'fr' ? 'Votre offre' : 'Your plan'}
                </h1>
                <p className="access-sub pre-line">
                  {offre === 'pack'
                    ? lang === 'fr'
                      ? "Payée dès l’abonnement, remboursable pendant 14 jours. Vous pourrez résilier à tout moment, en ligne."
                      : 'Paid when you subscribe, refundable for 14 days. You can cancel at any time, online.'
                    : lang === 'fr'
                      ? "14 jours d’essai gratuit, puis l’offre choisie. Vous pourrez résilier à tout moment, en ligne."
                      : '14-day free trial, then the plan you choose. You can cancel at any time, online.'}
                </p>
              </div>
              <div className="access-card vx-pay">
                <section className="access-offre" aria-labelledby="access-offre-nom">
                  <div className="access-offre__head">
                    <h2 id="access-offre-nom" className="access-offre__name">{offreDetails.plan.name}</h2>
                    <a href="/pricing" className="access-offre__change">{lang === 'fr' ? 'Changer d’offre' : 'Change plan'}</a>
                  </div>
                  <p className="access-offre__price">
                    <span className="access-offre__amount">{offreDetails.prix.price}</span>
                    <span className="access-offre__period">{offreDetails.prix.period}</span>
                  </p>
                  {packSoldOut && (
                    <p className="access-offre__notice" role="status">
                      {lang === 'fr' ? 'Le Pack de lancement est épuisé. Vous pouvez commencer avec Pro.' : 'The Launch pack is sold out. You can start with Pro.'}
                    </p>
                  )}
                  <ul className="access-offre__features">
                    {offreDetails.plan.features.slice(0, 3).map(feature => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                </section>
                <ol className="access-etapes" aria-label={t.access.signup.stepsLabel}>
                  {(offre === 'pack' ? t.access.signup.stepsPack : t.access.signup.stepsTrial).map(etape => (
                    <li key={etape.title}>
                      <span className="access-etapes__title">{etape.title}</span>
                      <span className="access-etapes__text">{etape.text}</span>
                    </li>
                  ))}
                </ol>
                <div className="vx-pay__separator" aria-hidden>
                  <hr className="vx-pay__line" />
                  <p>{lang === 'fr' ? 'Paiement sécurisé par Stripe' : 'Secure payment by Stripe'}</p>
                  <hr className="vx-pay__line" />
                </div>
                <p className="vx-pay__note">
                  {offre === 'pack' ? t.access.signup.notePack : t.access.signup.noteTrial}
                </p>
                <DeviceChoice lang={lang} shared={sharedDevice} onChange={setSharedDevice} />
                <Checkbox id="accept-cgu" checked={cguAccepted} onChange={e => setCguAccepted(e.target.checked)}>
                  {lang === 'fr' ? 'J’accepte les ' : 'I accept the '}
                  <a href="/conditions-utilisation" target="_blank" rel="noopener" className="ui-link">{lang === 'fr' ? 'conditions d’utilisation' : 'terms of use'}</a>
                  {lang === 'fr' ? ' (nouvel onglet).' : ' (new tab).'}
                </Checkbox>
                <div className="access-actions">
                  <BackButton label={t.access.back} onClick={() => setStep('choice')} />
                  <Button variant="primary" size="md" action="forward" onClick={handleOpenStart} disabled={!cguAccepted}>
                    {lang === 'fr' ? 'Créer ma clé' : 'Create my key'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 'code' && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {lang === 'fr' ? "Code d’accès bêta" : 'Beta access code'}
                </h1>
                <p className="access-sub pre-line">
                  {lang === 'fr'
                    ? 'Saisissez le code personnel reçu avec votre invitation.'
                    : 'Enter the personal code you received with your invitation.'}
                </p>
              </div>

              <div className="access-card">
                <Input
                  id="access-code"
                  label={lang === 'fr' ? 'Code personnel' : 'Personal code'}
                  value={accessCode}
                  onChange={e => setAccessCode(e.target.value.toUpperCase().slice(0, 40))}
                  placeholder="VEILIX-PRIV-XXXXX-XXXXX"
                  autoComplete="off"
                  spellCheck={false}
                  mono
                />

                <div>
                  <p className="access-terms__title" id="beta-terms-title">
                    {lang === 'fr' ? 'Conditions de participation à la bêta' : 'Beta participation terms'}
                  </p>
                  <div className="access-terms" tabIndex={0} role="region" aria-labelledby="beta-terms-title">
                    <p>{betaTerms(lang)}</p>
                    <p>{betaRhythm(termsPhase, lang)}</p>
                    <p>{betaRights(lang)}</p>
                  </div>
                </div>

                <DeviceChoice lang={lang} shared={sharedDevice} onChange={setSharedDevice} />

                <Checkbox id="accept-terms" checked={termsAccepted} onChange={e => setTermsAccepted(e.target.checked)}>
                  {lang === 'fr' ? 'J’accepte les ' : 'I accept the '}
                  <a href="/conditions-utilisation#beta" target="_blank" rel="noopener" className="ui-link">{lang === 'fr' ? 'conditions de participation à la bêta' : 'beta participation terms'}</a>
                  {lang === 'fr' ? ' (nouvel onglet).' : ' (new tab).'}
                </Checkbox>

                <p className="access-note access-note--center">
                  {lang === 'fr' ? 'Pas encore de code\u00a0? ' : 'No code yet? '}
                  <a href="/beta" className="access-strong-link">
                    {signupOpen ? (lang === 'fr' ? 'Rejoindre la bêta' : 'Join the beta') : (lang === 'fr' ? 'Être prévenu du lancement' : 'Get notified at launch')}
                  </a>
                </p>

                <div className="access-actions">
                  <BackButton label={t.access.back} onClick={() => setStep('choice')} />
                  <Button variant="primary" size="md" action="forward" loading={checkingCode} onClick={handleCheckCode} disabled={!accessCode.trim() || !termsAccepted}>
                    {lang === 'fr' ? 'Continuer' : 'Continue'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 'generating' && (
            <div className="step-enter access-generating" role="status">
              <span className="ui-spinner ui-spinner--lg" aria-hidden />
              <p>{lang === 'fr' ? 'Génération de votre clé…' : 'Generating your key…'}</p>
            </div>
          )}

          {step === 'method' && identity && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {lang === 'fr' ? 'Comment retrouver votre accès\u00a0?' : 'How will you get back in?'}
                </h1>
                <p className="access-sub pre-line">
                  {lang === 'fr'
                    ? "Toujours sans mot de passe. Choisissez comment vous reconnecter sur un nouvel appareil\u00a0: vous pourrez en ajouter d’autres plus tard dans les paramètres."
                    : 'Still passwordless. Choose how you will sign in on a new device: you can add more later in settings.'}
                </p>
              </div>

              <div className="access-options">
                {[
                  {
                    id: 'passkey' as const,
                    title: 'Passkey',
                    badge: lang === 'fr' ? 'Recommandé' : 'Recommended',
                    text: lang === 'fr'
                      ? 'Face ID, empreinte, Windows Hello ou clé de sécurité. Synchronisée par votre gestionnaire (iCloud, Google, 1Password…).'
                      : 'Face ID, fingerprint, Windows Hello or a security key. Synced by your manager (iCloud, Google, 1Password…).',
                    disabled: !canPasskey,
                  },
                  {
                    id: 'file' as const,
                    title: lang === 'fr' ? 'Fichier de récupération' : 'Recovery file',
                    badge: null,
                    text: lang === 'fr'
                      ? 'Un petit fichier à garder sur une clé USB ou dans votre gestionnaire de mots de passe. Révocable à tout moment.'
                      : 'A small file to keep on a USB drive or in your password manager. Revocable at any time.',
                    disabled: false,
                  },
                  {
                    id: 'reveal' as const,
                    title: lang === 'fr' ? 'Phrase de 12 mots' : '12-word phrase',
                    badge: lang === 'fr' ? 'Avancé' : 'Advanced',
                    text: lang === 'fr'
                      ? 'Une phrase de récupération de 12 mots, à noter sur papier. Elle ne quitte pas votre navigateur, mais tout repose sur votre sauvegarde.'
                      : 'A 12-word recovery phrase to write down on paper. It does not leave your browser, but everything rests on your backup.',
                    detail: lang === 'fr' ? 'Norme BIP39, compatible avec les portefeuilles crypto.' : 'BIP39 standard, compatible with crypto wallets.',
                    disabled: false,
                  },
                ].filter(option => showAllMethods || !canPasskey || option.id === 'passkey').map(option => (
                  <button
                    key={option.id}
                    type="button"
                    className="access-option"
                    data-recommended={(option.id === 'passkey' && !option.disabled) || undefined}
                    disabled={option.disabled}
                    onClick={() => setStep(option.id)}
                  >
                    <span className="access-option__head">
                      <span className="access-option__title">{option.title}</span>
                      {option.badge && <span className="access-option__badge">{option.badge}</span>}
                    </span>
                    <span className="access-option__text">
                      {option.disabled
                        ? inApp
                          ? (lang === 'fr' ? 'Indisponible dans le navigateur de cette application. Ouvrez veilix.fr dans Safari ou Chrome pour utiliser une passkey.' : 'Not available in this app’s browser. Open veilix.fr in Safari or Chrome to use a passkey.')
                          : (lang === 'fr' ? 'Indisponible dans ce navigateur.' : 'Not available in this browser.')
                        : option.text}
                    </span>
                    {!option.disabled && option.detail && <span className="access-option__detail">{option.detail}</span>}
                  </button>
                ))}
                {canPasskey && !showAllMethods && (
                  <button type="button" className="access-text-btn" onClick={() => setShowAllMethods(true)} aria-expanded={false}>
                    {lang === 'fr' ? 'Autres options\u00a0: fichier de récupération ou phrase de 12 mots' : 'Other options: recovery file or 12-word phrase'}
                  </button>
                )}
              </div>

              <p className="access-note access-note--center access-note--spaced">
                {lang === 'fr'
                  ? 'Dans les trois cas, Veilix ne peut pas retrouver votre accès à votre place\u00a0: le serveur ne garde qu’une empreinte de votre clé et, pour la passkey et le fichier, un bloc chiffré qu’il ne peut pas ouvrir.'
                  : 'In all three cases, Veilix cannot recover your access for you: the server only keeps a fingerprint of your key and, for the passkey and the file, an encrypted blob it cannot open.'}
              </p>
            </div>
          )}

          {step === 'passkey' && identity && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {lang === 'fr' ? 'Créer votre passkey' : 'Create your passkey'}
                </h1>
                <p className="access-sub pre-line">
                  {lang === 'fr'
                    ? 'Votre appareil va vous demander Face ID, votre empreinte ou votre code. La passkey chiffre votre clé Veilix sur votre appareil\u00a0: le serveur ne conserve qu’un bloc chiffré, qu’il ne peut pas ouvrir, et une empreinte de votre clé.'
                    : 'Your device will ask for Face ID, your fingerprint or your PIN. The passkey encrypts your Veilix key on your device: the server only keeps an encrypted blob it cannot open and a fingerprint of your key.'}
                </p>
              </div>
              <div className="access-card">
                <p className="access-note">
                  {pendingRecovery?.kind === 'file'
                    ? (lang === 'fr'
                      ? 'Le fichier de récupération déjà téléchargé reste valable\u00a0: il sera enregistré avec la passkey.'
                      : 'The recovery file you already downloaded stays valid: it will be saved along with the passkey.')
                    : (lang === 'fr'
                      ? 'Conseil\u00a0: ajoutez ensuite un fichier de récupération dans les paramètres, au cas où vous perdriez l’accès à votre gestionnaire de passkeys.'
                      : 'Tip: then add a recovery file in settings, in case you lose access to your passkey manager.')}
                </p>
                <div className="access-actions">
                  <BackButton label={t.access.back} onClick={() => { setPasskeyFinish(null); setStep('method') }} />
                  <Button variant="primary" size="md" action="key" loading={loading} onClick={handlePasskeySetup}>
                    {passkeyFinish ? (lang === 'fr' ? 'Finaliser la passkey' : 'Finish the passkey') : (lang === 'fr' ? 'Créer la passkey' : 'Create passkey')}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 'file' && identity && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {lang === 'fr' ? 'Votre fichier de récupération' : 'Your recovery file'}
                </h1>
                <p className="access-sub pre-line">
                  {lang === 'fr'
                    ? 'Ce fichier suffit à ouvrir votre compte\u00a0: gardez-le comme un mot de passe. Vous pouvez le révoquer à tout moment.'
                    : 'This file is enough to open your account: keep it like a password. You can revoke it at any time.'}
                </p>
              </div>
              <div className="access-card">
                {sharedDevice && (
                  <Notice tone="warn">
                    {lang === 'fr'
                      ? 'Cet appareil est déclaré partagé\u00a0: le fichier sera enregistré dans ses téléchargements. Déplacez-le sur une clé USB ou dans votre gestionnaire de mots de passe, puis supprimez-le de cet ordinateur.'
                      : 'This device is marked as shared: the file will be saved to its downloads. Move it to a USB drive or your password manager, then delete it from this computer.'}
                  </Notice>
                )}
                <Button variant={fileDownloaded ? 'secondary' : 'primary'} size="md" action="download" block onClick={handleFileDownload}>
                  {fileDownloaded
                    ? (lang === 'fr' ? 'Télécharger à nouveau' : 'Download again')
                    : (lang === 'fr' ? 'Télécharger le fichier' : 'Download the file')}
                </Button>
                <Checkbox id="file-stored" disabled={!fileDownloaded} checked={fileStored} onChange={e => setFileStored(e.target.checked)}>
                  {lang === 'fr'
                    ? 'J’ai rangé ce fichier en lieu sûr (clé USB, gestionnaire de mots de passe, cloud chiffré).'
                    : 'I stored this file somewhere safe (USB drive, password manager, encrypted cloud).'}
                </Checkbox>
                <div className="access-actions">
                  <BackButton label={t.access.back} onClick={() => setStep('method')} />
                  <Button variant="primary" size="md" action="forward" loading={loading} disabled={!fileDownloaded || !fileStored} onClick={() => continueWith(pendingRecovery)}>
                    {lang === 'fr' ? 'Continuer' : 'Continue'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 'reveal' && identity && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {t.access.revealTitle}
                </h1>
                <p className="access-sub pre-line">
                  {t.access.revealSub}
                </p>
              </div>

              <div className="seed-block--spaced">
                <RecoveryPhrase
                  phrase={identity.seedPhrase}
                  lang={lang}
                  shared={sharedDevice}
                  concealed={!revealed || phraseIdle}
                  onReveal={() => { setRevealed(true); showPhraseAgain() }}
                  onCopied={message => showToast(message, 'success')}
                  onCopyFailed={message => showToast(message, 'error')}
                  autoFocusCopy
                />
              </div>

              {registered && (
                <div className="seed-block--spaced">
                  <Notice tone="warn" role="alert">{t.access.recoveryNotSaved}</Notice>
                </div>
              )}

              <Button variant="primary" size="lg" action="confirm" block onClick={() => setStep('confirm')} disabled={!revealed || phraseIdle}>
                {t.access.notedBtn}
              </Button>
              {!registered && (
                <button type="button" className="access-text-btn access-text-btn--spaced" onClick={() => setStep('method')}>
                  {lang === 'fr' ? 'Choisir un autre moyen de récupération' : 'Choose another recovery method'}
                </button>
              )}
            </div>
          )}

          {step === 'confirm' && identity && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {t.access.confirmTitle}
                </h1>
                <p className="access-sub pre-line">
                  {t.access.confirmSub}
                </p>
              </div>

              <div className="access-card">
                <div className="access-fields">
                  {checkIndices.map(i => (
                    <Input key={i} label={`${lang === 'fr' ? 'Mot' : 'Word'} n°${i + 1}`} value={confirmWords[i] || ''} onChange={e => setConfirmWords(prev => ({ ...prev, [i]: e.target.value }))} autoComplete="off" autoCapitalize="off" spellCheck={false} mono />
                  ))}
                </div>

                <div className="access-actions">
                  <BackButton label={t.access.back} onClick={() => setStep('reveal')} />
                  <Button variant="primary" size="md" action="confirm" loading={loading} onClick={handleConfirmSubmit}>{t.access.confirmBtn}</Button>
                </div>
              </div>
            </div>
          )}

          {step === 'contact' && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {lang === 'fr' ? 'Adresse de contact' : 'Contact address'}
                </h1>
                <p className="access-sub pre-line">
                  {lang === 'fr'
                    ? 'Obligatoire pendant la bêta privée. Elle sert uniquement à vous écrire au sujet de votre compte\u00a0: bêta, paiement et contrat, alertes sur vos domaines, renouvellement de votre clé, avis de sécurité.'
                    : 'Required during the private beta. It is only used to write to you about your account: beta, payment and contract, alerts about your domains, renewal of your key, security notices.'}
                </p>
              </div>

              <div className="access-card">
                <Input
                  id="contact-email"
                  type="email"
                  label={lang === 'fr' ? 'E-mail de contact' : 'Contact email'}
                  value={contactEmail}
                  onChange={e => setContactEmail(e.target.value)}
                  placeholder={lang === 'fr' ? 'vous@exemple.fr' : 'you@example.com'}
                  autoComplete="email"
                />

                <Notice title={lang === 'fr' ? 'Comment elle est protégée' : 'How it is protected'}>
                  {lang === 'fr'
                    ? "Elle est chiffrée en AES-256-GCM avant d’être enregistrée, avec une clé propre à votre compte, elle-même chiffrée par une clé conservée à part de la base de données. Le serveur ne la déchiffre que pour vous écrire, pour l’export de vos données et, pendant la bêta, pour la liste des testeurs consultée par l’équipe Veilix. Elle n’est jamais gardée dans votre navigateur."
                    : 'It is encrypted with AES-256-GCM before being stored, with a key unique to your account, itself encrypted by a key kept apart from the database. The server only decrypts it to write to you, for the export of your data and, during the beta, for the list of testers viewed by the Veilix team. It is never kept in your browser.'}
                </Notice>

                <Button variant="primary" size="lg" action="signup" block loading={loading} onClick={() => handleFinalize()} disabled={!EMAIL_PATTERN.test(contactEmail.trim())}>
                  {lang === 'fr' ? 'Créer ma clé' : 'Create my key'}
                </Button>
              </div>
            </div>
          )}

          {step === 'restore' && (
            <div className="step-enter">
              <div className="access-head">
                <h1 className="ui-h2">
                  {t.access.restoreTitle}
                </h1>
                <p className="access-sub pre-line">
                  {t.access.restoreSub}
                </p>
              </div>

              <div className="access-stack">
                <DeviceChoice lang={lang} shared={sharedDevice} onChange={setSharedDevice} />
                <div className="access-buttons">
                  {canPasskey && (
                    <Button variant="primary" size="md" action="login" block loading={loading} onClick={handlePasskeyRestore}>
                      {lang === 'fr' ? 'Avec ma passkey' : 'With my passkey'}
                    </Button>
                  )}
                  <Button variant="secondary" size="md" action="upload" block disabled={loading} onClick={() => restoreFileRef.current?.click()}>
                    {lang === 'fr' ? 'Avec mon fichier de récupération' : 'With my recovery file'}
                  </Button>
                  <input ref={restoreFileRef} type="file" accept=".json,application/json,text/plain,application/octet-stream" className="sr-only" tabIndex={-1} aria-hidden onChange={e => handleFileRestore(e.target.files?.[0])} />
                </div>
                <Notice title={t.access.restoreWhyTitle}>
                  {t.access.restoreWhy}
                  {canPasskey && <><br /><br />{t.access.restorePhoneHint}</>}
                </Notice>
              </div>

              <p className="access-divider"><span>{lang === 'fr' ? 'ou avec vos 12 mots' : 'or with your 12 words'}</span></p>

              <div className="access-card">
                <div className="seed-paste">
                  <input type="text" className="seed-paste__input" aria-label={t.access.pastePlaceholder} placeholder={t.access.pastePlaceholder} onPaste={e => handleWordPaste(0, e)} onChange={e => handlePasteFieldChange(e.target.value)} value="" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                  <Button
                    variant="secondary"
                    icon={<ClipboardPaste />}
                    onClick={async () => {
                      try {
                        const text = await navigator.clipboard.readText()
                        const words = text.trim().split(/\s+/)
                        resumeRestore()
                        setRestoreWords(prev => {
                          const next = [...prev]
                          words.slice(0, 12).forEach((w, i) => { next[i] = w.toLowerCase() })
                          return next
                        })
                        showToast(lang === 'fr' ? 'Phrase collée' : 'Phrase pasted', 'success')
                      } catch {
                        showToast(lang === 'fr' ? 'Collage indisponible\u00a0: collez dans le champ (Ctrl+V, ou appui long puis Coller sur téléphone).' : 'Paste unavailable: paste into the field (Ctrl+V, or long-press then Paste on a phone).', 'error')
                      }
                    }}
                  >
                    {t.access.pasteBtn}
                  </Button>
                </div>

                <p className="access-divider access-divider--inset"><span>{t.access.manualSeparator}</span></p>

                <ol className="seed__grid seed__grid--inputs">
                  {restoreWords.map((word, i) => (
                    <li key={i} className="seed__word seed__word--input">
                      <label className="seed__index" htmlFor={`restore-word-${i}`}>{i + 1}</label>
                      <input
                        id={`restore-word-${i}`}
                        ref={el => bindWordInput(i, el)}
                        className="seed__input"
                        value={word}
                        onChange={e => handleWordChange(i, e.target.value)}
                        onPaste={e => handleWordPaste(i, e)}
                        onKeyDown={e => handleWordKeyDown(i, e)}
                        aria-label={lang === 'fr' ? `Mot ${i + 1}` : `Word ${i + 1}`}
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        enterKeyHint={i < 11 ? 'next' : 'go'}
                        spellCheck={false}
                      />
                    </li>
                  ))}
                </ol>

                <div className="access-actions">
                  <BackButton label={t.access.back} onClick={() => setStep('choice')} />
                  <Button variant="primary" size="md" action="login" loading={loading} onClick={handleRestore}>{t.access.restoreAction}</Button>
                </div>
              </div>
            </div>
          )}

        </div>
      </main>

      <SiteFooter t={t} compact />
    </div>
  )
}

export default function Access() {
  return (
    <Suspense fallback={<div className="access-shell" />}>
      <AccessContent />
    </Suspense>
  )
}