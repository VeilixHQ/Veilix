import type { Lang } from '../kit'

type Mail = { from: string; subject: string }

function group(n: number, sep: string) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, sep)
}

export const HERO_COPY: Record<Lang, {
  spams: Mail[]
  legit: Mail[]
  inbox: { title: string; unread: (n: string) => string; folders: string[]; now: string; times: string[] }
  site: { name: string; title: string; firstName: string; email: string; password: string; offers: string; submit: string; aliasTag: string }
  final: string
  notice: string
  number: (n: number) => string
}> = {
  fr: {
    spams: [
      { from: 'Promo Flash', subject: '−70 % aujourd’hui seulement' },
      { from: 'Service Livraison', subject: 'Votre colis est bloqué' },
      { from: 'Grand Tirage', subject: 'Vous avez gagné, réclamez votre lot' },
      { from: 'Mon Espace Client', subject: 'Dernier rappel : votre compte expire' },
      { from: 'Offres Privées', subject: 'Une offre réservée à vous seul' },
      { from: 'Sécurité Compte', subject: 'Confirmez vos informations' },
      { from: 'Votre Panier', subject: '3 articles vous attendent encore' },
      { from: 'Club Avantages', subject: 'Félicitations, vous êtes sélectionné' },
      { from: 'Promo Flash', subject: 'Livraison offerte jusqu’à minuit' },
      { from: 'Sondage Express', subject: 'Votre avis vaut 500 €' },
      { from: 'Partenaires', subject: 'Nos partenaires ont une offre pour vous' },
      { from: 'Info Abonnés', subject: 'Ne manquez pas nos nouveautés' },
      { from: 'Grand Tirage', subject: 'Dernière chance de participer' },
      { from: 'Service Client', subject: 'Action requise sur votre commande' },
      { from: 'Offres Privées', subject: 'Votre code expire dans 2 heures' },
      { from: 'Club Avantages', subject: 'Votre cadeau vous attend' },
    ],
    legit: [
      { from: 'Léa', subject: 'Photos du week-end' },
      { from: 'Cabinet Martin', subject: 'Confirmation de votre rendez-vous' },
      { from: 'Thomas', subject: 'On se voit jeudi ?' },
    ],
    inbox: { title: 'Boîte de réception', unread: n => (n === '1' ? '1 non lu' : `${n} non lus`), folders: ['Réception', 'Envoyés', 'Archives', 'Corbeille'], now: 'maintenant', times: ['10:42', '09:15', 'hier'] },
    site: { name: 'boutique.exemple', title: 'Créer votre compte', firstName: 'Prénom', email: 'Adresse e-mail', password: 'Mot de passe', offers: 'Recevoir les offres de nos partenaires', submit: 'Créer mon compte', aliasTag: 'Alias Veilix' },
    final: 'Le site voit l’alias. Vous seul voyez votre adresse.',
    notice: 'Interface réelle de Veilix, données de démonstration',
    number: n => group(n, '\u202f'),
  },
  en: {
    spams: [
      { from: 'Flash Deals', subject: '70% off, today only' },
      { from: 'Delivery Service', subject: 'Your parcel is on hold' },
      { from: 'Prize Draw', subject: 'You won, claim your prize' },
      { from: 'Customer Area', subject: 'Final reminder: your account expires' },
      { from: 'Private Offers', subject: 'An offer just for you' },
      { from: 'Account Security', subject: 'Confirm your details' },
      { from: 'Your Cart', subject: '3 items are still waiting' },
      { from: 'Rewards Club', subject: 'Congratulations, you were selected' },
      { from: 'Flash Deals', subject: 'Free shipping until midnight' },
      { from: 'Quick Survey', subject: 'Your opinion is worth $500' },
      { from: 'Partners', subject: 'Our partners have an offer for you' },
      { from: 'Subscriber News', subject: 'Don’t miss what’s new' },
      { from: 'Prize Draw', subject: 'Last chance to enter' },
      { from: 'Customer Service', subject: 'Action required on your order' },
      { from: 'Private Offers', subject: 'Your code expires in 2 hours' },
      { from: 'Rewards Club', subject: 'Your gift is waiting' },
    ],
    legit: [
      { from: 'Lea', subject: 'Weekend photos' },
      { from: 'Martin Clinic', subject: 'Your appointment is confirmed' },
      { from: 'Thomas', subject: 'See you Thursday?' },
    ],
    inbox: { title: 'Inbox', unread: n => `${n} unread`, folders: ['Inbox', 'Sent', 'Archive', 'Trash'], now: 'now', times: ['10:42 AM', '9:15 AM', 'Yesterday'] },
    site: { name: 'shop.example', title: 'Create your account', firstName: 'First name', email: 'Email address', password: 'Password', offers: 'Receive offers from our partners', submit: 'Create my account', aliasTag: 'Veilix alias' },
    final: 'The site sees the alias. Only you see your address.',
    notice: 'Real Veilix interface, demo data',
    number: n => group(n, ','),
  },
}

export const UNREAD_BASE = 1236
export const PERSONAL = 'camille@exemple.fr'
