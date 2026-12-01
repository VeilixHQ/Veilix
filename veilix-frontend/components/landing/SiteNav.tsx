'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { Lang, Translations } from '@/lib/translations'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'

export function LangSwitcher({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  const other: Lang = lang === 'fr' ? 'en' : 'fr'
  const flags: Record<Lang, string> = { fr: '/flag-fr.svg', en: '/flag-en.svg' }
  return (
    <button
      type="button"
      onClick={() => setLang(other)}
      aria-label={lang === 'fr' ? 'Switch to English' : 'Passer en français'}
      lang={other}
      style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '6px 10px', minHeight: 36, borderRadius: 7, fontSize: 12, fontWeight: 600, color: 'var(--c-94a3b8)', background: 'transparent', border: '1px solid rgba(var(--ink),0.08)', cursor: 'pointer', fontFamily: 'Inter, sans-serif' }}
    >
      <Image src={flags[other]} alt="" width={16} height={12} style={{ borderRadius: 2, objectFit: 'cover', width: 16, height: 12 }} />
      <span>{other.toUpperCase()}</span>
    </button>
  )
}

interface SiteNavProps {
  t: Translations
  lang: Lang
  setLang: (l: Lang) => void
  mode?: 'public' | 'auth' | 'app'
  hideNavLinks?: boolean
  showLang?: boolean
  rightSlot?: React.ReactNode
}

const LOGO_SIZE = 48

export function SiteNav({ t, lang, setLang, mode = 'public', hideNavLinks = false, showLang = true, rightSlot }: SiteNavProps) {
  const signupOpen = useSignupOpen()
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  const [seenPath, setSeenPath] = useState(pathname)
  if (seenPath !== pathname) {
    setSeenPath(pathname)
    setMenuOpen(false)
  }

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  const links = [
    { label: t.nav.how, href: '/#fonctionnement' },
    { label: t.nav.pricing, href: '/pricing' },
    { label: t.nav.security, href: '/securite' },
    { label: t.nav.faq, href: '/faq' },
  ]
  const showLinks = !hideNavLinks && mode === 'public'

  return (
    <>
      <nav aria-label={t.nav.main} className="site-nav" style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 40px', height: 64, background: 'rgba(var(--bg-rgb),0.92)', backdropFilter: 'blur(16px)', borderBottom: '1px solid rgba(var(--ink),0.06)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
          <Link href={mode === 'app' ? '/dashboard' : '/'} style={{ display: 'flex', alignItems: 'center', gap: 7, textDecoration: 'none', flexShrink: 0 }}>
            <Image src="/vlx-white.svg" alt="" width={LOGO_SIZE} height={LOGO_SIZE} style={{ objectFit: 'contain', flexShrink: 0, display: 'block' }} />
            <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-0.4px', color: 'var(--c-heading)', whiteSpace: 'nowrap' }}>Veilix</span>
          </Link>
          {showLinks && (
            <div className="nav-center-links" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              {links.map(link => (
                <Link key={link.href} href={link.href} className="nav-link" aria-current={pathname === link.href ? 'page' : undefined} style={{ padding: '8px 10px' }}>{link.label}</Link>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {showLang && mode !== 'app' && <LangSwitcher lang={lang} setLang={setLang} />}
          {mode === 'public' && (
            <>
              <div className="nav-divider" style={{ width: 1, height: 20, background: 'rgba(var(--ink),0.06)' }} />
              <Link href="/access?mode=restore" className="btn-access" style={{ padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, color: 'var(--c-94a3b8)', textDecoration: 'none' }}>
                {t.nav.login}
              </Link>
              <Link href={startHref(signupOpen)} className="btn-start" style={{ padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 600, color: '#fff', background: '#7c3aed', textDecoration: 'none', boxShadow: '0 4px 12px rgba(124,58,237,0.25)' }}>
                {signupOpen ? t.nav.start : t.waitlist.nav}
              </Link>
              {showLinks && (
                <button
                  type="button"
                  className="nav-burger"
                  aria-expanded={menuOpen}
                  aria-controls="mobile-menu"
                  aria-label={menuOpen ? t.nav.closeMenu : t.nav.openMenu}
                  onClick={() => setMenuOpen(open => !open)}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                    {menuOpen
                      ? <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>
                      : <><line x1="3" y1="7" x2="21" y2="7" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="17" x2="21" y2="17" /></>}
                  </svg>
                </button>
              )}
            </>
          )}
          {mode === 'auth' && (
            <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, color: 'var(--c-heading)', background: 'rgba(var(--ink),0.05)', border: '1px solid rgba(var(--ink),0.08)', textDecoration: 'none' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" />
              </svg>
              {t.nav.back}
            </Link>
          )}
          {mode === 'app' && rightSlot}
        </div>
      </nav>
      {menuOpen && showLinks && (
        <div id="mobile-menu" className="mobile-menu">
          {links.map(link => <Link key={link.href} href={link.href} onClick={() => setMenuOpen(false)}>{link.label}</Link>)}
          <Link href="/access?mode=restore" onClick={() => setMenuOpen(false)}>{t.nav.login}</Link>
        </div>
      )}
    </>
  )
}
