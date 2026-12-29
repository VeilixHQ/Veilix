import type { Metadata } from 'next'
import type { Lang } from '@/lib/translations'
import { localizedHref } from '@/lib/i18n-routes'
import { IN_LANGUAGE, OG_LOCALE, SITE_URL, languageAlternates } from '@/lib/seo'
import { plainText } from '@/lib/markdown-text'

type PageCopy = { title: string; description: string }

const SITE_PAGES = {
  '/pricing': {
    fr: { title: 'Tarifs\u00a0: alias email à 36\u00a0€ par an, essai 14 jours', description: 'Tarifs de Veilix\u00a0: offre Pro à 36\u00a0€ par an (3\u00a0€ par mois) ou 4,50\u00a0€ par mois, Pack de lancement à 49 € par an, alias illimités. Essai gratuit de 14 jours avec Pro.' },
    en: { title: 'Pricing: email aliases at €36 per year, 14-day trial', description: 'Veilix pricing: Pro plan at €36 per year (€3 per month) or €4.50 per month, Launch pack at €49 per year with unlimited aliases. 14-day free trial with Pro.' },
  },
  '/securite': {
    fr: { title: 'Sécurité des alias email\u00a0: chiffrement et clé', description: 'Comment Veilix protège vos données\u00a0: adresses chiffrées en AES-256, clé créée dans votre navigateur, aucun cookie de suivi, Open Source et serveurs en Europe.' },
    en: { title: 'Email alias security: encryption and key', description: 'How Veilix protects your data: addresses encrypted with AES-256, key created in your browser, no tracking cookies, Open Source and servers in Europe.' },
  },
  '/faq': {
    fr: { title: 'Questions fréquentes sur les alias email', description: 'Tout savoir sur les alias email Veilix\u00a0: fonctionnement, réponse depuis un alias, clé de récupération, confidentialité, tarifs et essai gratuit.' },
    en: { title: 'Frequently asked questions about email aliases', description: 'All about Veilix email aliases: how they work, replying from an alias, recovery key, privacy, pricing and free trial.' },
  },
  '/a-propos': {
    fr: { title: 'À propos du service d’alias email', description: 'Pourquoi Veilix existe\u00a0: rendre la protection de votre adresse email simple, transparente et accessible à tous.' },
    en: { title: 'About the email alias service', description: 'Why Veilix exists: to make protecting your email address simple, transparent and accessible to everyone.' },
  },
  '/contact': {
    fr: { title: 'Contact\u00a0: assistance, sécurité et partenariats', description: 'Contactez Veilix\u00a0: assistance, sécurité, questions juridiques et RGPD, ou partenariats.' },
    en: { title: 'Contact: support, security and partnerships', description: 'Contact Veilix: support, security, legal and GDPR questions, or partnerships.' },
  },
  '/beta': {
    fr: { title: 'Liste d’attente\u00a0: bêta publique le 5 janvier 2027', description: 'Veilix, service d’alias email Open Source hébergé en Europe, ouvre à tous le 5 janvier 2027\u00a0: bêta publique, 14 jours d’essai. Inscrivez-vous pour être prévenu.' },
    en: { title: 'Waitlist: public beta on 5 January 2027', description: 'Veilix, the Open Source email alias service hosted in Europe, opens to everyone on 5 January 2027: public beta, 14-day trial. Sign up to be notified.' },
  },
  '/pas-encore-decide': {
    fr: { title: 'Pas encore décidé\u00a0?', description: 'Trois messages en dix jours pour comprendre Veilix, puis votre adresse est effacée.' },
    en: { title: 'Not decided yet?', description: 'Three messages over ten days to understand Veilix, then your address is erased.' },
  },
  '/confidentialite': {
    fr: { title: 'Politique de confidentialité', description: 'Quelles données Veilix traite, pourquoi, où elles sont hébergées et comment exercer vos droits RGPD.' },
    en: { title: 'Privacy policy: your data and GDPR rights', description: 'What data Veilix processes, why, where it is hosted and how to exercise your GDPR rights.' },
  },
  '/conditions-utilisation': {
    fr: { title: 'Conditions d’utilisation', description: 'Conditions générales d’utilisation et de vente du service d’alias email Veilix.' },
    en: { title: 'Terms of use and terms of sale', description: 'Terms of use and terms of sale of the Veilix email alias service, including the beta terms.' },
  },
  '/mentions-legales': {
    fr: { title: 'Mentions légales', description: 'Mentions légales du site veilix.fr\u00a0: éditeur, hébergeurs et propriété intellectuelle.' },
    en: { title: 'Legal notice: publisher and hosting', description: 'Legal notice of the veilix.fr website: publisher, hosting providers and intellectual property.' },
  },
  '/retractation': {
    fr: { title: 'Rétractation\u00a0: exercer votre droit en ligne', description: 'Exercez en ligne votre droit de rétractation sur un abonnement Veilix\u00a0: résiliation immédiate, remboursement intégral et accusé de réception par e-mail.' },
    en: { title: 'Withdrawal: exercise your right online', description: 'Exercise your right of withdrawal from a Veilix subscription online: immediate cancellation, full refund and acknowledgement by email.' },
  },
  '/resiliation': {
    fr: { title: 'Résiliation\u00a0: arrêter votre abonnement en ligne', description: 'Résiliez votre abonnement Veilix en ligne, même sans votre clé\u00a0: sans frais, avec effet à la fin de la période déjà payée et confirmation par e-mail.' },
    en: { title: 'Cancellation: end your subscription online', description: 'Cancel your Veilix subscription online, even without your key: free of charge, effective at the end of the period already paid and confirmed by email.' },
  },
} satisfies Record<string, Record<Lang, PageCopy>>

export type SitePage = keyof typeof SITE_PAGES

export const SITE_PAGE_TITLES: ReadonlyArray<Record<Lang, string>> = Object.values(SITE_PAGES).map(({ fr, en }) => ({ fr: `${fr.title} | Veilix`, en: `${en.title} | Veilix` }))

export function sitePageMetadata(page: SitePage, lang: Lang): Metadata {
  const { description } = SITE_PAGES[page][lang]
  const title = `${SITE_PAGES[page][lang].title} | Veilix`
  const url = localizedHref(page, lang)
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url, languages: languageAlternates(page) },
    openGraph: { type: 'website', url, siteName: 'Veilix', locale: OG_LOCALE[lang], title, description, images: [{ url: '/opengraph-image.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/twitter-image.png'] },
  }
}

export function faqJsonLd(items: readonly { q: string; a: string }[], lang: Lang) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: IN_LANGUAGE[lang],
    mainEntity: items.map(item => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: plainText(item.a) } })),
  }
}

const ABOUT_NAME: Record<Lang, string> = { fr: 'À propos de Veilix', en: 'About Veilix' }

export function aboutJsonLd(lang: Lang) {
  const url = `${SITE_URL}${localizedHref('/a-propos', lang)}`
  return {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    '@id': `${url}#webpage`,
    url,
    name: ABOUT_NAME[lang],
    inLanguage: IN_LANGUAGE[lang],
    isPartOf: { '@id': `${SITE_URL}/#website` },
    about: { '@id': `${SITE_URL}/#organization` },
    mainEntity: { '@id': `${SITE_URL}/#organization` },
  }
}
