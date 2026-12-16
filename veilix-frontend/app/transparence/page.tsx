import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'

const PATH = '/transparence'
const TITLE = 'Transparence : ce que Veilix conserve et ne conserve pas'
const DESCRIPTION = "No Logs, sans mot de passe, anonymat : ce que Veilix stocke, chiffre et efface, d'après son code open source. Données, chiffrement, prestataires, CLOUD Act et limites."
const UPDATED = '2026-12-14'

const FAQ = [
  { q: 'Veilix lit-il ou stocke-t-il mes e-mails ?', a: "Non. Le contenu des messages et leurs pièces jointes sont traités en mémoire le temps du relais, puis transmis à votre boîte. Pour pouvoir renvoyer lui-même un message que Scaleway refuserait, Veilix garde une copie chiffrée de chaque message confié à Scaleway, effacée au bout de 10 minutes au plus. Un message qui ne peut pas être remis tout de suite attend dans la file d’attente de notre serveur de messagerie le temps de sa remise, 2 jours au plus. Dans ces deux cas, le message peut figurer dans une sauvegarde chiffrée. Veilix n'archive pas le contenu et n'enregistre pas l'historique des messages." },
  { q: "Que signifie « No Logs » chez Veilix ?", a: "Veilix ne tient aucun journal d'activité : pas d'historique des messages, pas d'adresse IP de visiteur enregistrée en clair, pas de contenu archivé. Sont conservés : des compteurs (nombre de messages transférés ou bloqués), des empreintes techniques à durée limitée et, pour le signalement des expéditeurs inhabituels et les réponses, l'empreinte du domaine de chaque nouvel expéditeur et l'adresse chiffrée des correspondants à qui vous répondez, effacées avec l'alias." },
  { q: 'Veilix connaît-il mon adresse e-mail personnelle ?', a: "Oui, il en a besoin pour vous relayer les messages, y compris quand vous n'êtes pas connecté. Elle est chiffrée en AES-256-GCM dans la base de données avec une clé propre à votre compte, et n'est déchiffrée qu'en mémoire, au moment du relais. C'est un chiffrement au repos, pas un chiffrement « zéro connaissance » : le serveur en fonctionnement peut la lire, et une image complète de son disque contient les accès nécessaires pour la déchiffrer." },
  { q: 'Veilix est-il soumis au CLOUD Act ?', a: "Pas pour vos e-mails. Le serveur et la messagerie (Hetzner, société allemande), l'envoi des e-mails et la clé maîtresse (Scaleway, société française) ne relèvent pas du droit américain. Depuis le 13 décembre 2026, aucun e-mail ne passe plus par un prestataire américain. Seul Stripe, qui traitera les paiements, est une société américaine, que la loi américaine peut contraindre à livrer des données qu'elle traite, même en Europe : Veilix ne revendique donc pas de souveraineté complète." },
  { q: 'Comment supprimer toutes mes données ?', a: "Depuis Paramètres, Actions dangereuses, la suppression du compte efface votre clé, vos alias, vos adresses de destination et les données associées. Elles disparaissent immédiatement de la base de données, puis des sauvegardes chiffrées au plus tard 14 jours après." },
]

