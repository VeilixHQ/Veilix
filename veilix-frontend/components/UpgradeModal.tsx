'use client'
import { Modal } from '@/components/Modal'
import { Button, ButtonLink } from '@/components/Button'

export type UpgradeReason = 'quota' | 'credits'

const CONTENT: Record<UpgradeReason, { title: string; text: string; link: string }> = {
  quota: {
    title: 'Limite de 100 alias actifs atteinte',
    text: "Les alias désactivés ne comptent pas : désactivez ceux que vous n'utilisez plus pour libérer des places, ou passez à une offre aux alias illimités.",
    link: 'Voir les offres illimitées',
  },
  credits: {
    title: 'Aucun abonnement actif',
    text: 'Choisissez une offre pour créer de nouveaux alias. Vos alias existants continuent de fonctionner.',
    link: 'Choisir une offre',
  },
}

export function UpgradeModal({ reason, onClose }: { reason: UpgradeReason; onClose: () => void }) {
  const content = CONTENT[reason]
  return (
    <Modal title={content.title} description={content.text} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <ButtonLink href="/pricing" size="md" style={{ width: '100%' }}>{content.link}</ButtonLink>
        <Button variant="secondary" size="md" onClick={onClose} style={{ width: '100%' }}>Fermer</Button>
      </div>
    </Modal>
  )
}
