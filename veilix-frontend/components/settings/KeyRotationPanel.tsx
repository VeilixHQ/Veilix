'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, RecoveryPayload, addRecoveryMethod, rotateKey, verifyKey } from '@/lib/api'
import { VeilixIdentity, generateIdentity, getDeviceMode, getIdentity, holdSharedSession, saveIdentity } from '@/lib/crypto'
import { PasskeyFinishRequired, RecoveryError, createPasskey, createRecoveryFile, discardRecovery, passkeyLabel, recoveryErrorMessage, saveFile } from '@/lib/recovery'
import { usePasskeyAvailable } from '@/hooks/usePasskeyAvailable'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { Button, Checkbox, Dialog, Notice } from '@/components/ui'
import { useConfirm } from '@/components/app/Confirm'
import { RecoveryPhrase } from '@/components/app/RecoveryPhrase'
import { useIdleConcealed } from '@/hooks/useIdleConcealed'
import { RotationReview } from './RotationReview'

type Step = 'idle' | 'confirm' | 'checking' | 'recovery' | 'phrase' | 'review'
type Outcome = 'accepted' | 'rejected' | 'unknown'

const RECHECK_DELAYS_MS = [2000, 4000, 8000, 15000, 30000]
const REJECTION_CONFIRM_MS = 1500

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function existsOrUnknown(keyId: string): Promise<boolean | null> {
  try {
    const result = await verifyKey(keyId)
    return typeof result?.exists === 'boolean' ? result.exists : null
  } catch {
    return null
  }
}

async function outcomeOf(next: string, previous: string | null): Promise<Outcome> {
  const created = await existsOrUnknown(next)
  if (created === true) return 'accepted'
  if (created === false && previous && (await existsOrUnknown(previous)) === true) return 'rejected'
  return 'unknown'
}

function getSharedNotice(unfinished: boolean, text: string) {
  return unfinished && getDeviceMode() === 'shared' ? <p className="set-desc set-desc--flush">{text}</p> : null
}

function explicitRefusal(error: unknown) {
  return error instanceof ApiError && error.status >= 400 && error.status < 500
}

