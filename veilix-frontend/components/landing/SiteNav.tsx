'use client'
import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowRight, Check, ChevronDown } from 'lucide-react'
import { Lang, Translations } from '@/lib/translations'
import { startHref } from '@/lib/launch'
import { localizedHref, switchTarget } from '@/lib/i18n-routes'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { useDocumentTitle } from '@/hooks/useLang'
import { BackButton, ButtonLink, Logo, Popover } from '@/components/ui'

export function Flag({ lang }: { lang: Lang }) {
  const id = useId()
  if (lang === 'fr') {
    return (
      <svg className="lang-flag" viewBox="0 0 3 2" preserveAspectRatio="none" aria-hidden>
        <rect width="1" height="2" fill="#002654" />
        <rect x="1" width="1" height="2" fill="#ffffff" />
        <rect x="2" width="1" height="2" fill="#ce1126" />
      </svg>
    )
  }
  return (
    <svg className="lang-flag" viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <clipPath id={`${id}-t`}><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" /></clipPath>
      <rect width="60" height="30" fill="#012169" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#ffffff" strokeWidth="6" />
      <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${id}-t)`} stroke="#c8102e" strokeWidth="4" />
      <path d="M30,0 v30 M0,15 h60" stroke="#ffffff" strokeWidth="10" />
      <path d="M30,0 v30 M0,15 h60" stroke="#c8102e" strokeWidth="6" />
    </svg>
  )
}

export const LANG_NAMES: Record<Lang, string> = { fr: 'Français', en: 'English' }
const CURRENT_LANG: Record<Lang, (label: string) => string> = { fr: label => `, ${label}\u00a0: français`, en: label => `, ${label}: English` }

function declaredAlternate(target: Lang): string | null {
  const link = document.querySelector<HTMLLinkElement>(target === 'en' ? 'link[rel="alternate"][hreflang="en"]' : 'link[rel="alternate"][hreflang^="fr"]')
  if (!link) return null
  try {
    return new URL(link.href).pathname
  } catch {
    return null
  }
}

export function LangSwitcher({ lang, setLang, label = 'Langue', alternateHref, onOpen }: { lang: Lang; setLang: (l: Lang) => void; label?: string; alternateHref?: string; onOpen?: () => void }) {
  const pathname = usePathname() ?? '/'
  const router = useRouter()
  useDocumentTitle(lang)

  const choose = (next: Lang) => {
    setLang(next)
    const target = switchTarget(pathname, next, alternateHref ?? declaredAlternate(next))
    if (target) router.push(`${target}${window.location.search}${window.location.hash}`)
  }

  return (
    <Popover
      label={label}
      width={168}
      trigger={props => (
        <button type="button" className="site-nav__lang" {...props} onClick={() => { onOpen?.(); props.onClick() }}>
          <Flag lang={lang} />
          <span>{lang.toUpperCase()}</span>
          <span className="sr-only">{CURRENT_LANG[lang](label.toLowerCase())}</span>
          <ChevronDown aria-hidden size={14} />
        </button>
      )}
    >
      {close => (
        <>
          {(['fr', 'en'] as Lang[]).map(l => {
            const content = (
              <>
                <Flag lang={l} />
                <span className="lang-name">{LANG_NAMES[l]}</span>
                {l === lang && <Check aria-hidden />}
              </>
            )
            const href = l === lang ? null : switchTarget(pathname, l, alternateHref)
            if (href) {
              return (
                <Link key={l} href={href} role="menuitem" className="ui-menu-item" lang={l} hrefLang={l} onClick={e => { e.preventDefault(); close(); choose(l) }}>
                  {content}
                </Link>
              )
            }
            return (
              <button key={l} type="button" role="menuitem" className="ui-menu-item" lang={l} onClick={() => { close(); choose(l) }}>
                {content}
              </button>
            )
          })}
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
  showLang?: boolean
  showAccess?: boolean
  rightSlot?: React.ReactNode
  alternateHref?: string
  prefetch?: boolean
}

export function SiteNav({ t, lang, setLang, mode = 'public', showLang = true, showAccess = true, rightSlot, alternateHref, prefetch }: SiteNavProps) {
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
    const onDown = (e: PointerEvent) => { if (headerRef.current && !headerRef.current.contains(e.target as Node)) setMenuOpen(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [menuOpen])

  const publicLinks = [
    { href: '/#fonctionnement', label: t.nav.how },
    { href: '/securite', label: t.nav.security },
    { href: '/pricing', label: t.nav.pricing },
    { href: '/faq', label: t.nav.faq },
  ].map(l => ({ ...l, href: localizedHref(l.href, lang) }))
  const appLinks = [
    { href: '/dashboard', label: t.nav.aliases },
    { href: '/settings', label: t.nav.settings },
  ]
  const links = mode === 'public' ? publicLinks : mode === 'app' ? appLinks : []
  const startLabel = signupOpen ? t.nav.start : t.waitlist.nav
  const isCurrent = (href: string) => !href.includes('#') && pathname === href
  const access = mode === 'public' && showAccess
  const hasSheet = links.length > 0 || access

  return (
    <header ref={headerRef} className="site-nav" data-mode={mode} data-menu={menuOpen || undefined}>
      <nav className="site-nav__bar" aria-label={t.nav.main}>
        <div className="site-nav__start">
          <Logo href={mode === 'app' ? '/dashboard' : localizedHref('/', lang)} lang={lang} prefetch={prefetch} />
          {links.length > 0 && (
            <ul className="site-nav__links">
              {links.map(l => (
                <li key={l.href}>
                  <Link href={l.href} prefetch={prefetch} className="site-nav__link" aria-current={isCurrent(l.href) ? 'page' : undefined}>{l.label}</Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="site-nav__right">
          {showLang && <LangSwitcher lang={lang} setLang={setLang} label={t.nav.language} alternateHref={alternateHref} onOpen={() => setMenuOpen(false)} />}
          {access && (
            <>
              <ButtonLink href="/access?mode=restore" variant="nav" size="sm" action="login" className="site-nav__login">{t.nav.login}</ButtonLink>
              <ButtonLink href={startHref(signupOpen, lang)} size="sm" className="site-nav__cta">{startLabel}</ButtonLink>
            </>
          )}
          {mode === 'auth' && <BackButton href={localizedHref('/', lang)} size="sm" label={t.nav.back} />}
          {mode === 'app' && rightSlot && <div className="site-nav__slot" onClickCapture={() => setMenuOpen(false)}>{rightSlot}</div>}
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
                <Link href={l.href} prefetch={prefetch} className="site-nav__sheet-link" onClick={() => setMenuOpen(false)} aria-current={isCurrent(l.href) ? 'page' : undefined}>
                  {l.label}
                  <ArrowRight aria-hidden />
                </Link>
              </li>
            ))}
          </ul>}
          {access && (
            <div className="site-nav__sheet-actions">
              <ButtonLink href="/access?mode=restore" variant="secondary" action="login" block>{t.nav.login}</ButtonLink>
              <ButtonLink href={startHref(signupOpen, lang)} block>{startLabel}</ButtonLink>
            </div>
          )}
        </div>
      )}
    </header>
  )
}
