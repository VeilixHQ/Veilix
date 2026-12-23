'use client'
import { useEffect, useState } from 'react'
import { ApiError, RecoveryMethod, addRecoveryMethod, deleteRecoveryMethod, getRecoveryMethods } from '@/lib/api'
import { getDeviceMode, getIdentity } from '@/lib/crypto'
import { PasskeyFinishRequired, RecoveryError, createPasskey, createRecoveryFile, discardRecovery, passkeyLabel, recoveryErrorMessage, saveFile } from '@/lib/recovery'
import type { RecoveryPayload } from '@/lib/api'
import { usePasskeyAvailable } from '@/hooks/usePasskeyAvailable'
import type { Lang } from '@/lib/translations'
import { LoadFailed } from './LoadFailed'
import { Button, DeleteButton } from '@/components/ui'
import { formatDate } from '@/lib/beta'
import { useConfirm } from '@/components/app/Confirm'
import { APP } from '@/lib/translations-app'
import { parseServerDate } from '@/lib/dates'

const RECOVERY_LIMIT = 10

const TEXT = {
  fr: {
    title: 'Récupération du compte',
    desc: "Les moyens qui permettent de retrouver votre accès sur un nouvel appareil, sans mot de passe. Le serveur ne garde qu’un bloc chiffré par moyen\u00a0: il ne peut pas l’ouvrir sans votre passkey ou votre fichier.",
    seed: "Votre phrase de récupération de 12 mots, si vous en avez une, n’apparaît pas ici\u00a0: Veilix ne la connaît pas. Elle reste valable.",
    empty: 'Aucune passkey ni fichier de récupération. Ajoutez-en au moins un si vous n’avez pas noté de phrase de 12 mots.',
    addPasskey: 'Ajouter une passkey',
    finishPasskey: 'Finaliser la passkey',
    finishHint: 'Passkey créée. Appuyez sur «\u00a0Finaliser la passkey\u00a0» pour confirmer une seconde fois avec Face ID, votre empreinte ou votre code.',
    addFile: 'Nouveau fichier de récupération',
    passkey: 'Passkey',
    file: 'Fichier de récupération',
    created: 'Ajouté le',
    used: 'utilisé le',
    revoke: 'Révoquer',
    passkeyAdded: 'Passkey ajoutée',
    fileAdded: 'Fichier téléchargé\u00a0: rangez-le en lieu sûr',
    noPasskey: 'Passkeys indisponibles dans ce navigateur.',
    limit: 'Limite de 10 moyens atteinte\u00a0: révoquez-en un d’abord.',
    error: 'Opération impossible, réessayez.',
    loading: 'Chargement…',
    renew: 'À renouveler\u00a0: passkey ajoutée avant la vérification par le serveur. Ajoutez une nouvelle passkey, puis révoquez celle-ci.',
    renewBefore: (date: string) => `À renouveler avant le ${date}\u00a0: passkey ajoutée avant la vérification par le serveur. Après cette date, elle n’ouvrira plus votre compte. Ajoutez une nouvelle passkey, puis révoquez celle-ci.`,
  },
  en: {
    title: 'Account recovery',
    desc: 'The methods that let you get back in on a new device, without a password. The server only keeps one encrypted blob per method: it cannot open it without your passkey or your file.',
    seed: 'Your 12-word recovery phrase, if you have one, is not listed here: Veilix does not know it. It remains valid.',
    empty: 'No passkey or recovery file yet. Add at least one if you did not write down a 12-word phrase.',
    addPasskey: 'Add a passkey',
    finishPasskey: 'Finish the passkey',
    finishHint: 'Passkey created. Press “Finish the passkey” to confirm once more with Face ID, your fingerprint or your PIN.',
    addFile: 'New recovery file',
    passkey: 'Passkey',
    file: 'Recovery file',
    created: 'Added on',
    used: 'used on',
    revoke: 'Revoke',
    passkeyAdded: 'Passkey added',
    fileAdded: 'File downloaded: keep it somewhere safe',
    noPasskey: 'Passkeys are not available in this browser.',
    limit: 'Limit of 10 methods reached: revoke one first.',
    error: 'Something went wrong, try again.',
    loading: 'Loading…',
    renew: 'Needs renewal: passkey added before server-side verification. Add a new passkey, then revoke this one.',
    renewBefore: (date: string) => `Renew before ${date}: passkey added before server-side verification. After that date, it will no longer open your account. Add a new passkey, then revoke this one.`,
  },
}

