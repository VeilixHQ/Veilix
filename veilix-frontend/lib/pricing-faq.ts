export const FAQS: Record<'fr' | 'en', { q: string; a: string }[]> = {
  fr: [
    {
      q: 'Comment fonctionne l’essai de 14 jours\u00a0?',
      a: "Vous choisissez une offre et vous enregistrez un moyen de paiement chez Stripe\u00a0: rien n’est débité pendant 14 jours.\nÀ la fin de l’essai, l’abonnement démarre automatiquement, sauf si vous l’avez résilié avant, en ligne et en quelques clics.",
    },
    {
      q: "Pourquoi un moyen de paiement est-il requis pour l’essai\u00a0?",
      a: "Cela limite les comptes créés en masse pour envoyer du spam, ce qui protège la réputation des alias de tous les utilisateurs. Votre carte et votre e-mail de facturation restent chez Stripe\u00a0: Veilix n’en conserve aucun, seulement un identifiant client qui relie l’abonnement à votre clé.",
    },
    {
      q: 'Quelle différence entre le plan Pro et le Pack de lancement\u00a0?',
      a: "Le Pro couvre l’usage courant\u00a0: 100 alias actifs, les alias désactivés ne comptent pas, et 3 boîtes de réception. Le Pack ajoute les alias illimités, 10 boîtes de réception, le chiffrement PGP, l’API, le signalement des expéditeurs inhabituels, les domaines personnalisés (jusqu’à 3) et le catch-all.\nLe Pack coûte 49 € par an, et ce prix ne change pas tant que votre abonnement reste actif. Il est limité à 100 exemplaires, ceux offerts aux testeurs de la bêta privée compris\u00a0: ensuite, seul le Pro reste proposé.",
    },
    {
      q: 'Pourquoi Veilix est-il payant\u00a0?',
      a: "Les abonnements sont notre seule source de revenus\u00a0: ni publicité, ni revente de données, vos alias ne sont pas un produit.\nLe code de Veilix est public, sous licence AGPL-3.0, pour que chacun puisse vérifier ce que fait le service. Vos e-mails sont relayés depuis des serveurs en Europe, jamais archivés.",
    },
    {
      q: 'Puis-je résilier ou être remboursé\u00a0?',
      a: "Oui. Vous résiliez à tout moment depuis Paramètres, Abonnement, puis «\u00a0Gérer mon abonnement\u00a0». Pendant l’essai, rien n’est débité.\nVous avez ensuite 14 jours après la fin de l’essai pour demander un remboursement intégral, sans justification, en ligne, avec le lien «\u00a0Renoncer au contrat ici\u00a0» en bas de chaque page.",
    },
  ],
  en: [
    {
      q: 'How does the 14-day trial work?',
      a: 'You pick a plan and add a payment method with Stripe: nothing is charged for 14 days.\nWhen the trial ends, your subscription starts automatically unless you cancelled before, online in a few clicks.',
    },
    {
      q: 'Why is a payment method required for the trial?',
      a: 'It limits accounts created in bulk to send spam, which protects the reputation of everyone’s aliases. Your card and billing email stay with Stripe: Veilix keeps neither, only a customer ID that links the subscription to your key.',
    },
    {
      q: 'What is the difference between Pro and the Launch pack?',
      a: 'Pro covers everyday use: 100 active aliases, disabled aliases do not count, and 3 inboxes. The Launch pack adds unlimited aliases, 10 inboxes, PGP encryption, the API, unusual sender flags, custom domains (up to 3) and catch-all.\nThe Launch pack costs €49 per year, and this price does not change as long as your subscription stays active. It is limited to 100 copies, including those given to private beta testers: after that, only Pro remains available.',
    },
    {
      q: 'Why is Veilix paid?',
      a: 'Subscriptions are our only source of revenue: no ads, no data resale, your aliases are not the product.\nVeilix source code is public under the AGPL-3.0 licence, so anyone can check what the service does. Your emails are relayed from servers in Europe, never archived.',
    },
    {
      q: 'Can I cancel or get a refund?',
      a: 'Yes. You can cancel at any time from Settings, Subscription, then "Manage my subscription". Nothing is charged during the trial.\nYou then have 14 days after the trial ends to ask for a full refund, without giving a reason, online, with the “Withdraw from contract here” link at the bottom of every page.',
    },
  ],
}
