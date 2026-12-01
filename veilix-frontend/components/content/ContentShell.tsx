'use client'
import { useState } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T, Lang } from '@/lib/translations'
import { Container } from '@/components/ui'

export function ContentShell({ breadcrumb, children, lang: initialLang = 'fr' }: { breadcrumb: string; children: React.ReactNode; lang?: Lang }) {
  const [lang, setLang] = useState<Lang>(initialLang)
  const t = T[lang]

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" />
      <main id="contenu">
        <Container size="text">
          <nav aria-label={initialLang === 'en' ? 'Breadcrumb' : 'Fil d’Ariane'} className="content-crumbs">
            <Link href="/">{initialLang === 'en' ? 'Home' : 'Accueil'}</Link>
            <ChevronRight aria-hidden />
            <span aria-current="page">{breadcrumb}</span>
          </nav>
          <article className="content-article" lang={initialLang}>{children}</article>
        </Container>
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
