'use client'
import { useCallback, useEffect, useState } from 'react'
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'

export type ToastType = 'success' | 'error' | 'info'

const ICONS = { success: CircleCheck, error: CircleAlert, info: Info }

let liveRegion: HTMLElement | null = null

export function announce(message: string) {
  if (typeof document === 'undefined') return
  if (!liveRegion || !document.body.contains(liveRegion)) {
    liveRegion = document.createElement('div')
    liveRegion.className = 'sr-only'
    liveRegion.setAttribute('aria-live', 'polite')
    liveRegion.setAttribute('aria-atomic', 'true')
    document.body.appendChild(liveRegion)
  }
  const region = liveRegion
  region.textContent = ''
  window.setTimeout(() => { region.textContent = message }, 40)
}

export function Toast({ message, type, onClose, duration }: { message: string; type: ToastType; onClose: () => void; duration?: number }) {
  useEffect(() => {
    const t = setTimeout(onClose, duration ?? (type === 'error' ? 6000 : 3600))
    return () => clearTimeout(t)
  }, [onClose, duration, type, message])

  const Icon = ICONS[type]
  return (
    <div className="ui-toast-region">
      <div className={`ui-toast ui-toast--${type} ui-glass`} role={type === 'error' ? 'alert' : 'status'} aria-live={type === 'error' ? 'assertive' : 'polite'}>
        <Icon aria-hidden />
        <span className="ui-toast__msg">{message}</span>
        <button type="button" className="ui-toast__close" onClick={onClose} aria-label="Fermer la notification">
          <X aria-hidden />
        </button>
      </div>
    </div>
  )
}

export function useToast() {
  const [toast, setToast] = useState<{ message: string; type: ToastType; id: number } | null>(null)
  const showToast = useCallback((message: string, type: ToastType = 'success') => setToast({ message, type, id: Date.now() }), [])
  const hideToast = useCallback(() => setToast(null), [])
  return { toast, showToast, hideToast }
}
