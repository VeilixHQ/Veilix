'use client'
import { Modal } from '@/components/Modal'
import { Button } from '@/components/Button'

interface Props {
  countdown: number
  onStay: () => void
}

export function InactivityWarning({ countdown, onStay }: Props) {
  return (
    <Modal
      title="Session inactive"
      onClose={onStay}
      maxWidth={380}
      description="Cet appareil est déclaré comme partagé : sans activité, vous êtes déconnecté pour protéger votre compte."
    >
      <p aria-live="polite" className="modal-text">
        Déconnexion dans <strong className="countdown" data-urgent={countdown <= 5 ? '' : undefined}>{countdown} s</strong>
      </p>
      <Button variant="primary" size="lg" action="refresh" onClick={onStay} block>Rester connecté</Button>
    </Modal>
  )
}
