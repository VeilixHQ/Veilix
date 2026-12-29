import { LIEN_CHROME, LIEN_FIREFOX } from '@/components/extension/navigateur'
import type { BillingInterval, BillingPlan } from '@/lib/api'
import type { Lang } from '@/lib/translations'

export type OffreId = 'pack' | 'pro-annuel' | 'pro-mensuel'

const OFFRES: OffreId[] = ['pack', 'pro-annuel', 'pro-mensuel']

export function lireOffre(valeur: string | null): OffreId {
  return OFFRES.find(offre => offre === valeur) ?? 'pro-annuel'
}

export function offreDepuisInscription(plan: string | null, billing: string | null): OffreId {
  if (plan === 'pack') return 'pack'
  return billing === 'monthly' ? 'pro-mensuel' : 'pro-annuel'
}

export function planEtIntervalle(offre: OffreId): { plan: BillingPlan; interval: BillingInterval } {
  if (offre === 'pack') return { plan: 'pack', interval: 'yearly' }
  return { plan: 'pro', interval: offre === 'pro-mensuel' ? 'monthly' : 'yearly' }
}

export function offreDe(plan: BillingPlan, interval: BillingInterval): OffreId {
  if (plan === 'pack') return 'pack'
  return interval === 'monthly' ? 'pro-mensuel' : 'pro-annuel'
}

export function lienPaiement(offre: OffreId): string {
  return `/paiement?offre=${offre}`
}

export function lienInscription(offre: OffreId): string {
  if (offre === 'pack') return '/access?mode=new&plan=pack'
  return `/access?mode=new&plan=pro&billing=${offre === 'pro-mensuel' ? 'monthly' : 'yearly'}`
}

export const DOMAINES: Record<Lang, string> = {
  fr: "Domaines personnalisés (jusqu’à 3) et catch-all",
  en: 'Custom domains (up to 3) and catch-all',
}

const APPAREILS: Record<Lang, (nombre: number) => string> = {
  fr: nombre => `Extension ${LIEN_CHROME ? 'navigateur' : 'Firefox'} sur ${nombre} appareils`,
  en: nombre => `${LIEN_CHROME ? 'Browser' : 'Firefox'} extension on ${nombre} devices`,
}

const surExtension = (lang: Lang, nombre: number): string[] => LIEN_CHROME || LIEN_FIREFOX ? [APPAREILS[lang](nombre)] : []

export type Price = { price: string; period: string; sub: string; then: string }

export type PlanData = {
  name: string
  desc?: string
  lead?: string
  monthly?: Price
  yearly: Price
  features: string[]
  cta: string
  href: string
  highlight?: boolean
  planned?: string
}


export const PLANS: Record<'fr' | 'en', PlanData[]> = {
  fr: [
    {
      name: 'Pro',
      desc: 'Pour vos achats, vos abonnements et vos comptes du quotidien.',
      lead: 'Inclus\u00a0:',
      monthly: { price: '4,50 €', period: '/ mois', sub: 'Passez à l’annuel\u00a0: 36 € / an, 18 € économisés', then: 'puis 4,50 € par mois' },
      yearly: { price: '36 €', period: '/ an', sub: 'soit 3 € / mois, 18 € de moins qu’en mensuel', then: 'puis 36 € par an' },
      features: [
        '100 alias actifs (les alias désactivés ne comptent pas)',
        '3 boîtes de réception',
        "Réponse depuis l’alias, pièces jointes incluses",
        "Liens dans l’e-mail pour bloquer l’expéditeur ou couper l’alias",
        ...surExtension('fr', 3),
      ],
      cta: 'Essayer Pro 14 jours',
      href: '/access?mode=new&plan=pro',
    },
    {
      name: 'Pack de lancement',
      desc: 'Pour ne jamais compter vos alias et utiliser votre propre nom de domaine. Limité à 100 exemplaires.',
      lead: 'Tout le plan Pro, plus\u00a0:',
      yearly: { price: '49 €', period: '/ an', sub: 'soit 4,08 € / mois', then: 'puis 49 € par an' },
      features: [
        'Alias illimités',
        '10 boîtes de réception',
        'Chiffrement PGP des e-mails transférés',
        ...surExtension('fr', 10),
        "API et clés d’accès",
        'Signalement des expéditeurs inhabituels',
        'Réponse prioritaire au support',
        DOMAINES.fr,
        "Prix garanti tant que l’abonnement est actif",
      ],
      cta: 'Prendre un des 100 packs',
      href: '/access?mode=new&plan=pack',
      highlight: true,
    },
  ],
  en: [
    {
      name: 'Pro',
      desc: 'For your shopping, subscriptions and everyday accounts.',
      lead: 'Included:',
      monthly: { price: '€4.50', period: '/ month', sub: 'Switch to yearly: €36 / year, save €18', then: 'then €4.50 per month' },
      yearly: { price: '€36', period: '/ year', sub: 'that is €3 / month, €18 less than monthly', then: 'then €36 per year' },
      features: [
        '100 active aliases (disabled aliases do not count)',
        '3 inboxes',
        'Reply from the alias, attachments included',
        'Links in the email to block the sender or switch off the alias',
        ...surExtension('en', 3),
      ],
      cta: 'Try Pro for 14 days',
      href: '/access?mode=new&plan=pro',
    },
    {
      name: 'Launch pack',
      desc: 'For unlimited aliases and your own domain name. Limited to 100 copies.',
      lead: 'Everything in Pro, plus:',
      yearly: { price: '€49', period: '/ year', sub: 'that is €4.08 / month', then: 'then €49 per year' },
      features: [
        'Unlimited aliases',
        '10 inboxes',
        'PGP encryption of forwarded emails',
        ...surExtension('en', 10),
        'API and access keys',
        'Unusual sender flags',
        'Priority support replies',
        DOMAINES.en,
        'Price locked while subscribed',
      ],
      cta: 'Get one of the 100 packs',
      href: '/access?mode=new&plan=pack',
      highlight: true,
    },
  ],
}

export function planDe(offre: OffreId, lang: Lang): PlanData {
  const plans = PLANS[lang] ?? PLANS.fr
  return offre === 'pack' ? plans[1] : plans[0]
}

export function avantages(offre: OffreId, lang: Lang, domaines: boolean): string[] {
  const liste = planDe(offre, lang).features
  return domaines ? liste : liste.filter(avantage => avantage !== DOMAINES[lang])
}

export function detailsOffre(offre: OffreId, lang: Lang): { plan: PlanData; prix: Price } {
  const plan = planDe(offre, lang)
  const prix = offre === 'pro-mensuel' && plan.monthly ? plan.monthly : plan.yearly
  return { plan, prix }
}
