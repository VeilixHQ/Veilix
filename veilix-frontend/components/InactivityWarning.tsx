'use client'
import { Button, Dialog } from '@/components/ui'

interface Props {
  countdown: number
  onStay: () => void
}

export function InactivityWarning({ countdown, onStay }: Props) {
  const total = 10
  const ratio = Math.max(0, Math.min(countdown / total, 1))
  return (
    <Dialog
      open
      onClose={onStay}
      title="Toujours là ?"
      description="Pour protéger votre clé, vous serez déconnecté automatiquement en l’absence d’activité."
      footer={<Button onClick={onStay} autoFocus>Rester connecté</Button>}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden style={{ flex: 'none', transform: 'rotate(-90deg)' }}>
          <circle cx="28" cy="28" r="24" fill="none" stroke="var(--veil-2)" strokeWidth="5" />
          <circle cx="28" cy="28" r="24" fill="none" stroke={countdown <= 3 ? 'var(--err)' : 'var(--ink)'} strokeWidth="5" strokeLinecap="round" strokeDasharray={2 * Math.PI * 24} strokeDashoffset={2 * Math.PI * 24 * (1 - ratio)} style={{ transition: 'stroke-dashoffset 1s linear, stroke .3s' }} />
        </svg>
        <p role="timer" aria-live="polite" style={{ fontSize: 'var(--t-md)' }}>
          Déconnexion dans <strong className="ui-num">{countdown} seconde{countdown > 1 ? 's' : ''}</strong>.
        </p>
      </div>
    </Dialog>
  )
}
