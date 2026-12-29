import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'

const en = (href: string) => localizedHref(href, 'en')

export const PAIEMENT_PATH = '/moyens-de-paiement'
export const PAIEMENT_UPDATED = '2026-12-22'

export type PaymentBrand = { id: string; name: string }

export const CARD_BRANDS: PaymentBrand[] = [
  { id: 'visa', name: 'Visa' },
  { id: 'mastercard', name: 'Mastercard' },
  { id: 'amex', name: 'American Express' },
  { id: 'discover', name: 'Discover' },
  { id: 'jcb', name: 'JCB' },
  { id: 'diners', name: 'Diners Club' },
  { id: 'unionpay', name: 'UnionPay' },
]

export const WALLETS: PaymentBrand[] = [
  { id: 'applepay', name: 'Apple Pay' },
  { id: 'googlepay', name: 'Google Pay' },
]

export const FOOTER_BRANDS: PaymentBrand[] = [CARD_BRANDS[0], CARD_BRANDS[1], CARD_BRANDS[2], WALLETS[0], WALLETS[1]]

export function brandSrc(id: string) {
  return `/paiement/${id}.svg`
}

const fr = {
  meta: { title: 'Moyens de paiement acceptés | Veilix', description: "Visa, Mastercard, American Express, Apple Pay, Google Pay et autres\u00a0: les moyens de paiement acceptés par Veilix et le déroulé d’un paiement par Stripe." },
  articleTitle: 'Moyens de paiement acceptés par Veilix',
  breadcrumb: 'Moyens de paiement',
  h1: 'Moyens de paiement acceptés',
  lead: 'Veilix accepte les principales cartes bancaires, Apple Pay et Google Pay. Le paiement passe par Stripe\u00a0: votre numéro de carte ne transite jamais par nos serveurs.',
  cards: {
    title: 'Cartes bancaires',
    intro: 'Cartes de crédit, de débit et prépayées des réseaux suivants\u00a0:',
    note: 'Une carte CB française fonctionne aussi\u00a0: elle est acceptée par le réseau Visa ou Mastercard qu’elle porte.',
  },
  wallets: {
    title: 'Portefeuilles mobiles',
    intro: 'Payez en un geste, sans saisir votre carte\u00a0:',
    applepay: 'Apple Pay, sur iPhone, iPad et Mac.',
    googlepay: 'Google Pay, sur Android et dans Chrome.',
    note: 'Le bouton n’apparaît que si votre appareil et votre navigateur le permettent.',
  },
  how: {
    title: 'Comment se passe le paiement',
    body: (
      <>
        <ol>
          <li>Vous choisissez une offre sur la page <Link href="/pricing">Tarifs</Link>.</li>
          <li>Vous payez sur Veilix, dans un formulaire sécurisé fourni par <strong>Stripe</strong>, notre prestataire de paiement.</li>
          <li>Votre banque peut vous demander une confirmation (3-D Secure), dans son application ou par SMS.</li>
          <li>Votre abonnement est actif et vous ouvrez votre espace.</li>
        </ol>
        <p>Les prix sont affichés en euros, toutes taxes comprises. Pendant l’<strong>essai de 14 jours</strong> du plan Pro, un moyen de paiement est demandé mais rien n’est débité avant la fin de l’essai. Le Pack de lancement est payé dès l’abonnement.</p>
      </>
    ),
  },
  security: {
    title: 'Sécurité de vos données de paiement',
    body: (
      <>
        <p>Veilix ne voit ni ne conserve votre numéro de carte. Il est saisi dans un formulaire de Stripe, certifié PCI DSS au plus haut niveau. Pour ce paiement, Veilix conserve vos identifiants client et d’abonnement Stripe, l’état et les dates de l’abonnement.</p>
        <p>Pour la liste complète de ce que Veilix conserve, consultez la page <Link href="/transparence">Transparence</Link>.</p>
      </>
    ),
  },
  manage: {
    title: 'Changer de carte, factures et résiliation',
    body: (
      <>
        <p>Dans Paramètres, Abonnement, « Gérer mon abonnement » ouvre l’espace sécurisé de Stripe. Vous pouvez y changer de moyen de paiement, télécharger vos factures ou résilier. « Résilier mon abonnement », juste à côté, mène directement à la résiliation. Sans votre clé, passez par la page <Link href="/resiliation">Résilier votre contrat</Link>.</p>
        <p>Vous pouvez demander un remboursement intégral, sans justification, jusqu’à 14 jours après l’abonnement, en ligne depuis la page <Link href="/retractation">Renoncer au contrat</Link>. Avec le plan Pro, ces 14 jours sont ceux de l’essai&nbsp;: résiliez avant la fin et rien n’est débité.</p>
      </>
    ),
  },
  notAccepted: {
    title: 'Moyens non acceptés',
    body: <p>Veilix n’accepte pas, pour l’instant, PayPal, le virement bancaire, le prélèvement SEPA, les cryptomonnaies ni les chèques.</p>,
  },
  faqSection: { title: 'Questions fréquentes' },
  faq: [
    { q: 'Veilix voit-il mon numéro de carte\u00a0?', a: 'Non. Le numéro est saisi dans un formulaire fourni par Stripe et n’arrive jamais sur les serveurs de Veilix.' },
    { q: 'Pourquoi un moyen de paiement est-il demandé pour l’essai Pro\u00a0?', a: 'Pour que l’abonnement démarre sans interruption à la fin des 14 jours. Rien n’est débité pendant l’essai, et vous pouvez résilier avant la fin.' },
    { q: 'Puis-je payer avec une carte émise hors de France\u00a0?', a: 'Oui, si elle appartient à l’un des réseaux acceptés. Le prix reste fixé en euros\u00a0; votre banque peut appliquer des frais de change.' },
    { q: 'Comment changer de carte\u00a0?', a: 'Dans Paramètres, Abonnement, ouvrez «\u00a0Gérer mon abonnement\u00a0», puis modifiez le moyen de paiement dans l’espace sécurisé de Stripe.' },
  ],
}

