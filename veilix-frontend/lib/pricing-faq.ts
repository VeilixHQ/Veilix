export const FAQS: Record<'fr' | 'en', { q: string; a: string }[]> = {
  fr: [
    {
      q: "Comment fonctionne l'essai de 14 jours ?",
      a: "Vous choisissez un plan et vous enregistrez un moyen de paiement, rien n'est débité pendant 14 jours.\nÀ la fin de l'essai, l'abonnement démarre automatiquement, sauf si vous l'avez annulé avant.",
    },
    {
      q: 'Pourquoi un moyen de paiement est-il requis pour l\'essai ?',
      a: "Cela évite les comptes automatisés et protège le service pour les vrais utilisateurs. Le paiement est traité par Stripe : Veilix ne voit pas et ne conserve pas votre numéro de carte.",
    },
    {
      q: 'Quelle différence entre le plan Pro et le Pack de lancement ?',
      a: "Le Pro inclut 100 alias, la réponse depuis l'alias, les pièces jointes, les tags, 3 boîtes de destination et le blocage d'expéditeurs. Le Pack reprend tout le Pro et ajoute les alias illimités, l'alerte de fuite en temps réel, l'API, le chiffrement PGP, 10 boîtes de destination, un support prioritaire sous 24 h et l'accès anticipé aux nouveautés. Les domaines personnalisés (jusqu'à 3) et le catch-all seront bientôt disponibles.",
    },
    {
      q: 'Que signifie « prix garanti » ?',
      a: "Le Pack de lancement est facturé 82,80 € par an, uniquement en formule annuelle.\nCe tarif ne change pas tant que votre abonnement reste actif, même si les prix augmentent ensuite.",
    },
    {
      q: 'Combien de packs sont disponibles ?',
      a: "L'offre est limitée à 100 exemplaires, numérotés de 1 à 100. Les Packs offerts aux testeurs de la bêta privée font partie de ces 100 exemplaires. Le compteur affiché sur la carte du Pack montre en temps réel le nombre de places restantes. Une fois les 100 packs réservés, l'offre n'est plus disponible.",
    },
    {
      q: 'Puis-je annuler mon abonnement ?',
      a: "Oui, à tout moment depuis la gestion de votre abonnement, que ce soit le Pro (mensuel ou annuel) ou le Pack de lancement. Si vous annulez pendant l'essai de 14 jours, rien n'est débité.",
    },
  ],
  en: [
    {
      q: 'How does the 14-day trial work?',
      a: 'You pick a plan and add a payment method. Nothing is charged for 14 days.\nWhen the trial ends, your subscription starts automatically unless you cancelled before.',
    },
    {
      q: 'Why is a payment method required for the trial?',
      a: 'It prevents automated accounts and protects the service for real users. Payments are processed by Stripe: Veilix does not see or store your card number.',
    },
    {
      q: 'What is the difference between Pro and the Launch pack?',
      a: 'Pro includes 100 aliases, replying from the alias, attachments, tags, 3 destination mailboxes and sender blocking. The Launch pack includes everything in Pro and adds unlimited aliases, real-time breach alerts, the API, PGP encryption, 10 destination mailboxes, priority support within 24 h and early access to new features. Custom domains (up to 3) and catch-all are coming soon.',
    },
    {
      q: 'What does "price locked" mean?',
      a: 'The Launch pack costs €82.80 per year, yearly billing only.\nThis price does not change as long as your subscription stays active, even if prices go up later.',
    },
    {
      q: 'How many packs are available?',
      a: 'The offer is limited to 100 numbered copies. Packs given to our private beta testers are part of these 100 copies. The counter on the pack card shows in real time how many are left. Once all 100 packs are reserved, the offer is no longer available.',
    },
    {
      q: 'Can I cancel my subscription?',
      a: 'Yes, at any time from your subscription settings, for Pro (monthly or yearly) or the Launch pack. If you cancel during the 14-day trial, nothing is charged.',
    },
  ],
}
