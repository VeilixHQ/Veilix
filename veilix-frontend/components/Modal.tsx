'use client'
import { Dialog } from '@/components/ui'

interface ModalProps {
  title: string
  description?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
  maxWidth?: number
  tone?: 'default' | 'danger'
}

export function Modal({ title, description, onClose, children, maxWidth = 440, tone = 'default' }: ModalProps) {
  return (
    <Dialog open onClose={onClose} title={title} description={description} wide={maxWidth > 480} tone={tone}>
      {children}
    </Dialog>
  )
}
