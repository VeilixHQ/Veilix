'use client'
import { useEffect, useState } from 'react'
import { ApiError, Mailbox, addMailbox, getMailboxes, removeMailbox, resendMailbox, setDefaultMailbox } from '@/lib/api'
import { errorMessage } from '@/lib/translations-features'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/ui'
import { Input } from '@/components/Input'

type Toast = (message: string, type: 'success' | 'error' | 'info') => void

export function MailboxesPanel({ limit, onToast }: { limit: number | null | undefined; onToast: Toast }) {
  const [items, setItems] = useState<Mailbox[] | null>(null)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getMailboxes().then(list => { if (alive) setItems(list) }).catch(() => { if (alive) setItems([]) })
    return () => { alive = false }
  }, [])

  async function run(id: string, action: () => Promise<Mailbox[] | void>, success: string) {
    setBusy(id)
    try {
      const next = await action()
      if (next) setItems(next)
      onToast(success, 'success')
    } catch (error) {
      onToast(errorMessage('fr', error instanceof ApiError ? error.message : null, 'Action impossible pour le moment.'), 'error')
    } finally {
      setBusy(null)
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const value = email.trim()
    await run('add', () => addMailbox(value), `Lien de confirmation envoyé à ${value}`)
    setEmail('')
  }

  const full = limit !== null && limit !== undefined && items !== null && items.length >= limit

  return (
    <section aria-labelledby="mailboxes-title" className="ui-panel">
      <h2 id="mailboxes-title" className="ui-h3 set-title">Boîtes de réception</h2>
      <p className="set-desc">
        Les adresses où vos alias transfèrent les e-mails. Chacune est confirmée une fois, puis chiffrée avec une clé propre à votre compte. La boîte par défaut reçoit les nouveaux alias.
        {limit ? ` Votre offre en permet ${limit}.` : ''}
      </p>

      {items === null ? (
        <p role="status" className="set-muted set-muted--spaced">Chargement…</p>
      ) : items.length === 0 ? (
        <p className="set-muted set-muted--spaced">Aucune boîte pour le moment.</p>
      ) : (
        <ul className="set-list">
          {items.map(item => (
            <li key={item.id}>
              <div className="set-list__main">
                <div className="set-list__name">{item.email}</div>
                <div className="set-list__meta" data-tone={item.verified ? undefined : 'warn'}>
                  {item.verified ? 'Confirmée' : 'En attente de confirmation'}
                  {item.is_default ? ', par défaut' : ''}
                  {`, ${item.aliases} alias`}
                </div>
              </div>
              <div className="set-actions">
                {!item.verified && <Button variant="secondary" size="sm" action="send" disabled={busy !== null} onClick={() => run(item.id, () => resendMailbox(item.id), `Lien renvoyé à ${item.email}`)}>Renvoyer le lien</Button>}
                {!item.is_default && <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => run(item.id, () => setDefaultMailbox(item.id), 'Boîte par défaut modifiée')}>Définir par défaut</Button>}
                {item.aliases === 0 && <DeleteButton size="sm" label="Retirer" disabled={busy !== null} onClick={() => run(item.id, () => removeMailbox(item.id), 'Boîte retirée')} />}
              </div>
            </li>
          ))}
        </ul>
      )}

      {full ? (
        <p className="set-muted">Limite atteinte : retirez une boîte inutilisée pour en ajouter une autre.</p>
      ) : (
        <form onSubmit={add} className="set-inline set-inline--last">
          <Input label="Ajouter une boîte" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@exemple.fr" autoComplete="email" required />
          <Button type="submit" variant="primary" size="md" action="add" loading={busy === 'add'} disabled={!email.trim() || busy !== null}>Ajouter</Button>
        </form>
      )}
    </section>
  )
}
