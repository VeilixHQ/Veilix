'use client'
import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { ArrowRight, Check, ChevronDown } from 'lucide-react'
import { Lang, Translations } from '@/lib/translations'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { BackButton, ButtonLink, Logo, Popover } from '@/components/ui'

const FLAGS: Record<Lang, string> = { fr: '/flag-fr.svg', en: '/flag-en.svg' }
const LANG_NAMES: Record<Lang, string> = { fr: 'Français', en: 'English' }
const CURRENT_LANG: Record<Lang, (label: string) => string> = { fr: label => `, ${label}\u00a0: français`, en: label => `, ${label}: English` }

export function LangSwitcher({ lang, setLang, label = 'Langue' }: { lang: Lang; setLang: (l: Lang) => void; label?: string }) {
  return (
    <Popover
      label={label}
      width={168}
      trigger={props => (
        <button type="button" className="site-nav__lang" {...props}>
          <Image src={FLAGS[lang]} alt="" width={16} height={12} className="lang-flag" />
          <span>{lang.toUpperCase()}</span>
          <span className="sr-only">{CURRENT_LANG[lang](label.toLowerCase())}</span>
          <ChevronDown aria-hidden size={14} />
        </button>
      )}
    >
      {close => (
        <>
          {(['fr', 'en'] as Lang[]).map(l => (
            <button key={l} type="button" role="menuitem" className="ui-menu-item" lang={l} onClick={() => { setLang(l); close() }}>
              <Image src={FLAGS[l]} alt="" width={16} height={12} className="lang-flag" />
              <span className="lang-name">{LANG_NAMES[l]}</span>
              {l === lang && <Check aria-hidden />}
            </button>
          ))}
        </>
      )}
    </Popover>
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

export function SiteNav({ t, lang, setLang, mode = 'public', hideNavLinks = false, showLang = true, rightSlot }: SiteNavProps) {
  const signupOpen = useSignupOpen()
  const pathname = usePathname()
  const headerRef = useRef<HTMLElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [seenPath, setSeenPath] = useState(pathname)
  const sheetId = useId()

  if (seenPath !== pathname) {
    setSeenPath(pathname)
    setMenuOpen(false)
  }

  useEffect(() => {
    const el = headerRef.current
    if (!el) return
    let frame = 0
    const update = () => {
      frame = 0
      const progress = Math.min(Math.max(window.scrollY / 140, 0), 1)
      el.style.setProperty('--nav-p', progress.toFixed(3))
      el.dataset.scrolled = progress > 0.05 ? 'true' : 'false'
    }
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    const onDown = (e: MouseEvent) => { if (headerRef.current && !headerRef.current.contains(e.target as Node)) setMenuOpen(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [menuOpen])

  const publicLinks = [
    { href: '/#fonctionnement', label: t.nav.how },
    { href: '/securite', label: t.nav.security },
    { href: '/pricing', label: t.nav.pricing },
    { href: '/faq', label: t.nav.faq },
  ]
  const appLinks = [
    { href: '/dashboard', label: t.nav.aliases },
    { href: '/settings', label: t.nav.settings },
  ]
  const links = mode === 'public' && !hideNavLinks ? publicLinks : mode === 'app' ? appLinks : []
  const startLabel = signupOpen ? t.nav.start : t.waitlist.nav
  const isCurrent = (href: string) => !href.includes('#') && pathname === href
  const hasSheet = links.length > 0 || mode === 'public'

  return (
    <header ref={headerRef} className="site-nav" data-mode={mode} data-menu={menuOpen || undefined}>
      <nav className="site-nav__bar" aria-label={t.nav.main}>
        <div className="site-nav__start">
          <Logo href={mode === 'app' ? '/dashboard' : '/'} lang={lang} />
          {links.length > 0 && (
            <ul className="site-nav__links">
              {links.map(l => (
                <li key={l.href}>
                  <Link href={l.href} className="site-nav__link" aria-current={isCurrent(l.href) ? 'page' : undefined}>{l.label}</Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="site-nav__right">
          {showLang && mode !== 'app' && <LangSwitcher lang={lang} setLang={setLang} label={t.nav.language} />}
          {mode === 'public' && (
            <>
              <ButtonLink href="/access?mode=restore" variant="nav" size="sm" action="login" className="site-nav__login">{t.nav.login}</ButtonLink>
              <ButtonLink href={startHref(signupOpen)} size="sm" className="site-nav__cta">{startLabel}</ButtonLink>
            </>
          )}
          {mode === 'auth' && <BackButton href="/" size="sm" label={t.nav.back} />}
          {mode === 'app' && rightSlot}
          {hasSheet && (
            <button
              type="button"
              className="site-nav__burger"
              aria-expanded={menuOpen}
              aria-controls={sheetId}
              aria-label={menuOpen ? t.nav.closeMenu : t.nav.openMenu}
              onClick={() => setMenuOpen(o => !o)}
            >
              <span aria-hidden />
              <span aria-hidden />
            </button>
          )}
        </div>
      </nav>
      {menuOpen && (
        <div id={sheetId} className="site-nav__sheet">
          {links.length > 0 && <ul>
            {links.map((l, i) => (
              <li key={l.href} style={{ ['--i' as string]: i }}>
                <Link href={l.href} className="site-nav__sheet-link" onClick={() => setMenuOpen(false)} aria-current={isCurrent(l.href) ? 'page' : undefined}>
                  {l.label}
                  <ArrowRight aria-hidden />
                </Link>
              </li>
            ))}
          </ul>}
          {mode === 'public' && (
            <div className="site-nav__sheet-actions">
              <ButtonLink href="/access?mode=restore" variant="secondary" action="login" block>{t.nav.login}</ButtonLink>
              <ButtonLink href={startHref(signupOpen)} block>{startLabel}</ButtonLink>
            </div>
          )}
        </div>
      )}
    </header>
  )
}
