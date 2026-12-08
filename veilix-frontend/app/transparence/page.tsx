import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import { TableScroll } from '@/components/content/TableScroll'

const PATH = '/transparence'
const TITLE = 'Transparence : ce que Veilix conserve et ne conserve pas'
const DESCRIPTION = "No Logs, sans mot de passe, anonymat : ce que Veilix stocke, chiffre et efface, d'après son code open source. Données, chiffrement, prestataires, CLOUD Act et limites."
const UPDATED = '2026-12-01'

const FAQ = [
  { q: 'Veilix lit-il ou stocke-t-il mes e-mails ?', a: "Non. Le contenu des messages et leurs pièces jointes sont traités en mémoire le temps du relais, puis transmis à votre boîte. Veilix n'enregistre ni le contenu, ni l'historique des messages." },
  { q: "Que signifie « No Logs » chez Veilix ?", a: "Veilix ne tient aucun journal d'activité : pas d'historique des messages, pas d'adresse IP de visiteur enregistrée en clair, pas de contenu. Sont conservés : des compteurs (nombre de messages transférés ou bloqués), des empreintes techniques à durée limitée et, pour le signalement des expéditeurs inhabituels et les réponses, l'empreinte du domaine de chaque nouvel expéditeur et l'adresse chiffrée des correspondants à qui vous répondez, effacées avec l'alias." },
  { q: 'Veilix connaît-il mon adresse e-mail personnelle ?', a: "Oui, il en a besoin pour vous relayer les messages, y compris quand vous n'êtes pas connecté. Elle est chiffrée en AES-256-GCM dans la base de données avec une clé propre à votre compte, et n'est déchiffrée qu'en mémoire, au moment du relais. C'est un chiffrement au repos, pas un chiffrement « zéro connaissance » : le serveur en fonctionnement peut la lire." },
  { q: 'Veilix est-il soumis au CLOUD Act ?', a: "Indirectement, oui. Nos serveurs sont dans l'Union européenne, mais Railway, Vercel, Mailgun et Stripe sont des sociétés américaines, que la loi américaine peut contraindre à livrer des données qu'elles hébergent, même en Europe. Vos adresses y sont chiffrées, mais Veilix ne revendique pas de souveraineté européenne complète tant que ces prestataires ne sont pas remplacés." },
  { q: 'Comment supprimer toutes mes données ?', a: "Depuis Paramètres, Actions dangereuses, la suppression du compte efface votre clé, vos alias, vos adresses de destination et les données associées." },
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
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: UPDATED, modified: UPDATED, breadcrumb: 'Transparence', faq: FAQ })) }} />

      <h1>Transparence : ce que Veilix conserve, et ce qu&apos;il ne conserve pas</h1>
      <p className="lead">Veilix ne lit pas et ne stocke pas le contenu de vos e-mails, et ne tient aucun journal d&apos;activité. Pour faire fonctionner vos alias, il conserve uniquement les données nécessaires, chiffrées ou réduites à une empreinte dès que c&apos;est possible.</p>
      <p>Cette page détaille chacune de ces données d&apos;après le code source de Veilix, publié sous licence AGPL-3.0. Elle précise aussi ce que voient nos prestataires et les limites propres au protocole e-mail.</p>
      <p className="updated">Mise à jour le 1er décembre 2026</p>
      <p>Les faits les plus souvent mal rapportés sur Veilix (code ouvert, chiffrement PGP, hébergement) sont réunis sur la page <Link href="/faits-verifies">Faits vérifiés</Link>.</p>

      <h2 id="engagements">Ce que veulent dire nos engagements</h2>
      <h3>No Logs : aucun journal d&apos;activité</h3>
      <p>Veilix n&apos;enregistre ni l&apos;historique de vos messages ni leur contenu : aucune liste des e-mails reçus, de leurs expéditeurs ou de leurs dates. Le journal d&apos;accès du serveur est désactivé, et les journaux techniques de l&apos;application ne contiennent que le type d&apos;événement (par exemple « message transféré »), sans adresse, sans adresse IP et sans contenu.</p>
      <p>Ce qui est conservé : des <strong>compteurs</strong> (nombre de messages transférés et bloqués par alias), la <strong>date de dernière activité</strong> du compte et des <strong>empreintes techniques</strong> effacées automatiquement après quelques jours. Pour le signalement des expéditeurs inhabituels et les réponses depuis un alias, Veilix retient aussi l&apos;<strong>empreinte du domaine de chaque nouvel expéditeur</strong> et la date de sa première apparition, ainsi que l&apos;<strong>adresse chiffrée des correspondants à qui vous répondez</strong>. Ces données sont effacées avec l&apos;alias (détail ci-dessous).</p>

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
      <p>Concrètement, chaque compte possède <strong>sa propre clé de chiffrement</strong> (AES-256-GCM), qui protège ses adresses de destination, son adresse de contact, ses expéditeurs bloqués et ses correspondants. Cette clé de compte est elle-même chiffrée par une clé maîtresse, gardée hors de la base de données. Une copie volée de la base ne suffit donc pas à lire les adresses, et le chiffré d&apos;un compte ne s&apos;ouvre pas avec la clé d&apos;un autre.</p>
      <p>La limite, en toute honnêteté : un attaquant qui prendrait le contrôle du serveur <em>en fonctionnement</em> pourrait demander le déchiffrement des adresses, comme le fait le relais. Aujourd&apos;hui, la clé maîtresse est une variable d&apos;environnement du serveur, chez Railway. Le code permet déjà de la confier à un service de gestion de clés séparé, qui journalise et limite chaque déchiffrement (OpenBao auto-hébergé, ou Scaleway Key Manager, d&apos;une société française) : c&apos;est la prochaine étape prévue.</p>

      <h3>Anonymat : ce que voient les sites</h3>
      <p>Un site ne voit que votre alias, par exemple <code>x7k2m9pl4q@alias.veilix.fr</code>. Lorsque vous répondez depuis un alias, votre adresse e-mail personnelle est retirée du message avant son envoi. Les limites de cet anonymat sont décrites plus bas.</p>

      <h3 id="continuite">Continuité : si Veilix devait fermer</h3>
      <p>Si Veilix devait cesser son activité, vous seriez prévenu <strong>au moins 60 jours avant</strong> la date de fermeture, par un e-mail envoyé dans vos boîtes de destination, celles qui reçoivent déjà vos messages et le rapport hebdomadaire. Veilix n’a besoin d’aucune autre donnée pour vous joindre.</p>
      <p>Jusqu’à cette date, vos alias continuent de relayer vos e-mails normalement. Vous gardez le temps de remplacer chaque alias sur les sites concernés, et vous pouvez exporter à tout moment la liste complète de vos alias, de leurs libellés et de leurs réglages depuis Paramètres.</p>
      <p>C’est un engagement public, pas une clause des conditions d’utilisation. Il est publié ici pour que chacun puisse le vérifier et nous le rappeler.</p>

      <h2 id="donnees">Les données conservées, une par une</h2>
      <Table
        head={['Donnée', 'Pourquoi', 'Protection', 'Durée']}
        rows={[
          ['Empreinte de votre clé', 'Reconnaître votre compte', 'Empreinte SHA-256, la clé reste dans votre navigateur', "Jusqu'à la suppression du compte"],
          ['Adresse de contact (bêta)', 'Communiquer avec vous pendant la bêta, uniquement', 'Chiffrée (AES-256-GCM) avec la clé de votre compte', "Jusqu'à la suppression du compte"],
          ['Clé de chiffrement de votre compte', 'Chiffrer vos adresses', 'Elle-même chiffrée par la clé maîtresse, gardée hors de la base', "Jusqu'à la suppression du compte"],
          ['Moyens de récupération (passkey, fichier)', 'Retrouver votre accès sur un nouvel appareil', "Bloc chiffré sur votre appareil, que le serveur ne peut pas ouvrir, et empreinte SHA-256 de l'identifiant", "Jusqu'à leur révocation ou la suppression du compte"],
          ['Alias', 'Recevoir les messages', 'En clair, nécessaire au routage', "Jusqu'à la suppression de l'alias ou du compte"],
          ["Libellé de l'alias", "Vous aider à l'organiser", 'En clair', "Jusqu'à la suppression de l'alias"],
          ['Adresses de destination', 'Relayer les messages', 'Chiffrées (AES-256-GCM) avec la clé de votre compte, retrouvées par une empreinte HMAC', "Jusqu'à la suppression de l'alias ou du compte"],
          ['Compteurs par alias', 'Statistiques transférés / bloqués', 'Nombres uniquement', "Jusqu'à la suppression de l'alias"],
          ['Domaines expéditeurs déjà vus', 'Alertes de fuite', "Empreinte HMAC du domaine, jamais l'adresse", "Jusqu'à la suppression de l'alias"],
          ['Expéditeurs bloqués', 'Bloquer une adresse ou un domaine', 'Chiffrés, avec empreinte HMAC', "Jusqu'au déblocage ou à la suppression"],
          ['Correspondants à qui vous répondez', 'Acheminer vos réponses depuis l’alias', 'Adresse chiffrée', "Jusqu'à la suppression de l'alias"],
          ['Clé PGP publique', 'Chiffrer les messages relayés', 'Publique par nature', "Jusqu'à son retrait"],
          ['Clés API', 'Accès programmatique', 'Empreinte SHA-256 uniquement', "Jusqu'à leur révocation"],
          ['Dates (création, dernière activité, acceptation des conditions)', 'Fonctionnement et bêta', '-', "Jusqu'à la suppression du compte"],
          ['Plan, crédits et préférences', 'Fournir le service', '-', "Jusqu'à la suppression du compte"],
          ['Inscription à la bêta privée', 'Vous inviter', 'Adresse chiffrée', 'Effacée à la fin de la phase de bêta'],
          ['Inscription à la liste d’attente du lancement', 'Vous prévenir de l’ouverture', 'Adresse chiffrée', 'Effacée dès l’envoi de l’e-mail d’ouverture, ou à tout moment par le lien de désinscription'],
          ['Compteurs anti-abus', 'Limiter les requêtes abusives', 'Identifiants, dont l’adresse IP, réduits à une empreinte HMAC', '2 jours au maximum'],
          ['Empreintes des messages reçus', 'Éviter les doublons', 'Empreintes uniquement', '3 jours au maximum'],
        ]}
      />

      <h2 id="jamais">Ce que Veilix ne conserve jamais</h2>
      <ul>
        <li>Le <strong>contenu</strong> de vos e-mails et leurs pièces jointes.</li>
        <li>L&apos;<strong>historique</strong> des messages : la liste des e-mails reçus, l&apos;adresse de leurs expéditeurs et leurs dates.</li>
        <li>Les <strong>adresses IP</strong> des visiteurs en clair.</li>
        <li>Votre <strong>phrase de récupération</strong>, votre clé en clair, ni le secret de vos passkeys et fichiers de récupération.</li>
        <li>Un <strong>mot de passe</strong> : il n&apos;y en a pas.</li>
        <li>Des <strong>cookies de suivi</strong> ou des traceurs publicitaires.</li>
      </ul>

      <h2 id="parcours">Le parcours d&apos;un e-mail</h2>
      <ol>
        <li>Un expéditeur écrit à votre alias. Mailgun, notre prestataire d&apos;acheminement, reçoit le message dans sa région européenne.</li>
        <li>Mailgun le transmet à l&apos;API de Veilix, hébergée à Amsterdam, avec une signature que Veilix vérifie.</li>
        <li>Veilix retrouve l&apos;alias, applique vos blocages, les contrôles anti-usurpation (SPF, DKIM, DMARC) et anti-spam, puis déchiffre votre adresse de destination en mémoire.</li>
        <li>Si vous avez ajouté une clé PGP, le message est chiffré (PGP/MIME) avant d&apos;être relayé.</li>
        <li>Mailgun remet le message à votre boîte. Veilix ne garde que les compteurs et une empreinte anti-doublon de 3 jours.</li>
      </ol>

      <h2 id="prestataires">Nos prestataires et leurs propres journaux</h2>
      <p>Comme tout service en ligne, Veilix s&apos;appuie sur des prestataires qui tiennent leurs propres journaux techniques. Ils échappent au contrôle direct de Veilix, qui les limite par sa configuration : par exemple, le suivi des ouvertures et des clics est désactivé chez Mailgun.</p>
      <Table
        head={['Prestataire', 'Rôle', 'Serveurs', 'Société', 'Ce qu’il peut journaliser']}
        rows={[
          ['Railway', 'API et base de données', 'Union européenne (Amsterdam)', 'Américaine', 'Requêtes HTTP (adresse IP, page demandée, navigateur), pour une durée fixée par Railway'],
          ['Vercel', 'Site veilix.fr', 'Fonctions à Paris, fichiers statiques servis par son réseau mondial', 'Américaine', 'Requêtes vers le site, pour une durée fixée par Vercel, et statistiques de visite des pages publiques, sans cookie'],
          ['Mailgun', 'Réception et envoi des e-mails', 'Région européenne', 'Américaine', 'Messages le temps de leur remise, et événements (expéditeur, destinataire, statut) pour une durée fixée par son offre'],
          ['Stripe', 'Paiements', 'Selon Stripe', 'Américaine', 'Données de paiement, que Veilix ne voit pas'],
          ['OVH', 'Nom de domaine et DNS', 'Union européenne', 'Française', 'Résolution DNS'],
        ]}
      />

      <h2 id="souverainete">Hébergé en Europe ne veut pas dire souverain</h2>
      <p>Les serveurs de Veilix sont dans l&apos;Union européenne. Mais Railway, Vercel, Mailgun et Stripe sont des <strong>sociétés américaines</strong>. Le <strong>CLOUD Act</strong> permet aux autorités américaines d&apos;exiger d&apos;une société américaine les données qu&apos;elle contrôle, où que se trouvent ses serveurs. La localisation des serveurs ne protège donc pas, à elle seule, de cette législation.</p>
      <p>Ce que cela signifie pour vous, concrètement :</p>
      <ul>
        <li><strong>Base de données (Railway)</strong> : vos adresses y sont chiffrées avec la clé de votre compte. Tant que la clé maîtresse est une variable d&apos;environnement chez Railway, un hébergeur contraint pourrait en théorie accéder aux deux. Confier cette clé à un service européen distinct supprime ce risque : c&apos;est notre prochaine étape.</li>
        <li><strong>Acheminement (Mailgun)</strong> : Mailgun voit le contenu des e-mails et votre adresse de destination le temps de la remise, comme tout service de relais. Le chiffrement PGP protège le contenu, pas les adresses.</li>
        <li><strong>Site (Vercel)</strong> : Vercel voit les requêtes vers les pages, pas vos adresses, qui transitent directement entre votre navigateur et l&apos;API.</li>
      </ul>
      <p>Nous préférons le dire clairement plutôt que d&apos;afficher une souveraineté européenne que nous n&apos;avons pas encore. Le passage à des prestataires européens (hébergement, envoi des e-mails, gestion des clés) est inscrit à la <Link href="/feuille-de-route">feuille de route</Link>. Le code étant open source, vous pouvez aussi <a href="https://github.com/VeilixHQ/Veilix">héberger Veilix vous-même</a> chez le prestataire de votre choix.</p>

      <h2 id="limites">Les limites, en toute honnêteté</h2>
      <ul>
        <li><strong>L&apos;e-mail n&apos;est pas chiffré de bout en bout par défaut.</strong> Pendant le relais, Mailgun et votre fournisseur de messagerie traitent le contenu. Le chiffrement PGP, disponible avec le Pack de lancement, chiffre le message avant sa remise dans votre boîte.</li>
        <li><strong>Veilix connaît le lien entre un alias et votre adresse</strong>, chiffré au repos, pour pouvoir relayer. Ce n&apos;est pas du « zéro connaissance » : le serveur en fonctionnement peut lire votre adresse.</li>
        <li><strong>Plusieurs prestataires sont américains</strong> et soumis au CLOUD Act, même avec des serveurs en Europe.</li>
        <li><strong>Le contenu peut vous identifier</strong> : une signature ou un nom dans le texte d&apos;une réponse reste visible par votre correspondant.</li>
        <li><strong>Votre fournisseur de messagerie voit les messages relayés</strong>, comme tous ceux que vous recevez.</li>
        <li><strong>Sans aucun de vos moyens de récupération, aucune récupération n&apos;est possible</strong> : Veilix ne peut pas les remplacer.</li>
      </ul>

      <h2 id="controle">Vos données, sous votre contrôle</h2>
      <ul>
        <li>Supprimer un alias efface ses données associées : libellé, compteurs, expéditeurs bloqués, correspondants.</li>
        <li>Exporter vos données depuis <strong>Paramètres, Confidentialité et données</strong>.</li>
        <li>Supprimer votre compte depuis <strong>Paramètres, Actions dangereuses</strong> : clé, alias, adresses de destination et données associées sont effacés.</li>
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
