'use client'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Notification } from './Notification'
import type { NotificationType } from './Notification'

export type ToastType = NotificationType

const TITLES = {
  fr: { success: 'C’est fait', error: 'Ça n’a pas fonctionné', warning: 'À vérifier', info: 'Bon à savoir' },
  en: { success: 'Done', error: 'That didn’t work', warning: 'Please check', info: 'Good to know' },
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

export type ToastAction = { label: string; onClick: () => void }

function topLayer(): HTMLElement {
  const open = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).filter(dialog => dialog.matches(':modal'))
  return open[open.length - 1] ?? document.body
}

function watchLayers(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
  return () => observer.disconnect()
}

function noLayer(): HTMLElement | null {
  return null
}

export function Toast({ message, type, onClose, duration, title, lang = 'fr', action }: { message: string; type: ToastType; onClose: () => void; duration?: number; title?: string; lang?: 'fr' | 'en'; action?: ToastAction }) {
  const [paused, setPaused] = useState(false)
  const remaining = useRef(duration ?? (action ? 8000 : type === 'error' || type === 'warning' ? 6000 : 3600))
  const layer = useSyncExternalStore(watchLayers, topLayer, noLayer)

  useEffect(() => {
    if (paused) return
    const started = Date.now()
    const t = setTimeout(onClose, remaining.current)
    return () => {
      clearTimeout(t)
      remaining.current = Math.max(1200, remaining.current - (Date.now() - started))
    }
  }, [onClose, paused])

  if (!layer) return null

  return createPortal(
    <div
      className="ui-toast-region"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Notification
        className="ui-toast"
        type={type}
        title={title ?? TITLES[lang][type]}
        message={message}
        onClose={onClose}
        closeLabel={lang === 'fr' ? 'Fermer la notification' : 'Close notification'}
        action={action ? { label: action.label, onClick: () => { action.onClick(); onClose() } } : undefined}
      />
    </div>,
    layer,
  )
}

export function useToast() {
  const [toast, setToast] = useState<{ message: string; type: ToastType; title?: string; action?: ToastAction; id: number } | null>(null)
  const showToast = useCallback((message: string, type: ToastType = 'success', title?: string, action?: ToastAction) => setToast({ message, type, title, action, id: Date.now() }), [])
  const hideToast = useCallback(() => setToast(null), [])
  return { toast, showToast, hideToast }
}
