'use client'
import { useEffect, useRef, useState } from 'react'
import { STATUS_PAGE_URL, STATUS_TEXT } from '@/lib/status'
import { useServiceStatus } from '@/hooks/useServiceStatus'

const ETATS = ['unknown', 'operational', 'degraded', 'downtime', 'maintenance'] as const

export function StatusLink({ lang, newTab }: { lang: 'fr' | 'en'; newTab: string }) {
  const ref = useRef<HTMLAnchorElement>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNear(true)
        observer.disconnect()
      }
    }, { rootMargin: '240px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { status } = useServiceStatus(near)
  const text = STATUS_TEXT[lang]
  const state = status?.state

  return (
    <a ref={ref} href={STATUS_PAGE_URL} target="_blank" rel="noopener noreferrer" className="status-link" data-state={state ?? 'unknown'}>
      <span className="status-link__dot" aria-hidden />
      <span className="status-link__text" data-reserve={ETATS.map(etat => text[etat]).join('\n')}>{state ? text[state] : text.unknown}</span>
      <span className="sr-only"> ({newTab})</span>
    </a>
  )
}
