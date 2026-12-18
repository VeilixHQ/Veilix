'use client'
import { useRouter } from 'next/navigation'
import { Modal } from '@/components/Modal'
import { Button } from '@/components/Button'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import type { SessionEnd } from '@/hooks/useInactivityTimeout'

interface Props {
  reason?: SessionEnd | null
  lang?: Lang
}

export function SessionExpiredModal({ reason = 'idle', lang = 'fr' }: Props) {
  const router = useRouter()
  const text = APP[lang]
  const title = reason === 'signed-out' ? text.session.signedOutTitle : text.session.expiredTitle
  const description = reason === 'signed-out' ? text.session.signedOutText : reason === 'tab-closed' ? text.session.closedText : text.session.expiredText
  function handleClose() {
    router.push('/access?mode=restore')
  }
  return (
    <Modal
      title={title}
      onClose={handleClose}
      maxWidth={380}
      closeLabel={text.common.close}
      description={description}
    >
      <Button variant="primary" size="lg" action="login" onClick={handleClose} block>{text.session.signIn}</Button>
    </Modal>
  )
}
