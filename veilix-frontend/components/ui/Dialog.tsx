'use client'
import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

type DialogProps = {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  wide?: boolean
  dismissible?: boolean
  closeLabel?: string
  tone?: 'default' | 'danger'
}

export function Dialog({ open, onClose, title, description, children, footer, wide, dismissible = true, closeLabel = 'Fermer', tone = 'default' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descId = useId()
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose }, [onClose])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      const previous = document.activeElement as HTMLElement | null
      dialog.showModal()
      return () => {
        if (dialog.open) dialog.close()
        previous?.focus?.()
      }
    }
  }, [open])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const onCancel = (e: Event) => {
      e.preventDefault()
      if (dismissible) onCloseRef.current()
    }
    const onClosed = () => {
      if (!dismissible && dialog.isConnected) dialog.showModal()
    }
    dialog.addEventListener('cancel', onCancel)
    dialog.addEventListener('close', onClosed)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      dialog.removeEventListener('close', onClosed)
    }
  }, [dismissible, open])

  if (!open) return null

  return (
    <dialog
      ref={ref}
      className={`ui-dialog${wide ? ' ui-dialog--wide' : ''}${tone === 'danger' ? ' ui-dialog--danger' : ''}`}
      role={tone === 'danger' ? 'alertdialog' : undefined}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClick={e => { if (dismissible && e.target === e.currentTarget) onClose() }}
    >
      <div className="ui-dialog__head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p id={descId}>{description}</p>}
        </div>
        {dismissible && (
          <button type="button" className="ui-dialog__close" onClick={onClose} aria-label={closeLabel}>
            <X aria-hidden />
          </button>
        )}
      </div>
      {children && <div className="ui-dialog__body">{children}</div>}
      {footer && <div className="ui-dialog__foot">{footer}</div>}
    </dialog>
  )
}
