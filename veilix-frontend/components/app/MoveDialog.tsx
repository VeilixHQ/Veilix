'use client'
import { useId, useState } from 'react'
import type { Mailbox } from '@/lib/api'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { Button, Select } from '@/components/ui'
import { Modal } from '@/components/Modal'

export function moveTargets(mailboxes: Mailbox[], currentEmail: string) {
  return mailboxes.filter(item => item.verified && item.email.toLowerCase() !== currentEmail.toLowerCase())
}

export function MoveDialog({ description, targets, lang, onMove, onClose }: {
  description: string
  targets: Mailbox[]
  lang: Lang
  onMove: (target: Mailbox) => Promise<boolean>
  onClose: () => void
}) {
  const text = APP[lang].mailboxes
  const common = APP[lang].common
  const form = useId()
  const [target, setTarget] = useState(() => (targets.find(item => item.is_default) ?? targets[0]).id)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const chosen = targets.find(item => item.id === target)
    if (!chosen) return
    setBusy(true)
    if (await onMove(chosen)) onClose()
    else setBusy(false)
  }

  return (
    <Modal
      title={text.moveTitle}
      description={description}
      onClose={onClose}
      closeLabel={common.close}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>{common.cancel}</Button>
          <Button type="submit" form={form} action="forward" loading={busy}>{text.moveAction}</Button>
        </>
      )}
    >
      <form id={form} onSubmit={submit}>
        <Select label={text.moveTo} help={text.moveNote} value={target} onChange={event => setTarget(event.target.value)}>
          {targets.map(item => <option key={item.id} value={item.id}>{item.email}</option>)}
        </Select>
      </form>
    </Modal>
  )
}
