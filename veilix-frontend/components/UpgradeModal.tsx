'use client'
import { ArrowRight } from 'lucide-react'
import { Button, ButtonLink, Dialog } from '@/components/ui'

export type UpgradeReason = 'quota' | 'credits'

interface UpgradeModalProps {
  reason: UpgradeReason
  onClose: () => void
}

const CONTENT: Record<UpgradeReason, { title: string; text: string; primary: { href: string; label: string } }> = {
  quota: {
    title: 'Limite de 100 alias atteinte',
    text: 'Votre plan Pro inclut 100 alias, désactivés compris. Le Pack de lancement permet d’en créer sans limite. Vous pouvez aussi supprimer des alias dont vous ne vous servez plus.',
    primary: { href: '/pricing', label: 'Découvrir le Pack de lancement' },
  },
  credits: {
    title: 'Plus de crédits disponibles',
    text: 'Chaque alias consomme un crédit, qui n’est pas rendu à la suppression. Un abonnement vous permet de créer vos alias sans compter.',
    primary: { href: '/pricing', label: 'Voir les abonnements' },
  },
}

export function UpgradeModal({ reason, onClose }: UpgradeModalProps) {
  const content = CONTENT[reason]
  return (
    <Dialog
      open
      onClose={onClose}
      title={content.title}
      description={content.text}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Plus tard</Button>
          <ButtonLink href={content.primary.href} iconEnd={<ArrowRight />}>{content.primary.label}</ButtonLink>
        </>
      }
    />
  )
}
