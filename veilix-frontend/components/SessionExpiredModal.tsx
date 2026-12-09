'use client'
import { useRouter } from 'next/navigation'
import { Modal } from '@/components/Modal'
import { Button } from '@/components/Button'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

interface Props {
  onClose: () => void
  lang?: Lang
}

export function SessionExpiredModal({ onClose, lang = 'fr' }: Props) {
  const router = useRouter()
  const text = APP[lang]
  function handleClose() {
    onClose()
    router.push('/access?mode=restore')
  }
  return (
    <Modal
      title={text.session.expiredTitle}
      onClose={handleClose}
      maxWidth={380}
      closeLabel={text.common.close}
      description={text.session.expiredText}
    >
      <Button variant="primary" size="lg" action="login" onClick={handleClose} block>{text.session.signIn}</Button>
    </Modal>
  )
}
