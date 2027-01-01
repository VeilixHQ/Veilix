export const FAQS: Record<'fr' | 'en', { q: string; a: string }[]> = {
  fr: [
    {
      q: 'Comment fonctionne l’essai de 14 jours\u00a0?',
      a: "L’essai concerne le plan Pro. Vous enregistrez un moyen de paiement chez Stripe\u00a0: rien n’est débité pendant 14 jours.\nÀ la fin de l’essai, l’abonnement démarre automatiquement, sauf si vous l’avez résilié avant, en ligne et en quelques clics.\nL’essai est limité à une fois par carte\u00a0: avec une carte déjà utilisée pour un essai, l’abonnement est annulé sans débit.\nLe Pack de lancement n’a pas d’essai\u00a0: il est payé dès l’abonnement, ce qui vous attribue aussitôt l’un des 100 exemplaires, et vous avez 14 jours pour être remboursé.",
    },
    {
      q: "Pourquoi un moyen de paiement est-il requis pour l’essai\u00a0?",
      a: "Cela limite les comptes créés en masse pour envoyer du spam, ce qui protège la réputation des alias de tous les utilisateurs. Votre carte et votre e-mail de facturation restent chez Stripe\u00a0: Veilix n’en conserve aucun, seulement un identifiant client qui relie l’abonnement à votre clé et une empreinte de la carte, pour limiter l’essai à une fois par carte.",
    },
    {
      q: 'Quelle différence entre le plan Pro et le Pack de lancement\u00a0?',
      a: "Le Pro coûte 36 € par an, soit 3 € par mois, ou 4,50 € par mois en paiement mensuel. Il couvre l’usage courant\u00a0: 100 alias actifs, les alias désactivés ne comptent pas, et 3 boîtes de réception. Le Pack ajoute les alias illimités, 10 boîtes de réception, le chiffrement PGP, l’API, le signalement des expéditeurs inhabituels, les domaines personnalisés (jusqu’à 3) et le catch-all.\nLe Pack coûte 49 € par an, et ce prix ne change pas tant que votre abonnement reste actif. Il est limité à 100 exemplaires, ceux offerts aux testeurs de la bêta privée compris\u00a0: ensuite, seul le Pro reste proposé. Vous pouvez passer de l’un à l’autre depuis vos paramètres.",
    },
    {
      q: 'Que deviennent mes alias si j’arrête\u00a0?',
      a: "Ils sont conservés, mais ne transfèrent plus de messages après la fin de la période payée. Changez vos adresses sur les sites concernés avant cette date. Si vous reprenez un abonnement, ils fonctionnent de nouveau.",
    },
    {
      q: 'Pourquoi payer alors qu’il existe des services gratuits\u00a0?',
      a: "Pour quelques alias, un service gratuit peut suffire. Les abonnements sont notre seule source de revenus\u00a0: ni publicité, ni revente de données, vos alias ne sont pas un produit.\nLe code de Veilix est public, sous licence AGPL-3.0, pour que chacun puisse vérifier ce que fait le service. Vos e-mails sont relayés depuis des serveurs en Europe, jamais archivés.",
    },
    {
      q: 'Quelles sont les limites d’envoi\u00a0?',
      a: "Elles sont les mêmes pour toutes les offres. Messages reçus\u00a0: 60 par heure et 300 par jour pour un alias, 1000 par jour pour l’ensemble du compte. Un même expéditeur est limité à 20 messages par heure vers un alias et 200 par jour. Réponses envoyées\u00a0: 30 par heure et 100 par jour pour le compte. Il n’y a pas de quota de données par mois.\nAu-delà, un message dont l’expéditeur est authentifié est mis en attente, et le serveur de l’expéditeur le présente à nouveau. Un message dont l’expéditeur n’est pas authentifié est abandonné.",
    },
    {
      q: 'Que se passe-t-il si Veilix s’arrête\u00a0?',
      a: "Vous êtes prévenu au moins 2 mois avant, sur le site, dans le tableau de bord et par e-mail. Jusqu’à la date annoncée, vos alias continuent de transférer vos messages, et la part de l’abonnement déjà payée et non utilisée vous est remboursée. C’est écrit dans nos conditions d’utilisation, à l’article 8.\nVous pouvez télécharger à tout moment la liste de vos alias, avec leurs notes, depuis les paramètres. Avec un domaine personnalisé, inclus dans le Pack de lancement, vos adresses vous appartiennent\u00a0: vous pouvez les confier à un autre service.\nVeilix est jeune et nous ne pouvons pas promettre qu’il durera toujours.",
    },
    {
      q: 'Puis-je résilier ou être remboursé\u00a0?',
      a: "Oui. Vous résiliez à tout moment depuis Paramètres, Abonnement, puis «\u00a0Résilier mon abonnement\u00a0», ou avec le lien «\u00a0Résilier votre contrat\u00a0» en bas de chaque page, même sans votre clé. Pendant l’essai du plan Pro, rien n’est débité.\nVous pouvez demander un remboursement intégral jusqu’à 14 jours après l’abonnement, sans justification, en ligne, avec le lien «\u00a0Renoncer au contrat ici\u00a0» en bas de chaque page.\nAvec le plan Pro, ces 14 jours sont ceux de l’essai\u00a0: résiliez avant la fin et rien n’est débité. Le premier paiement n’ouvre pas de nouveau délai.",
    },
  ],
  en: [
    {
      q: 'How does the 14-day trial work?',
      a: 'The trial applies to the Pro plan. You add a payment method with Stripe: nothing is charged for 14 days.\nWhen the trial ends, your subscription starts automatically unless you cancelled before, online in a few clicks.\nThe trial is limited to one per card: with a card already used for a trial, the subscription is cancelled without any charge.\nThe Launch pack has no trial: it is paid when you subscribe, which gives you one of the 100 copies right away, and you have 14 days to get a refund.',
    },
    {
      q: 'Why is a payment method required for the trial?',
      a: 'It limits accounts created in bulk to send spam, which protects the reputation of everyone’s aliases. Your card and billing email stay with Stripe: Veilix keeps neither, only a customer ID that links the subscription to your key and a fingerprint of the card, to limit the trial to one per card.',
    },
    {
      q: 'What is the difference between Pro and the Launch pack?',
      a: 'Pro costs €36 per year, which is €3 per month, or €4.50 when billed monthly. It covers everyday use: 100 active aliases, disabled aliases do not count, and 3 inboxes. The Launch pack adds unlimited aliases, 10 inboxes, PGP encryption, the API, unusual sender flags, custom domains (up to 3) and catch-all.\nThe Launch pack costs €49 per year, and this price does not change as long as your subscription stays active. It is limited to 100 copies, including those given to private beta testers: after that, only Pro remains available. You can switch from one to the other from your settings.',
    },
    {
      q: 'What happens to my aliases if I stop?',
      a: 'They are kept, but they no longer forward messages after the end of the paid period. Change your address on the websites concerned before that date. If you subscribe again, they work again.',
    },
    {
      q: 'Why pay when free services exist?',
      a: 'For a few aliases, a free service may be enough. Subscriptions are our only source of revenue: no ads, no data resale, your aliases are not the product.\nVeilix source code is public under the AGPL-3.0 licence, so anyone can check what the service does. Your emails are relayed from servers in Europe, never archived.',
    },
    {
      q: 'What are the sending limits?',
      a: 'They are the same on every plan. Messages received: 60 per hour and 300 per day for an alias, 1000 per day for the whole account. A single sender is limited to 20 messages per hour to an alias and 200 per day. Replies sent: 30 per hour and 100 per day for the account. There is no monthly data quota.\nBeyond that, a message from an authenticated sender is put on hold, and the sender’s server tries again. A message from an unauthenticated sender is dropped.',
    },
    {
      q: 'What happens if Veilix shuts down?',
      a: 'You are told at least 2 months before, on the website, in the dashboard and by email. Until the announced date, your aliases keep forwarding your messages, and the part of your subscription already paid and not used is refunded. This is written in article 8 of our terms of use.\nYou can download the list of your aliases, with their notes, at any time from the settings. With a custom domain, included in the Launch pack, your addresses belong to you: you can move them to another service.\nVeilix is young, and we cannot promise it will last forever.',
    },
    {
      q: 'Can I cancel or get a refund?',
      a: 'Yes. You can cancel at any time from Settings, Subscription, then “Cancel my subscription”, or with the “Cancel your contract” link at the bottom of every page, even without your key. Nothing is charged during the Pro trial.\nYou can ask for a full refund up to 14 days after you subscribe, without giving a reason, online, with the “Withdraw from contract here” link at the bottom of every page.\nWith Pro, these 14 days are those of the trial: cancel before it ends and nothing is charged. The first payment does not start a new period.',
    },
  ],
}
