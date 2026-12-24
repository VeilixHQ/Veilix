'use client'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { PAGE_CTA } from '@/lib/content/cta'
import { counterpartRoute, localizedHref } from '@/lib/i18n-routes'
import { startHref } from '@/lib/launch'
import { T, type Lang } from '@/lib/translations'

export function StartLink({ lang }: { lang: Lang }) {
  const signupOpen = useSignupOpen()
  const t = T[lang]
  return <Link href={startHref(signupOpen, lang)} className="cta">{signupOpen ? t.cta1 : t.waitlist.cta}</Link>
}

export function PageCta({ path, lang }: { path: string; lang: Lang }) {
  const signupOpen = useSignupOpen()
  const cta = PAGE_CTA[counterpartRoute(path, 'fr') ?? path]?.[lang]
  if (!cta) return null
  const t = T[lang]
  const starts = cta.target === 'start'
  const href = starts ? startHref(signupOpen, lang) : localizedHref(cta.target, lang)
  const label = starts ? (signupOpen ? t.cta1 : t.waitlist.cta) : cta.label
  return (
    <aside className="page-cta" aria-labelledby="page-cta-title">
      <p id="page-cta-title" className="page-cta__title">{cta.title}</p>
      <p className="page-cta__text">{cta.text}</p>
      <Link href={href} className="cta">{label}<ArrowRight aria-hidden /></Link>
    </aside>
  )
}
