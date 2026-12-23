'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { StatusShell, StatusBlock } from '@/components/content/StatusShell'
import { Button, ButtonLink } from '@/components/ui'
import { ApiError, EmailAction, applyEmailAction, previewEmailAction } from '@/lib/api'
import { errorMessage } from '@/lib/translations-features'
import { useLang } from '@/hooks/useLang'

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

let capturedToken = ''

function readToken(): string {
  const fresh = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t')
  if (fresh) {
    capturedToken = fresh
    window.history.replaceState(null, '', window.location.pathname)
  }
  return capturedToken
}

function readServerToken(): null {
  return null
}

const Addr = ({ children }: { children: React.ReactNode }) => <span className="action-addr">{children}</span>

const TEXTS = {
  fr: {
    loading: 'Chargement…',
    previewError: 'Ce lien ne peut pas être utilisé pour le moment. Réessayez plus tard.',
    applyError: 'Action impossible pour le moment. Réessayez plus tard.',
    missingTitle: 'Lien incomplet',
    missingText: 'Ouvrez le lien reçu dans le message en entier, ou agissez depuis votre tableau de bord.',
    errorTitle: 'Lien non valide',
    blockedTitle: 'Expéditeur bloqué',
    offTitle: 'Alias désactivé',
    blockedText: (sender: string, alias: string) => <>Les e-mails de <Addr>{sender}</Addr> envoyés à <Addr>{alias}</Addr> ne vous parviendront plus. Les autres expéditeurs continuent d’arriver.</>,
    offText: (alias: string) => <><Addr>{alias}</Addr> ne transfère plus aucun e-mail. Vous pouvez le réactiver à tout moment depuis votre tableau de bord.</>,
    blockTitle: 'Bloquer cet expéditeur\u00a0?',
    disableTitle: 'Désactiver cet alias\u00a0?',
    blockText: (sender: string, alias: string) => <>Les e-mails de <Addr>{sender}</Addr> envoyés à <Addr>{alias}</Addr> seront bloqués. Vous pourrez le débloquer depuis votre tableau de bord.</>,
    disableText: (alias: string) => <><Addr>{alias}</Addr> ne transférera plus aucun e-mail. Vous pourrez le réactiver depuis votre tableau de bord.</>,
    blockAction: 'Bloquer cet expéditeur',
    disableAction: 'Désactiver l’alias',
    undoTitle: 'Annuler le déplacement\u00a0?',
    undoText: (count: number, mailbox: string) => <>{count > 1 ? `${count} alias reviendront` : 'Un alias reviendra'} dans la boîte <Addr>{mailbox}</Addr>. Si vous n’êtes pas à l’origine du déplacement, renouvelez ensuite votre clé dans Paramètres, Sécurité et accès.</>,
    undoneTitle: 'Déplacement annulé',
    undoneText: (mailbox: string) => <>Les alias sont de retour dans la boîte <Addr>{mailbox}</Addr>. Si vous n’étiez pas à l’origine du déplacement, une autre personne connaît votre clé\u00a0: renouvelez-la dans Paramètres, Sécurité et accès, puis retirez la boîte inconnue.</>,
    undoAction: 'Annuler le déplacement',
    dashboard: 'Ouvrir mon tableau de bord',
  },
  en: {
    loading: 'Loading…',
    previewError: 'This link cannot be used right now. Try again later.',
    applyError: 'This action is not possible right now. Try again later.',
    missingTitle: 'Incomplete link',
    missingText: 'Open the full link from the message, or act from your dashboard.',
    errorTitle: 'Invalid link',
    blockedTitle: 'Sender blocked',
    offTitle: 'Alias disabled',
    blockedText: (sender: string, alias: string) => <>Emails from <Addr>{sender}</Addr> sent to <Addr>{alias}</Addr> will no longer reach you. Other senders still get through.</>,
    offText: (alias: string) => <><Addr>{alias}</Addr> no longer forwards any email. You can re-enable it at any time from your dashboard.</>,
    blockTitle: 'Block this sender?',
    disableTitle: 'Disable this alias?',
    blockText: (sender: string, alias: string) => <>Emails from <Addr>{sender}</Addr> sent to <Addr>{alias}</Addr> will be blocked. You can unblock it from your dashboard.</>,
    disableText: (alias: string) => <><Addr>{alias}</Addr> will no longer forward any email. You can re-enable it from your dashboard.</>,
    blockAction: 'Block this sender',
    disableAction: 'Disable the alias',
    undoTitle: 'Undo the move?',
    undoText: (count: number, mailbox: string) => <>{count > 1 ? `${count} aliases` : 'One alias'} will go back to the inbox <Addr>{mailbox}</Addr>. If you did not make this move, renew your key afterwards in Settings, Security and access.</>,
    undoneTitle: 'Move undone',
    undoneText: (mailbox: string) => <>The aliases are back in the inbox <Addr>{mailbox}</Addr>. If you did not make this move, someone else knows your key: renew it in Settings, Security and access, then remove the unknown inbox.</>,
    undoAction: 'Undo the move',
    dashboard: 'Open my dashboard',
  },
}

