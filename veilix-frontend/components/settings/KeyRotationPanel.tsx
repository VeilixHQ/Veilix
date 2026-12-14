'use client'
import { useEffect, useState } from 'react'
import { ApiError, addRecoveryMethod, rotateKey, verifyKey } from '@/lib/api'
import { VeilixIdentity, generateIdentity, getDeviceMode, saveIdentity } from '@/lib/crypto'
import { createPasskey, createRecoveryFile, saveFile } from '@/lib/recovery'
import { usePasskeyAvailable } from '@/hooks/usePasskeyAvailable'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { Button, Checkbox, Dialog, Notice } from '@/components/ui'

type Step = 'idle' | 'confirm' | 'recovery' | 'phrase'

export function KeyRotationPanel({ lang, onToast, onRotated, onRecoveryCreated }: {
  lang: Lang
  onToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void
  onRotated: (keyId: string) => void
  onRecoveryCreated: () => void
}) {
  const t = APP[lang].settings
  const common = APP[lang].common
  const canPasskey = usePasskeyAvailable()
  const [step, setStep] = useState<Step>('idle')
  const [busy, setBusy] = useState(false)
  const [identity, setIdentity] = useState<VeilixIdentity | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [noted, setNoted] = useState(false)
  const unfinished = busy || step === 'recovery' || step === 'phrase'

  useEffect(() => {
    if (!unfinished) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unfinished])

  function label() {
    return `Veilix · ${new Date().toLocaleDateString(common.locale)}`
  }

  async function acceptedDespite(error: unknown, keyId: string): Promise<boolean> {
    if (error instanceof ApiError) return false
    try {
      const result = await verifyKey(keyId)
      return result?.exists === true
    } catch {
      return false
    }
  }

  async function rotate() {
    setBusy(true)
    try {
      const next = await generateIdentity()
      try {
        await rotateKey(next.keyId)
      } catch (error) {
        if (!(await acceptedDespite(error, next.keyId))) throw error
      }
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
      setStep(saved ? 'recovery' : 'phrase')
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
    setStep('idle')
    setIdentity(null)
    setNoted(false)
    onRecoveryCreated()
  }

  async function addPasskey() {
    if (!identity) return
    setBusy(true)
    try {
      await addRecoveryMethod(await createPasskey(identity.keyId, label()))
      onToast(t.newRecoverySaved, 'success')
      finish()
    } catch {
      onToast(t.newRecoveryFailed, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function addFile() {
    if (!identity) return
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
          <>
            {saveFailed && <Notice tone="err" role="alert">{t.rotateSaveFailed}</Notice>}
            <ol className="set-phrase">
              {identity?.seedPhrase.split(' ').map((word, index) => <li key={index}>{word}</li>)}
            </ol>
            <Checkbox checked={noted} onChange={e => setNoted(e.target.checked)}>{t.newPhraseNoted}</Checkbox>
          </>
        ) : (
          <div className="set-actions set-actions--column">
            <Button variant="primary" size="md" action="key" block onClick={addPasskey} loading={busy} disabled={!canPasskey} title={canPasskey ? undefined : t.newRecoveryNoPasskey}>{t.newRecoveryPasskey}</Button>
            <Button variant="secondary" size="md" action="download" block onClick={addFile} disabled={busy}>{t.newRecoveryFile}</Button>
            <Button variant="secondary" size="md" action="reveal" block onClick={() => setStep('phrase')} disabled={busy}>{t.newRecoveryPhrase}</Button>
          </div>
        )}
      </Dialog>
    </section>
  )
}
