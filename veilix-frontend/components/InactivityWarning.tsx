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
      <p aria-live="polite" style={{ fontSize: 13, color: 'var(--c-cbd5e1)', marginBottom: 18 }}>
        Déconnexion dans <strong style={{ fontVariantNumeric: 'tabular-nums', color: countdown <= 5 ? 'var(--err)' : 'var(--ink)' }}>{countdown} s</strong>
      </p>
      <Button variant="primary" size="lg" action="refresh" onClick={onStay} style={{ width: '100%' }}>Rester connecté</Button>
    </Modal>
  )
}
