import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'

const PATH = '/feuille-de-route'
const TITLE = 'Feuille de route de Veilix'
const DESCRIPTION = 'Ce qui est disponible sur Veilix, ce qui arrive bientôt et comment proposer une idée\u00a0: domaines personnalisés et catch-all disponibles, bêta publique le 5 janvier et lancement le 1er février 2027.'
const UPDATED = '2026-12-13'

const AVAILABLE = [
  ['Alias en un clic', 'Une adresse aléatoire par site, vers votre boîte par défaut, avec une note pour savoir qui l’utilise.'],
  ['Boîtes de réception', 'Vos adresses de réception confirmées une fois, avec une boîte par défaut.'],
  ['Relais des e-mails', 'Pièces jointes incluses, vers une ou plusieurs boîtes de destination.'],
  ["Réponse depuis l’alias", 'Vous répondez sans dévoiler votre adresse personnelle.'],
  ["Blocage d’expéditeurs", 'Par adresse ou par domaine entier, sous-domaines inclus, et en un clic depuis chaque e-mail transféré.'],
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
  ['Hébergement européen', 'Site, API et base de données sur un serveur Hetzner (société allemande) à Falkenstein, avec des sauvegardes chiffrées toutes les heures à Helsinki, conservées 15 jours au plus.'],
  ['Acheminement européen des e-mails', 'Depuis le 13 décembre 2026, les e-mails passent par notre propre serveur de messagerie (Stalwart) et par Scaleway (société française)\u00a0: plus aucun prestataire américain dans leur trajet.'],
]

const NEXT = [
  ['Paiement en ligne', 'Abonnements par carte via Stripe, avec 14 jours d’essai et résiliation en ligne, à l’ouverture de la bêta publique.'],
  ['Bêta publique le 5 janvier 2027', 'Inscriptions ouvertes à tous, sans code, avec un essai gratuit de 14 jours.'],
  ['Lancement officiel le 1er février 2027', 'Fin de la bêta publique\u00a0: les abonnements continuent normalement.'],
]

export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Feuille de route | Veilix', description: DESCRIPTION })

function List({ items, label }: { items: string[][]; label: string }) {
  return (
    <TableScroll label={label}>
      <table>
        <tbody>{items.map(([name, desc]) => <tr key={name}><td className="roadmap-name"><strong>{name}</strong></td><td>{desc}</td></tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export default function FeuilleDeRoute() {
  return (
    <ContentShell breadcrumb="Feuille de route">
      <JsonLd data={articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: UPDATED, modified: UPDATED, breadcrumb: 'Feuille de route' })} />

      <h1>Feuille de route</h1>
      <p className="lead">Veilix est en bêta privée. Voici ce qui fonctionne déjà, ce que nous préparons et comment vous pouvez influencer la suite.</p>
      <p className="updated">Mise à jour le 13 décembre 2026</p>

      <h2 id="disponible">Disponible aujourd&apos;hui</h2>
      <List items={AVAILABLE} label="Disponible aujourd’hui" />

      <h2 id="bientot">En préparation</h2>
      <List items={NEXT} label="En préparation" />
      <p>Nous n’annonçons pas de date tant qu’une fonctionnalité n’est pas prête&nbsp;: elle arrive quand elle est fiable. Les membres du Pack de lancement y ont accès en avant-première.</p>

      <h2 id="principes">Ce qui ne changera pas</h2>
      <ul>
        <li><strong>No Account</strong> : ni identifiant ni mot de passe.</li>
        <li><strong>No Logs</strong> : aucun journal de vos e-mails, aucun contenu archivé.</li>
        <li><strong>Open Source</strong> : tout le code du service reste public.</li>
      </ul>

      <h2 id="idees">Proposer une idée</h2>
      <p>Une fonctionnalité vous manque&nbsp;? Parlez-en sur notre <a href="https://discord.gg/Cfze5qmvhV">Discord</a>, ouvrez une demande sur <a href="https://github.com/VeilixHQ/Veilix">GitHub</a> ou écrivez-nous depuis la page <Link href="/contact">Contact</Link>.</p>
    </ContentShell>
  )
}
