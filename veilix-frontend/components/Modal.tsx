'use client'
import { Dialog } from '@/components/ui'

interface ModalProps {
  title: string
  description?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
  maxWidth?: number
  tone?: 'default' | 'danger'
  closeLabel?: string
}

export function Modal({ title, description, onClose, children, maxWidth = 440, tone = 'default', closeLabel }: ModalProps) {
  return (
    <Dialog open onClose={onClose} title={title} description={description} wide={maxWidth > 480} tone={tone} closeLabel={closeLabel}>
      {children}
    </Dialog>
  )
}
