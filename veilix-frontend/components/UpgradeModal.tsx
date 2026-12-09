'use client'
import { Modal } from '@/components/Modal'
import { Button, ButtonLink } from '@/components/Button'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

export type UpgradeReason = 'quota' | 'credits'

export function UpgradeModal({ reason, onClose, lang = 'fr' }: { reason: UpgradeReason; onClose: () => void; lang?: Lang }) {
  const text = APP[lang]
  const content = text.upgrade[reason]
  return (
    <Modal title={content.title} description={content.text} onClose={onClose} closeLabel={text.common.close}>
      <div className="modal-actions">
        <ButtonLink href="/pricing" size="md" block>{content.link}</ButtonLink>
        <Button variant="ghost" size="md" onClick={onClose} block>{text.common.close}</Button>
      </div>
    </Modal>
  )
}
