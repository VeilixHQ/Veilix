'use client'
import '@/components/app/app.css'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button, ButtonLink } from '@/components/Button'
import { ApiError, EmailAction, applyEmailAction, previewEmailAction } from '@/lib/api'
import { errorMessage } from '@/lib/translations-features'
import { T } from '@/lib/translations'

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

export default function EmailActionPage() {
  const t = T.fr
  const token = useSyncExternalStore(subscribeToHash, readToken, readServerToken)
  const [preview, setPreview] = useState<EmailAction | null>(null)
  const [error, setError] = useState('')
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
      .catch(err => { if (alive) setError(errorMessage('fr', err instanceof ApiError ? err.message : null, 'Ce lien ne peut pas être utilisé pour le moment. Réessayez plus tard.')) })
    return () => { alive = false }
  }, [token])

  async function apply() {
    setApplying(true)
    try {
      setPreview(await applyEmailAction(token || ''))
      setDone(true)
      window.history.replaceState(null, '', window.location.pathname)
    } catch (err) {
      setError(errorMessage('fr', err instanceof ApiError ? err.message : null, 'Action impossible pour le moment. Réessayez plus tard.'))
    } finally {
      setApplying(false)
    }
  }

  const missing = token === '' && !preview && !error
  const loading = token === null || (!missing && !preview && !error)
  const block = preview?.kind === 'block'

  let title = 'Chargement…'
  let body: React.ReactNode = null
  if (missing) {
    title = 'Lien incomplet'
    body = 'Ouvrez le lien reçu dans le message en entier, ou agissez depuis votre tableau de bord.'
  } else if (error) {
    title = 'Lien non valide'
    body = error
  } else if (preview && done) {
    title = block ? 'Expéditeur bloqué' : 'Alias désactivé'
    body = block
      ? <>Les e-mails de <span className="action-addr">{preview.sender}</span> envoyés à <span className="action-addr">{preview.alias_email}</span> ne vous parviendront plus. Les autres expéditeurs continuent d’arriver.</>
      : <><span className="action-addr">{preview.alias_email}</span> ne transfère plus aucun e-mail. Vous pouvez le réactiver à tout moment depuis votre tableau de bord.</>
  } else if (preview) {
    title = block ? 'Bloquer cet expéditeur\u00a0?' : 'Désactiver cet alias\u00a0?'
    body = block
      ? <>Les e-mails de <span className="action-addr">{preview.sender}</span> envoyés à <span className="action-addr">{preview.alias_email}</span> seront bloqués. Vous pourrez le débloquer depuis votre tableau de bord.</>
      : <><span className="action-addr">{preview.alias_email}</span> ne transférera plus aucun e-mail. Vous pourrez le réactiver depuis votre tableau de bord.</>
  }

  return (
    <div className="access-shell action-shell">
      <SiteNav t={t} lang="fr" setLang={() => {}} showLang={false} mode="app" />
      <main id="contenu" className="action-main">
        <div role={error || missing ? 'alert' : 'status'} className="access-card action-card">
          <h1 className="ui-h2">{title}</h1>
          {body && <p className="action-card__body">{body}</p>}
          {!loading && !error && !missing && !done && (
            <Button variant={block ? 'danger-solid' : 'primary'} size="lg" action={block ? 'block' : 'confirm'} block loading={applying} onClick={apply}>
              {block ? 'Bloquer cet expéditeur' : "Désactiver l’alias"}
            </Button>
          )}
          {(done || error || missing) && (
            <ButtonLink href="/dashboard" variant="secondary" block>Ouvrir mon tableau de bord</ButtonLink>
          )}
        </div>
      </main>
      <SiteFooter t={t} compact />
    </div>
  )
}
