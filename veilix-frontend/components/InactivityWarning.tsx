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
      maxWidth={380}
      closeLabel={text.common.close}
      description={text.session.idleText}
    >
      <p aria-live="polite" className="modal-text">
        {text.session.countdown}<strong className="countdown" data-urgent={countdown <= 5 ? '' : undefined}>{countdown} s</strong>
      </p>
      <Button variant="primary" size="lg" action="refresh" onClick={onStay} block>{text.session.stay}</Button>
    </Modal>
  )
}
