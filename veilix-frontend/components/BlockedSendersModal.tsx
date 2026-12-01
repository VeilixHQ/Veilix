'use client'
import { useEffect, useState } from 'react'
import { Ban } from 'lucide-react'
import { ApiError, BlockedSender, blockSender, getBlockedSenders, unblockSender } from '@/lib/api'
import { FT, errorMessage } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { Button, Dialog, Input, Spinner } from '@/components/ui'

interface Props {
  lang: Lang
  aliasId: number
  aliasEmail: string
  onClose: () => void
  onToast: (message: string, type: 'success' | 'error' | 'info') => void
}

export function BlockedSendersModal({ lang, aliasId, aliasEmail, onClose, onToast }: Props) {
  const t = FT[lang].blocked
  const [items, setItems] = useState<BlockedSender[] | null>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    getBlockedSenders(aliasId).then(list => { if (alive) setItems(list) }).catch(() => { if (alive) setItems([]) })
    return () => { alive = false }
  }, [aliasId])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!value.trim()) return
    setBusy(true)
    try {
      const block = await blockSender(aliasId, value.trim())
      setItems(prev => [block, ...(prev || []).filter(item => item.id !== block.id)])
      setValue('')
      onToast(t.added, 'success')
    } catch (error) {
      onToast(errorMessage(lang, error instanceof ApiError ? error.message : null, FT[lang].settings.error), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: number) {
    setRemoving(id)
    try {
      await unblockSender(aliasId, id)
      setItems(prev => (prev || []).filter(item => item.id !== id))
      onToast(t.removed, 'info')
    } catch {
      onToast(FT[lang].settings.error, 'error')
    } finally {
      setRemoving(null)
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.title} description={t.sub(aliasEmail)} closeLabel={t.close} wide>
      <form onSubmit={add} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 20 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Input value={value} onChange={e => setValue(e.target.value)} placeholder={t.placeholder} aria-label={t.placeholder} autoComplete="off" spellCheck={false} mono />
        </div>
        <Button type="submit" variant="danger" icon={<Ban />} loading={busy} disabled={!value.trim()} style={{ height: 44 }}>{t.add}</Button>
      </form>
      {items === null ? (
        <Spinner label={FT[lang].settings.loading} />
      ) : items.length === 0 ? (
        <p className="ui-muted" style={{ fontSize: 'var(--t-sm)', padding: '16px 0', textAlign: 'center' }}>{t.empty}</p>
      ) : (
        <ul style={{ listStyle: 'none', border: '1px solid var(--line)', borderRadius: 'var(--r-md)', overflow: 'hidden' }}>
          {items.map((item, i) => (
            <li key={item.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px', borderTop: i === 0 ? 'none' : '1px solid var(--line)', animation: 'fadeIn var(--dur-2) var(--ease)' }}>
              <div style={{ minWidth: 0 }}>
                <div className="mono" style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.sender}</div>
                <div className="ui-faint ui-num" style={{ fontSize: 'var(--t-xs)' }}>{t.count(item.blocked_count)}</div>
              </div>
              <Button variant="secondary" size="sm" loading={removing === item.id} onClick={() => remove(item.id)}>{t.remove}</Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
