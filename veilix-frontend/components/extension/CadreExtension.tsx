'use client'
import type { ReactNode } from 'react'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { SiteNav } from '@/components/landing/SiteNav'
import { T, type Lang } from '@/lib/translations'
import './extension.css'

export function CadreExtension({ lang, setLang, children }: { lang: Lang; setLang: (lang: Lang) => void; children: ReactNode }) {
  const t = T[lang]
  return (
    <div className="ext-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} showAccess={false} />
      <main id="contenu" className="ext-main">{children}</main>
      <SiteFooter t={t} compact />
    </div>
  )
}
