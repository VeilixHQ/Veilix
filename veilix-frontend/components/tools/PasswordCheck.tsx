'use client'
import { Button } from '@/components/ui'
import { useId, useState } from 'react'
import { ApiError, pwnedPasswordRange } from '@/lib/api'

type Result = { kind: 'found'; count: number } | { kind: 'clean' } | { kind: 'error'; message: string }

async function sha1Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
}

function occurrences(body: string, suffix: string) {
  for (const line of body.split('\n')) {
    const [hash, count] = line.trim().split(':')
    if (hash === suffix) return parseInt(count, 10) || 0
  }
  return 0
}

export function PasswordCheck() {
  const id = useId()
  const [password, setPassword] = useState('')
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  async function check(e: React.FormEvent) {
    e.preventDefault()
    if (!password) return
    setChecking(true)
    setResult(null)
    try {
      const hash = await sha1Hex(password)
      const count = occurrences(await pwnedPasswordRange(hash.slice(0, 5)), hash.slice(5))
      setResult(count > 0 ? { kind: 'found', count } : { kind: 'clean' })
    } catch (err) {
      const limited = err instanceof ApiError && err.status === 429
      setResult({ kind: 'error', message: limited ? 'Trop de vérifications depuis votre connexion. Réessayez dans une heure.' : 'Vérification impossible pour le moment. Réessayez plus tard.' })
    } finally {
      setChecking(false)
    }
  }

  return (
    <form className="inline-waitlist" onSubmit={check}>
      <p><strong>Vérifier un mot de passe</strong> : il ne quitte jamais votre navigateur.</p>
      <div className="inline-waitlist-row">
        <label htmlFor={`${id}-password`} className="sr-only">Mot de passe à vérifier</label>
        <input id={`${id}-password`} type="password" autoComplete="off" spellCheck={false} placeholder="Mot de passe à vérifier" value={password} onChange={e => { setPassword(e.target.value); setResult(null) }} />
        <Button type="submit" action="search" loading={checking} pendingLabel="Vérification…" disabled={!password} style={{ height: 44 }}>Vérifier</Button>
      </div>
      {result?.kind === 'found' && (
        <p role="status" className="inline-waitlist-error" style={{ fontSize: 14 }}>
          {`Ce mot de passe apparaît ${result.count.toLocaleString('fr-FR')} fois dans des fuites connues. Ne l’utilisez plus, et changez-le partout où vous l’utilisez.`}
        </p>
      )}
      {result?.kind === 'clean' && (
        <p role="status" style={{ margin: '10px 0 0', fontSize: 14, color: 'var(--ok)' }}>
          Ce mot de passe n&apos;apparaît dans aucune fuite connue de la base Pwned Passwords. Cela ne garantit pas qu&apos;il est solide : il doit aussi être long et unique.
        </p>
      )}
      {result?.kind === 'error' && <p role="alert" className="inline-waitlist-error">{result.message}</p>}
    </form>
  )
}
