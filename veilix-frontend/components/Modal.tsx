'use client'
import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function subscribeNothing() {
  return () => {}
}

interface ModalProps {
  title: string
  description?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
  maxWidth?: number
  tone?: 'default' | 'danger'
}

export function Modal({ title, description, onClose, children, maxWidth = 440, tone = 'default' }: ModalProps) {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false)
  const titleId = useId()
  const descriptionId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!mounted) return
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const first = panel.current?.querySelector<HTMLElement>('[autofocus], [data-autofocus]') || panel.current?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !panel.current) return
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) return
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (e.shiftKey && document.activeElement === firstItem) {
        e.preventDefault()
        lastItem.focus()
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault()
        firstItem.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [mounted])

  if (!mounted) return null

  return createPortal(
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div
        ref={panel}
        role={tone === 'danger' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onClick={e => e.stopPropagation()}
        style={{ position: 'relative', width: '100%', maxWidth, maxHeight: '90vh', overflowY: 'auto', background: 'var(--c-0d0d10)', border: `1px solid ${tone === 'danger' ? 'rgba(248,113,113,0.3)' : 'rgba(var(--ink),0.1)'}`, borderRadius: 16, padding: 24, fontFamily: 'Inter, sans-serif', animation: 'fadeUp 0.2s ease' }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          style={{ position: 'absolute', top: 12, right: 12, width: 32, height: 32, borderRadius: 8, border: 'none', background: 'rgba(var(--ink),0.05)', color: 'var(--c-94a3b8)', fontSize: 18, lineHeight: 1, cursor: 'pointer' }}
        >
          ×
        </button>
        <h2 id={titleId} style={{ fontSize: 17, fontWeight: 700, color: 'var(--c-f1f5f9)', margin: '0 0 8px', paddingRight: 36 }}>{title}</h2>
        {description && <div id={descriptionId} style={{ fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.65, marginBottom: 18 }}>{description}</div>}
        {children}
      </div>
    </div>,
    document.body
  )
}
