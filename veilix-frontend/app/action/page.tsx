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

function readToken(): string {
  return new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t') || ''
}

function readServerToken(): null {
  return null
}

const MONO: React.CSSProperties = { fontFamily: 'ui-monospace, Menlo, monospace', color: 'var(--c-e2e8f0)', overflowWrap: 'anywhere' }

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
      ? <>Les e-mails de <span style={MONO}>{preview.sender}</span> envoyés à <span style={MONO}>{preview.alias_email}</span> ne vous parviendront plus. Les autres expéditeurs continuent d&apos;arriver.</>
      : <><span style={MONO}>{preview.alias_email}</span> ne transfère plus aucun e-mail. Vous pouvez le réactiver à tout moment depuis votre tableau de bord.</>
  } else if (preview) {
    title = block ? 'Bloquer cet expéditeur ?' : 'Désactiver cet alias ?'
    body = block
      ? <>Les e-mails de <span style={MONO}>{preview.sender}</span> envoyés à <span style={MONO}>{preview.alias_email}</span> seront bloqués. Vous pourrez le débloquer depuis votre tableau de bord.</>
      : <><span style={MONO}>{preview.alias_email}</span> ne transférera plus aucun e-mail. Vous pourrez le réactiver depuis votre tableau de bord.</>
  }

  return (
    <div className="access-shell" style={{ display: 'flex', flexDirection: 'column' }}>
      <SiteNav t={t} lang="fr" setLang={() => {}} showLang={false} mode="app" />
      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '120px 20px 80px' }}>
        <div role={error || missing ? 'alert' : 'status'} className="access-card" style={{ width: '100%', maxWidth: 460, textAlign: 'center' }}>
          <h1 className="ui-h2">{title}</h1>
          {body && <p style={{ fontSize: 14, color: 'var(--c-94a3b8)', lineHeight: 1.7, marginBottom: 24 }}>{body}</p>}
          {!loading && !error && !missing && !done && (
            <Button variant={block ? 'danger-solid' : 'primary'} size="lg" action={block ? 'block' : 'confirm'} block loading={applying} onClick={apply}>
              {block ? 'Bloquer cet expéditeur' : "Désactiver l'alias"}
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
