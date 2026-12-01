'use client'
import { useRouter } from 'next/navigation'
import { Button, Dialog } from '@/components/ui'

interface Props {
  onClose: () => void
}

export function SessionExpiredModal({ onClose }: Props) {
  const router = useRouter()

  function handleClose() {
    onClose()
    router.push('/access')
  }

  return (
    <Dialog
      open
      onClose={handleClose}
      title="Session expirée"
      description="Vous avez été déconnecté après une période d’inactivité, pour protéger votre identité. Restaurez votre clé pour continuer."
      footer={<Button onClick={handleClose} autoFocus>Restaurer ma clé</Button>}
    />
  )
}
