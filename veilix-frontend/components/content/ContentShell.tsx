'use client'
import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T, Lang } from '@/lib/translations'
import { localizedHref, routeLang } from '@/lib/i18n-routes'
import { Container } from '@/components/ui'
import { useLang } from '@/hooks/useLang'

type ContentShellProps = {
  breadcrumb: string
  breadcrumbHref?: string
  children: React.ReactNode
  lang?: Lang
  setLang?: (lang: Lang) => void
  article?: boolean
  alternateHref?: string
}

const CRUMBS: Record<Lang, { label: string; home: string }> = {
  fr: { label: 'Fil d’Ariane', home: 'Accueil' },
  en: { label: 'Breadcrumb', home: 'Home' },
}

export function ContentShell({ breadcrumb, breadcrumbHref, children, lang: langProp, setLang, article = true, alternateHref }: ContentShellProps) {
  const pathname = usePathname() ?? '/'
  const [siteLang, setSiteLang] = useLang()
  const lang = langProp ?? routeLang(pathname) ?? siteLang
  const t = T[lang]
  const crumbs = CRUMBS[lang]

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang ?? setSiteLang} mode="public" alternateHref={alternateHref} />
      <main id="contenu">
        <Container size="text">
          <nav aria-label={crumbs.label} className="content-crumbs" lang={lang}>
            <Link href={localizedHref('/', lang)}>{crumbs.home}</Link>
            <ChevronRight aria-hidden />
            {breadcrumbHref ? <Link href={breadcrumbHref}>{breadcrumb}</Link> : <span aria-current="page">{breadcrumb}</span>}
          </nav>
          {article ? <article className="content-article" lang={lang}>{children}</article> : <div className="content-doc">{children}</div>}
        </Container>
      </main>
      <SiteFooter t={t} alternateHref={alternateHref} />
    </div>
  )
}
