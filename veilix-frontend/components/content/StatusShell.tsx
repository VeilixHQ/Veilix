'use client'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T, type Lang } from '@/lib/translations'

type StatusShellProps = {
  lang: Lang
  setLang?: (lang: Lang) => void
  children: React.ReactNode
  wide?: boolean
}

export function StatusShell({ lang, setLang, children, wide = false }: StatusShellProps) {
  const t = T[lang]
  return (
    <div className="status-shell">
      <SiteNav t={t} lang={lang} setLang={setLang ?? (() => {})} mode="public" />
      <main id="contenu" className="status-main">
        <div className="status-column" data-wide={wide || undefined}>{children}</div>
      </main>
      <SiteFooter t={t} />
    </div>
  )
}

export function StatusBlock({ title, children, actions, role }: { title: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode; role?: 'status' | 'alert' }) {
  return (
    <div className="status-block" role={role}>
      <h1 className="ui-h1">{title}</h1>
      {children && <div className="status-block__text">{children}</div>}
      {actions && <div className="status-block__actions">{actions}</div>}
    </div>
  )
}
