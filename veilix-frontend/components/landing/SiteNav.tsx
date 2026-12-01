'use client'
import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Menu, X } from 'lucide-react'
import { Lang, Translations } from '@/lib/translations'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { ButtonLink, Logo, Popover } from '@/components/ui'

const FLAGS: Record<Lang, string> = { fr: '/flag-fr.svg', en: '/flag-en.svg' }
const LANG_NAMES: Record<Lang, string> = { fr: 'Français', en: 'English' }

export function LangSwitcher({ lang, setLang, label = 'Langue' }: { lang: Lang; setLang: (l: Lang) => void; label?: string }) {
  return (
    <Popover
      label={label}
      width={168}
      trigger={props => (
        <button type="button" className="site-nav__lang" aria-label={`${label} : ${LANG_NAMES[lang]}`} {...props}>
          <Image src={FLAGS[lang]} alt="" width={16} height={12} style={{ borderRadius: 2, width: 16, height: 12, objectFit: 'cover' }} />
          <span>{lang.toUpperCase()}</span>
          <ChevronDown aria-hidden size={14} />
        </button>
      )}
    >
      {close => (
        <>
          {(['fr', 'en'] as Lang[]).map(l => (
            <button key={l} type="button" role="menuitem" className="ui-menu-item" lang={l} onClick={() => { setLang(l); close() }}>
              <Image src={FLAGS[l]} alt="" width={16} height={12} style={{ borderRadius: 2, width: 16, height: 12, objectFit: 'cover' }} />
              <span style={{ flex: 1 }}>{LANG_NAMES[l]}</span>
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
  const [scrolled, setScrolled] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const sheetId = useId()

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  const publicLinks = [
    { href: '/#fonctionnement', label: t.nav.how },
    { href: '/pricing', label: t.nav.pricing },
    { href: '/securite', label: t.nav.security },
    { href: '/faq', label: t.nav.faq },
  ]
  const appLinks = [
    { href: '/dashboard', label: t.nav.aliases },
    { href: '/settings', label: t.nav.settings },
  ]
  const links = mode === 'public' && !hideNavLinks ? publicLinks : mode === 'app' ? appLinks : []
  const startLabel = signupOpen ? t.nav.start : t.waitlist.nav
  const isCurrent = (href: string) => !href.includes('#') && pathname === href

  return (
    <header className="site-nav" data-scrolled={scrolled} data-mode={mode}>
      <nav className="site-nav__bar ui-glass" aria-label={t.nav.main}>
        <Logo href={mode === 'app' ? '/dashboard' : '/'} />
        {links.length > 0 && (
          <ul className="site-nav__links">
            {links.map(l => (
              <li key={l.href}>
                <Link href={l.href} className="site-nav__link" aria-current={isCurrent(l.href) ? 'page' : undefined}>{l.label}</Link>
              </li>
            ))}
          </ul>
        )}
        <div className="site-nav__right">
          {showLang && mode !== 'app' && <LangSwitcher lang={lang} setLang={setLang} label={t.nav.language} />}
          {mode === 'public' && (
            <>
              <Link href="/access?mode=restore" className="site-nav__link site-nav__login">{t.nav.login}</Link>
              <ButtonLink href={startHref(signupOpen)} size="sm" className="site-nav__cta">{startLabel}</ButtonLink>
            </>
          )}
          {mode === 'auth' && (
            <ButtonLink href="/" variant="ghost" size="sm" motion="none" icon={<ArrowLeft />}>{t.nav.back}</ButtonLink>
          )}
          {mode === 'app' && rightSlot}
          {links.length > 0 && (
            <button
              type="button"
              className="site-nav__burger"
              aria-expanded={menuOpen}
              aria-controls={sheetId}
              aria-label={menuOpen ? t.nav.closeMenu : t.nav.openMenu}
              onClick={() => setMenuOpen(o => !o)}
            >
              {menuOpen ? <X aria-hidden /> : <Menu aria-hidden />}
            </button>
          )}
        </div>
      </nav>
      {menuOpen && (
        <div id={sheetId} className="site-nav__sheet ui-glass">
          <ul>
            {links.map(l => (
              <li key={l.href}>
                <Link href={l.href} className="site-nav__sheet-link" onClick={() => setMenuOpen(false)} aria-current={isCurrent(l.href) ? 'page' : undefined}>
                  {l.label}
                  <ArrowRight aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          {mode === 'public' && (
            <div className="site-nav__sheet-actions">
              <ButtonLink href="/access?mode=restore" variant="secondary" block>{t.nav.login}</ButtonLink>
              <ButtonLink href={startHref(signupOpen)} block>{startLabel}</ButtonLink>
            </div>
          )}
        </div>
      )}
    </header>
  )
}
