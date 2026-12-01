'use client'
import { useState, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { Toast, useToast } from '@/components/Toast'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button } from '@/components/Button'
import { Input } from '@/components/Input'
import {
  generateIdentity,
  restoreIdentityFromSeed,
  saveIdentity,
  type VeilixIdentity,
} from '@/lib/crypto'
import { ApiError, BetaPhase, BillingInterval, BillingPlan, billing, checkAccessCode, getBetaStatus, registerKey, verifyKey } from '@/lib/api'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { T, Lang } from '@/lib/translations'
import { BETA_RIGHTS, BETA_TERMS, EMAIL_PATTERN, betaRhythm } from '@/lib/beta'

type Step = 'choice' | 'open' | 'code' | 'generating' | 'reveal' | 'confirm' | 'contact' | 'restore'


function AccessContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const mode = searchParams.get('mode')
  const wantedPlan: BillingPlan = searchParams.get('plan') === 'pack' ? 'pack' : 'pro'
  const wantedInterval: BillingInterval = wantedPlan === 'pro' && searchParams.get('billing') === 'monthly' ? 'monthly' : 'yearly'
  const signupOpen = useSignupOpen()
  const [openSignup, setOpenSignup] = useState(false)
  const [cguAccepted, setCguAccepted] = useState(false)

  const { user, loading: authLoading } = useAuth()

  useEffect(() => {
    if (!authLoading && user) {
      router.push('/dashboard')
    }
  }, [authLoading, user, router])

  const { toast, showToast, hideToast } = useToast()
  const [lang, setLang] = useState<Lang>('fr')
  const t = T[lang]

  const [step, setStep] = useState<Step>(mode === 'restore' ? 'restore' : mode === 'code' ? 'code' : 'choice')
  const [identity, setIdentity] = useState<VeilixIdentity | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [copiedSeed, setCopiedSeed] = useState(false)
  const [confirmWords, setConfirmWords] = useState<Record<number, string>>({})
  const [checkIndices, setCheckIndices] = useState<number[]>([])
  const [contactEmail, setContactEmail] = useState('')
  const [accessCode, setAccessCode] = useState('')
  const [codePhase, setCodePhase] = useState<BetaPhase | null>(null)
  const [needsContact, setNeedsContact] = useState(true)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [checkingCode, setCheckingCode] = useState(false)
  const [restoreWords, setRestoreWords] = useState<string[]>(Array(12).fill(''))
  const restoreInputRefs = useRef<(HTMLInputElement | null)[]>([])
  const [loading, setLoading] = useState(false)
  const [publicBetaOpen, setPublicBetaOpen] = useState(false)
  const termsPhase = publicBetaOpen || accessCode.startsWith('VEILIX-PUB') ? 'public' : 'private'

  useEffect(() => {
    getBetaStatus().then(status => setPublicBetaOpen(status.public.open)).catch(() => {})
  }, [])

  const [seenMode, setSeenMode] = useState(mode)
  if (mode !== seenMode) {
    setSeenMode(mode)
    if (mode === 'restore') setStep('restore')
    if (mode === 'code') setStep('code')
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
      setTimeout(() => setStep('reveal'), 600)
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
    if (needsContact) {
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

  async function goToCheckout() {
    try {
      const { url } = await billing.checkout(wantedPlan, wantedInterval)
      window.location.assign(url)
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : (lang === 'fr' ? 'Paiement indisponible, réessayez depuis la page Tarifs.' : 'Payment unavailable, try again from the Pricing page.'), 'error')
      router.push('/pricing?paiement=requis')
    }
  }

  async function handleFinalize() {
    if (!identity || (needsContact && !EMAIL_PATTERN.test(contactEmail.trim()))) return
    setLoading(true)
    try {
      await registerKey(identity.keyId, openSignup ? null : accessCode.trim(), needsContact ? contactEmail.trim() : undefined)
      await saveIdentity({ keyId: identity.keyId, createdAt: identity.createdAt })
      showToast(lang === 'fr' ? 'Clé créée avec succès' : 'Key created successfully', 'success')
      if (openSignup) {
        await goToCheckout()
        return
      }
      router.push(codePhase === 'public' ? '/pricing?paiement=requis' : '/dashboard')
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        showToast(error.message, 'error')
        setIdentity(null)
        setRevealed(false)
        setConfirmWords({})
        setStep('code')
      } else if (error instanceof ApiError && (error.status === 409 || error.status === 429 || error.status === 400)) {
        showToast(error.message, 'error')
      } else {
        showToast(lang === 'fr' ? 'Serveur inaccessible. Réessayez plus tard.' : 'Server unreachable. Try again later.', 'error')
      }
    } finally {
      setLoading(false)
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
        showToast(lang === 'fr' ? 'Phrase de récupération invalide' : 'Invalid seed phrase', 'error')
        setLoading(false)
        return
      }
      const check = await verifyKey(restored.keyId)
      if (!check || check.exists !== true) {
        showToast(lang === 'fr' ? 'Aucune clé associée à cette phrase de récupération' : 'No key associated with this seed phrase', 'error')
        setLoading(false)
        return
      }
      await saveIdentity(restored)
      showToast(lang === 'fr' ? 'Clé restaurée avec succès' : 'Key restored successfully', 'success')
      router.push('/dashboard')
    } catch {
      showToast(lang === 'fr' ? 'Erreur lors de la restauration' : 'Error during restoration', 'error')
    } finally {
      setLoading(false)
    }
  }

  function handleWordChange(index: number, value: string) {
    if (value.includes(' ')) {
      const clean = value.replace(/\s+/g, ' ').trim()
      setRestoreWords(prev => {
        const next = [...prev]
        next[index] = clean.split(' ')[0] || ''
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

  function handleWordPaste(index: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text').trim()
    const words = text.split(/\s+/)
    if (words.length > 1) {
      e.preventDefault()
      setRestoreWords(prev => {
        const next = [...prev]
        words.slice(0, 12).forEach((w, i) => { if (index + i < 12) next[index + i] = w.toLowerCase() })
        return next
      })
      const lastFilled = Math.min(index + words.length - 1, 11)
      setTimeout(() => restoreInputRefs.current[lastFilled]?.focus(), 0)
    }
  }

  function handleWordKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !restoreWords[index] && index > 0) {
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
    <div style={{ minHeight: '100vh', background: 'var(--c-060608)', color: 'var(--c-f1f5f9)', fontFamily: 'Inter, sans-serif' }}>
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}
        .step-enter{animation:fadeUp .5s ease both}
      `}</style>

      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
      <SiteNav t={t} lang={lang} setLang={setLang} mode="auth" />

      <section style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '120px 24px 80px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-80px', left: '50%', transform: 'translateX(-50%)', width: 900, height: 600, background: 'radial-gradient(ellipse at 50% 0%, rgba(124,58,237,0.13) 0%, transparent 65%)', pointerEvents: 'none' }} />

        <div style={{ width: '100%', maxWidth: 460, position: 'relative', zIndex: 1 }}>

          {step === 'choice' && (
            <div className="step-enter" style={{ textAlign: 'center' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '5px 14px', borderRadius: 100, background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.2)', fontSize: 12, color: 'var(--c-a78bfa)', fontWeight: 600, marginBottom: 24 }}>
                {t.access.badge}
              </div>

              <h1 style={{ fontSize: 'clamp(26px, 4vw, 36px)', fontWeight: 900, letterSpacing: '-1.5px', lineHeight: 1.1, marginBottom: 14 }}>
                {t.access.title}
              </h1>
              <p style={{ fontSize: 14, color: 'var(--c-64748b)', lineHeight: 1.7, maxWidth: 360, margin: '0 auto 40px', whiteSpace: 'pre-line' }}>
                {t.access.subtitle}
              </p>

              <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 16, padding: 28, textAlign: 'left' }}>
                <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.7, marginBottom: 16 }}>{t.access.keyWhy}</p>
                <Button variant="primary" size="lg" onClick={() => setStep(signupOpen ? 'open' : 'code')} style={{ width: '100%', marginBottom: 12 }}>
                  {t.access.generateBtn}
                </Button>
                <Button variant="secondary" size="lg" onClick={() => setStep('restore')} style={{ width: '100%' }}>
                  {t.access.restoreBtn}
                </Button>
                {signupOpen && (
                  <button type="button" onClick={() => setStep('code')} style={{ display: 'block', margin: '14px auto 0', background: 'none', border: 'none', color: 'var(--c-a78bfa)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                    {lang === 'fr' ? "J'ai un code d'accès bêta" : 'I have a beta access code'}
                  </button>
                )}

                <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid rgba(var(--ink),0.06)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {t.access.bullets.map((txt, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <span style={{ width: 4, height: 4, borderRadius: '50%', background: '#7c3aed', flexShrink: 0, marginTop: 6 }} />
                      <span style={{ fontSize: 12, color: 'var(--c-64748b)', lineHeight: 1.6 }}>{txt}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 'open' && (
            <div className="step-enter">
              <div style={{ textAlign: 'center', marginBottom: 28 }}>
                <h1 style={{ fontSize: 'clamp(22px, 3.5vw, 28px)', fontWeight: 800, letterSpacing: '-0.8px', marginBottom: 10 }}>
                  {lang === 'fr' ? 'Créer votre clé' : 'Create your key'}
                </h1>
                <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7, maxWidth: 380, margin: '0 auto' }}>
                  {lang === 'fr'
                    ? "Votre clé est générée dans votre navigateur. Vous enregistrerez ensuite votre moyen de paiement chez Stripe : aucun prélèvement avant la fin de l'essai gratuit."
                    : 'Your key is generated in your browser. You will then add your payment method with Stripe: nothing is charged before the free trial ends.'}
                </p>
              </div>
              <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 14, padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
                <p style={{ fontSize: 13, color: 'var(--c-cbd5e1)' }}>
                  {lang === 'fr' ? 'Offre choisie : ' : 'Selected plan: '}
                  <strong>
                    {wantedPlan === 'pack'
                      ? (lang === 'fr' ? 'Pack de lancement, annuel' : 'Launch Pack, yearly')
                      : wantedInterval === 'monthly' ? (lang === 'fr' ? 'Pro, mensuel' : 'Pro, monthly') : (lang === 'fr' ? 'Pro, annuel' : 'Pro, yearly')}
                  </strong>
                  {' · '}
                  <a href="/pricing" style={{ color: 'var(--c-a78bfa)', textDecoration: 'none' }}>{lang === 'fr' ? 'changer' : 'change'}</a>
                </p>
                <label htmlFor="accept-cgu" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', fontSize: 13, color: 'var(--c-cbd5e1)', lineHeight: 1.5 }}>
                  <input
                    id="accept-cgu"
                    type="checkbox"
                    checked={cguAccepted}
                    onChange={e => setCguAccepted(e.target.checked)}
                    style={{ marginTop: 3, accentColor: '#7c3aed', width: 16, height: 16, flexShrink: 0 }}
                  />
                  <span>
                    {lang === 'fr' ? "J'accepte les " : 'I accept the '}
                    <a href="/conditions-utilisation" target="_blank" rel="noopener" style={{ color: 'var(--c-a78bfa)' }}>{lang === 'fr' ? "conditions d'utilisation" : 'terms of use'}</a>.
                  </span>
                </label>
                <div style={{ display: 'flex', gap: 10 }}>
                  <Button variant="secondary" size="md" onClick={() => setStep('choice')} style={{ flex: 1 }}>{t.access.back}</Button>
                  <Button variant="primary" size="md" onClick={handleOpenStart} disabled={!cguAccepted} style={{ flex: 1 }}>
                    {lang === 'fr' ? 'Continuer' : 'Continue'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 'code' && (
            <div className="step-enter">
              <div style={{ textAlign: 'center', marginBottom: 28 }}>
                <h1 style={{ fontSize: 'clamp(22px, 3.5vw, 28px)', fontWeight: 800, letterSpacing: '-0.8px', marginBottom: 10 }}>
                  {lang === 'fr' ? "Code d'accès bêta" : 'Beta access code'}
                </h1>
                <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7, maxWidth: 380, margin: '0 auto' }}>
                  {lang === 'fr'
                    ? 'Veilix est en bêta. Saisissez le code personnel reçu avec votre invitation.'
                    : 'Veilix is in beta. Enter the personal code you received with your invitation.'}
                </p>
              </div>

              <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 14, padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
                <Input
                  id="access-code"
                  label={lang === 'fr' ? 'Code personnel' : 'Personal code'}
                  value={accessCode}
                  onChange={e => setAccessCode(e.target.value.toUpperCase().slice(0, 40))}
                  placeholder="VEILIX-PRIV-XXXXX-XXXXX"
                  autoComplete="off"
                  spellCheck={false}
                  style={{ fontFamily: 'monospace', letterSpacing: '0.5px' }}
                />

                <div>
                  <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-94a3b8)', marginBottom: 8 }}>
                    {lang === 'fr' ? 'Conditions de participation à la bêta' : 'Beta participation terms'}
                  </p>
                  <div style={{ maxHeight: 168, overflowY: 'auto', padding: '12px 14px', borderRadius: 10, background: 'rgba(var(--ink),0.02)', border: '1px solid rgba(var(--ink),0.06)', fontSize: 12, lineHeight: 1.65, color: 'var(--c-94a3b8)' }}>
                    <p style={{ marginBottom: 10 }}>{BETA_TERMS}</p>
                    <p style={{ marginBottom: 10 }}>{betaRhythm(termsPhase)}</p>
                    <p>{BETA_RIGHTS}</p>
                  </div>
                </div>

                <label htmlFor="accept-terms" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', fontSize: 13, color: 'var(--c-cbd5e1)', lineHeight: 1.5 }}>
                  <input
                    id="accept-terms"
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={e => setTermsAccepted(e.target.checked)}
                    style={{ marginTop: 3, accentColor: '#7c3aed', width: 16, height: 16, flexShrink: 0 }}
                  />
                  <span>
                    {lang === 'fr' ? "J'accepte les " : 'I accept the '}
                    <a href="/conditions-utilisation#beta" target="_blank" rel="noopener" style={{ color: 'var(--c-a78bfa)' }}>{lang === 'fr' ? 'conditions de participation à la bêta' : 'beta participation terms'}</a>.
                  </span>
                </label>

                <p style={{ fontSize: 12, color: 'var(--c-64748b)', textAlign: 'center' }}>
                  {lang === 'fr' ? 'Pas encore de code ? ' : 'No code yet? '}
                  {publicBetaOpen
                    ? <a href="/beta" style={{ color: 'var(--c-a78bfa)', fontWeight: 600, textDecoration: 'none' }}>{lang === 'fr' ? 'Rejoindre la bêta' : 'Join the beta'}</a>
                    : <a href="/beta" style={{ color: 'var(--c-a78bfa)', fontWeight: 600, textDecoration: 'none' }}>{lang === 'fr' ? 'Être prévenu du lancement' : 'Get notified at launch'}</a>}
                </p>

                <div style={{ display: 'flex', gap: 10 }}>
                  <Button variant="secondary" size="md" onClick={() => setStep('choice')} style={{ flex: 1 }}>{t.access.back}</Button>
                  <Button variant="primary" size="md" loading={checkingCode} onClick={handleCheckCode} disabled={!accessCode.trim() || !termsAccepted} style={{ flex: 1 }}>
                    {lang === 'fr' ? 'Continuer' : 'Continue'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 'generating' && (
            <div className="step-enter" style={{ textAlign: 'center', padding: '60px 0' }}>
              <div style={{ width: 48, height: 48, margin: '0 auto 24px', borderRadius: '50%', border: '3px solid rgba(124,58,237,0.15)', borderTopColor: '#7c3aed', animation: 'spin 0.8s linear infinite' }} />
              <p style={{ fontSize: 14, color: 'var(--c-94a3b8)', fontWeight: 500, animation: 'pulse 1.5s ease infinite' }}>{lang === 'fr' ? 'Génération de votre clé...' : 'Generating your key...'}</p>
              <p style={{ fontSize: 12, color: 'var(--c-334155)', marginTop: 8 }}>{lang === 'fr' ? 'Chiffrement local en cours' : 'Local encryption in progress'}</p>
            </div>
          )}

          {step === 'reveal' && identity && (
            <div className="step-enter">
              <div style={{ textAlign: 'center', marginBottom: 28 }}>
                <h1 style={{ fontSize: 'clamp(22px, 3.5vw, 28px)', fontWeight: 800, letterSpacing: '-0.8px', marginBottom: 10 }}>
                  {t.access.revealTitle}
                </h1>
                <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7, maxWidth: 380, margin: '0 auto' }}>
                  {t.access.revealSub}
                </p>
              </div>

              <div style={{ position: 'relative', marginBottom: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, padding: 20, background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 14, filter: revealed ? 'none' : 'blur(8px)', userSelect: revealed ? 'text' : 'none', transition: 'filter 0.3s' }}>
                  {identity.seedPhrase.split(' ').map((word, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 10px', background: 'rgba(var(--ink),0.02)', border: '1px solid rgba(var(--ink),0.04)', borderRadius: 8 }}>
                      <span style={{ fontSize: 10, color: 'var(--c-475569)', fontWeight: 600, minWidth: 14 }}>{i + 1}</span>
                      <span style={{ fontSize: 13, fontFamily: 'monospace', color: 'var(--c-e2e8f0)' }}>{word}</span>
                    </div>
                  ))}
                </div>
                {!revealed && (
                  <button onClick={() => setRevealed(true)} style={{ position: 'absolute', inset: 0, background: 'rgba(var(--bg-rgb),0.5)', border: 'none', borderRadius: 14, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                    <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(124,58,237,0.15)', border: '1px solid rgba(124,58,237,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-a78bfa)' }}>{t.access.clickToReveal}</span>
                  </button>
                )}
              </div>

              {revealed && (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(identity.seedPhrase)
                    setCopiedSeed(true)
                    showToast(lang === 'fr' ? 'Phrase copiée' : 'Phrase copied', 'success')
                    setTimeout(() => setCopiedSeed(false), 2000)
                  }}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, width: '100%', padding: '10px', marginBottom: 20, background: copiedSeed ? 'rgba(34,197,94,0.08)' : 'rgba(var(--ink),0.02)', border: `1px solid ${copiedSeed ? 'rgba(34,197,94,0.25)' : 'rgba(var(--ink),0.07)'}`, borderRadius: 10, cursor: 'pointer', transition: 'all .15s', fontFamily: 'Inter, sans-serif', fontSize: 12, fontWeight: 600, color: copiedSeed ? 'var(--c-4ade80)' : 'var(--c-94a3b8)' }}
                >
                  {copiedSeed ? (
                    <>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                      {t.access.copied}
                    </>
                  ) : (
                    <>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                      {t.access.copyWords}
                    </>
                  )}
                </button>
              )}

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '13px 16px', background: 'rgba(239,68,68,0.04)', border: '1px solid rgba(239,68,68,0.15)', borderRadius: 12, marginBottom: 24 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <circle cx="12" cy="17" r="1" fill="#f87171" />
                </svg>
                <p style={{ fontSize: 12, color: 'var(--c-f87171)', lineHeight: 1.6, whiteSpace: 'pre-line' }}>
                  {t.access.warningText}
                </p>
              </div>

              <Button variant="primary" size="lg" onClick={() => setStep('confirm')} disabled={!revealed} style={{ width: '100%' }}>
                {t.access.notedBtn}
              </Button>
            </div>
          )}

          {step === 'confirm' && identity && (
            <div className="step-enter">
              <div style={{ textAlign: 'center', marginBottom: 28 }}>
                <h1 style={{ fontSize: 'clamp(22px, 3.5vw, 28px)', fontWeight: 800, letterSpacing: '-0.8px', marginBottom: 10 }}>
                  {t.access.confirmTitle}
                </h1>
                <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7 }}>
                  {t.access.confirmSub}
                </p>
              </div>

              <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 14, padding: 24 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 24 }}>
                  {checkIndices.map(i => (
                    <Input key={i} label={`${lang === 'fr' ? 'Mot' : 'Word'} n°${i + 1}`} value={confirmWords[i] || ''} onChange={e => setConfirmWords(prev => ({ ...prev, [i]: e.target.value }))} placeholder="..." />
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 10 }}>
                  <Button variant="secondary" size="md" onClick={() => setStep('reveal')} style={{ flex: 1 }}>{t.access.back}</Button>
                  <Button variant="primary" size="md" loading={loading} onClick={handleConfirmSubmit} style={{ flex: 1 }}>{t.access.confirmBtn}</Button>
                </div>
              </div>
            </div>
          )}

          {step === 'contact' && (
            <div className="step-enter">
              <div style={{ textAlign: 'center', marginBottom: 28 }}>
                <h1 style={{ fontSize: 'clamp(22px, 3.5vw, 28px)', fontWeight: 800, letterSpacing: '-0.8px', marginBottom: 10 }}>
                  {lang === 'fr' ? 'Adresse de contact' : 'Contact address'}
                </h1>
                <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7, maxWidth: 380, margin: '0 auto' }}>
                  {lang === 'fr'
                    ? 'Obligatoire pendant la bêta. Elle sert uniquement à vous écrire : rappels de retours, incidents et fin de bêta.'
                    : 'Required during the beta. It is only used to write to you: feedback reminders, incidents and the end of the beta.'}
                </p>
              </div>

              <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 14, padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
                <Input
                  id="contact-email"
                  type="email"
                  label={lang === 'fr' ? 'E-mail de contact' : 'Contact email'}
                  value={contactEmail}
                  onChange={e => setContactEmail(e.target.value)}
                  placeholder="vous@exemple.fr"
                  autoComplete="email"
                />

                <div style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(124,58,237,0.06)', border: '1px solid rgba(124,58,237,0.18)', fontSize: 12, lineHeight: 1.65, color: 'var(--c-a5a3c4)' }}>
                  <p style={{ fontWeight: 600, color: 'var(--c-c4b5fd)', marginBottom: 6 }}>
                    {lang === 'fr' ? 'Comment elle est protégée' : 'How it is protected'}
                  </p>
                  <p>
                    {lang === 'fr'
                      ? "Elle est chiffrée en AES-256-GCM avant d'être enregistrée, avec une clé conservée à part de la base de données. Une empreinte HMAC-SHA256 permet de vérifier qu'elle n'est pas déjà utilisée sans la lire. Le serveur la déchiffre uniquement pour vous envoyer un message. Elle n'est jamais gardée dans votre navigateur."
                      : 'It is encrypted with AES-256-GCM before being stored, with a key kept apart from the database. An HMAC-SHA256 fingerprint checks it is not already in use without reading it. The server only decrypts it to send you a message. It is never kept in your browser.'}
                  </p>
                </div>

                <Button variant="primary" size="lg" loading={loading} onClick={handleFinalize} disabled={!EMAIL_PATTERN.test(contactEmail.trim())} style={{ width: '100%' }}>
                  {lang === 'fr' ? 'Créer ma clé' : 'Create my key'}
                </Button>
              </div>
            </div>
          )}

          {step === 'restore' && (
            <div className="step-enter">
              <div style={{ textAlign: 'center', marginBottom: 28 }}>
                <h1 style={{ fontSize: 'clamp(22px, 3.5vw, 28px)', fontWeight: 800, letterSpacing: '-0.8px', marginBottom: 10 }}>
                  {t.access.restoreTitle}
                </h1>
                <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7 }}>
                  {t.access.restoreSub}
                </p>
              </div>

              <div style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 14, padding: 24 }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
                  <div style={{ position: 'relative', flex: 1 }}>
                    <input type="text" placeholder={t.access.pastePlaceholder} onPaste={e => handleWordPaste(0, e)} onChange={() => {}} value="" style={{ width: '100%', padding: '12px 14px', background: 'var(--c-0a0a0c)', border: '1px dashed rgba(124,58,237,0.3)', borderRadius: 10, fontSize: 13, color: 'var(--c-94a3b8)', outline: 'none', fontFamily: 'Inter, sans-serif' }} />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const text = await navigator.clipboard.readText()
                        const words = text.trim().split(/\s+/)
                        setRestoreWords(prev => {
                          const next = [...prev]
                          words.slice(0, 12).forEach((w, i) => { next[i] = w.toLowerCase() })
                          return next
                        })
                        showToast(lang === 'fr' ? 'Phrase collée' : 'Phrase pasted', 'success')
                      } catch {
                        showToast(lang === 'fr' ? 'Collage indisponible, utilisez Ctrl+V dans le champ' : 'Paste unavailable, use Ctrl+V in the field', 'error')
                      }
                    }}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 14px', background: 'rgba(124,58,237,0.1)', border: '1px solid rgba(124,58,237,0.25)', borderRadius: 10, cursor: 'pointer', fontFamily: 'Inter, sans-serif', fontSize: 12, fontWeight: 600, color: 'var(--c-a78bfa)', whiteSpace: 'nowrap', transition: 'background .15s' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(124,58,237,0.18)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'rgba(124,58,237,0.1)')}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /></svg>
                    {t.access.pasteBtn}
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
                  <div style={{ flex: 1, height: 1, background: 'rgba(var(--ink),0.06)' }} />
                  <span style={{ fontSize: 11, color: 'var(--c-334155)', fontWeight: 600 }}>{t.access.manualSeparator}</span>
                  <div style={{ flex: 1, height: 1, background: 'rgba(var(--ink),0.06)' }} />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 20 }}>
                  {restoreWords.map((word, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', background: 'var(--c-0a0a0c)', border: '1px solid rgba(var(--ink),0.07)', borderRadius: 8, transition: 'border-color .15s' }}>
                      <span style={{ fontSize: 10, color: 'var(--c-475569)', fontWeight: 600, minWidth: 14, flexShrink: 0 }}>{i + 1}</span>
                      <input
                        ref={el => { restoreInputRefs.current[i] = el }}
                        value={word}
                        onChange={e => handleWordChange(i, e.target.value)}
                        onPaste={e => handleWordPaste(i, e)}
                        onKeyDown={e => handleWordKeyDown(i, e)}
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        style={{ width: '100%', padding: '9px 0', background: 'transparent', border: 'none', outline: 'none', fontSize: 13, fontFamily: 'monospace', color: 'var(--c-f1f5f9)' }}
                      />
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 10 }}>
                  <Button variant="secondary" size="md" onClick={() => setStep('choice')} style={{ flex: 1 }}>{t.access.back}</Button>
                  <Button variant="primary" size="md" loading={loading} onClick={handleRestore} style={{ flex: 1 }}>{t.access.restoreAction}</Button>
                </div>
              </div>
            </div>
          )}

        </div>
      </section>

      <SiteFooter t={t} />
    </div>
  )
}

export default function Access() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: 'var(--c-060608)' }} />}>
      <AccessContent />
    </Suspense>
  )
}