export default function EmailActionPage() {
  const [lang, setLang] = useLang()
  const text = TEXTS[lang]
  const token = useSyncExternalStore(subscribeToHash, readToken, readServerToken)
  const [preview, setPreview] = useState<EmailAction | null>(null)
  const [errorCode, setErrorCode] = useState<{ kind: 'preview' | 'apply'; detail: string | null } | null>(null)
  const [applying, setApplying] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!token) return
    let alive = true
    previewEmailAction(token)
      .then(result => {
        if (!alive) return
        setPreview(result)
        setDone(result.done)
      })
      .catch(err => { if (alive) setErrorCode({ kind: 'preview', detail: err instanceof ApiError ? err.message : null }) })
    return () => { alive = false }
  }, [token])

  async function apply() {
    setApplying(true)
    try {
      setPreview(await applyEmailAction(token || ''))
      setDone(true)
      window.history.replaceState(null, '', window.location.pathname)
    } catch (err) {
      setErrorCode({ kind: 'apply', detail: err instanceof ApiError ? err.message : null })
    } finally {
      setApplying(false)
    }
  }

  const error = errorCode ? errorMessage(lang, errorCode.detail, errorCode.kind === 'preview' ? text.previewError : text.applyError) : ''
  const missing = token === '' && !preview && !error
  const loading = token === null || (!missing && !preview && !error)
  const block = preview?.kind === 'block'
  const undo = preview?.kind === 'undo'

  let title = text.loading
  let body: React.ReactNode = null
  if (missing) {
    title = text.missingTitle
    body = text.missingText
  } else if (error) {
    title = text.errorTitle
    body = error
  } else if (preview && done) {
    title = undo ? text.undoneTitle : block ? text.blockedTitle : text.offTitle
    body = undo ? text.undoneText(preview.destination || '') : block ? text.blockedText(preview.sender || '', preview.alias_email) : text.offText(preview.alias_email)
  } else if (preview) {
    title = undo ? text.undoTitle : block ? text.blockTitle : text.disableTitle
    body = undo ? text.undoText(preview.count || 1, preview.destination || '') : block ? text.blockText(preview.sender || '', preview.alias_email) : text.disableText(preview.alias_email)
  }

  return (
    <StatusShell lang={lang} setLang={setLang}>
      <StatusBlock
        role={error || missing ? 'alert' : 'status'}
        title={title}
        actions={
          !loading && !error && !missing && !done
            ? <Button variant={block ? 'danger-solid' : 'primary'} size="lg" action={block ? 'block' : 'confirm'} loading={applying} onClick={apply}>{undo ? text.undoAction : block ? text.blockAction : text.disableAction}</Button>
            : (done || error || missing)
              ? <ButtonLink href="/dashboard" size="lg">{text.dashboard}</ButtonLink>
              : null
        }
      >
        {body && <p>{body}</p>}
      </StatusBlock>
    </StatusShell>
  )
}
