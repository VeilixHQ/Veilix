'use client'
import { useRouter } from 'next/navigation'
import { Modal } from '@/components/Modal'
import { Button } from '@/components/Button'

interface Props {
  onClose: () => void
}

export function SessionExpiredModal({ onClose }: Props) {
  const router = useRouter()
  function handleClose() {
    onClose()
    router.push('/access?mode=restore')
  }
  return (
    <Modal
      title="Session expirée"
      onClose={handleClose}
      maxWidth={380}
      description="Cet appareil est déclaré comme partagé : vous avez été déconnecté après 15 minutes d'inactivité. Reconnectez-vous avec votre passkey, votre fichier ou votre phrase."
    >
      <Button variant="primary" size="lg" action="login" onClick={handleClose} style={{ width: '100%' }}>Me reconnecter</Button>
    </Modal>
  )
}