export function KeyRotationPanel({ lang, onToast, onRotated, onRecoveryCreated }: {
  lang: Lang
  onToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void
  onRotated: (keyId: string) => void
  onRecoveryCreated: () => void
}) {
  const t = APP[lang].settings
  const common = APP[lang].common
  const canPasskey = usePasskeyAvailable()
  const [finishing, setFinishing] = useState<(() => Promise<RecoveryPayload>) | null>(null)
  const [step, setStep] = useState<Step>('idle')
  const [busy, setBusy] = useState(false)
  const [identity, setIdentity] = useState<VeilixIdentity | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [noted, setNoted] = useState(false)
  const [checking, setChecking] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const pending = useRef<{ next: VeilixIdentity; previous: string | null } | null>(null)
  const [confirm, confirmation] = useConfirm(lang)
  const unfinished = busy || step === 'checking' || step === 'recovery' || step === 'phrase'
  const [concealed, reveal] = useIdleConcealed(step === 'checking' || step === 'phrase')
  const sharedNotice = getSharedNotice(unfinished, t.rotateSharedLimit)

  useEffect(() => {
    if (!unfinished) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    const release = holdSharedSession()
    return () => {
      window.removeEventListener('beforeunload', warn)
      release()
    }
  }, [unfinished])

  function label() {
    return passkeyLabel(common.locale)
  }

  const accept = useCallback(async (next: VeilixIdentity) => {
    pending.current = null
    setIdentity(next)
    let saved = true
    try {
      await saveIdentity({ keyId: next.keyId, createdAt: next.createdAt }, getDeviceMode())
    } catch {
      saved = false
    }
    setSaveFailed(!saved)
    onRotated(next.keyId)
    onToast(t.rotated, 'success')
    setNoted(false)
    setStep(saved ? 'recovery' : 'phrase')
  }, [onRotated, onToast, t.rotated])

  const abandon = useCallback(() => {
    pending.current = null
    setIdentity(null)
    onToast(t.rotateFailed, 'error')
    setStep('idle')
  }, [onToast, t.rotateFailed])

  const recheck = useCallback(async () => {
    const current = pending.current
    if (!current) return
    setChecking(true)
    try {
      const outcome = await outcomeOf(current.next.keyId, current.previous)
      if (pending.current !== current) return
      if (outcome === 'accepted') await accept(current.next)
      else if (outcome === 'rejected') abandon()
      else setAttempt(value => value + 1)
    } finally {
      setChecking(false)
    }
  }, [accept, abandon])

  useEffect(() => {
    if (step !== 'checking') return
    const timer = setTimeout(() => { void recheck() }, RECHECK_DELAYS_MS[Math.min(attempt, RECHECK_DELAYS_MS.length - 1)])
    return () => clearTimeout(timer)
  }, [step, attempt, recheck])

  async function rotate() {
    setBusy(true)
    try {
      const previous = (await getIdentity())?.keyId ?? null
      const next = await generateIdentity()
      try {
        await rotateKey(next.keyId)
      } catch (error) {
        if (explicitRefusal(error)) throw error
        let outcome = await outcomeOf(next.keyId, previous)
        if (outcome === 'rejected') {
          await wait(REJECTION_CONFIRM_MS)
          outcome = await outcomeOf(next.keyId, previous)
        }
        if (outcome === 'rejected') throw error
        if (outcome === 'unknown') {
          pending.current = { next, previous }
          setIdentity(next)
          setAttempt(0)
          setStep('checking')
          return
        }
      }
      await accept(next)
    } catch (error) {
      if (error instanceof ApiError && error.message === 'ADMIN_KEY_ROTATION') onToast(t.rotateAdmin, 'error')
      else if (error instanceof ApiError && error.status === 429) onToast(t.rotateTooMany, 'error')
      else onToast(t.rotateFailed, 'error')
      setStep('idle')
    } finally {
      setBusy(false)
    }
  }

  function finish() {
    setStep('review')
    setIdentity(null)
    setNoted(false)
    onRecoveryCreated()
  }

  async function addPasskey() {
    if (!identity) return
    setBusy(true)
    let payload: RecoveryPayload | null = null
    try {
      payload = finishing ? await finishing() : await createPasskey(identity.keyId, label())
      setFinishing(null)
      await addRecoveryMethod(payload)
      onToast(t.newRecoverySaved, 'success')
      finish()
    } catch (error) {
      if (error instanceof PasskeyFinishRequired) {
        setFinishing(() => error.finish)
        onToast(t.newRecoveryFinishHint, 'info')
        return
      }
      setFinishing(null)
      if (error instanceof RecoveryError) {
        onToast(recoveryErrorMessage(error, lang), 'error')
      } else {
        discardRecovery(payload)
        onToast(t.newRecoveryFailed, 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  async function addFile() {
    if (!identity) return
    if (getDeviceMode() === 'shared') {
      const ask = APP[lang].confirm.sharedFile
      if (!(await confirm({ title: ask.title, description: ask.text, confirmLabel: ask.action, action: 'download' }))) return
    }
    setBusy(true)
    try {
      const { payload, file, filename } = await createRecoveryFile(identity.keyId, label())
      await addRecoveryMethod(payload)
      saveFile(file, filename)
      onToast(t.newRecoverySaved, 'success')
      finish()
    } catch {
      onToast(t.newRecoveryFailed, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="ui-panel" aria-labelledby="rotate-title">
      <h2 className="ui-h3 set-title"><span id="rotate-title">{t.rotateTitle}</span></h2>
      <p className="set-desc">{t.rotateText}</p>
      <Button variant="danger" size="sm" action="refresh" onClick={() => setStep('confirm')}>{t.rotateButton}</Button>

      <Dialog
        open={step === 'confirm'}
        onClose={() => { if (!busy) setStep('idle') }}
        title={t.rotateConfirmTitle}
        description={t.rotateConfirmText}
        tone="danger"
        closeLabel={common.close}
        dismissible={!busy}
        footer={(
          <>
            <Button variant="secondary" size="md" onClick={() => setStep('idle')} disabled={busy}>{common.cancel}</Button>
            <Button variant="danger-solid" size="md" action="refresh" loading={busy} pendingLabel={t.rotating} onClick={rotate}>{t.rotateConfirm}</Button>
          </>
        )}
      >
        <ul className="set-bullets">
          {t.rotateConsequences.map(item => <li key={item}>{item}</li>)}
        </ul>
      </Dialog>

      <Dialog
        open={step === 'checking'}
        onClose={() => {}}
        dismissible={false}
        title={t.rotateCheckingTitle}
        description={t.rotateCheckingText}
        closeLabel={common.close}
        footer={(
          <Button variant="primary" size="md" action="refresh" loading={checking} pendingLabel={t.rotateCheckPending} onClick={() => { void recheck() }}>{t.rotateCheckNow}</Button>
        )}
      >
        {identity && (
          <RecoveryPhrase
            phrase={identity.seedPhrase}
            lang={lang}
            shared={getDeviceMode() === 'shared'}
            concealed={concealed}
            onReveal={reveal}
            onCopied={message => onToast(message, 'success')}
            onCopyFailed={message => onToast(message, 'error')}
          />
        )}
        {sharedNotice}
        {attempt > 0 && <p className="set-desc set-desc--flush" role="status">{t.rotateCheckRetry}</p>}
      </Dialog>

      <Dialog
        open={step === 'recovery' || step === 'phrase'}
        onClose={() => {}}
        dismissible={false}
        title={t.newRecoveryTitle}
        description={step === 'phrase' ? t.newPhraseText : t.newRecoveryText}
        closeLabel={common.close}
        footer={step === 'phrase' ? (
          <Button variant="primary" size="md" action="confirm" disabled={!noted} onClick={finish}>{t.newRecoveryDone}</Button>
        ) : undefined}
      >
        {step === 'phrase' ? (
          <div className="set-phrase-step">
            {saveFailed && <Notice tone="err" role="alert">{t.rotateSaveFailed}</Notice>}
            {identity && (
              <RecoveryPhrase
                phrase={identity.seedPhrase}
                lang={lang}
                shared={getDeviceMode() === 'shared'}
                concealed={concealed}
                onReveal={reveal}
                onCopied={message => onToast(message, 'success')}
                onCopyFailed={message => onToast(message, 'error')}
              />
            )}
            {sharedNotice}
            <Checkbox checked={noted} onChange={e => setNoted(e.target.checked)}>{t.newPhraseNoted}</Checkbox>
          </div>
        ) : (
          <div className="set-actions set-actions--column">
            <Button variant="primary" size="md" action="key" block onClick={addPasskey} loading={busy} disabled={!canPasskey}>{finishing ? t.newRecoveryFinish : t.newRecoveryPasskey}</Button>
            <Button variant="secondary" size="md" action="download" block onClick={addFile} disabled={busy}>{t.newRecoveryFile}</Button>
            <Button variant="secondary" size="md" action="reveal" block onClick={() => setStep('phrase')} disabled={busy}>{t.newRecoveryPhrase}</Button>
            {!canPasskey && <p className="set-muted">{t.newRecoveryNoPasskey}</p>}
            {sharedNotice}
          </div>
        )}
      </Dialog>
      {step === 'review' && <RotationReview lang={lang} onToast={onToast} onClose={() => setStep('idle')} />}
      {confirmation}
    </section>
  )
}
