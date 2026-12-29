import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'

const en = (href: string) => localizedHref(href, 'en')

export const ROADMAP_PATH = '/feuille-de-route'
export const ROADMAP_UPDATED = '2026-12-29'

const fr = {
  meta: { title: 'Feuille de route\u00a0: fonctions à venir | Veilix', description: 'Ce qui est disponible sur Veilix, ce qui arrive et comment proposer une idée. Bêta publique le 5 janvier 2027, lancement officiel le 1er février.' },
  articleTitle: 'Feuille de route de Veilix',
  breadcrumb: 'Feuille de route',
  h1: 'Feuille de route',
  lead: 'Veilix est ouvert à tous à partir du 5 janvier 2027, en bêta publique, avant son lancement officiel le 1er février 2027. Voici ce qui fonctionne déjà, le calendrier et comment vous pouvez influencer la suite.',
  available: {
    title: <>Disponible aujourd’hui</>,
    label: 'Disponible aujourd’hui',
    items: [
      ['Alias en un clic', 'Une adresse aléatoire par site, vers votre boîte par défaut, avec une note pour savoir qui l’utilise.'],
      ['Boîtes de réception', 'Vos adresses de réception confirmées une fois, avec une boîte par défaut.'],
      ['Relais des e-mails', 'Pièces jointes incluses, vers la boîte de votre choix.'],
      ["Réponse depuis l’alias", 'Vous répondez sans dévoiler votre adresse personnelle.'],
      ["Blocage d’expéditeurs", 'Par adresse ou par domaine entier, sous-domaines inclus, et par un lien dans les e-mails d’expéditeurs authentifiés.'],
      ["Désactivation depuis l’e-mail", 'Un lien en bas de chaque message transféré coupe l’alias, après confirmation.'],
      ['Statistiques et expéditeurs inhabituels', "Messages transférés et bloqués par alias, signalement d’un nouvel expéditeur sur un alias de plus de 7 jours."],
      ['Chiffrement PGP', 'Les e-mails relayés peuvent être chiffrés avec votre clé publique (PGP/MIME).'],
      ['Clés API', 'Créez et gérez vos alias par programme.'],
      ['Rapport hebdomadaire et export', "Résumé de l’activité de vos alias et export complet de vos données au format JSON."],
      ['Récupération par passkey ou fichier', 'En plus de la phrase de 12 mots\u00a0: passkey (Face ID, empreinte, Windows Hello) ou fichier de récupération, révocables à tout moment.'],
      ['Une clé de chiffrement par compte', 'Vos adresses sont chiffrées avec une clé propre à votre compte, elle-même protégée par une clé maîtresse hors de la base.'],
      ['Clé maîtresse dans un coffre européen', 'La clé maîtresse reste dans Scaleway Key Manager (société française, Paris)\u00a0: le serveur ne peut pas l’exporter.'],
      ['Domaines personnalisés', "Jusqu’à 3 domaines avec le Pack de lancement, pour choisir le nom de vos adresses. Trois enregistrements DNS à ajouter chez votre registraire."],
      ['Catch-all', "Toute adresse de votre domaine personnalisé devient un alias, sans la créer à l’avance. Les adresses inconnues sont refusées quand il est désactivé."],
      ['Hébergement européen', 'Site, API et base de données sur un serveur Hetzner (société allemande) à Falkenstein, avec des sauvegardes chiffrées toutes les heures à Helsinki, conservées 15 jours au plus, sauf panne durable des sauvegardes.'],
      ['Acheminement européen des e-mails', 'Depuis le 13 décembre 2026, les e-mails passent par notre propre serveur de messagerie (Stalwart) et par Scaleway (société française)\u00a0: plus aucun prestataire américain dans leur trajet.'],
    ],
  },
  next: {
    title: 'Calendrier',
    label: 'Calendrier',
    items: [
      ['Paiement en ligne', 'Abonnements par carte, Apple Pay ou Google Pay via Stripe, avec 14 jours d’essai et résiliation en ligne, à partir du 5 janvier 2027.'],
      ['Bêta publique le 5 janvier 2027', 'Inscriptions ouvertes à tous, sans code, avec un essai gratuit de 14 jours.'],
      ['Lancement officiel le 1er février 2027', 'Fin de la bêta publique\u00a0: les abonnements continuent normalement.'],
    ],
    note: <p>Nous n’annonçons pas de date tant qu’une fonctionnalité n’est pas prête&nbsp;: elle arrive quand elle est fiable.</p>,
  },
  principles: {
    title: 'Ce qui ne changera pas',
    body: (
      <ul>
        <li><strong>No Account</strong>&nbsp;: ni identifiant ni mot de passe.</li>
        <li><strong>No Logs</strong>&nbsp;: aucun journal de vos e-mails, aucun contenu archivé.</li>
        <li><strong>Open Source</strong>&nbsp;: tout le code du service reste public.</li>
      </ul>
    ),
  },
  ideas: {
    title: 'Proposer une idée',
    body: <p>Une fonctionnalité vous manque&nbsp;? Parlez-en sur notre <a href="https://discord.gg/Cfze5qmvhV">Discord</a>, ouvrez une demande sur <a href="https://github.com/VeilixHQ/Veilix">GitHub</a> ou écrivez-nous depuis la page <Link href="/contact">Contact</Link>.</p>,
  },
}

