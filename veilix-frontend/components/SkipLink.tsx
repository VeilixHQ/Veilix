'use client'
import { useSyncExternalStore } from 'react'

const LABEL = { fr: 'Aller au contenu', en: 'Skip to content' }

function subscribe(notify: () => void) {
  const observer = new MutationObserver(notify)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
  return () => observer.disconnect()
}

export function SkipLink({ lang }: { lang: 'fr' | 'en' }) {
  const current = useSyncExternalStore(subscribe, () => document.documentElement.lang, () => lang)
  return <a href="#contenu" className="skip-link">{current === 'en' ? LABEL.en : LABEL.fr}</a>
}
