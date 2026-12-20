'use client'
import { Modal } from '@/components/Modal'
import { Button } from '@/components/Button'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

interface Props {
  countdown: number
  onStay: () => void
  lang?: Lang
}

export function InactivityWarning({ countdown, onStay, lang = 'fr' }: Props) {
  const text = APP[lang]
  return (
    <Modal
      title={text.session.idleTitle}
      onClose={onStay}
      closeLabel={text.common.close}
      description={text.session.idleText}
      footer={<Button variant="primary" action="refresh" onClick={onStay}>{text.session.stay}</Button>}
    >
      <p aria-live="polite" className="modal-text">
        {text.session.countdown}<strong className="countdown" data-urgent={countdown <= 5 ? '' : undefined}>{countdown} s</strong>
      </p>
    </Modal>
  )
}
