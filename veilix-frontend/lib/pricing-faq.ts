export const FAQS: Record<'fr' | 'en', { q: string; a: string }[]> = {
  fr: [
    {
      q: "Comment fonctionne l'essai de 14 jours ?",
      a: "Vous choisissez une offre et vous enregistrez un moyen de paiement chez Stripe : rien n'est débité pendant 14 jours.\nÀ la fin de l'essai, l'abonnement démarre automatiquement, sauf si vous l'avez résilié avant, en ligne et en quelques clics.",
    },
    {
      q: "Pourquoi un moyen de paiement est-il requis pour l'essai ?",
      a: "Cela limite les comptes créés en masse pour envoyer du spam, ce qui protège la réputation des alias de tous les utilisateurs. Stripe vous demande un e-mail et une carte : Veilix ne reçoit ni l'un ni l'autre, seulement un identifiant client qui relie l'abonnement à votre clé.",
    },
    {
      q: 'Quelle différence entre le plan Pro et le Pack de lancement ?',
      a: "Le Pro couvre l'usage courant : 100 alias actifs et 3 boîtes de réception. Le Pack ajoute les alias illimités, 10 boîtes de réception, le chiffrement PGP, l'API et le signalement des expéditeurs inhabituels, avec un prix garanti. Les domaines personnalisés (jusqu'à 3) et le catch-all y seront inclus sans supplément quand ils seront disponibles.",
    },
    {
      q: 'Les alias désactivés comptent-ils dans la limite du Pro ?',
      a: "Non. Seuls les alias actifs ou en attente de confirmation comptent. Désactiver un alias libère une place, et vous pouvez le réactiver tant que vous restez sous la limite.",
    },
    {
      q: 'Que signifie « prix garanti » ?',
      a: "Le Pack de lancement est facturé 82,80 € par an, uniquement en formule annuelle.\nCe tarif ne change pas tant que votre abonnement reste actif, même si les prix augmentent ensuite.",
    },
    {
      q: 'Que se passe-t-il quand les 100 Packs sont réservés ?',
      a: "Le Pack de lancement devient l'offre Premium, à 99 € par an : mêmes fonctions, sans le prix garanti du lancement. Les Packs déjà souscrits gardent leur prix tant que l'abonnement reste actif. Les Packs offerts aux testeurs de la bêta privée font partie des 100 exemplaires.",
    },
    {
      q: 'Puis-je résilier mon abonnement ?',
      a: "Oui, à tout moment, depuis Paramètres, Abonnement, puis « Gérer mon abonnement ». Si vous résiliez pendant l'essai de 14 jours, rien n'est débité.",
    },
  ],
  en: [
    {
      q: 'How does the 14-day trial work?',
      a: 'You pick a plan and add a payment method with Stripe: nothing is charged for 14 days.\nWhen the trial ends, your subscription starts automatically unless you cancelled before, online in a few clicks.',
    },
    {
      q: 'Why is a payment method required for the trial?',
      a: 'It limits accounts created in bulk to send spam, which protects the reputation of everyone’s aliases. Stripe asks for an email and a card: Veilix receives neither, only a customer ID that links the subscription to your key.',
    },
    {
      q: 'What is the difference between Pro and the Launch pack?',
      a: 'Pro covers everyday use: 100 active aliases and 3 inboxes. The Launch pack adds unlimited aliases, 10 inboxes, PGP encryption, the API and unusual sender flags, with a locked price. Custom domains (up to 3) and catch-all will be included at no extra cost once available.',
    },
    {
      q: 'Do disabled aliases count towards the Pro limit?',
      a: 'No. Only active aliases and aliases awaiting confirmation count. Disabling an alias frees a slot, and you can enable it again as long as you stay under the limit.',
    },
    {
      q: 'What does "price locked" mean?',
      a: 'The Launch pack costs €82.80 per year, yearly billing only.\nThis price does not change as long as your subscription stays active, even if prices go up later.',
    },
    {
      q: 'What happens once all 100 packs are reserved?',
      a: 'The Launch pack becomes the Premium plan, at €99 per year: same features, without the launch price lock. Packs already subscribed keep their price as long as the subscription stays active. Packs given to private beta testers are part of the 100 copies.',
    },
    {
      q: 'Can I cancel my subscription?',
      a: 'Yes, at any time, from Settings, Subscription, then "Manage my subscription". If you cancel during the 14-day trial, nothing is charged.',
    },
  ],
}
