import type { Lang } from '@/lib/translations'

export type CtaTarget = 'start' | '/pricing' | '/#fonctionnement' | '/alias-email-anonyme'
export type CtaText = { title: string; text: string; label?: string; target: CtaTarget }

export const PAGE_CTA: Record<string, Record<Lang, CtaText>> = {
  '/comparatif/meilleurs-alias-email': {
    fr: { title: 'Vous hésitez encore\u00a0?', text: 'Si vous voulez un service gratuit, SimpleLogin ou DuckDuckGo conviennent. Si vous voulez un service français, sans mot de passe et au code public, essayez Veilix.', target: 'start' },
    en: { title: 'Still undecided?', text: 'If you want a free service, SimpleLogin or DuckDuckGo are good choices. If you want a French service, with no password and public code, try Veilix.', target: 'start' },
  },
  '/comparatif/alternative-simplelogin': {
    fr: { title: 'Le plus simple est d’essayer', text: 'Gardez SimpleLogin, créez vos prochains alias dans Veilix et comparez pendant 14 jours. Moyen de paiement requis, rien n’est débité avant la fin.', target: 'start' },
    en: { title: 'The simplest way is to try', text: 'Keep SimpleLogin, create your next aliases in Veilix and compare for 14 days. Payment method required, nothing charged before the end.', target: 'start' },
  },
  '/adresse-mail-piratee': {
    fr: { title: 'Et maintenant\u00a0?', text: 'Une adresse qui a fuité ne se reprend pas. La prochaine peut être remplaçable\u00a0: donnez à chaque site la sienne.', label: 'Voir comment ça marche', target: '/#fonctionnement' },
    en: { title: 'What next?', text: 'An address that has leaked cannot be taken back. The next one can be replaceable: give each site its own.', label: 'See how it works', target: '/#fonctionnement' },
  },
  '/mot-de-passe-compromis': {
    fr: { title: 'Il reste l’adresse', text: 'Vous avez changé le mot de passe. Votre adresse, elle, est encore la même partout.', label: 'Donner une adresse par site', target: '/#fonctionnement' },
    en: { title: 'The address remains', text: 'You have changed the password. Your address is still the same everywhere.', label: 'Give each site its own address', target: '/#fonctionnement' },
  },
  '/temp-mail': {
    fr: { title: 'Et pour les comptes que vous gardez\u00a0?', text: 'Une adresse temporaire disparaît avec vos messages. Un alias continue de recevoir tant que votre abonnement est actif, et vous le coupez quand vous voulez.', label: 'Voir la différence', target: '/#fonctionnement' },
    en: { title: 'What about the accounts you keep?', text: 'A temporary address disappears with your messages. An alias keeps receiving while your subscription is active, and you switch it off whenever you want.', label: 'See the difference', target: '/#fonctionnement' },
  },
  '/email-jetable': {
    fr: { title: 'Un alias pour ce qui dure', text: 'Livraison, facture, mot de passe oublié\u00a0: un alias continue de recevoir quand une adresse jetable a disparu.', label: 'Voir comment ça marche', target: '/#fonctionnement' },
    en: { title: 'An alias for what lasts', text: 'Deliveries, invoices, forgotten passwords: an alias keeps receiving when a disposable address is gone.', label: 'See how it works', target: '/#fonctionnement' },
  },
  '/alias-email-anonyme': {
    fr: { title: 'Créez votre premier alias', text: '14 jours pour essayer le Pro, puis 36\u00a0€ par an ou 4,50\u00a0€ par mois. Moyen de paiement requis, rien n’est débité avant la fin de l’essai.', target: 'start' },
    en: { title: 'Create your first alias', text: '14 days to try Pro, then €36 a year or €4.50 a month. Payment method required, nothing charged before the trial ends.', target: 'start' },
  },
  '/transparence': {
    fr: { title: 'Vous avez lu nos limites', text: 'Si elles vous conviennent, l’essai dure 14 jours.', label: 'Voir les offres', target: '/pricing' },
    en: { title: 'You have read our limits', text: 'If they suit you, the trial lasts 14 days.', label: 'See the plans', target: '/pricing' },
  },
  '/securite': {
    fr: { title: 'Vous avez lu nos limites', text: 'Si elles vous conviennent, l’essai dure 14 jours.', label: 'Voir les offres', target: '/pricing' },
    en: { title: 'You have read our limits', text: 'If they suit you, the trial lasts 14 days.', label: 'See the plans', target: '/pricing' },
  },
  '/faq': {
    fr: { title: 'Vous avez vos réponses\u00a0?', text: 'Comparez les deux offres. L’essai du Pro dure 14 jours.', label: 'Voir les offres', target: '/pricing' },
    en: { title: 'Got your answers?', text: 'Compare the two plans. The Pro trial lasts 14 days.', label: 'See the plans', target: '/pricing' },
  },
}
