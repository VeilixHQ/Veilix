'use client'
import type { ReactNode } from 'react'
import { Dialog } from '@/components/ui'

interface ModalProps {
  title: string
  description?: ReactNode
  onClose: () => void
  children?: ReactNode
  footer?: ReactNode
  wide?: boolean
  tone?: 'default' | 'danger'
  closeLabel?: string
}

export function Modal({ title, description, onClose, children, footer, wide, tone = 'default', closeLabel }: ModalProps) {
  return (
    <Dialog open onClose={onClose} title={title} description={description} footer={footer} wide={wide} tone={tone} closeLabel={closeLabel}>
      {children}
    </Dialog>
  )
}