const enContent: typeof fr = {
  meta: { title: 'Roadmap: upcoming features | Veilix', description: 'What is available on Veilix, what is coming and how to suggest an idea. Public beta on 5 January 2027, official launch on 1 February.' },
  articleTitle: 'Veilix roadmap',
  breadcrumb: 'Roadmap',
  h1: 'Roadmap',
  lead: 'Veilix is open to everyone from 5 January 2027, in public beta, before its official launch on 1 February 2027. Here is what already works, the schedule and how you can shape what comes next.',
  available: {
    title: <>Available today</>,
    label: 'Available today',
    items: [
      ['One-click aliases', 'A random address for each website, delivered to your default inbox, with a note so you know who uses it.'],
      ['Inboxes', 'Your receiving addresses, confirmed once, with a default inbox.'],
      ['Email relaying', 'Attachments included, to the inbox of your choice.'],
      ['Reply from the alias', 'You reply without revealing your personal address.'],
      ['Sender blocking', 'By address or by entire domain, subdomains included, and from a link in emails from authenticated senders.'],
      ['Deactivation from the email', 'A link at the bottom of each forwarded message switches the alias off, after confirmation.'],
      ['Statistics and unusual senders', 'Messages forwarded and blocked per alias, and a flag when a new sender writes to an alias more than 7 days old.'],
      ['PGP encryption', 'Relayed emails can be encrypted with your public key (PGP/MIME).'],
      ['API keys', 'Create and manage your aliases programmatically.'],
      ['Weekly report and export', 'A summary of your aliases’ activity and a full export of your data in JSON format.'],
      ['Recovery by passkey or file', 'In addition to the 12-word phrase: a passkey (Face ID, fingerprint, Windows Hello) or a recovery file, revocable at any time.'],
      ['One encryption key per account', 'Your addresses are encrypted with a key specific to your account, itself protected by a master key kept outside the database.'],
      ['Master key in a European vault', 'The master key stays in Scaleway Key Manager (a French company, Paris): the server cannot export it.'],
      ['Custom domains', 'Up to 3 domains with the Launch pack, so you choose the name of your addresses. Three DNS records to add with your registrar.'],
      ['Catch-all', 'Any address on your custom domain becomes an alias, without creating it in advance. Unknown addresses are refused when it is turned off.'],
      ['European hosting', 'Website, API and database on a Hetzner server (a German company) in Falkenstein, with encrypted backups every hour in Helsinki, kept for 15 days at most, unless backups fail for a long time.'],
      ['European email routing', 'Since 13 December 2026, emails go through our own mail server (Stalwart) and Scaleway (a French company): no US provider remains on their route.'],
    ],
  },
  next: {
    title: 'Schedule',
    label: 'Schedule',
    items: [
      ['Online payment', 'Subscriptions by card, Apple Pay or Google Pay via Stripe, with a 14-day trial and online cancellation, from 5 January 2027.'],
      ['Public beta on 5 January 2027', 'Sign-ups open to everyone, with no code, with a 14-day free trial.'],
      ['Official launch on 1 February 2027', 'End of the public beta: subscriptions continue as normal.'],
    ],
    note: <p>We do not announce a date until a feature is ready: it arrives when it is reliable.</p>,
  },
  principles: {
    title: 'What will not change',
    body: (
      <ul>
        <li><strong>No Account</strong>: no username, no password.</li>
        <li><strong>No Logs</strong>: no log of your emails, no archived content.</li>
        <li><strong>Open Source</strong>: all the code of the service remains public.</li>
      </ul>
    ),
  },
  ideas: {
    title: 'Suggest an idea',
    body: <p>Missing a feature? Talk about it on our <a href="https://discord.gg/Cfze5qmvhV">Discord</a>, open a request on <a href="https://github.com/VeilixHQ/Veilix">GitHub</a> or write to us from the <Link href={en('/contact')}>Contact</Link> page.</p>,
  },
}

export const ROADMAP = { fr, en: enContent }