export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Transparence : données conservées et No Logs | Veilix', description: DESCRIPTION })

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <TableScroll label={`Tableau : ${head.join(', ')}`}>
      <table>
        <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export default function Transparence() {
  return (
    <ContentShell breadcrumb="Transparence">
      <JsonLd data={articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: UPDATED, modified: UPDATED, breadcrumb: 'Transparence', faq: FAQ })} />

      <h1>Transparence : ce que Veilix conserve, et ce qu&apos;il ne conserve pas</h1>
      <p className="lead">Veilix ne lit pas et n&apos;archive pas le contenu de vos e-mails, et ne tient aucun journal d&apos;activité. Pour faire fonctionner vos alias, il conserve uniquement les données nécessaires, chiffrées ou réduites à une empreinte dès que c&apos;est possible.</p>
      <p>Cette page détaille chacune de ces données d&apos;après le code source de Veilix, publié sous licence AGPL-3.0. Elle précise aussi ce que voient nos prestataires et les limites propres au protocole e-mail.</p>
      <p className="updated">Mise à jour le 14 décembre 2026</p>
      <p>Les faits les plus souvent mal rapportés sur Veilix (code ouvert, chiffrement PGP, hébergement) sont réunis sur la page <Link href="/faits-verifies">Faits vérifiés</Link>.</p>

      <h2 id="engagements">Ce que veulent dire nos engagements</h2>
      <h3>No Logs : aucun journal d&apos;activité</h3>
      <p>Veilix n&apos;enregistre pas l&apos;historique de vos messages et n&apos;archive pas leur contenu : aucune liste des e-mails reçus, de leurs expéditeurs ou de leurs dates. Seule une copie chiffrée de secours de chaque message confié à Scaleway existe 10 minutes au plus, le temps de s&apos;assurer de sa remise. Le journal d&apos;accès du serveur est désactivé. Les journaux techniques ne contiennent ni adresse e-mail, ni adresse IP, ni contenu : ils notent des erreurs et des types d&apos;événements, par exemple « message refusé », sans donnée personnelle.</p>
      <p>Ce qui est conservé : des <strong>compteurs</strong> (nombre de messages transférés et bloqués par alias) et des <strong>empreintes techniques</strong> effacées automatiquement après quelques jours. Pour le signalement des expéditeurs inhabituels et les réponses depuis un alias, Veilix retient aussi l&apos;<strong>empreinte du domaine de chaque nouvel expéditeur</strong> et la date de sa première apparition, ainsi que l&apos;<strong>adresse chiffrée des correspondants à qui vous répondez</strong>. Ces données sont effacées avec l&apos;alias (détail ci-dessous).</p>

      <h3>No Account : ni identifiant ni mot de passe</h3>
      <p>Votre accès repose sur une clé cryptographique générée dans votre navigateur, avec une phrase de récupération de 12 mots (norme BIP39). Cette phrase n&apos;est jamais envoyée à Veilix. Le serveur ne conserve qu&apos;une <strong>empreinte SHA-256</strong> de l&apos;identifiant de votre clé.</p>
      <p>Pendant la bêta, une <strong>adresse e-mail de contact</strong> est demandée à l&apos;inscription. Elle sert <strong>uniquement à communiquer avec vous pendant la bêta</strong> (code d&apos;accès, informations sur le test). Elle est chiffrée et ne sert jamais d&apos;identifiant de connexion.</p>
      <p>Pour retrouver votre accès sur un nouvel appareil, vous choisissez un ou plusieurs moyens, tous sans mot de passe :</p>
      <ul>
        <li>une <strong>passkey</strong> (Face ID, empreinte, Windows Hello, clé de sécurité). Votre appareil en tire un secret (extension WebAuthn PRF) qui chiffre votre clé Veilix avant tout envoi ;</li>
        <li>un <strong>fichier de récupération</strong>, qui contient le secret de déchiffrement ;</li>
        <li>la <strong>phrase de 12 mots</strong> (norme BIP39), qui ne quitte jamais votre navigateur.</li>
      </ul>
      <p>Pour la passkey et le fichier, le serveur ne garde qu&apos;un <strong>bloc chiffré</strong> qu&apos;il ne peut pas ouvrir, retrouvé par une empreinte SHA-256. Vous pouvez révoquer chaque moyen depuis Paramètres, Récupération. Il n&apos;existe <strong>pas de récupération par e-mail</strong> : si vous perdez tous vos moyens, Veilix ne peut pas restaurer votre accès.</p>

      <h3 id="chiffrement">Chiffré au repos, pas « zéro connaissance »</h3>
      <p>Veilix doit relayer vos e-mails même quand vous n&apos;êtes pas connecté. Le serveur doit donc pouvoir lire votre adresse de destination à tout moment : un chiffrement que seul votre navigateur saurait ouvrir rendrait le relais impossible. Nous parlons donc de <strong>données chiffrées au repos</strong>, et non de chiffrement de bout en bout ou « zéro connaissance ».</p>
      <p>Concrètement, chaque compte possède <strong>sa propre clé de chiffrement</strong> (AES-256-GCM), qui protège ses adresses de destination, son adresse de contact, ses expéditeurs bloqués, ses correspondants et sa clé PGP publique. Cette clé de compte est elle-même chiffrée par une clé maîtresse, gardée hors de la base de données. Une copie volée de la base ne suffit donc pas à lire les adresses, et le chiffré d&apos;un compte ne s&apos;ouvre pas avec la clé d&apos;un autre.</p>
      <p>La limite, en toute honnêteté : un attaquant qui prendrait le contrôle du serveur <em>en fonctionnement</em> pourrait demander le déchiffrement des adresses, comme le fait le relais. La clé maîtresse n&apos;est pas sur le serveur : elle reste dans Scaleway Key Manager, un service de gestion de clés d&apos;une société française, à Paris. Le serveur lui demande de déchiffrer la clé d&apos;un compte quand il en a besoin, et ne peut pas l&apos;exporter. Une copie de la base de données ou d&apos;une sauvegarde ne suffit donc pas à lire les adresses. En revanche, le serveur garde sur son disque les clés et les accès dont le service a besoin pour fonctionner : quelqu&apos;un qui contrôle le serveur en fonctionnement, ou qui obtient une image complète de son disque, en dispose aussi.</p>

      <h3>Anonymat : ce que voient les sites</h3>
      <p>Un site ne voit que votre alias, par exemple <code>x7k2m9pl4q@alias.veilix.fr</code>. Lorsque vous répondez depuis un alias, votre adresse e-mail personnelle est retirée du message avant son envoi. La réponse n&apos;est possible qu&apos;aux expéditeurs authentifiés (SPF, DKIM ou DMARC), et votre réponse n&apos;est relayée que si elle est elle-même authentifiée. Les limites de cet anonymat sont décrites plus bas.</p>

      <h2 id="donnees">Les données conservées, une par une</h2>
      <Table
        head={['Donnée', 'Pourquoi', 'Protection', 'Durée']}
        rows={[
          ['Empreinte de votre clé', 'Reconnaître votre compte', 'Empreinte SHA-256, la clé reste dans votre navigateur', "Jusqu'à la suppression du compte"],
          ['Adresse de contact (bêta)', 'Communiquer avec vous pendant la bêta, uniquement', 'Chiffrée (AES-256-GCM) avec la clé de votre compte', "Jusqu'à la suppression du compte"],
          ['Clé de chiffrement de votre compte', 'Chiffrer vos adresses', 'Elle-même chiffrée par la clé maîtresse, gardée hors de la base', "Jusqu'à la suppression du compte"],
          ['Moyens de récupération (passkey, fichier)', 'Retrouver votre accès sur un nouvel appareil', "Bloc chiffré sur votre appareil, que le serveur ne peut pas ouvrir, et empreinte SHA-256 de l'identifiant", "Jusqu'à leur révocation ou la suppression du compte"],
          ['Libellés des moyens de récupération', 'Les distinguer dans Paramètres, Récupération', 'En clair, 64 caractères au plus (le site y inscrit « Veilix » et la date d’ajout), avec les dates de création et de dernière utilisation', "Jusqu'à leur révocation, au renouvellement de votre clé ou à la suppression du compte"],
          ['Alias', 'Recevoir les messages', 'En clair, nécessaire au routage', "Jusqu'à la suppression de l'alias ou du compte"],
          ['Domaines personnalisés', 'Recevoir vos messages sur votre propre domaine et signer vos réponses (DKIM)', 'Nom du domaine en clair, nécessaire au routage. Clé DKIM privée chiffrée avec une clé de service, elle-même protégée par la clé maîtresse. Adresse de destination du catch-all chiffrée (AES-256-GCM) avec la clé de votre compte', "Jusqu'à la suppression du domaine ou du compte"],
          ["Libellé de l'alias", "Vous aider à l'organiser", 'En clair', "Jusqu'à la suppression de l'alias"],
          ['Adresses de destination', 'Relayer les messages', 'Chiffrées (AES-256-GCM) avec la clé de votre compte, retrouvées par une empreinte HMAC', "Jusqu'à la suppression de l'alias ou du compte"],
          ['Compteurs par alias', 'Statistiques transférés / bloqués', 'Nombres uniquement', "Jusqu'à la suppression de l'alias"],
          ['Domaines expéditeurs déjà vus', 'Alertes de fuite', "Empreinte HMAC du domaine, jamais l'adresse", "Jusqu'à la suppression de l'alias"],
          ['Expéditeurs bloqués', 'Bloquer une adresse ou un domaine', 'Chiffrés, avec empreinte HMAC', "Jusqu'au déblocage ou à la suppression"],
          ['Correspondants à qui vous répondez', 'Acheminer vos réponses depuis l’alias', 'Adresse chiffrée', "Jusqu'à la suppression de l'alias"],
          ['Clé PGP publique et son empreinte', 'Chiffrer les messages relayés', 'Chiffrées (AES-256-GCM) avec la clé de votre compte', "Jusqu'à son retrait ou la suppression du compte"],
          ['Clés API', 'Accès programmatique', "Empreinte SHA-256, plus les 12 premiers caractères (« vlx_ » et 8 caractères) pour les reconnaître dans la liste, le nom que vous leur donnez, en clair, leur date d'expiration et le jour de leur dernier usage, sans l'heure", "Jusqu'à leur expiration (30, 90 ou 365 jours, au choix), leur révocation, au renouvellement de votre clé ou à la suppression du compte"],
          ['État de délivrabilité de vos destinations', 'Suspendre les envois vers une adresse qui rejette les messages ou les signale comme indésirables', "Empreinte HMAC de l'adresse, jamais l'adresse", "Jusqu'à la suppression du compte"],
          ['Domaines qui signalent vos réponses', 'Suspendre un compte dont les réponses sont signalées comme indésirables par plusieurs domaines différents, chaque domaine ne comptant qu’une fois', "Empreinte HMAC du domaine du correspondant, jamais son adresse", "Jusqu'à la suppression du compte"],
          ['Destinations d’un compte suspendu pour plaintes', 'Empêcher qu’une suppression de compte lève un blocage pour plaintes : les réponses envoyées depuis ces adresses restent refusées', "Empreinte HMAC de chaque adresse de destination, jamais l'adresse en clair", 'Sans limite, effaçable sur demande à legal@veilix.fr'],
          ['Alias supprimés d’un domaine personnalisé', 'Empêcher le catch-all de recréer un alias que vous avez supprimé', "Empreinte HMAC de l'adresse de l'alias", "Jusqu'à la suppression du domaine ou du compte"],
          ['Dates (création, acceptation des conditions)', 'Fonctionnement et bêta', '-', "Jusqu'à la suppression du compte"],
          ['Plan, crédits et préférences', 'Fournir le service', '-', "Jusqu'à la suppression du compte"],
          ['Inscription à la bêta privée', 'Vous inviter', 'Adresse chiffrée', 'Effacée à la fin de la phase de bêta'],
          ['Inscription à la liste d’attente du lancement', 'Vous prévenir de l’ouverture', 'Adresse chiffrée', 'Effacée dès l’envoi de l’e-mail d’ouverture, ou à tout moment par le lien de désinscription'],
          ['Compteurs anti-abus', 'Limiter les requêtes abusives', 'Identifiants, dont l’adresse IP, réduits à une empreinte HMAC', '2 jours au maximum'],
          ['Empreintes des messages reçus', 'Éviter les doublons', 'Empreintes uniquement', '3 jours au maximum'],
          ['Sauvegardes chiffrées', 'Restaurer le service après une panne', 'Copie de la base de données et de la file d’attente de la messagerie, chiffrée (age) avec une clé gardée hors du serveur', 'Une sauvegarde toutes les heures, conservée 7 jours par rotation, plus 7 instantanés : 14 jours au plus, y compris pour les données supprimées'],
        ]}
      />

      <h2 id="jamais">Ce que Veilix ne conserve jamais</h2>
      <ul>
        <li>Le <strong>contenu</strong> de vos e-mails et leurs pièces jointes, au-delà du temps de leur remise.</li>
        <li>L&apos;<strong>historique</strong> des messages : la liste des e-mails reçus, l&apos;adresse de leurs expéditeurs et leurs dates.</li>
        <li>Les <strong>adresses IP</strong> des visiteurs en clair.</li>
        <li>Votre <strong>phrase de récupération</strong>, votre clé en clair, ni le secret de vos passkeys et fichiers de récupération.</li>
        <li>Un <strong>mot de passe</strong> : il n&apos;y en a pas.</li>
        <li>Des <strong>cookies de suivi</strong> ou des traceurs publicitaires.</li>
      </ul>

      <h2 id="parcours">Le parcours d&apos;un e-mail</h2>
      <ol>
        <li>Un expéditeur écrit à votre alias. Stalwart, notre propre serveur de messagerie à Falkenstein (Allemagne), reçoit le message, refuse les adresses inconnues et vérifie l&apos;expéditeur (SPF, DKIM, DMARC).</li>
        <li>Stalwart le transmet à l&apos;API de Veilix, sur le même serveur, par un réseau interne, sans en garder de copie une fois remis. Si le message ne peut pas être remis tout de suite, par exemple parce que l&apos;API est momentanément indisponible ou que la boîte de destination le refuse temporairement, il attend dans la file d’attente de Stalwart, sur le serveur, le temps de sa remise, 2 jours au plus : il peut alors figurer dans une sauvegarde chiffrée.</li>
        <li>Veilix retrouve l&apos;alias, applique vos blocages, les contrôles anti-usurpation (SPF, DKIM, DMARC) et anti-spam, puis déchiffre votre adresse de destination en mémoire.</li>
        <li>Si vous avez ajouté une clé PGP, le message est chiffré (PGP/MIME) avant d&apos;être relayé.</li>
        <li>Scaleway Transactional Email (Paris) remet la plupart des messages à votre boîte. Notre serveur les remet lui-même, sans Scaleway, quand votre boîte est chez Microsoft (Outlook.com, Hotmail, Live), quand le message contient un format que Scaleway n&apos;accepte pas, et pour les réponses envoyées depuis un domaine personnalisé.</li>
        <li>Si Scaleway refuse un message à cause de son format, notre serveur le renvoie automatiquement, sans action de votre part. C&apos;est pourquoi Veilix garde une copie chiffrée de chaque message confié à Scaleway, effacée au bout de 10 minutes au plus. Veilix ne garde ensuite que les compteurs et une empreinte anti-doublon de 3 jours.</li>
      </ol>

      <h2 id="prestataires">Nos prestataires et leurs propres journaux</h2>
      <p>Comme tout service en ligne, Veilix s&apos;appuie sur des prestataires qui tiennent leurs propres journaux techniques. Ils échappent au contrôle direct de Veilix, qui les limite par sa configuration : par exemple, aucun suivi des ouvertures ni des clics n&apos;est ajouté aux messages remis par Scaleway.</p>
      <Table
        head={['Prestataire', 'Rôle', 'Serveurs', 'Société', 'Ce qu’il peut journaliser']}
        rows={[
          ['Hetzner', 'Serveur : site, API, base de données, serveur de messagerie (Stalwart) et sauvegardes chiffrées', 'Union européenne (serveur à Falkenstein, Allemagne ; sauvegardes à Helsinki, Finlande)', 'Allemande', 'Aucun journal des requêtes. Journaux techniques sans adresse e-mail, sans adresse IP ni contenu. Sauvegardes chiffrées toutes les heures, conservées 14 jours au plus : un message encore en file d’attente, ou sa copie de secours de 10 minutes, au moment d’une sauvegarde y figure, chiffré'],
          ['Scaleway', 'Clé maîtresse (Key Manager) et remise de la plupart des e-mails relayés (Transactional Email)', 'Union européenne (Paris)', 'Française', 'Demandes de déchiffrement des clés de compte, sans les adresses. Messages le temps de leur remise, et journal d’envoi (expéditeur, destinataire, statut) pour une durée fixée par son offre'],
          ['Stripe', 'Paiements', 'Selon Stripe', 'Américaine', 'Données de paiement, que Veilix ne voit pas'],
          ['OVH', 'Nom de domaine et DNS', 'Union européenne', 'Française', 'Résolution DNS'],
        ]}
      />

      <h2 id="souverainete">Hébergé en Europe ne veut pas dire souverain</h2>
      <p>Le serveur de Veilix, sa messagerie, l&apos;envoi des e-mails et la clé maîtresse sont chez des sociétés européennes. Stripe, qui traitera les paiements, reste une <strong>société américaine</strong>. Le <strong>CLOUD Act</strong> permet aux autorités américaines d&apos;exiger d&apos;une société américaine les données qu&apos;elle contrôle, où que se trouvent ses serveurs. La localisation des serveurs ne protège donc pas, à elle seule, de cette législation.</p>
      <p>Ce que cela signifie pour vous, concrètement :</p>
      <ul>
        <li><strong>Base de données (Hetzner)</strong> : vos adresses y sont chiffrées avec la clé de votre compte, elle-même protégée par la clé maîtresse conservée chez Scaleway. Ni l&apos;un ni l&apos;autre n&apos;est soumis au CLOUD Act.</li>
        <li><strong>Acheminement (Stalwart et Scaleway)</strong> : notre serveur de messagerie et Scaleway (ou notre serveur seul, en envoi direct) voient le contenu des e-mails et votre adresse de destination le temps du relais, comme tout service de relais. Aucun des deux n&apos;est soumis au CLOUD Act. Le chiffrement PGP protège le contenu, pas les adresses.</li>
        <li><strong>Paiements (Stripe)</strong> : Stripe traite vos données de paiement, que Veilix ne voit pas. Il ne voit ni vos alias, ni vos adresses de destination, ni vos e-mails.</li>
      </ul>
      <p>Jusqu&apos;au 13 décembre 2026, les e-mails passaient par Mailgun, une société américaine. Ils passent désormais par notre propre serveur de messagerie et par Scaleway, comme prévu à la <Link href="/feuille-de-route">feuille de route</Link>. Le code étant open source, vous pouvez aussi <a href="https://github.com/VeilixHQ/Veilix">héberger Veilix vous-même</a> chez le prestataire de votre choix.</p>

      <h2 id="limites">Les limites, en toute honnêteté</h2>
      <ul>
        <li><strong>L&apos;e-mail n&apos;est pas chiffré de bout en bout par défaut.</strong> Pendant le relais, notre serveur, Scaleway et votre fournisseur de messagerie traitent le contenu. Le chiffrement PGP, disponible avec le Pack de lancement, chiffre le message avant sa remise dans votre boîte.</li>
        <li><strong>Veilix connaît le lien entre un alias et votre adresse</strong>, chiffré au repos, pour pouvoir relayer. Ce n&apos;est pas du « zéro connaissance » : le serveur en fonctionnement peut lire votre adresse.</li>
        <li><strong>Le prestataire de paiement est américain</strong> (Stripe) et soumis au CLOUD Act, même avec des serveurs en Europe.</li>
        <li><strong>Le contenu peut vous identifier</strong> : une signature ou un nom dans le texte d&apos;une réponse reste visible par votre correspondant.</li>
        <li><strong>Votre fournisseur de messagerie voit les messages relayés</strong>, comme tous ceux que vous recevez.</li>
        <li><strong>Sans aucun de vos moyens de récupération, aucune récupération n&apos;est possible</strong> : Veilix ne peut pas les remplacer.</li>
      </ul>

      <h2 id="controle">Vos données, sous votre contrôle</h2>
      <ul>
        <li>Supprimer un alias efface ses données associées : libellé, compteurs, expéditeurs bloqués, correspondants. Pour un alias de domaine personnalisé, seule une empreinte de son adresse est gardée, pour que le catch-all ne le recrée jamais : elle est effacée avec le domaine ou le compte.</li>
        <li>Exporter vos données depuis <strong>Paramètres, Confidentialité et données</strong>.</li>
        <li>Supprimer votre compte depuis <strong>Paramètres, Actions dangereuses</strong> : clé, alias, adresses de destination et données associées sont effacés immédiatement de la base de données, puis des sauvegardes chiffrées au plus tard 14 jours après. Seule exception : pour un compte suspendu pour plaintes, l’empreinte de ses adresses de destination est gardée (voir le tableau).</li>
        <li>Pour toute question : <a href="mailto:legal@veilix.fr">legal@veilix.fr</a>.</li>
      </ul>

      <h2 id="verifier">Vérifier par vous-même</h2>
      <p>Tout ce qui est décrit ici se vérifie dans le <a href="https://github.com/VeilixHQ/Veilix">code source de Veilix</a> : les tables de la base de données dans <code>Backend/app/models</code>, le chiffrement par compte dans <code>Backend/app/core/envelope.py</code> et <code>Backend/app/core/kek.py</code>, la récupération par passkey ou fichier dans <code>veilix-frontend/lib/recovery.ts</code> et le relais dans <code>Backend/app/services/inbound_service.py</code>. Voir aussi la page <Link href="/securite">Sécurité</Link>, la <Link href="/confidentialite">politique de confidentialité</Link> et la <Link href="/feuille-de-route">feuille de route</Link> des prochaines fonctionnalités.</p>

      <h2 id="faq">Questions fréquentes</h2>
      {FAQ.map(item => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
    </ContentShell>
  )
}
