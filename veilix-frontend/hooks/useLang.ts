'use client'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { Lang } from '@/lib/translations'

const STORAGE_KEY = 'veilix_lang'
const listeners = new Set<() => void>()

function read(): Lang {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'fr'
  } catch {
    return 'fr'
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY) listener() }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useLang(): [Lang, (lang: Lang) => void] {
  const lang = useSyncExternalStore(subscribe, read, () => 'fr' as Lang)
  const setLang = useCallback((next: Lang) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
    }
    listeners.forEach(notify => notify())
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return [lang, setLang]
}