const enContent: typeof fr = {
  meta: { title: 'Accepted payment methods | Veilix', description: 'Visa, Mastercard, American Express, Apple Pay, Google Pay and more: the payment methods Veilix accepts and how a payment through Stripe works.' },
  articleTitle: 'Payment methods accepted by Veilix',
  breadcrumb: 'Payment methods',
  h1: 'Accepted payment methods',
  lead: 'Veilix accepts the main payment cards, Apple Pay and Google Pay. Payment goes through Stripe: your card number never passes through our servers.',
  cards: {
    title: 'Payment cards',
    intro: 'Credit, debit and prepaid cards from these networks:',
    note: 'A French CB card works too: it is accepted through the Visa or Mastercard network it carries.',
  },
  wallets: {
    title: 'Mobile wallets',
    intro: 'Pay in one gesture, without typing your card:',
    applepay: 'Apple Pay, on iPhone, iPad and Mac.',
    googlepay: 'Google Pay, on Android and in Chrome.',
    note: 'The button only appears if your device and browser support it.',
  },
  how: {
    title: 'How payment works',
    body: (
      <>
        <ol>
          <li>You choose a plan on the <Link href={en('/pricing')}>Pricing</Link> page.</li>
          <li>You pay on Veilix, in a secure form provided by <strong>Stripe</strong>, our payment provider.</li>
          <li>Your bank may ask you to confirm (3-D Secure), in its app or by text message.</li>
          <li>Your subscription is active and you open your space.</li>
        </ol>
        <p>Prices are shown in euros, all taxes included. During the <strong>14-day trial</strong> of the Pro plan, a payment method is required but nothing is charged before the trial ends. The Launch pack is paid as soon as you subscribe.</p>
      </>
    ),
  },
  security: {
    title: 'Security of your payment details',
    body: (
      <>
        <p>Veilix never sees or stores your card number. It is entered in a form from Stripe, certified PCI DSS at the highest level. For this payment, Veilix keeps your Stripe customer and subscription identifiers, and the status and dates of the subscription.</p>
        <p>For the full list of what Veilix keeps, see the <Link href={en('/transparence')}>Transparency</Link> page.</p>
      </>
    ),
  },
  manage: {
    title: 'Changing card, invoices and cancellation',
    body: (
      <>
        <p>In Settings, Subscription, “Manage my subscription” opens Stripe’s secure area. There you can change your payment method, download your invoices or cancel. “Cancel my subscription”, right next to it, takes you straight to cancellation. Without your key, use the <Link href={en('/resiliation')}>Cancel your contract</Link> page.</p>
        <p>You can ask for a full refund, with no reason needed, up to 14 days after you subscribe, online from the <Link href={en('/retractation')}>Withdraw from the contract</Link> page. With Pro, these 14 days are those of the trial: cancel before it ends and nothing is charged.</p>
      </>
    ),
  },
  notAccepted: {
    title: 'Methods not accepted',
    body: <p>For now, Veilix does not accept PayPal, bank transfer, SEPA direct debit, cryptocurrencies or cheques.</p>,
  },
  faqSection: { title: 'Frequently asked questions' },
  faq: [
    { q: 'Does Veilix see my card number?', a: 'No. The number is entered in a form provided by Stripe and never reaches Veilix’s servers.' },
    { q: 'Why is a payment method required for the Pro trial?', a: 'So that your subscription starts without interruption at the end of the 14 days. Nothing is charged during the trial, and you can cancel before it ends.' },
    { q: 'Can I pay with a card issued outside France?', a: 'Yes, if it belongs to one of the accepted networks. The price stays in euros; your bank may charge currency conversion fees.' },
    { q: 'How do I change my card?', a: 'In Settings, Subscription, open “Manage my subscription”, then change the payment method in Stripe’s secure area.' },
  ],
}

export const MOYENS_PAIEMENT = { fr, en: enContent }
