'use client'
import { useEffect, useState } from 'react'
import { ApiError, RecoveryMethod, addRecoveryMethod, deleteRecoveryMethod, getRecoveryMethods } from '@/lib/api'
import { getDeviceMode, getIdentity } from '@/lib/crypto'
import { createPasskey, createRecoveryFile, recoveryErrorMessage, saveFile } from '@/lib/recovery'
import { usePasskeyAvailable } from '@/hooks/usePasskeyAvailable'
import type { Lang } from '@/lib/translations'
import { Button, DeleteButton } from '@/components/ui'
import { formatDate } from '@/lib/beta'

const TEXT = {
  fr: {
    title: 'Récupération du compte',
    desc: "Les moyens qui permettent de retrouver votre accès sur un nouvel appareil, sans mot de passe. Le serveur ne garde qu’un bloc chiffré par moyen\u00a0: il ne peut pas l’ouvrir sans votre passkey ou votre fichier.",
    seed: "Votre phrase de 12 mots, si vous en avez une, n’apparaît pas ici\u00a0: Veilix ne la connaît pas. Elle reste valable.",
    empty: 'Aucune passkey ni fichier de récupération. Ajoutez-en au moins un si vous n’avez pas noté de phrase de 12 mots.',
    addPasskey: 'Ajouter une passkey',
    addFile: 'Nouveau fichier de récupération',
    passkey: 'Passkey',
    file: 'Fichier de récupération',
    created: 'Ajouté le',
    used: 'utilisé le',
    revoke: 'Révoquer',
    confirmRevoke: 'Révoquer ce moyen de récupération\u00a0? Il ne pourra plus ouvrir votre compte. Si quelqu’un a pu l’utiliser, révoquer ne suffit pas\u00a0: renouvelez aussi votre clé, plus bas dans cette page.',
    sharedFile: 'Cet appareil est déclaré partagé\u00a0: le fichier sera enregistré dans ses téléchargements. Déplacez-le sur une clé USB ou dans votre gestionnaire de mots de passe, puis supprimez-le de cet ordinateur. Continuer\u00a0?',
    revoked: 'Moyen de récupération révoqué',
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
    seed: 'Your 12-word phrase, if you have one, is not listed here: Veilix does not know it. It remains valid.',
    empty: 'No passkey or recovery file yet. Add at least one if you did not write down a 12-word phrase.',
    addPasskey: 'Add a passkey',
    addFile: 'New recovery file',
    passkey: 'Passkey',
    file: 'Recovery file',
    created: 'Added on',
    used: 'used on',
    revoke: 'Revoke',
    confirmRevoke: 'Revoke this recovery method? It will no longer open your account. If someone may have used it, revoking is not enough: also renew your key, further down this page.',
    sharedFile: 'This device is marked as shared: the file will be saved to its downloads. Move it to a USB drive or your password manager, then delete it from this computer. Continue?',
    revoked: 'Recovery method revoked',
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
    if (getDeviceMode() === 'shared' && !window.confirm(t.sharedFile)) return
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
      <h2 className="ui-h3 set-title">{t.title}</h2>
      <p className="set-desc">{t.desc}</p>
      <div className="set-actions set-actions--spaced">
        <Button variant="primary" size="sm" action="key" type="button" onClick={addPasskey} disabled={busy || !canPasskey} title={canPasskey ? undefined : t.noPasskey}>{t.addPasskey}</Button>
        <Button variant="secondary" size="sm" action="download" type="button" onClick={addFile} disabled={busy}>{t.addFile}</Button>
      </div>
      {methods === null ? (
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
                  {t.created} {new Date(method.created_at).toLocaleDateString(locale)}
                  {method.last_used_at ? `, ${t.used} ${new Date(method.last_used_at).toLocaleDateString(locale)}` : ''}
                </div>
                {method.needs_renewal && <div className="set-list__meta" data-tone="warn">{method.renewal_deadline ? t.renewBefore(formatDate(method.renewal_deadline, lang)) : t.renew}</div>}
              </div>
              <DeleteButton size="sm" label={t.revoke} openWidth={150} onClick={() => revoke(method.id)} />
            </li>
          ))}
        </ul>
      )}
      <p className="set-muted">{t.seed}</p>
    </div>
  )
}
