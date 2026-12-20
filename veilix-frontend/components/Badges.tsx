'use client'
import { useLang } from '@/hooks/useLang'
import type { Lang } from '@/lib/translations'
import './badges.css'

export type BadgeId = 'pionnier' | 'eclaireur' | 'fondateur'

export type AccountBadge = { id: BadgeId; number: number | null }

const BADGE_TEXT: Record<Lang, { row: string; number: string; info: Record<BadgeId, { name: string; detail: string }> }> = {
  fr: {
    row: 'Badges',
    number: 'n°',
    info: {
      pionnier: { name: 'Pionnier', detail: 'Bêta privée, 15 exemplaires' },
      eclaireur: { name: 'Éclaireur', detail: 'Bêta publique, 30 exemplaires' },
      fondateur: { name: 'Fondateur', detail: 'Pack de lancement, 100 exemplaires' },
    },
  },
  en: {
    row: 'Badges',
    number: 'No.',
    info: {
      pionnier: { name: 'Pioneer', detail: 'Private beta, 15 copies' },
      eclaireur: { name: 'Scout', detail: 'Public beta, 30 copies' },
      fondateur: { name: 'Founder', detail: 'Launch pack, 100 copies' },
    },
  },
}

export function badgeTitle(badge: AccountBadge, lang: Lang = 'fr') {
  const text = BADGE_TEXT[lang]
  const info = text.info[badge.id]
  const number = badge.number ? ` ${text.number}\u00a0${String(badge.number).padStart(3, '0')}` : ''
  return { name: `${info.name}${number}`, detail: info.detail }
}

function Stop({ offset, tone, opacity }: { offset: string; tone: string; opacity?: string }) {
  return <stop offset={offset} className={`vx-st-${tone}`} stopOpacity={opacity} />
}

