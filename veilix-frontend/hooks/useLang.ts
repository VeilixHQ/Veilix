'use client'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import type { Lang } from '@/lib/translations'
import { routeLang } from '@/lib/i18n-routes'
import { SITE_PAGE_TITLES } from '@/lib/content/site-pages'

const PAGE_TITLES: ReadonlyArray<Record<Lang, string>> = [
  { fr: 'Veilix\u00a0: alias email, une adresse différente par site', en: 'Veilix: email aliases, a different address for each site' },
  { fr: 'Page introuvable | Veilix', en: 'Page not found | Veilix' },
  { fr: 'Paiement | Veilix', en: 'Payment | Veilix' },
  { fr: 'Extension navigateur | Veilix', en: 'Browser extension | Veilix' },
  ...SITE_PAGE_TITLES,
]

const STORAGE_KEY = 'veilix_lang'
const listeners = new Set<() => void>()

function read(): Lang {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'fr'
  } catch {
    return 'fr'
  }
}

function write(next: Lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next)
  } catch {
  }
  listeners.forEach(notify => notify())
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
  const pathname = usePathname()
  const forced = routeLang(pathname ?? '/')
  const stored = useSyncExternalStore(subscribe, read, () => 'fr' as Lang)
  const lang = forced ?? stored
  const setLang = useCallback((next: Lang) => write(next), [])
  useEffect(() => {
    if (forced && read() !== forced) write(forced)
  }, [forced])
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return [lang, setLang]
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

function translatedTitle(current: string, lang: Lang): string | null {
  const key = squash(current)
  const entry = PAGE_TITLES.find(t => squash(t.fr) === key || squash(t.en) === key)
  if (!entry) return null
  return squash(entry[lang]) === key ? null : entry[lang]
}

export function useDocumentTitle(lang: Lang) {
  const pathname = usePathname() ?? '/'
  const routed = routeLang(pathname) !== null
  useEffect(() => {
    if (routed) return
    const apply = () => {
      const next = translatedTitle(document.title, lang)
      if (next) document.title = next
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [lang, routed, pathname])
}
