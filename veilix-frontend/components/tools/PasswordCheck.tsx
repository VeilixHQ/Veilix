'use client'
import { Button, Input } from '@/components/ui'
import { useId, useState } from 'react'
import { ApiError, pwnedPasswordRange } from '@/lib/api'
import { PASSWORD_CHECK } from '@/lib/content/password-check'
import type { Lang } from '@/lib/translations'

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

export function PasswordCheck({ lang = 'fr' }: { lang?: Lang }) {
  const text = PASSWORD_CHECK[lang]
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
      setResult({ kind: 'error', message: limited ? text.limited : text.failed })
    } finally {
      setChecking(false)
    }
  }

  return (
    <form className="tool-card" onSubmit={check}>
      <p className="tool-card__intro"><strong>{text.introTitle}</strong>{text.introText}</p>
      <Input
        id={`${id}-password`}
        label={text.label}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={password}
        onChange={e => { setPassword(e.target.value); setResult(null) }}
      />
      <div className="tool-card__actions">
        <Button type="submit" action="search" loading={checking} pendingLabel={text.pending} disabled={!password} className="tool-submit">{text.submit}</Button>
      </div>
      {result?.kind === 'found' && (
        <p role="status" className="tool-result tool-result--err">
          {text.found(result.count.toLocaleString(text.locale), result.count)}
        </p>
      )}
      {result?.kind === 'clean' && (
        <p role="status" className="tool-result tool-result--ok">
          {text.clean}
        </p>
      )}
      {result?.kind === 'error' && <p role="alert" className="tool-result tool-result--err">{result.message}</p>}
    </form>
  )
}
