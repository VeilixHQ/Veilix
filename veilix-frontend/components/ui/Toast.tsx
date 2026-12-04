'use client'
import { useCallback, useEffect, useState } from 'react'
import { Notification } from './Notification'
import type { NotificationType } from './Notification'

export type ToastType = NotificationType

const TITLES = {
  fr: { success: 'C’est fait', error: 'Échec', warning: 'Attention', info: 'Information' },
  en: { success: 'Done', error: 'Failed', warning: 'Warning', info: 'Information' },
}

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

export function Toast({ message, type, onClose, duration, title, lang = 'fr' }: { message: string; type: ToastType; onClose: () => void; duration?: number; title?: string; lang?: 'fr' | 'en' }) {
  useEffect(() => {
    const t = setTimeout(onClose, duration ?? (type === 'error' || type === 'warning' ? 6000 : 3600))
    return () => clearTimeout(t)
  }, [onClose, duration, type, message])

  return (
    <div className="ui-toast-region">
      <Notification
        className="ui-toast"
        type={type}
        title={title ?? TITLES[lang][type]}
        message={message}
        onClose={onClose}
        closeLabel={lang === 'fr' ? 'Fermer la notification' : 'Close notification'}
      />
    </div>
  )
}

export function useToast() {
  const [toast, setToast] = useState<{ message: string; type: ToastType; title?: string; id: number } | null>(null)
  const showToast = useCallback((message: string, type: ToastType = 'success', title?: string) => setToast({ message, type, title, id: Date.now() }), [])
  const hideToast = useCallback(() => setToast(null), [])
  return { toast, showToast, hideToast }
}
