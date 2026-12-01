'use client'
import { useEffect, useState } from 'react'
import { ApiError, RecoveryMethod, addRecoveryMethod, deleteRecoveryMethod, getRecoveryMethods } from '@/lib/api'
import { getIdentity } from '@/lib/crypto'
import { createPasskey, createRecoveryFile, recoveryErrorMessage, saveFile } from '@/lib/recovery'
import { usePasskeyAvailable } from '@/hooks/usePasskeyAvailable'
import type { Lang } from '@/lib/translations'
import { buttonClass } from '@/components/ui'

const TEXT = {
  fr: {
    title: 'Récupération du compte',
    desc: "Les moyens qui permettent de retrouver votre accès sur un nouvel appareil, sans mot de passe. Le serveur ne garde qu'un bloc chiffré par moyen : il ne peut pas l'ouvrir sans votre passkey ou votre fichier.",
    seed: "Votre phrase de 12 mots, si vous en avez une, n'apparaît pas ici : Veilix ne la connaît pas. Elle reste valable.",
    empty: 'Aucune passkey ni fichier de récupération. Ajoutez-en au moins un si vous n’avez pas noté de phrase de 12 mots.',
    addPasskey: 'Ajouter une passkey',
    addFile: 'Nouveau fichier de récupération',
    passkey: 'Passkey',
    file: 'Fichier de récupération',
    created: 'Ajouté le',
    used: 'utilisé le',
    revoke: 'Révoquer',
    confirmRevoke: 'Révoquer ce moyen de récupération ? Il ne permettra plus de retrouver votre compte.',
    revoked: 'Moyen de récupération révoqué',
    passkeyAdded: 'Passkey ajoutée',
    fileAdded: 'Fichier téléchargé : rangez-le en lieu sûr',
    noPasskey: 'Passkeys indisponibles dans ce navigateur.',
    limit: 'Limite de 10 moyens atteinte : révoquez-en un d’abord.',
    error: 'Opération impossible, réessayez.',
    loading: 'Chargement…',
  },
  en: {
    title: 'Account recovery',
    desc: 'The methods that let you get back in on a new device, without a password. The server only keeps one encrypted blob per method: it cannot open it without your passkey or your file.',
    seed: 'Your 12-word phrase, if you have one, is not listed here: Veilix does not know it. It remains valid.',
    empty: 'No passkey or recovery file yet. Add at least one if you did not write down a 12-word phrase.',
    addPasskey: 'Add a passkey',
    addFile: 'New recovery file',
    passkey: 'Passkey',
    file: 'Recovery file',
    created: 'Added on',
    used: 'used on',
    revoke: 'Revoke',
    confirmRevoke: 'Revoke this recovery method? It will no longer let you recover your account.',
    revoked: 'Recovery method revoked',
    passkeyAdded: 'Passkey added',
    fileAdded: 'File downloaded: keep it somewhere safe',
    noPasskey: 'Passkeys are not available in this browser.',
    limit: 'Limit of 10 methods reached: revoke one first.',
    error: 'Something went wrong, try again.',
    loading: 'Loading…',
  },
}

export function RecoveryPanel({ lang, onToast }: { lang: Lang; onToast: (message: string, type: 'success' | 'error' | 'info') => void }) {
  const t = TEXT[lang]
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB'
  const [methods, setMethods] = useState<RecoveryMethod[] | null>(null)
  const [busy, setBusy] = useState(false)
  const canPasskey = usePasskeyAvailable()

  useEffect(() => {
    let alive = true
    getRecoveryMethods().then(list => { if (alive) setMethods(list) }).catch(() => { if (alive) setMethods([]) })
    return () => { alive = false }
  }, [])

  function label() {
    return `Veilix · ${new Date().toLocaleDateString(locale)}`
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
    setBusy(true)
    try {
      const created = await addRecoveryMethod(await createPasskey(await keyId(), label()))
      setMethods(prev => [created, ...(prev || [])])
      onToast(t.passkeyAdded, 'success')
    } catch (error) {
      reportError(error)
    } finally {
      setBusy(false)
    }
  }

  async function addFile() {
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

  async function revoke(id: number) {
    if (!window.confirm(t.confirmRevoke)) return
    try {
      await deleteRecoveryMethod(id)
      setMethods(prev => (prev || []).filter(method => method.id !== id))
      onToast(t.revoked, 'info')
    } catch {
      onToast(t.error, 'error')
    }
  }

  return (
    <div className="ui-panel">
      <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{t.title}</h2>
      <p style={{ fontSize: 13, color: 'var(--c-64748b)', marginBottom: 16, lineHeight: 1.6 }}>{t.desc}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <button type="button" onClick={addPasskey} disabled={busy || !canPasskey} title={canPasskey ? undefined : t.noPasskey} className={buttonClass({ variant: 'primary', size: 'sm' })}>{t.addPasskey}</button>
        <button type="button" onClick={addFile} disabled={busy} className={buttonClass({ variant: 'secondary', size: 'sm' })}>{t.addFile}</button>
      </div>
      {methods === null ? (
        <p style={{ fontSize: 13, color: 'var(--c-64748b)' }}>{t.loading}</p>
      ) : methods.length === 0 ? (
        <p role="status" style={{ fontSize: 13, color: 'var(--c-fbbf24)', marginBottom: 16, lineHeight: 1.6 }}>{t.empty}</p>
      ) : (
        <ul style={{ listStyle: 'none', border: '1px solid rgba(var(--ink-rgb),0.06)', borderRadius: 10, overflow: 'hidden', marginBottom: 16 }}>
          {methods.map((method, i) => (
            <li key={method.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: i === 0 ? 'none' : '1px solid rgba(var(--ink-rgb),0.05)' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, color: 'var(--c-e2e8f0)' }}>{method.kind === 'passkey' ? t.passkey : t.file}{method.label ? ` · ${method.label}` : ''}</div>
                <div style={{ fontSize: 11, color: 'var(--c-64748b)' }}>
                  {t.created} {new Date(method.created_at).toLocaleDateString(locale)}
                  {method.last_used_at ? `, ${t.used} ${new Date(method.last_used_at).toLocaleDateString(locale)}` : ''}
                </div>
              </div>
              <button type="button" onClick={() => revoke(method.id)} className={buttonClass({ variant: 'danger', size: 'sm' })}>{t.revoke}</button>
            </li>
          ))}
        </ul>
      )}
      <p style={{ fontSize: 12, color: 'var(--c-64748b)', lineHeight: 1.6 }}>{t.seed}</p>
    </div>
  )
}