export function RecoveryPanel({ lang, onToast }: { lang: Lang; onToast: (message: string, type: 'success' | 'error' | 'info') => void }) {
  const t = TEXT[lang]
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB'
  const [methods, setMethods] = useState<RecoveryMethod[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const canPasskey = usePasskeyAvailable()
  const [finishing, setFinishing] = useState<(() => Promise<RecoveryPayload>) | null>(null)
  const [confirm, confirmation] = useConfirm(lang)
  const ask = APP[lang].confirm

  useEffect(() => {
    let alive = true
    getRecoveryMethods().then(list => { if (alive) setMethods(list) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [attempt])

  function retry() {
    setFailed(false)
    setAttempt(count => count + 1)
  }

  function label() {
    return passkeyLabel(locale)
  }

  async function keyId(): Promise<string> {
    const identity = await getIdentity()
    if (!identity) throw new Error('identity')
    return identity.keyId
  }

  function reportError(error: unknown) {
    if (error instanceof ApiError) onToast(error.message === 'RECOVERY_LIMIT' ? t.limit : t.error, 'error')
    else onToast(recoveryErrorMessage(error, lang), 'error')
  }

  async function addPasskey() {
    if (!finishing && methods && methods.length >= RECOVERY_LIMIT) {
      onToast(t.limit, 'error')
      return
    }
    setBusy(true)
    let payload: RecoveryPayload | null = null
    try {
      payload = finishing ? await finishing() : await createPasskey(await keyId(), label())
      setFinishing(null)
      const created = await addRecoveryMethod(payload)
      setMethods(prev => [created, ...(prev || [])])
      onToast(t.passkeyAdded, 'success')
    } catch (error) {
      if (error instanceof PasskeyFinishRequired) {
        setFinishing(() => error.finish)
        onToast(t.finishHint, 'info')
        return
      }
      setFinishing(null)
      if (!(error instanceof RecoveryError)) discardRecovery(payload)
      reportError(error)
    } finally {
      setBusy(false)
    }
  }

  async function addFile() {
    if (getDeviceMode() === 'shared' && !(await confirm({ title: ask.sharedFile.title, description: ask.sharedFile.text, confirmLabel: ask.sharedFile.action, action: 'download' }))) return
    setBusy(true)
    try {
      const { payload, file, filename } = await createRecoveryFile(await keyId(), label())
      const created = await addRecoveryMethod(payload)
      saveFile(file, filename)
      setMethods(prev => [created, ...(prev || [])])
      onToast(t.fileAdded, 'success')
    } catch (error) {
      reportError(error)
    } finally {
      setBusy(false)
    }
  }

  async function revoke(method: RecoveryMethod) {
    const passkey = method.kind === 'passkey'
    if (!(await confirm({ title: ask.recoveryRevoke.title(passkey), description: ask.recoveryRevoke.text, confirmLabel: ask.recoveryRevoke.action(passkey), tone: 'danger' }))) return
    try {
      await deleteRecoveryMethod(method.id)
      setMethods(prev => (prev || []).filter(item => item.id !== method.id))
      onToast(ask.recoveryRevoke.done(passkey), 'info')
    } catch {
      onToast(t.error, 'error')
    }
  }

  return (
    <div className="ui-panel">
      <h2 className="ui-h3 set-title">{t.title}</h2>
      <p className="set-desc">{t.desc}</p>
      {!failed && <div className="set-actions set-actions--spaced">
        <Button variant="primary" size="sm" action="key" type="button" onClick={addPasskey} disabled={busy || !canPasskey}>{finishing ? t.finishPasskey : t.addPasskey}</Button>
        <Button variant="secondary" size="sm" action="download" type="button" onClick={addFile} disabled={busy}>{t.addFile}</Button>
      </div>}
      {!canPasskey && <p className="set-muted set-muted--spaced">{t.noPasskey}</p>}
      {failed ? (
        <div className="set-actions--spaced"><LoadFailed lang={lang} onRetry={retry} /></div>
      ) : methods === null ? (
        <p role="status" className="set-muted set-muted--spaced">{t.loading}</p>
      ) : methods.length === 0 ? (
        <p role="status" className="set-warn">{t.empty}</p>
      ) : (
        <ul className="set-list">
          {methods.map(method => (
            <li key={method.id}>
              <div className="set-list__main">
                <div className="set-list__name">{method.kind === 'passkey' ? t.passkey : t.file}{method.label ? ` (${method.label})` : ''}</div>
                <div className="set-list__meta">
                  {t.created} {parseServerDate(method.created_at).toLocaleDateString(locale)}
                  {method.last_used_at ? `, ${t.used} ${parseServerDate(method.last_used_at).toLocaleDateString(locale)}` : ''}
                </div>
                {method.needs_renewal && <div className="set-list__meta" data-tone="warn">{method.renewal_deadline ? t.renewBefore(formatDate(method.renewal_deadline, lang)) : t.renew}</div>}
              </div>
              <DeleteButton size="sm" label={t.revoke} openWidth={150} onClick={() => revoke(method)} />
            </li>
          ))}
        </ul>
      )}
      <p className="set-muted">{t.seed}</p>
      {confirmation}
    </div>
  )
}
