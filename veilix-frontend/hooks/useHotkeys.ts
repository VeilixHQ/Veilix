'use client'
import { useEffect, useRef, useSyncExternalStore } from 'react'

export type Hotkey = 'mod+k' | '/' | 'n' | '?'

function isEditable(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function useHotkeys(handlers: Partial<Record<Hotkey, () => void>>, enabled = true) {
  const ref = useRef(handlers)
  useEffect(() => { ref.current = handlers })

  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return
      const key = event.key.toLowerCase()
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && key === 'k') {
        const run = ref.current['mod+k']
        if (run) { event.preventDefault(); run() }
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditable(event.target) || document.querySelector('dialog[open]')) return
      const combo: Hotkey | null = event.key === '?' ? '?' : event.key === '/' ? '/' : key === 'n' && !event.shiftKey ? 'n' : null
      const run = combo ? ref.current[combo] : undefined
      if (run) { event.preventDefault(); run() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}

function subscribe() {
  return () => {}
}

export function useModifierLabel() {
  return useSyncExternalStore(subscribe, () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl'), () => 'Ctrl')
}
