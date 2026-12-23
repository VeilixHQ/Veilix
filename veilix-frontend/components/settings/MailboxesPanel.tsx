'use client'
import { useEffect, useState } from 'react'
import { ApiError, Mailbox, addMailbox, getMailboxes, moveMailboxAliases, removeMailbox, resendMailbox, setDefaultMailbox } from '@/lib/api'
import { errorMessage } from '@/lib/translations-features'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/ui'
import { Input } from '@/components/Input'
import { APP } from '@/lib/translations-app'
import { useConfirm } from '@/components/app/Confirm'
import { MoveDialog, moveTargets } from '@/components/app/MoveDialog'
import { LoadFailed } from './LoadFailed'
import type { Lang } from '@/lib/translations'

type Toast = (message: string, type: 'success' | 'error' | 'info') => void

export function MailboxesPanel({ limit, onToast, lang = 'fr' }: { limit: number | null | undefined; onToast: Toast; lang?: Lang }) {
  const text = APP[lang].mailboxes
  const [items, setItems] = useState<Mailbox[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [moving, setMoving] = useState<Mailbox | null>(null)
  const [confirm, confirmation] = useConfirm(lang)
  const ask = APP[lang].confirm.mailboxRemove

  useEffect(() => {
    let alive = true
    getMailboxes().then(list => { if (alive) setItems(list) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [attempt])

  function retry() {
    setFailed(false)
    setAttempt(count => count + 1)
  }

  async function run(id: string, action: () => Promise<Mailbox[] | void>, success: string) {
    setBusy(id)
    try {
      const next = await action()
      if (next) setItems(next)
      onToast(success, 'success')
      return true
    } catch (error) {
      onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, text.actionFailed), 'error')
      return false
    } finally {
      setBusy(null)
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const value = email.trim()
    await run('add', () => addMailbox(value), text.linkSent(value))
    setEmail('')
  }

  async function remove(item: Mailbox) {
    if (await confirm({ title: ask.title, description: ask.text(item.email), confirmLabel: ask.action, tone: 'danger' })) await run(item.id, () => removeMailbox(item.id), text.removed)
  }

  const full = limit !== null && limit !== undefined && items !== null && items.length >= limit

  return (
    <section aria-labelledby="mailboxes-title" className="ui-panel">
      <h2 id="mailboxes-title" className="ui-h3 set-title">{text.title}</h2>
      <p className="set-desc">
        {text.description}
        {limit ? text.allows(limit) : ''}
      </p>

      {failed ? (
        <LoadFailed lang={lang} onRetry={retry} />
      ) : items === null ? (
        <p role="status" className="set-muted set-muted--spaced">{APP[lang].common.loading}</p>
      ) : items.length === 0 ? (
        <p className="set-muted set-muted--spaced">{text.none}</p>
      ) : (
        <ul className="set-list">
          {items.map(item => (
            <li key={item.id}>
              <div className="set-list__main">
                <div className="set-list__name">{item.email}</div>
                <div className="set-list__meta" data-tone={item.verified ? undefined : 'warn'}>
                  {item.verified ? text.confirmed : text.awaiting}
                  {item.is_default ? text.isDefault : ''}
                  {text.aliasCount(item.aliases)}
                </div>
              </div>
              <div className="set-actions">
                {!item.verified && <Button variant="secondary" size="sm" action="send" disabled={busy !== null} onClick={() => run(item.id, () => resendMailbox(item.id), text.linkResent(item.email))}>{text.resend}</Button>}
                {!item.is_default && <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => run(item.id, () => setDefaultMailbox(item.id), text.defaultChanged)}>{text.setDefault}</Button>}
                {item.aliases > 0 && moveTargets(items, item.email).length > 0 && <Button variant="secondary" size="sm" action="forward" disabled={busy !== null} onClick={() => setMoving(item)}>{text.move}</Button>}
                {item.aliases === 0 && <DeleteButton size="sm" label={text.remove} disabled={busy !== null} onClick={() => remove(item)} />}
              </div>
            </li>
          ))}
        </ul>
      )}

      {failed ? null : full ? (
        <p className="set-muted">{text.full}</p>
      ) : (
        <form onSubmit={add} className="set-inline set-inline--last">
          <Input label={text.addLabel} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={APP[lang].common.emailPlaceholder} autoComplete="email" required />
          <Button type="submit" variant="primary" size="md" action="add" loading={busy === 'add'} disabled={!email.trim() || busy !== null}>{text.add}</Button>
        </form>
      )}
      {moving && items && (
        <MoveDialog
          lang={lang}
          description={text.moveAll(moving.aliases, moving.email)}
          targets={moveTargets(items, moving.email)}
          onMove={target => run(moving.id, () => moveMailboxAliases(moving.id, target.id), text.moved(moving.aliases, target.email))}
          onClose={() => setMoving(null)}
        />
      )}
      {confirmation}
    </section>
  )
}
