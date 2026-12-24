import type { Lang } from '@/lib/translations'

type LocalizedRoute = { fr: string; en: string; followsPreference?: true }

export const LOCALIZED_ROUTES: ReadonlyArray<LocalizedRoute> = [
  { fr: '/email-jetable', en: '/en/disposable-email' },
  { fr: '/temp-mail', en: '/en/temp-mail' },
  { fr: '/alias-email-anonyme', en: '/en/anonymous-email-alias' },
  { fr: '/adresse-mail-piratee', en: '/en/hacked-email-address' },
  { fr: '/mot-de-passe-compromis', en: '/en/compromised-password' },
  { fr: '/transparence', en: '/en/transparency' },
  { fr: '/faits-verifies', en: '/en/verified-facts' },
  { fr: '/feuille-de-route', en: '/en/roadmap' },
  { fr: '/kit-media', en: '/en/media-kit' },
  { fr: '/comparatif/meilleurs-alias-email', en: '/en/comparison/best-email-alias' },
  { fr: '/comparatif/alternative-simplelogin', en: '/en/comparison/simplelogin-alternative' },
  { fr: '/politique-anti-abus', en: '/en/anti-abuse-policy' },
  { fr: '/moyens-de-paiement', en: '/en/payment-methods' },
  { fr: '/blog', en: '/en/blog' },
  { fr: '/pricing', en: '/en/pricing', followsPreference: true },
  { fr: '/securite', en: '/en/security', followsPreference: true },
  { fr: '/faq', en: '/en/faq', followsPreference: true },
  { fr: '/a-propos', en: '/en/about', followsPreference: true },
  { fr: '/contact', en: '/en/contact', followsPreference: true },
  { fr: '/beta', en: '/en/beta', followsPreference: true },
  { fr: '/pas-encore-decide', en: '/en/not-decided-yet', followsPreference: true },
  { fr: '/confidentialite', en: '/en/privacy', followsPreference: true },
  { fr: '/conditions-utilisation', en: '/en/terms', followsPreference: true },
  { fr: '/mentions-legales', en: '/en/legal-notice', followsPreference: true },
  { fr: '/retractation', en: '/en/withdrawal', followsPreference: true },
  { fr: '/resiliation', en: '/en/cancellation', followsPreference: true },
]

function normalize(path: string): string {
  const clean = path.split(/[?#]/)[0] || '/'
  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean
}

export function routeLang(path: string): Lang | null {
  const clean = normalize(path)
  if (clean === '/en' || clean.startsWith('/en/')) return 'en'
  if (LOCALIZED_ROUTES.some(r => r.fr === clean && !r.followsPreference) || clean.startsWith('/blog/')) return 'fr'
  return null
}

export function counterpartRoute(path: string, target: Lang): string | null {
  const clean = normalize(path)
  const entry = LOCALIZED_ROUTES.find(r => r.fr === clean || r.en === clean)
  if (!entry) return null
  return entry[target]
}

export function switchTarget(path: string, target: Lang, alternateHref?: string | null): string | null {
  if (normalize(path) === '/') return target === 'en' ? '/en' : null
  if (LOCALIZED_ROUTES.some(r => r.fr === normalize(path) && r.followsPreference)) return target === 'en' ? counterpartRoute(path, 'en') : null
  const current = routeLang(path)
  if (current === null || current === target) return null
  if (alternateHref) return alternateHref
  const counterpart = counterpartRoute(path, target)
  if (counterpart) return counterpart
  if (/^\/(en\/)?blog\/[^/]+$/.test(normalize(path))) return target === 'en' ? '/en/blog' : '/blog'
  return '/'
}

export function localizedHref(href: string, lang: Lang): string {
  const match = /^([^?#]*)(.*)$/.exec(href)
  if (!match || !match[1]) return href
  const path = normalize(match[1])
  if (path === '/' || path === '/en') return `${lang === 'en' ? '/en' : '/'}${match[2]}`
  const entry = LOCALIZED_ROUTES.find(r => r.fr === path || r.en === path)
  if (!entry) return href
  return `${entry[lang]}${match[2]}`
}