export function BadgeDefs({ lang: langProp }: { lang?: Lang } = {}) {
  const [storedLang] = useLang()
  const lang = langProp ?? storedLang
  return (
    <svg width="0" height="0" className="vx-badge-defs" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="vx-c-light" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" tone="veil1" /><Stop offset="1" tone="veil6" /></linearGradient>
        <linearGradient id="vx-c-light2" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" tone="veil3" /><Stop offset="1" tone="link" /></linearGradient>
        <linearGradient id="vx-c-mid" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" tone="veil7" /><Stop offset="1" tone="ink-hover" /></linearGradient>
        <linearGradient id="vx-c-mid2" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" tone="ink" /><Stop offset="1" tone="ink" /></linearGradient>
        <linearGradient id="vx-c-dark" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" tone="link-hover" /><Stop offset="1" tone="ink" /></linearGradient>
        <linearGradient id="vx-c-dark2" x1="1" y1="0" x2="0" y2="1"><Stop offset="0" tone="ink-hover" /><Stop offset="1" tone="ink" /></linearGradient>
        <radialGradient id="vx-c-table" cx="0.4" cy="0.35" r="0.75"><Stop offset="0" tone="veil2" /><Stop offset="0.35" tone="link" /><Stop offset="0.8" tone="ink-hover" /><Stop offset="1" tone="ink-hover" /></radialGradient>

        <linearGradient id="vx-s-body" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" tone="veil1" /><Stop offset="0.35" tone="veil7" /><Stop offset="0.75" tone="link" /><Stop offset="1" tone="link-hover" /></linearGradient>
        <linearGradient id="vx-s-inner" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" tone="link-hover" /><Stop offset="1" tone="ink" /></linearGradient>
        <linearGradient id="vx-s-rim" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" tone="surface" /><Stop offset="1" tone="veil5" opacity="0.3" /></linearGradient>
        <linearGradient id="vx-s-mark" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" tone="surface" /><Stop offset="1" tone="veil3" /></linearGradient>

        <radialGradient id="vx-g-base" cx="0.35" cy="0.3" r="0.8"><Stop offset="0" tone="veil1" /><Stop offset="0.3" tone="veil4" /><Stop offset="0.7" tone="veil7" /><Stop offset="1" tone="link" /></radialGradient>
        <linearGradient id="vx-g-edge" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" tone="veil5" /><Stop offset="0.5" tone="link" /><Stop offset="1" tone="link-hover" /></linearGradient>
        <radialGradient id="vx-g-field" cx="0.4" cy="0.3" r="0.85"><Stop offset="0" tone="veil6" /><Stop offset="0.7" tone="link" /><Stop offset="1" tone="link-hover" /></radialGradient>
        <linearGradient id="vx-g-text" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" tone="surface" /><Stop offset="1" tone="veil5" /></linearGradient>
        <path id="vx-g-arc" d="M44 100 A56 56 0 0 1 156 100" />

        <symbol id="vx-b-pionnier" viewBox="0 0 200 200">
          <polygon points="100,20 174,63 174,149 100,192 26,149 26,63" className="vx-f-ink" />
          <polygon points="100,14 174,57 174,143 100,186 26,143 26,57" className="vx-f-ink vx-s-ink" strokeWidth="3" strokeLinejoin="round" />
          <polygon points="100,14 174,57 143,75 100,50" fill="url(#vx-c-light2)" />
          <polygon points="174,57 174,143 143,125 143,75" fill="url(#vx-c-mid)" />
          <polygon points="174,143 100,186 100,150 143,125" fill="url(#vx-c-dark)" />
          <polygon points="100,186 26,143 57,125 100,150" fill="url(#vx-c-dark2)" />
          <polygon points="26,143 26,57 57,75 57,125" fill="url(#vx-c-mid2)" />
          <polygon points="26,57 100,14 100,50 57,75" fill="url(#vx-c-light)" />
          <polygon points="100,50 143,75 143,125 100,150 57,125 57,75" fill="url(#vx-c-table)" />
          <g className="vx-s-surface" strokeOpacity="0.18" strokeWidth="1">
            <line x1="100" y1="100" x2="100" y2="50" /><line x1="100" y1="100" x2="143" y2="75" /><line x1="100" y1="100" x2="143" y2="125" />
            <line x1="100" y1="100" x2="100" y2="150" /><line x1="100" y1="100" x2="57" y2="125" /><line x1="100" y1="100" x2="57" y2="75" />
          </g>
          <polygon points="100,14 174,57 174,143 100,186 26,143 26,57" fill="none" className="vx-s-surface" strokeOpacity="0.55" strokeWidth="1.5" strokeLinejoin="round" />
          <polygon points="100,50 143,75 143,125 100,150 57,125 57,75" fill="none" className="vx-s-surface" strokeOpacity="0.35" strokeWidth="1" />
          <path d="M100 70 C103 91 109 97 130 100 C109 103 103 109 100 130 C97 109 91 103 70 100 C91 97 97 91 100 70 Z" className="vx-f-surface" />
          <path d="M124 70 C125 77 127 79 134 80 C127 81 125 83 124 90 C123 83 121 81 114 80 C121 79 123 77 124 70 Z" className="vx-f-surface" fillOpacity="0.85" />
          <polygon points="40,62 62,49 58,56 42,66" className="vx-f-surface" fillOpacity="0.5" />
        </symbol>

        <symbol id="vx-b-eclaireur" viewBox="0 0 200 200">
          <path d="M100 18 L170 42 V104 C170 148 140 178 100 194 C60 178 30 148 30 104 V42 Z" className="vx-f-ink" />
          <path d="M100 12 L170 36 V98 C170 142 140 172 100 188 C60 172 30 142 30 98 V36 Z" fill="url(#vx-s-body)" className="vx-s-ink" strokeWidth="3" strokeLinejoin="round" />
          <path d="M100 12 L30 36 V98 C30 142 60 172 100 188 Z" className="vx-f-surface" fillOpacity="0.14" />
          <path d="M100 12 L170 36 V98 C170 142 140 172 100 188 C60 172 30 142 30 98 V36 Z" fill="none" stroke="url(#vx-s-rim)" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M100 33 L151 50.5 V97 C151 129.5 129 151.5 100 163.5 C71 151.5 49 129.5 49 97 V50.5 Z" fill="url(#vx-s-inner)" className="vx-s-veil5" strokeOpacity="0.45" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M100 33 L49 50.5 V97 C49 129.5 71 151.5 100 163.5 Z" className="vx-f-veil7" fillOpacity="0.12" />
          <path d="M72 124 L100 98 L128 124" fill="none" stroke="url(#vx-s-mark)" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M72 146 L100 120 L128 146" fill="none" className="vx-s-veil3" strokeOpacity="0.5" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M100 56 C101.6 66.5 104.5 69.4 115 71 C104.5 72.6 101.6 75.5 100 86 C98.4 75.5 95.5 72.6 85 71 C95.5 69.4 98.4 66.5 100 56 Z" className="vx-f-surface" />
        </symbol>

        <symbol id="vx-b-fondateur" viewBox="0 0 200 200">
          <circle cx="100" cy="106" r="90" className="vx-f-ink" />
          <circle cx="100" cy="100" r="88" fill="none" stroke="url(#vx-g-edge)" strokeWidth="10" strokeDasharray="3 2.25" />
          <circle cx="100" cy="100" r="83" fill="url(#vx-g-base)" />
          <circle cx="100" cy="100" r="76" fill="none" className="vx-s-surface" strokeOpacity="0.75" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="0.1 7.86" />
          <circle cx="100" cy="100" r="69" fill="none" className="vx-s-link-hover" strokeOpacity="0.55" strokeWidth="2" />
          <circle cx="100" cy="100" r="67" fill="url(#vx-g-field)" />
          <circle cx="100" cy="100" r="67" fill="none" className="vx-s-veil3" strokeOpacity="0.6" strokeWidth="1" />
          <text className="vx-badge-text vx-f-ink" fontSize="14" fontWeight="600" letterSpacing="1.2"><textPath href="#vx-g-arc" startOffset="50%" textAnchor="middle">{BADGE_TEXT[lang].info.fondateur.name}</textPath></text>
          <text x="100" y="88" textAnchor="middle" className="vx-badge-text vx-f-veil1" fontSize="12" fontWeight="600" letterSpacing="0.5">{BADGE_TEXT[lang].number}</text>
          <path d="M100 140 L104 146 L100 152 L96 146 Z" className="vx-f-veil3" fillOpacity="0.6" />
          <path d="M48 62 C60 44 80 34 100 33" fill="none" className="vx-s-surface" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
        </symbol>
      </defs>
    </svg>
  )
}

export function BadgeIcon({ badge, size = 30 }: { badge: AccountBadge; size?: number }) {
  const number = badge.number ? String(badge.number).padStart(3, '0') : ''
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true" className="vx-badge-art">
      <use href={`#vx-b-${badge.id}`} />
      {badge.id === 'fondateur' && (
        <>
          <text x="101.5" y="129.5" textAnchor="middle" className="vx-badge-text vx-f-ink" fontSize="42" fontWeight="600" letterSpacing="-1">{number}</text>
          <text x="100" y="128" textAnchor="middle" className="vx-badge-text" fill="url(#vx-g-text)" fontSize="42" fontWeight="600" letterSpacing="-1">{number}</text>
        </>
      )}
    </svg>
  )
}

export function BadgeRow({ badges, lang: langProp }: { badges: AccountBadge[]; lang?: Lang }) {
  const [storedLang] = useLang()
  const lang = langProp ?? storedLang
  if (badges.length === 0) return null
  return (
    <div className="vx-badge-row">
      <span className="vx-badge-row__label">{BADGE_TEXT[lang].row}</span>
      {badges.map(badge => {
        const title = badgeTitle(badge, lang)
        return (
          <button key={badge.id} type="button" className="vx-badge" aria-label={`${title.name}, ${title.detail}`}>
            <BadgeIcon badge={badge} />
            <span className="vx-badge-tip" role="tooltip">{title.name}<span>{title.detail}</span></span>
          </button>
        )
      })}
    </div>
  )
}
