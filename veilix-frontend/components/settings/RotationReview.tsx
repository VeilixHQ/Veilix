'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ApiError, Mailbox, PgpStatus, deletePgp, getMailboxes, getPgp, moveMailboxAliases, removeMailbox } from '@/lib/api'
import { errorMessage } from '@/lib/translations-features'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { Button, DeleteButton, Dialog, Notice } from '@/components/ui'
import { useConfirm } from '@/components/app/Confirm'
import { MoveDialog, moveTargets } from '@/components/app/MoveDialog'

type Attached = { mailboxes: Mailbox[]; pgp: PgpStatus }

export function RotationReview({ lang, onToast, onClose }: {
  lang: Lang
  onToast: (message: string, type: 'success' | 'error') => void
  onClose: () => void
}) {
  const t = APP[lang].settings
  const text = APP[lang].mailboxes
  const ask = APP[lang].confirm
  const common = APP[lang].common
  const [attached, setAttached] = useState<Attached | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [moving, setMoving] = useState<Mailbox | null>(null)
  const [confirm, confirmation] = useConfirm(lang)

  const load = useCallback(() => Promise.all([getMailboxes(), getPgp()])
    .then(([mailboxes, pgp]) => setAttached({ mailboxes, pgp }))
    .catch(() => setFailed(true)), [])

  useEffect(() => { void load() }, [load])

  async function run(action: () => Promise<Partial<Attached>>, success: string) {
    setBusy(true)
    try {
      const next = await action()
      setAttached(current => current && { ...current, ...next })
      onToast(success, 'success')
      return true
    } catch (error) {
      onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, text.actionFailed), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function dropMailbox(item: Mailbox) {
    const { title, text: describe, action } = ask.mailboxRemove
    if (await confirm({ title, description: describe(item.email), confirmLabel: action, tone: 'danger' })) {
      await run(async () => ({ mailboxes: await removeMailbox(item.id) }), text.removed)
    }
  }

  async function dropPgp() {
    const { title, text: description, action, done } = ask.pgpRemove
    if (await confirm({ title, description, confirmLabel: action, tone: 'danger' })) {
      await run(async () => ({ pgp: await deletePgp() }), done)
    }
  }

  const fingerprint = attached?.pgp.fingerprint?.toUpperCase().match(/.{1,4}/g)?.join(' ')

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={t.reviewTitle}
        description={t.reviewText}
        closeLabel={common.close}
        footer={<Button variant="primary" size="md" action="confirm" onClick={onClose}>{t.reviewDone}</Button>}
      >
        {failed ? (
          <div className="set-phrase-step">
            <Notice tone="warn" role="alert">{t.reviewFailed}</Notice>
            <Button variant="secondary" size="sm" action="refresh" onClick={() => { setFailed(false); void load() }}>{t.reviewRetry}</Button>
          </div>
        ) : attached === null ? (
          <p role="status" className="set-muted">{common.loading}</p>
        ) : (
          <>
            <h3 className="set-label" id="review-mailboxes">{t.reviewMailboxes}</h3>
            {attached.mailboxes.length === 0 ? <p className="set-muted">{text.none}</p> : (
              <ul className="set-list" aria-labelledby="review-mailboxes">
                {attached.mailboxes.map(item => (
                  <li key={item.id}>
                    <div className="set-list__main">
                      <div className="set-list__name">{item.email}</div>
                      <div className="set-list__meta" data-tone={item.verified ? undefined : 'warn'}>
                        {item.verified ? text.confirmed : text.awaiting}{item.is_default ? text.isDefault : ''}
                      </div>
                      {item.aliases > 0 && (
                        <div className="set-list__meta">
                          {t.reviewMailboxUsed(item.aliases)} <Link href="/dashboard" className="ui-link">{t.reviewAliases}</Link>
                        </div>
                      )}
                    </div>
                    {item.aliases > 0 && moveTargets(attached.mailboxes, item.email).length > 0 && <div className="set-actions"><Button variant="secondary" size="sm" action="forward" disabled={busy} onClick={() => setMoving(item)}>{text.move}</Button></div>}
                    {item.aliases === 0 && <div className="set-actions"><DeleteButton size="sm" label={text.remove} disabled={busy} onClick={() => dropMailbox(item)} /></div>}
                  </li>
                ))}
              </ul>
            )}
            <h3 className="set-label" id="review-pgp">{t.reviewPgp}</h3>
            {attached.pgp.configured ? (
              <ul className="set-list" aria-labelledby="review-pgp">
                <li>
                  <div className="set-list__main">
                    {attached.pgp.user_ids.map(uid => <div key={uid} className="set-list__name">{uid}</div>)}
                    <div className="set-list__meta set-list__meta--mono">{fingerprint}</div>
                  </div>
                  <div className="set-actions"><DeleteButton size="sm" label={ask.pgpRemove.action} openWidth={150} disabled={busy} onClick={dropPgp} /></div>
                </li>
              </ul>
            ) : <p className="set-muted">{t.reviewPgpNone}</p>}
          </>
        )}
      </Dialog>
      {moving && attached && (
        <MoveDialog
          lang={lang}
          description={text.moveAll(moving.aliases, moving.email)}
          targets={moveTargets(attached.mailboxes, moving.email)}
          onMove={target => run(async () => ({ mailboxes: await moveMailboxAliases(moving.id, target.id) }), text.moved(moving.aliases, target.email))}
          onClose={() => setMoving(null)}
        />
      )}
      {confirmation}
    </>
  )
}
