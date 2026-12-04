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
      <h2 id="mailboxes-title" className="ui-h3" style={{ marginBottom: 6 }}>Boîtes de réception</h2>
      <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.6, marginBottom: 18 }}>
        Les adresses où vos alias transfèrent les e-mails. Chacune est confirmée une fois, puis chiffrée avec une clé propre à votre compte. La boîte par défaut reçoit les nouveaux alias.
        {limit ? ` Votre offre en permet ${limit}.` : ''}
      </p>

      {items === null ? (
        <p role="status" style={{ fontSize: 13, color: 'var(--c-94a3b8)' }}>Chargement…</p>
      ) : items.length === 0 ? (
        <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', marginBottom: 16 }}>Aucune boîte pour le moment.</p>
      ) : (
        <ul style={{ listStyle: 'none', border: '1px solid var(--line)', borderRadius: 'var(--r-md)', marginBottom: 18 }}>
          {items.map((item, index) => (
            <li key={item.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 14px', borderTop: index === 0 ? 'none' : '1px solid var(--line)' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, color: 'var(--c-e2e8f0)', overflowWrap: 'anywhere' }}>{item.email}</div>
                <div style={{ fontSize: 12, color: item.verified ? 'var(--c-94a3b8)' : 'var(--c-fbbf24)' }}>
                  {item.verified ? 'Confirmée' : 'En attente de confirmation'}
                  {item.is_default ? ' · par défaut' : ''}
                  {` · ${item.aliases} alias`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {!item.verified && <Button variant="secondary" size="sm" action="send" disabled={busy !== null} onClick={() => run(item.id, () => resendMailbox(item.id), `Lien renvoyé à ${item.email}`)}>Renvoyer le lien</Button>}
                {!item.is_default && <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => run(item.id, () => setDefaultMailbox(item.id), 'Boîte par défaut modifiée')}>Définir par défaut</Button>}
                {item.aliases === 0 && <DeleteButton size="sm" label="Retirer" disabled={busy !== null} onClick={() => run(item.id, () => removeMailbox(item.id), 'Boîte retirée')} />}
              </div>
            </li>
          ))}
        </ul>
      )}

      {full ? (
        <p style={{ fontSize: 13, color: 'var(--c-94a3b8)' }}>Limite atteinte : retirez une boîte inutilisée pour en ajouter une autre.</p>
      ) : (
        <form onSubmit={add} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 240px' }}>
            <Input label="Ajouter une boîte" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@exemple.fr" autoComplete="email" required />
          </div>
          <Button type="submit" variant="primary" size="md" action="add" style={{ height: 44 }} loading={busy === 'add'} disabled={!email.trim() || busy !== null}>Ajouter</Button>
        </form>
      )}
    </section>
  )
}
