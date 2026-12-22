'use client'
import type { MouseEvent, ReactNode } from 'react'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { SiteNav } from '@/components/landing/SiteNav'
import { T, type Lang } from '@/lib/translations'

type CadrePaiementProps = {
  lang: Lang
  setLang: (lang: Lang) => void
  children: ReactNode
}

function quitterEnRechargeant(evenement: MouseEvent<HTMLDivElement>) {
  if (evenement.button !== 0 || evenement.metaKey || evenement.ctrlKey || evenement.shiftKey || evenement.altKey) return
  const lien = (evenement.target as Element).closest('a')
  if (!lien || lien.target === '_blank' || lien.origin !== window.location.origin) return
  evenement.preventDefault()
  window.location.assign(lien.href)
}

export function CadrePaiement({ lang, setLang, children }: CadrePaiementProps) {
  const t = T[lang]
  return (
    <div className="pay-shell" onClickCapture={quitterEnRechargeant}>
      <SiteNav t={t} lang={lang} setLang={setLang} showAccess={false} prefetch={false} />
      <main id="contenu" className="pay-main">{children}</main>
      <SiteFooter t={t} compact prefetch={false} />
    </div>
  )
}
