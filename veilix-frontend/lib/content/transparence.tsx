import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'

const en = (href: string) => localizedHref(href, 'en')

export const TRANSPARENCE_PATH = '/transparence'
export const TRANSPARENCE_UPDATED = '2026-12-24'

const fr = {
  meta: { title: 'Transparence\u00a0: données conservées et No Logs | Veilix', description: "No Logs, sans mot de passe\u00a0: ce que Veilix stocke, chiffre et efface, d’après son code open source. Chiffrement, prestataires, CLOUD Act et limites." },
  articleTitle: 'Transparence\u00a0: ce que Veilix conserve et ne conserve pas',
  breadcrumb: 'Transparence',
  tableLabel: 'Tableau : ',
  faq: [
    { q: 'Veilix lit-il ou stocke-t-il mes e-mails\u00a0?', a: "Non. Veilix relaie vos messages, il ne les archive pas. Pour pouvoir renvoyer lui-même un message que Scaleway refuserait, il garde une copie chiffrée de chaque message confié à Scaleway le temps du transit\u00a0: elle est effacée dès que la remise est confirmée, au plus tard après 10 minutes, et n’entre jamais dans les sauvegardes. Un message qui ne peut pas être remis tout de suite attend dans la file d’attente de notre serveur de messagerie, 2 jours au plus, et peut alors figurer dans une sauvegarde chiffrée. Veilix ne conserve ni le contenu, ni l’objet, ni la liste complète de vos messages. Scaleway, qui remet la plupart d’entre eux, tient en revanche un journal d’envoi avec l’expéditeur, le destinataire, l’objet et le statut de chaque message." },
    { q: "Que signifie «\u00a0No Logs\u00a0» chez Veilix\u00a0?", a: "Veilix ne tient aucun journal de vos e-mails\u00a0: ni objet, ni liste complète des messages, pas de contenu archivé, pas d’adresse IP de visiteur en clair. Comme tout serveur, il tient des journaux techniques, effacés après 7 jours au plus\u00a0: ceux de l’API et du site notent des erreurs et des types d’événements, sans contenu ni adresse IP, et masquent les adresses e-mail\u00a0; ceux du serveur de messagerie se limitent à ses erreurs. Sont conservés\u00a0: trois compteurs par alias (messages transférés, bloqués et non remis), des empreintes techniques à durée limitée et, pour les réponses et le signalement des expéditeurs inhabituels, l’adresse chiffrée de chaque expéditeur authentifié de l’alias et l’empreinte de son domaine, sans date, effacées avec l’alias. Pour garder un échange dans le même fil, Veilix conserve aussi ses derniers identifiants techniques, chiffrés, et la date de son dernier message, effacés 30 jours après ce message. Cet engagement porte sur Veilix\u00a0: Scaleway, qui remet la plupart des messages, tient son propre journal d’envoi (expéditeur, destinataire, objet, statut)." },
    { q: 'Veilix connaît-il mon adresse e-mail personnelle\u00a0?', a: "Oui, il en a besoin pour vous relayer les messages, y compris quand vous n’êtes pas connecté. Elle est chiffrée en AES-256-GCM dans la base de données avec une clé propre à votre compte, et n’est déchiffrée qu’au moment du relais, le temps de la remise. C’est un chiffrement au repos, pas un chiffrement «\u00a0zéro connaissance\u00a0»\u00a0: le serveur en fonctionnement peut la lire, et une image complète de son disque contient les accès nécessaires pour la déchiffrer." },
    { q: 'Veilix est-il soumis au CLOUD Act\u00a0?', a: "Pas pour vos e-mails. Le serveur et la messagerie (Hetzner, société allemande), l’envoi des e-mails et la clé maîtresse (Scaleway, société française) ne relèvent pas du droit américain. Depuis le 13 décembre 2026, Veilix ne confie plus aucun e-mail à un prestataire américain\u00a0; votre propre messagerie peut l’être, si vous utilisez Gmail ou Outlook. Seul Stripe, qui traite les paiements, est une société américaine, que la loi américaine peut contraindre à livrer des données qu’elle traite, même en Europe\u00a0: Veilix ne revendique donc pas de souveraineté complète." },
    { q: 'Comment supprimer toutes mes données\u00a0?', a: "Depuis Paramètres, Données et compte, la suppression du compte efface votre clé, vos alias, vos adresses de destination et les données associées. Elles disparaissent immédiatement de la base de données, puis des sauvegardes chiffrées au plus tard 15 jours après, sauf si la sauvegarde de la base échoue durablement\u00a0: sa dernière copie valable est alors gardée jusqu’à la reprise des sauvegardes. Des compteurs anti-abus, réduits à une empreinte, s’effacent sous 2 jours. L’empreinte de la carte utilisée pour un essai gratuit est gardée 3 ans. Le journal d’envoi de Scaleway n’est pas effacé avec le compte\u00a0: demandez son effacement à legal@veilix.fr, en indiquant l’adresse concernée. Deux exceptions\u00a0: pour un compte suspendu pour abus, l’empreinte de ses adresses de destination est gardée\u00a0; pour un compte banni pour fraude, son code d’accès révoqué, sans limite de durée, et, jusqu’à la fin de la phase de bêta, l’empreinte de son adresse de contact." },
  ],
  h1: 'Transparence\u00a0: ce que Veilix conserve, et ce qu’il ne conserve pas',
  lead: 'Veilix relaie vos e-mails sans les lire ni les archiver, et ne tient aucun journal de vos messages. Pour faire fonctionner vos alias, il garde le strict nécessaire, chiffré ou réduit à une empreinte dès que c’est possible.',
  intro: 'Cette page détaille chacune de ces données d’après le code source de Veilix, publié sous licence AGPL-3.0. Elle précise aussi ce que voient nos prestataires et les limites propres au protocole e-mail.',
  factsPointer: <>Les faits les plus souvent mal rapportés sur Veilix (code ouvert, chiffrement PGP, hébergement) sont réunis sur la page <Link href="/faits-verifies">Faits vérifiés</Link>.</>,
  commitments: { title: 'Ce que veulent dire nos engagements' },
  noLogs: {
    title: <>No Logs&nbsp;: aucun journal de vos e-mails</>,
    body: (
      <>
        <p>Veilix n’archive pas le contenu de vos messages et ne garde ni leur objet, ni la liste complète des e-mails reçus. Chaque message confié à Scaleway a une copie de secours, chiffrée le temps du transit, effacée dès que la remise est confirmée et au plus tard après 10 minutes&nbsp;; elle n’entre jamais dans les sauvegardes. Le journal d’accès du serveur est désactivé. Les journaux techniques de l’API et du site notent des erreurs et des types d’événements, par exemple «&nbsp;message refusé&nbsp;», sans contenu ni adresse IP, et masquent les adresses e-mail. Ceux du serveur de messagerie se limitent à ses erreurs, et il n’envoie aucun rapport à des tiers. Son filtre anti-spam interroge en revanche, par DNS, des <strong>listes de blocage tierces</strong> sur les adresses IP, les domaines, les adresses e-mail et les liens présents dans un message. Tous les journaux du serveur sont effacés après 7 jours au plus. Le serveur de messagerie garde l’adresse IP des machines qu’il a bloquées pour abus.</p>
        <p>Ce qui est conservé&nbsp;: trois <strong>compteurs</strong> par alias (messages transférés, bloqués et non remis), la date d’une fuite détectée, et des <strong>empreintes techniques</strong> effacées automatiquement, comme l’empreinte anti-doublon de chaque message reçu, à l’heure près, gardée 3 jours. Pour que vous puissiez répondre depuis un alias, Veilix garde l’<strong>adresse chiffrée de chaque expéditeur authentifié</strong> qui lui écrit&nbsp;; pour signaler un expéditeur inhabituel, l’<strong>empreinte du domaine de chaque expéditeur</strong>. Ni l’une ni l’autre ne porte de date&nbsp;: seul leur ordre d’enregistrement reste déductible. Ces données sont effacées avec l’alias (détail ci-dessous).</p>
        <p>Pour que vos échanges restent dans le <strong>même fil</strong>, Veilix garde aussi les derniers identifiants techniques (Message-ID) de chaque échange, 10 au plus par sens, chiffrés avec la clé de votre compte, et la date de son dernier message. Ils sont effacés 30 jours après ce message et figurent dans l’export de vos données.</p>
      </>
    ),
  },
  noAccount: {
    title: <>No Account&nbsp;: ni identifiant ni mot de passe</>,
    body: (
      <>
        <p>Votre accès repose sur une clé cryptographique générée dans votre navigateur, avec une phrase de récupération de 12 mots (norme BIP39). Cette phrase n’est jamais envoyée à Veilix. Le serveur ne conserve qu’une <strong>empreinte SHA-256</strong> de l’identifiant de votre clé.</p>
        <p>Une <strong>adresse e-mail de contact</strong> est demandée pour la bêta privée et facultative à partir de la bêta publique. Elle sert <strong>uniquement à vous écrire au sujet de votre compte</strong>&nbsp;: la bêta (code d’accès, informations sur le test), le paiement et votre contrat (confirmation, résiliation, rappel avant un renouvellement annuel ou la fin de l’essai, message unique si l’essai a commencé sans alias), les alertes sur vos domaines personnalisés, l’avis de renouvellement de votre clé et les avis de sécurité (alias ou catch-all déplacés, alias supprimé d’un domaine créé de nouveau, moyen de récupération ou clé API ajoutés, extension connectée, données exportées), les annonces importantes sur le service (son arrêt ou une hausse de prix, par exemple). Pendant la bêta, elle apparaît aussi dans la liste des testeurs consultée par l’équipe Veilix. Elle est chiffrée et ne sert jamais d’identifiant de connexion. Sans adresse de contact, les e-mails sur votre contrat partent à votre adresse de facturation, demandée à Stripe au moment de l’envoi et jamais enregistrée par Veilix. Une annonce importante sur le service peut aussi être envoyée à vos boîtes de réception confirmées.</p>
        <p>Pour retrouver votre accès sur un nouvel appareil, vous choisissez un ou plusieurs moyens, tous sans mot de passe&nbsp;:</p>
        <ul>
          <li>une <strong>passkey</strong> (Face ID, empreinte, Windows Hello, clé de sécurité). Votre appareil en tire un secret (extension WebAuthn PRF) qui chiffre votre clé Veilix avant tout envoi&nbsp;;</li>
          <li>un <strong>fichier de récupération</strong>, qui contient le secret de déchiffrement&nbsp;;</li>
          <li>la <strong>phrase de 12 mots</strong> (norme BIP39), qui ne quitte jamais votre navigateur.</li>
        </ul>
        <p>Pour la passkey et le fichier, le serveur garde un <strong>bloc chiffré</strong> qu’il ne peut pas ouvrir, retrouvé par une empreinte SHA-256, et, pour la passkey, sa <strong>clé publique</strong> et son compteur d’utilisation, qui servent à vérifier sa signature. Vous pouvez révoquer chaque moyen depuis Paramètres, Sécurité et accès. Il n’existe <strong>pas de récupération par e-mail</strong>&nbsp;: si vous perdez tous vos moyens, Veilix ne peut pas restaurer votre accès.</p>
      </>
    ),
  },
  encryption: {
    title: <>Chiffré au repos, pas «&nbsp;zéro connaissance&nbsp;»</>,
    body: (
      <>
        <p>Veilix doit relayer vos e-mails même quand vous n’êtes pas connecté. Le serveur doit donc pouvoir lire votre adresse de destination à tout moment&nbsp;: un chiffrement que seul votre navigateur saurait ouvrir rendrait le relais impossible. Nous parlons donc de <strong>données chiffrées au repos</strong>, et non de chiffrement de bout en bout ou «&nbsp;zéro connaissance&nbsp;».</p>
        <p>Concrètement, chaque compte possède <strong>sa propre clé de chiffrement</strong> (AES-256-GCM), qui protège ses adresses de destination, son adresse de contact, ses expéditeurs bloqués, ses correspondants et sa clé PGP publique. Cette clé de compte est elle-même chiffrée par une clé maîtresse, gardée hors de la base de données. Une copie volée de la base ne suffit donc pas à lire les adresses, et le chiffré d’un compte ne s’ouvre pas avec la clé d’un autre.</p>
        <p>La limite, en toute honnêteté&nbsp;: un attaquant qui prendrait le contrôle du serveur <em>en fonctionnement</em> pourrait demander le déchiffrement des adresses, comme le fait le relais. La clé maîtresse n’est pas sur le serveur&nbsp;: elle reste dans Scaleway Key Manager, un service de gestion de clés d’une société française, à Paris. Le serveur lui demande de déchiffrer la clé d’un compte quand il en a besoin, et ne peut pas l’exporter. Une copie de la base de données ou d’une sauvegarde ne suffit donc pas à lire les adresses&nbsp;: les secrets du serveur sont sauvegardés à part, chiffrés pour une autre clé. En revanche, le serveur garde sur son disque les clés et les accès dont le service a besoin pour fonctionner&nbsp;: quelqu’un qui contrôle le serveur en fonctionnement, ou qui obtient une image complète de son disque, en dispose aussi.</p>
      </>
    ),
  },
  anonymity: {
    title: <>Anonymat&nbsp;: ce que voient les sites</>,
    body: <p>Un site ne voit que votre alias, par exemple <code>x7k2m9pl4q@alias.veilix.fr</code>. Lorsque vous répondez depuis un alias, votre adresse e-mail personnelle est retirée du message avant son envoi, comme les pièces jointes qui la contiennent et votre signature OpenPGP ou S/MIME&nbsp;; vous êtes alors prévenu. La réponse n’est possible qu’aux expéditeurs authentifiés (SPF, DKIM ou DMARC), et votre réponse n’est relayée que si elle est elle-même authentifiée. Les limites de cet anonymat sont décrites plus bas.</p>,
  },
  data: {
    title: 'Les données conservées, une par une',
    head: ['Donnée', 'Pourquoi', 'Protection', 'Durée'],
    rows: [
      ['Empreinte de votre clé', 'Reconnaître votre compte', 'Empreinte SHA-256, la clé reste dans votre navigateur', "Jusqu’à la suppression du compte"],
      ['Adresse de contact, si vous en donnez une', 'Vous écrire au sujet de votre compte, uniquement\u00a0: bêta, paiement et contrat, alertes sur vos domaines, renouvellement de votre clé, avis de sécurité, annonces importantes sur le service', 'Chiffrée (AES-256-GCM) avec la clé de votre compte, avec une empreinte HMAC', "Jusqu’à la suppression du compte"],
      ['Clé de chiffrement de votre compte', 'Chiffrer vos adresses', 'Elle-même chiffrée par la clé maîtresse, gardée hors de la base', "Jusqu’à la suppression du compte"],
      ['Moyens de récupération (passkey, fichier)', 'Retrouver votre accès sur un nouvel appareil', "Bloc chiffré sur votre appareil, que le serveur ne peut pas ouvrir, et empreinte SHA-256 de l’identifiant. Pour une passkey, sa clé publique et son compteur d’utilisation, en clair", "Jusqu’à leur révocation, au renouvellement de votre clé ou à la suppression du compte"],
      ['Libellés des moyens de récupération', 'Les distinguer dans Paramètres, Sécurité et accès', 'En clair, 64 caractères au plus (le site y inscrit «\u00a0Veilix\u00a0» et la date d’ajout), avec les dates de création et de dernière utilisation', "Jusqu’à leur révocation, au renouvellement de votre clé ou à la suppression du compte"],
      ['Alias', 'Recevoir les messages', 'En clair, nécessaire au routage, avec une marque pour ceux que le catch-all a créés', "Jusqu’à la suppression de l’alias ou du compte"],
      ['Domaines personnalisés', 'Recevoir vos messages sur votre propre domaine et signer vos réponses (DKIM)', 'Nom du domaine en clair, nécessaire au routage. Clé DKIM privée chiffrée avec une clé de service, elle-même protégée par la clé maîtresse. Adresse de destination du catch-all chiffrée (AES-256-GCM) avec la clé de votre compte', "Jusqu’à la suppression du domaine ou du compte"],
      ["Libellé de l’alias", "Vous aider à l’organiser", 'En clair', "Jusqu’à la suppression de l’alias"],
      ['Adresses de destination', 'Relayer les messages et, une fois confirmées, vous prévenir du renouvellement de votre clé ou d’une annonce importante sur le service', 'Chiffrées (AES-256-GCM) avec la clé de votre compte, retrouvées par une empreinte HMAC', "Jusqu’au retrait de la boîte de réception ou à la suppression du compte"],
      ['Déplacements d’alias vers une autre boîte', 'Vous permettre d’annuler un déplacement', 'Empreintes HMAC de l’ancienne et de la nouvelle boîte, liste des alias et des catch-all déplacés, date de confirmation de l’ancienne boîte, dates du déplacement et de son annulation, renouvellement éventuel de votre clé depuis le déplacement', '7 jours au plus après le déplacement, même annulé, ou jusqu’à la suppression du compte'],
      ['Compteurs par alias', 'Statistiques\u00a0: messages transférés, bloqués et non remis', "Trois nombres, et la date d’une fuite détectée", "Jusqu’à la suppression de l’alias"],
      ['Domaines expéditeurs déjà vus', 'Alertes de fuite', "Empreinte HMAC du domaine, jamais l’adresse, sans date", "Jusqu’à la suppression de l’alias"],
      ['Expéditeurs bloqués', 'Bloquer une adresse ou un domaine', 'Chiffrés, avec empreinte HMAC, date du blocage et nombre de messages bloqués', "Jusqu’au déblocage ou à la suppression"],
      ['Expéditeurs à qui vous pouvez répondre', 'Acheminer vos réponses depuis l’alias', 'Adresse chiffrée de chaque expéditeur authentifié, sans date', "Jusqu’à la suppression de l’alias"],
      ['Identifiants des derniers messages d’un échange (Message-ID)', 'Garder vos échanges dans le même fil', 'Chiffrés (AES-256-GCM) avec la clé de votre compte, 10 au plus par sens, avec la date du dernier message', '30 jours après le dernier message de l’échange, ou jusqu’à la suppression de l’alias'],
      ['Clé PGP publique et son empreinte', 'Chiffrer les messages relayés', 'Chiffrées (AES-256-GCM) avec la clé de votre compte', "Jusqu’à son retrait ou la suppression du compte"],
      ['Clés API', 'Accès programmatique', "Empreinte SHA-256, plus les 12 premiers caractères («\u00a0vlx_\u00a0» et 8 caractères) pour les reconnaître dans la liste, le nom que vous leur donnez, en clair, leur date d’expiration et le jour de leur dernier usage, sans l’heure", "Jusqu’à leur révocation, au renouvellement de votre clé ou à la suppression du compte. Après son expiration (30, 90 ou 365 jours, au choix), une clé ne donne plus aucun accès, et elle est effacée 30 jours plus tard"],
      ['Appareils de l’extension', 'Connecter l’extension navigateur et limiter le nombre d’appareils', "Empreinte SHA-256 du jeton de chaque appareil, le nom du navigateur et du système (par exemple «\u00a0Chrome sur Windows\u00a0»), en clair, la date de connexion, la date d’expiration et le jour du dernier usage, sans l’heure", "Jusqu’à leur déconnexion, après 90 jours sans usage, au renouvellement de votre clé ou à la suppression du compte"],
      ['Sites associés à un alias', 'Reproposer le même alias sur le même site avec l’extension', 'Nom de domaine du site, sans la page visitée, chiffré (AES-256-GCM) avec la clé de votre compte, 10 au plus par alias, seulement si vous créez ou utilisez l’alias avec l’extension', "Jusqu’à leur retrait, la suppression de l’alias ou du compte"],
      ['État de délivrabilité de vos destinations', 'Suspendre les envois vers une adresse qui rejette les messages', "Empreinte HMAC de l’adresse, jamais l’adresse, avec son état, les nombres et les dates des échecs et des plaintes, et le nombre de messages relayés depuis le premier échec", "Jusqu’à la suppression du compte"],
      ['Réponses signalées comme indésirables', 'Suspendre un compte dont les réponses sont signalées à répétition', "Empreinte HMAC du domaine qui a signalé une réponse, avec la date du signalement, et nombre de signalements", "Jusqu’à la suppression du compte"],
      ['Destinations d’un compte suspendu pour abus', 'Empêcher qu’une suppression de compte lève un blocage pour abus\u00a0: les réponses envoyées depuis ces adresses restent refusées', "Empreinte HMAC de chaque adresse de destination, jamais l’adresse en clair", 'Sans limite, effaçable sur demande à legal@veilix.fr'],
      ['Alias supprimés d’un domaine personnalisé', 'Empêcher le catch-all de recréer un alias que vous avez supprimé', "Empreinte HMAC de l’adresse de l’alias", "Jusqu’à la suppression du domaine ou du compte"],
      ['Dates et état du compte (création, acceptation des conditions, échéances des retours de bêta, derniers avis sur votre clé PGP, suspension et son motif)', 'Fonctionnement et bêta', '-', "Jusqu’à la suppression du compte"],
      ['Plan et préférences', 'Fournir le service', '-', "Jusqu’à la suppression du compte"],
      ['Abonnement', 'Rattacher votre paiement à votre compte', 'Identifiants client et d’abonnement Stripe, état et dates de l’abonnement, en clair', "Jusqu’à la suppression du compte"],
      ['Carte utilisée pour un essai gratuit', 'Limiter l’essai à une fois par carte', 'Empreintes HMAC de la carte et de l’abonnement, avec la date de l’essai, sans numéro de carte ni lien avec votre compte', '3 ans après le début de l’essai, même si le compte est supprimé'],
      ['Avis sur votre contrat', 'Vous envoyer une seule fois la confirmation, l’avis de résiliation, le rappel de renouvellement et les deux messages de l’essai', 'Type d’avis, référence de l’abonnement et dates, sans adresse e-mail', "Jusqu’à la suppression du compte"],
      ['Retours de bêta', 'Améliorer le service pendant la bêta', 'Réponses chiffrées avec une clé de service, lues par l’équipe Veilix, avec leur date', "Jusqu’à la suppression du compte"],
      ['Inscription à la bêta privée', 'Vous inviter', 'Adresse chiffrée, avec empreinte HMAC', 'Effacée à la fin de la phase de bêta'],
      ['Code d’accès à la bêta', 'Vérifier votre invitation', 'Empreinte SHA-256, avec son état et ses dates', "Jusqu’à la suppression du compte. Un code jamais utilisé, ou révoqué pour fraude, reste enregistré"],
      ['Inscription à la liste d’attente du lancement', 'Vous prévenir de l’ouverture', 'Adresse chiffrée, avec empreinte HMAC', 'Effacée dès l’envoi de l’e-mail d’ouverture, ou à tout moment par le lien de désinscription'],
      ['Messages «\u00a0Pas encore décidé\u00a0?\u00a0»', 'Vous envoyer les trois messages demandés', 'Adresse chiffrée, avec empreinte HMAC, dates et nombre de messages envoyés', 'Effacée avec le troisième message, dix jours après votre confirmation, au plus tard au quatorzième jour, ou à tout moment par le lien de désinscription. Sans confirmation, effacée sous 7 jours'],
      ['Compteurs anti-abus', 'Limiter les requêtes abusives et abandonner un message qui interrompt le service à répétition', 'Identifiants (adresse IP, compte, alias, domaine personnalisé ou adresse e-mail) et message en cours de traitement (expéditeur, destinataires et contenu), réduits à une empreinte HMAC', '2 jours au maximum. Les compteurs d’un compte, d’un alias ou d’un domaine personnalisé sont effacés avec lui, celui d’un message dès la fin de son traitement'],
      ['Empreintes des messages reçus', 'Éviter les doublons', 'Empreintes uniquement, à l’heure près, sans objet ni expéditeur', '3 jours au maximum'],
      ['Copie de secours des messages confiés à Scaleway', 'Renvoyer un message que Scaleway refuserait', 'Chiffrée avec une clé de service, jamais sauvegardée', 'Effacée dès la remise confirmée, au plus tard après 10 minutes'],
      ['Sauvegardes chiffrées', 'Restaurer le service après une panne', 'Copie de la base de données, sans les copies de secours des messages, et de la file d’attente de la messagerie, chiffrée (age) avec une clé gardée hors du serveur\u00a0; secrets du serveur à part, pour une autre clé', 'Une sauvegarde toutes les heures, conservée 7 jours, plus 7 instantanés quotidiens\u00a0: 15 jours au plus, y compris pour les données supprimées. Seule exception\u00a0: si la sauvegarde d’une base échoue durablement, sa dernière copie valable, chiffrée, est gardée jusqu’à la reprise des sauvegardes.'],
    ],
  },
  never: {
    title: 'Ce que Veilix ne conserve jamais',
    body: (
      <ul>
        <li>Le <strong>contenu</strong> de vos e-mails et leurs pièces jointes, au-delà du temps de leur remise.</li>
        <li>L’<strong>objet</strong> de vos messages et la <strong>liste complète</strong> des e-mails reçus. Seules traces chez Veilix&nbsp;: une empreinte anti-doublon par message, à l’heure près, effacée sous 3 jours, et les derniers identifiants de chaque échange, effacés sous 30 jours (voir le tableau). Le journal d’envoi de Scaleway est à part&nbsp;: il est décrit avec nos prestataires.</li>
        <li>Les <strong>adresses IP</strong> des visiteurs en clair.</li>
        <li>Votre <strong>phrase de récupération</strong>, votre clé en clair, ni le secret de vos passkeys et fichiers de récupération.</li>
        <li>Un <strong>mot de passe</strong>&nbsp;: il n’y en a pas.</li>
        <li>Des <strong>cookies de suivi</strong> ou des traceurs publicitaires.</li>
      </ul>
    ),
  },
  journey: {
    title: 'Le parcours d’un e-mail',
    body: (
      <ol>
        <li>Un expéditeur écrit à votre alias. Stalwart, notre propre serveur de messagerie à Falkenstein (Allemagne), reçoit le message, refuse les adresses inconnues et vérifie l’expéditeur (SPF, DKIM, DMARC).</li>
        <li>Stalwart le transmet à l’API de Veilix, sur le même serveur, par un réseau interne, et l’efface de sa file une fois remis. Si le message ne peut pas être remis tout de suite, par exemple parce que l’API est momentanément indisponible ou que la boîte de destination le refuse temporairement, il attend dans la file d’attente de Stalwart, sur le serveur, le temps de sa remise, 2 jours au plus&nbsp;: il peut alors figurer dans une sauvegarde chiffrée. Comme dans toute base de données, les octets d’un message effacé peuvent subsister dans les fichiers de Stalwart jusqu’à leur prochaine réécriture, et donc dans une sauvegarde chiffrée.</li>
        <li>Veilix retrouve l’alias, applique vos blocages, les contrôles anti-usurpation (SPF, DKIM, DMARC) et anti-spam, puis déchiffre votre adresse de destination, le temps de la remise.</li>
        <li>Si vous avez ajouté une clé PGP, le message est chiffré (PGP/MIME) avant d’être relayé.</li>
        <li>Scaleway Transactional Email (Paris) remet la plupart des messages à votre boîte. Notre serveur les remet lui-même, sans Scaleway, quand votre boîte est chez Microsoft (Outlook.com, Hotmail, Live), quand le message contient un format que Scaleway n’accepte pas, et, pour un domaine personnalisé, pour vos réponses et les messages d’expéditeurs non authentifiés.</li>
        <li>Si Scaleway refuse un message à cause de son format, notre serveur le renvoie automatiquement, sans action de votre part. C’est pourquoi Veilix garde une copie chiffrée de chaque message confié à Scaleway, effacée dès que la remise est confirmée, au plus tard après 10 minutes, et jamais sauvegardée. Veilix ne garde ensuite que les compteurs et une empreinte anti-doublon de 3 jours.</li>
      </ol>
    ),
  },
  providers: {
    title: 'Nos prestataires et leurs propres journaux',
    intro: <p>Comme tout service en ligne, Veilix s’appuie sur des prestataires qui tiennent leurs propres journaux techniques. Ils échappent au contrôle direct de Veilix, qui les limite par sa configuration&nbsp;: par exemple, aucun suivi des ouvertures ni des clics n’est ajouté aux messages remis par Scaleway.</p>,
    head: ['Prestataire', 'Rôle', 'Serveurs', 'Société', 'Ce qu’il peut journaliser'],
    rows: [
      ['Hetzner', 'Serveur\u00a0: site, API, base de données, serveur de messagerie (Stalwart) et sauvegardes chiffrées', 'Union européenne (serveur à Falkenstein, Allemagne\u00a0; sauvegardes à Helsinki, Finlande)', 'Allemande', 'Aucun journal des requêtes. Journaux techniques sans contenu ni adresse IP de visiteur, effacés après 7 jours au plus. Sauvegardes chiffrées toutes les heures, conservées 15 jours au plus, sauf panne durable des sauvegardes\u00a0: un message encore en file d’attente au moment d’une sauvegarde y figure, chiffré\u00a0; les copies de secours n’y entrent jamais'],
      ['Scaleway', 'Clé maîtresse (Key Manager) et remise de la plupart des e-mails relayés (Transactional Email)', 'Union européenne (Paris)', 'Française', 'Demandes de déchiffrement des clés de compte, sans les adresses. Messages le temps de leur remise, et journal d’envoi (expéditeur, destinataire, objet, date, statut), gardé tant que notre domaine d’envoi y est actif. Avec PGP, l’objet peut être chiffré avant l’envoi'],
      ['Stripe', 'Paiements', 'Selon Stripe', 'Américaine', 'Données de paiement, que Veilix ne voit pas'],
      ['OVH', 'Nom de domaine, DNS et boîtes de notre assistance (contact, support, legal, security, partnership)', 'Union européenne', 'Française', 'Résolution DNS, et les messages que vous écrivez à notre équipe'],
    ],
  },
  sovereignty: {
    title: 'Hébergé en Europe ne veut pas dire souverain',
    body: (
      <>
        <p>Le serveur de Veilix, sa messagerie, l’envoi des e-mails et la clé maîtresse sont chez des sociétés européennes. Stripe, qui traite les paiements, reste une <strong>société américaine</strong>. Le <strong>CLOUD Act</strong> permet aux autorités américaines d’exiger d’une société américaine les données qu’elle contrôle, où que se trouvent ses serveurs. La localisation des serveurs ne protège donc pas, à elle seule, de cette législation.</p>
        <p>Ce que cela signifie pour vous, concrètement&nbsp;:</p>
        <ul>
          <li><strong>Base de données (Hetzner)</strong>&nbsp;: vos adresses y sont chiffrées avec la clé de votre compte, elle-même protégée par la clé maîtresse conservée chez Scaleway. Ni l’un ni l’autre n’est soumis au CLOUD Act.</li>
          <li><strong>Acheminement (Stalwart et Scaleway)</strong>&nbsp;: notre serveur de messagerie et Scaleway (ou notre serveur seul, en envoi direct) voient le contenu des e-mails et votre adresse de destination le temps du relais, comme tout service de relais. Aucun des deux n’est soumis au CLOUD Act. Le chiffrement PGP protège le contenu, pas les adresses.</li>
          <li><strong>Paiements (Stripe)</strong>&nbsp;: Stripe traite vos données de paiement, que Veilix ne voit pas. Il ne voit ni vos alias, ni vos adresses de destination, ni vos e-mails.</li>
        </ul>
        <p>Jusqu’au 13 décembre 2026, les e-mails passaient par Mailgun, une société américaine. Ils passent désormais par notre propre serveur de messagerie et par Scaleway, comme prévu à la <Link href="/feuille-de-route">feuille de route</Link>. Le code étant open source, vous pouvez aussi <a href="https://github.com/VeilixHQ/Veilix">héberger Veilix vous-même</a> chez le prestataire de votre choix.</p>
      </>
    ),
  },
  limits: {
    title: 'Les limites, en toute honnêteté',
    body: (
      <ul>
        <li><strong>L’e-mail n’est pas chiffré de bout en bout par défaut.</strong> Pendant le relais, notre serveur, Scaleway et votre fournisseur de messagerie traitent le contenu. Le chiffrement PGP, disponible avec le Pack de lancement, chiffre le message avant sa remise dans votre boîte.</li>
        <li><strong>Veilix connaît le lien entre un alias et votre adresse</strong>, chiffré au repos, pour pouvoir relayer. Ce n’est pas du «&nbsp;zéro connaissance&nbsp;»&nbsp;: le serveur en fonctionnement peut lire votre adresse.</li>
        <li><strong>Le prestataire de paiement est américain</strong> (Stripe) et soumis au CLOUD Act, même avec des serveurs en Europe.</li>
        <li><strong>Le contenu peut vous identifier</strong>&nbsp;: une signature ou un nom dans le texte d’une réponse reste visible par votre correspondant.</li>
        <li><strong>Votre fournisseur de messagerie voit les messages relayés</strong>, comme tous ceux que vous recevez.</li>
        <li><strong>Les pièces jointes de vos réponses sont vérifiées sur leur texte lisible</strong>&nbsp;: texte, HTML, PDF, documents Office et archives. Veilix ne lit pas le texte d’une image ou d’un document scanné, ni certains encodages rares de PDF&nbsp;: une telle pièce part telle quelle. Les fichiers chiffrés, protégés par mot de passe ou trop imbriqués sont retirés, faute de pouvoir les vérifier.</li>
        <li><strong>Sans aucun de vos moyens de récupération, aucune récupération n’est possible</strong>&nbsp;: Veilix ne peut pas les remplacer.</li>
      </ul>
    ),
  },
  control: {
    title: 'Vos données, sous votre contrôle',
    body: (
      <ul>
        <li>Supprimer un alias efface ses données associées&nbsp;: libellé, compteurs, expéditeurs bloqués, correspondants. Pour un alias de domaine personnalisé, seule une empreinte de son adresse est gardée, pour que le catch-all ne le recrée jamais&nbsp;: elle est effacée avec le domaine ou le compte.</li>
        <li>Exporter vos données depuis <strong>Paramètres, Données et compte</strong>.</li>
        <li>Supprimer votre compte depuis <strong>Paramètres, Données et compte</strong>&nbsp;: clé, alias, adresses de destination et données associées sont effacés immédiatement de la base de données, puis des sauvegardes chiffrées au plus tard 15 jours après, sauf panne durable des sauvegardes (voir le tableau). Chez Veilix, restent seulement des totaux anonymes, des compteurs anti-abus (adresse IP ou adresse e-mail, réduites à une empreinte), effacés sous 2 jours, l’empreinte de la carte utilisée pour un essai gratuit, gardée 3 ans, et deux exceptions&nbsp;: pour un compte suspendu pour abus, l’empreinte de ses adresses de destination (voir le tableau)&nbsp;; pour un compte banni pour fraude, son code d’accès révoqué, sans limite de durée, et, jusqu’à la fin de la phase de bêta, l’empreinte de son adresse de contact. Le journal d’envoi de Scaleway n’est pas effacé avec le compte&nbsp;: demandez son effacement à legal@veilix.fr, en indiquant l’adresse concernée.</li>
        <li>Pour toute question&nbsp;: <a href="mailto:legal@veilix.fr">legal@veilix.fr</a>.</li>
      </ul>
    ),
  },
  verify: {
    title: 'Vérifier par vous-même',
    body: <p>Tout ce qui est décrit ici se vérifie dans le <a href="https://github.com/VeilixHQ/Veilix">code source de Veilix</a>&nbsp;: les tables de la base de données dans <code>Backend/app/models</code>, le chiffrement par compte dans <code>Backend/app/core/envelope.py</code> et <code>Backend/app/core/kek.py</code>, la récupération par passkey ou fichier dans <code>veilix-frontend/lib/recovery.ts</code> et le relais dans <code>Backend/app/services/inbound_service.py</code>. Voir aussi la page <Link href="/securite">Sécurité</Link>, la <Link href="/confidentialite">politique de confidentialité</Link> et la <Link href="/feuille-de-route">feuille de route</Link> des prochaines fonctionnalités.</p>,
  },
  faqSection: { title: 'Questions fréquentes' },
}

const enContent: typeof fr = {
  meta: { title: 'Transparency: data we keep and No Logs | Veilix', description: 'No Logs, no password, anonymity: what Veilix stores, encrypts and erases, based on its open source code. Data, encryption, providers, CLOUD Act and limits.' },
  articleTitle: 'Transparency: what Veilix keeps and does not keep',
  breadcrumb: 'Transparency',
  tableLabel: 'Table: ',
  faq: [
    { q: 'Does Veilix read or store my emails?', a: 'No. Veilix relays your messages, it does not archive them. So that it can resend a message itself if Scaleway refuses it, it keeps an encrypted copy of each message handed to Scaleway while it is in transit: this copy is erased as soon as delivery is confirmed, after 10 minutes at most, and never goes into backups. A message that cannot be delivered right away waits in our mail server’s queue, for 2 days at most, and may then appear in an encrypted backup. Veilix keeps neither the content, nor the subject, nor a full list of your messages. Scaleway, which delivers most of them, does however keep a sending log with the sender, recipient, subject and status of each message.' },
    { q: 'What does “No Logs” mean at Veilix?', a: 'Veilix keeps no log of your emails: no subjects, no full list of messages, no archived content, no visitor IP address in plain text. Like any server, it keeps technical logs, erased after 7 days at most: those of the API and the website record errors and event types, with no content and no IP address, and mask email addresses; those of the mail server are limited to its errors. What is kept: three counters per alias (messages forwarded, blocked and undelivered), time-limited technical fingerprints and, for replies and for flagging unusual senders, the encrypted address of each authenticated sender of the alias and the fingerprint of its domain, with no date, erased with the alias. To keep an exchange in the same thread, Veilix also keeps its latest technical identifiers, encrypted, and the date of its last message, erased 30 days after that message. This commitment covers Veilix: Scaleway, which delivers most messages, keeps its own sending log (sender, recipient, subject, status).' },
    { q: 'Does Veilix know my personal email address?', a: 'Yes, it needs it to relay messages to you, including when you are not signed in. It is encrypted with AES-256-GCM in the database using a key specific to your account, and is only decrypted at the moment of relaying, for the time it takes to deliver. This is encryption at rest, not “zero-knowledge” encryption: the running server can read it, and a full image of its disk contains the credentials needed to decrypt it.' },
    { q: 'Is Veilix subject to the CLOUD Act?', a: 'Not for your emails. The server and the mail system (Hetzner, a German company), email sending and the master key (Scaleway, a French company) do not fall under US law. Since 13 December 2026, Veilix no longer hands any email to a US provider; your own email provider may be one, if you use Gmail or Outlook. Only Stripe, which processes payments, is a US company, which US law can compel to hand over data it processes, even in Europe: Veilix therefore does not claim complete sovereignty.' },
    { q: 'How do I delete all my data?', a: 'From Settings, Data and account, deleting the account erases your key, your aliases, your destination addresses and the associated data. They disappear immediately from the database, then from the encrypted backups at most 15 days later, unless the backup of the database keeps failing: its last valid copy is then kept until backups resume. Anti-abuse counters, reduced to a fingerprint, are erased within 2 days. The fingerprint of the card used for a free trial is kept for 3 years. Scaleway’s sending log is not erased with the account: ask for its erasure at legal@veilix.fr, giving the address concerned. Two exceptions: for an account suspended for abuse, the fingerprint of its destination addresses is kept; for an account banned for fraud, its revoked access code, with no time limit, and, until the end of the beta phase, the fingerprint of its contact address.' },
  ],
  h1: 'Transparency: what Veilix keeps, and what it does not',
  lead: 'Veilix relays your emails without reading or archiving them, and keeps no log of your messages. To make your aliases work, it keeps only what is strictly necessary, encrypted or reduced to a fingerprint wherever possible.',
  intro: 'This page details each of these data points based on the source code of Veilix, published under the AGPL-3.0 licence. It also sets out what our providers see and the limits inherent in the email protocol.',
  factsPointer: <>The facts most often misreported about Veilix (open source code, PGP encryption, hosting) are gathered on the <Link href={en('/faits-verifies')}>Verified facts</Link> page.</>,
  commitments: { title: 'What our commitments mean' },
  noLogs: {
    title: <>No Logs: no log of your emails</>,
    body: (
      <>
        <p>Veilix does not archive the content of your messages and keeps neither their subject nor the full list of emails received. Each message handed to Scaleway has a backup copy, encrypted while in transit, erased as soon as delivery is confirmed and after 10 minutes at most; it never goes into backups. The server’s access log is disabled. The technical logs of the API and the website record errors and event types, for example “message rejected”, with no content and no IP address, and mask email addresses. Those of the mail server are limited to its errors, and it sends no reports to third parties. Its anti-spam filter does, however, query <strong>third-party blocklists</strong> over DNS about the IP addresses, domains, email addresses and links found in a message. All server logs are erased after 7 days at most. The mail server keeps the IP address of the machines it has blocked for abuse.</p>
        <p>What is kept: three <strong>counters</strong> per alias (messages forwarded, blocked and undelivered), the date of a detected leak, and <strong>technical fingerprints</strong> erased automatically, such as the anti-duplicate fingerprint of each message received, to the nearest hour, kept for 3 days. So that you can reply from an alias, Veilix keeps the <strong>encrypted address of each authenticated sender</strong> who writes to it; to flag an unusual sender, the <strong>fingerprint of each sender’s domain</strong>. Neither carries a date: only the order in which they were recorded can be inferred. This data is erased with the alias (details below).</p>
        <p>To keep your exchanges in the <strong>same thread</strong>, Veilix also keeps the latest technical identifiers (Message-ID) of each exchange, 10 at most each way, encrypted with your account’s key, and the date of its last message. They are erased 30 days after that message and are included in the export of your data.</p>
      </>
    ),
  },
  noAccount: {
    title: <>No Account: no username, no password</>,
    body: (
      <>
        <p>Your access relies on a cryptographic key generated in your browser, with a 12-word recovery phrase (BIP39 standard). This phrase is never sent to Veilix. The server only keeps a <strong>SHA-256 fingerprint</strong> of your key’s identifier.</p>
        <p>A <strong>contact email address</strong> is requested for the private beta and optional from the public beta onwards. It is used <strong>only to write to you about your account</strong>: the beta (access code, information about the test), payment and your contract (confirmation, cancellation, reminder before a yearly renewal or the end of the trial, a single message if the trial has started without an alias), alerts about your custom domains, the renewal notice for your key and security notices (aliases or catch-all moved, deleted alias of a domain created again, recovery method or API key added, extension connected, data exported), and important announcements about the service (its shutdown or a price increase, for example). During the beta, it also appears in the list of testers viewed by the Veilix team. It is encrypted and is never used as a login identifier. Without a contact address, emails about your contract go to your billing address, requested from Stripe at sending time and never stored by Veilix. An important announcement about the service may also be sent to your confirmed inboxes.</p>
        <p>To regain access on a new device, you choose one or more methods, none of which uses a password:</p>
        <ul>
          <li>a <strong>passkey</strong> (Face ID, fingerprint, Windows Hello, security key). Your device derives a secret from it (WebAuthn PRF extension) that encrypts your Veilix key before anything is sent;</li>
          <li>a <strong>recovery file</strong>, which contains the decryption secret;</li>
          <li>the <strong>12-word phrase</strong> (BIP39 standard), which never leaves your browser.</li>
        </ul>
        <p>For the passkey and the file, the server keeps an <strong>encrypted blob</strong> that it cannot open, looked up by a SHA-256 fingerprint, and, for the passkey, its <strong>public key</strong> and usage counter, which are used to check its signature. You can revoke each method from Settings, Security and access. There is <strong>no email recovery</strong>: if you lose all your methods, Veilix cannot restore your access.</p>
      </>
    ),
  },
  encryption: {
    title: <>Encrypted at rest, not “zero-knowledge”</>,
    body: (
      <>
        <p>Veilix has to relay your emails even when you are not signed in. The server must therefore be able to read your destination address at any time: encryption that only your browser could open would make relaying impossible. So we speak of <strong>data encrypted at rest</strong>, not of end-to-end or “zero-knowledge” encryption.</p>
        <p>In practice, each account has <strong>its own encryption key</strong> (AES-256-GCM), which protects its destination addresses, its contact address, its blocked senders, its correspondents and its public PGP key. This account key is itself encrypted by a master key, kept outside the database. A stolen copy of the database is therefore not enough to read the addresses, and one account’s ciphertext cannot be opened with another account’s key.</p>
        <p>The limit, in all honesty: an attacker who took control of the server <em>while it is running</em> could request the decryption of the addresses, as the relay does. The master key is not on the server: it stays in Scaleway Key Manager, a key management service run by a French company, in Paris. The server asks it to decrypt an account’s key when it needs to, and cannot export it. A copy of the database or of a backup is therefore not enough to read the addresses: the server’s secrets are backed up separately, encrypted for another key. On the other hand, the server keeps on its disk the keys and credentials the service needs to run: someone who controls the running server, or who obtains a full image of its disk, has them too.</p>
      </>
    ),
  },
  anonymity: {
    title: <>Anonymity: what websites see</>,
    body: <p>A website only sees your alias, for example <code>x7k2m9pl4q@alias.veilix.fr</code>. When you reply from an alias, your personal email address is removed from the message before it is sent, as are the attachments that contain it and your OpenPGP or S/MIME signature; you are then notified. Replying is only possible to authenticated senders (SPF, DKIM or DMARC), and your reply is only relayed if it is itself authenticated. The limits of this anonymity are described below.</p>,
  },
  data: {
    title: 'The data we keep, one by one',
    head: ['Data', 'Why', 'Protection', 'Retention'],
    rows: [
      ['Fingerprint of your key', 'Recognise your account', 'SHA-256 fingerprint, the key stays in your browser', 'Until the account is deleted'],
      ['Contact address, if you give one', 'Write to you about your account, only: beta, payment and contract, alerts about your domains, renewal of your key, security notices, important announcements about the service', 'Encrypted (AES-256-GCM) with your account’s key, with an HMAC fingerprint', 'Until the account is deleted'],
      ['Your account’s encryption key', 'Encrypt your addresses', 'Itself encrypted by the master key, kept outside the database', 'Until the account is deleted'],
      ['Recovery methods (passkey, file)', 'Regain access on a new device', 'Blob encrypted on your device, which the server cannot open, and SHA-256 fingerprint of the identifier. For a passkey, its public key and usage counter, in plain text', 'Until they are revoked, your key is renewed or the account is deleted'],
      ['Labels of recovery methods', 'Tell them apart in Settings, Security and access', 'In plain text, 64 characters at most (the website enters “Veilix” and the date added), with the dates of creation and last use', 'Until they are revoked, your key is renewed or the account is deleted'],
      ['Aliases', 'Receive messages', 'In plain text, needed for routing, with a mark for those created by the catch-all', 'Until the alias or the account is deleted'],
      ['Custom domains', 'Receive your messages on your own domain and sign your replies (DKIM)', 'Domain name in plain text, needed for routing. Private DKIM key encrypted with a service key, itself protected by the master key. Catch-all destination address encrypted (AES-256-GCM) with your account’s key', 'Until the domain or the account is deleted'],
      ['Alias label', 'Help you organise it', 'In plain text', 'Until the alias is deleted'],
      ['Destination addresses', 'Relay messages and, once confirmed, tell you about the renewal of your key or an important announcement about the service', 'Encrypted (AES-256-GCM) with your account’s key, looked up by an HMAC fingerprint', 'Until the inbox is removed or the account is deleted'],
      ['Alias moves to another inbox', 'Let you undo a move', 'HMAC fingerprints of the old and the new inbox, list of the aliases and catch-alls moved, date the old inbox was confirmed, dates of the move and of its undoing, whether your key was renewed since the move', '7 days at most after the move, even if undone, or until the account is deleted'],
      ['Counters per alias', 'Statistics: messages forwarded, blocked and undelivered', 'Three numbers, and the date of a detected leak', 'Until the alias is deleted'],
      ['Sender domains already seen', 'Leak alerts', 'HMAC fingerprint of the domain, never the address, with no date', 'Until the alias is deleted'],
      ['Blocked senders', 'Block an address or a domain', 'Encrypted, with an HMAC fingerprint, the date of the block and the number of messages blocked', 'Until unblocked or deleted'],
      ['Senders you can reply to', 'Route your replies from the alias', 'Encrypted address of each authenticated sender, with no date', 'Until the alias is deleted'],
      ['Identifiers of the latest messages in an exchange (Message-ID)', 'Keep your exchanges in the same thread', 'Encrypted (AES-256-GCM) with your account’s key, 10 at most each way, with the date of the last message', '30 days after the last message of the exchange, or until the alias is deleted'],
      ['Public PGP key and its fingerprint', 'Encrypt relayed messages', 'Encrypted (AES-256-GCM) with your account’s key', 'Until it is removed or the account is deleted'],
      ['API keys', 'Programmatic access', 'SHA-256 fingerprint, plus the first 12 characters (“vlx_” and 8 characters) to recognise them in the list, the name you give them, in plain text, their expiry date and the day they were last used, without the time', 'Until they are revoked, your key is renewed or the account is deleted. Once expired (30, 90 or 365 days, your choice), a key no longer gives any access, and it is erased 30 days later'],
      ['Extension devices', 'Connect the browser extension and limit the number of devices', 'SHA-256 fingerprint of each device’s token, the browser and system name (for example “Chrome on Windows”), in plain text, the connection date, the expiry date and the day it was last used, without the time', 'Until they are disconnected, after 90 days without use, when your key is renewed or the account is deleted'],
      ['Sites linked to an alias', 'Offer the same alias again on the same site with the extension', 'Domain name of the site, without the page visited, encrypted (AES-256-GCM) with your account’s key, 10 at most per alias, only if you create or use the alias with the extension', 'Until they are removed, or the alias or the account is deleted'],
      ['Deliverability state of your destinations', 'Suspend sending to an address that rejects messages', 'HMAC fingerprint of the address, never the address, with its state, the numbers and dates of failures and complaints, and the number of messages relayed since the first failure', 'Until the account is deleted'],
      ['Replies reported as spam', 'Suspend an account whose replies are repeatedly reported', 'HMAC fingerprint of the domain that reported a reply, with the date of the report, and number of reports', 'Until the account is deleted'],
      ['Destinations of an account suspended for abuse', 'Prevent an account deletion from lifting a block for abuse: replies sent from these addresses are still refused', 'HMAC fingerprint of each destination address, never the address in plain text', 'No limit, can be erased on request at legal@veilix.fr'],
      ['Deleted aliases of a custom domain', 'Prevent the catch-all from recreating an alias you have deleted', 'HMAC fingerprint of the alias address', 'Until the domain or the account is deleted'],
      ['Dates and status of the account (creation, acceptance of the terms, beta feedback deadlines, latest notices about your PGP key, suspension and its reason)', 'Operation and beta', '-', 'Until the account is deleted'],
      ['Plan and preferences', 'Provide the service', '-', 'Until the account is deleted'],
      ['Subscription', 'Link your payment to your account', 'Stripe customer and subscription identifiers, status and dates of the subscription, in plain text', 'Until the account is deleted'],
      ['Card used for a free trial', 'Limit the trial to one per card', 'HMAC fingerprints of the card and of the subscription, with the date of the trial, no card number and no link to your account', '3 years after the trial starts, even if the account is deleted'],
      ['Notices about your contract', 'Send you the confirmation, the cancellation notice, the renewal reminder and the two trial messages only once', 'Type of notice, subscription reference and dates, with no email address', 'Until the account is deleted'],
      ['Beta feedback', 'Improve the service during the beta', 'Answers encrypted with a service key, read by the Veilix team, with their date', 'Until the account is deleted'],
      ['Private beta signup', 'Invite you', 'Encrypted address, with an HMAC fingerprint', 'Erased at the end of the beta phase'],
      ['Beta access code', 'Check your invitation', 'SHA-256 fingerprint, with its status and dates', 'Until the account is deleted. A code that was never used, or was revoked for fraud, stays recorded'],
      ['Launch waiting list signup', 'Let you know when it opens', 'Encrypted address, with an HMAC fingerprint', 'Erased as soon as the opening email is sent, or at any time via the unsubscribe link'],
      ['“Not decided yet?” messages', 'Send you the three messages you asked for', 'Encrypted address, with an HMAC fingerprint, dates and number of messages sent', 'Erased with the third message, ten days after you confirm, on the fourteenth day at the latest, or at any time via the unsubscribe link. Without confirmation, erased within 7 days'],
      ['Anti-abuse counters', 'Limit abusive requests and drop a message that repeatedly interrupts the service', 'Identifiers (IP address, account, alias, custom domain or email address) and message being processed (sender, recipients and content), reduced to an HMAC fingerprint', '2 days at most. The counters of an account, an alias or a custom domain are erased with it, that of a message as soon as it has been processed'],
      ['Fingerprints of received messages', 'Avoid duplicates', 'Fingerprints only, to the nearest hour, with no subject or sender', '3 days at most'],
      ['Backup copy of messages handed to Scaleway', 'Resend a message that Scaleway refuses', 'Encrypted with a service key, never backed up', 'Erased as soon as delivery is confirmed, after 10 minutes at most'],
      ['Encrypted backups', 'Restore the service after an outage', 'Copy of the database, without the backup copies of messages, and of the mail queue, encrypted (age) with a key kept outside the server; server secrets separately, for another key', 'One backup every hour, kept for 7 days, plus 7 daily snapshots: 15 days at most, including for deleted data. One exception: if the backup of a database keeps failing, its last valid copy, encrypted, is kept until backups resume.'],
    ],
  },
  never: {
    title: 'What Veilix never keeps',
    body: (
      <ul>
        <li>The <strong>content</strong> of your emails and their attachments, beyond the time it takes to deliver them.</li>
        <li>The <strong>subject</strong> of your messages and the <strong>full list</strong> of emails received. The only traces at Veilix are one anti-duplicate fingerprint per message, to the nearest hour, erased within 3 days, and the latest identifiers of each exchange, erased within 30 days (see the table). Scaleway’s sending log is separate: it is described with our providers.</li>
        <li>Visitors’ <strong>IP addresses</strong> in plain text.</li>
        <li>Your <strong>recovery phrase</strong>, your key in plain text, or the secret of your passkeys and recovery files.</li>
        <li>A <strong>password</strong>: there isn’t one.</li>
        <li><strong>Tracking cookies</strong> or advertising trackers.</li>
      </ul>
    ),
  },
  journey: {
    title: 'The journey of an email',
    body: (
      <ol>
        <li>A sender writes to your alias. Stalwart, our own mail server in Falkenstein (Germany), receives the message, rejects unknown addresses and checks the sender (SPF, DKIM, DMARC).</li>
        <li>Stalwart passes it to the Veilix API, on the same server, over an internal network, and deletes it from its queue once delivered. If the message cannot be delivered right away, for example because the API is briefly unavailable or the destination mailbox temporarily refuses it, it waits in Stalwart’s queue, on the server, until it is delivered, for 2 days at most: it may then appear in an encrypted backup. As in any database, the bytes of a deleted message may remain in Stalwart’s files until they are next rewritten, and therefore in an encrypted backup.</li>
        <li>Veilix finds the alias, applies your blocks and the anti-spoofing (SPF, DKIM, DMARC) and anti-spam checks, then decrypts your destination address, for the time it takes to deliver.</li>
        <li>If you have added a PGP key, the message is encrypted (PGP/MIME) before it is relayed.</li>
        <li>Scaleway Transactional Email (Paris) delivers most messages to your mailbox. Our server delivers them itself, without Scaleway, when your mailbox is with Microsoft (Outlook.com, Hotmail, Live), when the message contains a format that Scaleway does not accept, and, for a custom domain, for your replies and messages from unauthenticated senders.</li>
        <li>If Scaleway refuses a message because of its format, our server resends it automatically, with no action on your part. That is why Veilix keeps an encrypted copy of each message handed to Scaleway, erased as soon as delivery is confirmed, after 10 minutes at most, and never backed up. Veilix then keeps only the counters and an anti-duplicate fingerprint for 3 days.</li>
      </ol>
    ),
  },
  providers: {
    title: 'Our providers and their own logs',
    intro: <p>Like any online service, Veilix relies on providers that keep their own technical logs. They are outside the direct control of Veilix, which limits them through its configuration: for example, no open or click tracking is added to the messages delivered by Scaleway.</p>,
    head: ['Provider', 'Role', 'Servers', 'Company', 'What it may log'],
    rows: [
      ['Hetzner', 'Server: website, API, database, mail server (Stalwart) and encrypted backups', 'European Union (server in Falkenstein, Germany; backups in Helsinki, Finland)', 'German', 'No request log. Technical logs with no content and no visitor IP address, erased after 7 days at most. Encrypted backups every hour, kept for 15 days at most, unless backups fail for a long time: a message still in the queue when a backup is made is included, encrypted; backup copies of messages never go into them'],
      ['Scaleway', 'Master key (Key Manager) and delivery of most relayed emails (Transactional Email)', 'European Union (Paris)', 'French', 'Requests to decrypt account keys, without the addresses. Messages for the time it takes to deliver them, and a sending log (sender, recipient, subject, date, status), kept as long as our sending domain is active there. With PGP, the subject can be encrypted before sending'],
      ['Stripe', 'Payments', 'As set by Stripe', 'American', 'Payment data, which Veilix does not see'],
      ['OVH', 'Domain name, DNS and our team mailboxes (contact, support, legal, security, partnership)', 'European Union', 'French', 'DNS resolution, and the messages you write to our team'],
    ],
  },
  sovereignty: {
    title: 'Hosted in Europe does not mean sovereign',
    body: (
      <>
        <p>The Veilix server, its mail system, email sending and the master key are with European companies. Stripe, which processes payments, remains a <strong>US company</strong>. The <strong>CLOUD Act</strong> allows US authorities to require a US company to hand over the data it controls, wherever its servers are located. The location of the servers therefore does not, on its own, protect against this legislation.</p>
        <p>What this means for you, in practice:</p>
        <ul>
          <li><strong>Database (Hetzner)</strong>: your addresses are encrypted there with your account’s key, itself protected by the master key held at Scaleway. Neither is subject to the CLOUD Act.</li>
          <li><strong>Routing (Stalwart and Scaleway)</strong>: our mail server and Scaleway (or our server alone, for direct delivery) see the content of emails and your destination address while they are relayed, like any relay service. Neither is subject to the CLOUD Act. PGP encryption protects the content, not the addresses.</li>
          <li><strong>Payments (Stripe)</strong>: Stripe processes your payment data, which Veilix does not see. It sees neither your aliases, nor your destination addresses, nor your emails.</li>
        </ul>
        <p>Until 13 December 2026, emails went through Mailgun, a US company. They now go through our own mail server and Scaleway, as planned in the <Link href={en('/feuille-de-route')}>roadmap</Link>. Since the code is open source, you can also <a href="https://github.com/VeilixHQ/Veilix">host Veilix yourself</a> with the provider of your choice.</p>
      </>
    ),
  },
  limits: {
    title: 'The limits, in all honesty',
    body: (
      <ul>
        <li><strong>Email is not end-to-end encrypted by default.</strong> During relaying, our server, Scaleway and your email provider process the content. PGP encryption, available with the Launch pack, encrypts the message before it is delivered to your mailbox.</li>
        <li><strong>Veilix knows the link between an alias and your address</strong>, encrypted at rest, so that it can relay. This is not “zero-knowledge”: the running server can read your address.</li>
        <li><strong>The payment provider is American</strong> (Stripe) and subject to the CLOUD Act, even with servers in Europe.</li>
        <li><strong>The content can identify you</strong>: a signature or a name in the text of a reply remains visible to your correspondent.</li>
        <li><strong>Your email provider sees relayed messages</strong>, like all the ones you receive.</li>
        <li><strong>Attachments in your replies are checked on their readable text</strong>: text, HTML, PDF, Office documents and archives. Veilix does not read the text in an image or a scanned document, nor certain rare PDF encodings: such an attachment goes out as it is. Encrypted files, password-protected files and files nested too deeply are removed, as they cannot be checked.</li>
        <li><strong>Without any of your recovery methods, no recovery is possible</strong>: Veilix cannot replace them.</li>
      </ul>
    ),
  },
  control: {
    title: 'Your data, under your control',
    body: (
      <ul>
        <li>Deleting an alias erases its associated data: label, counters, blocked senders, correspondents. For a custom domain alias, only a fingerprint of its address is kept, so that the catch-all never recreates it: it is erased with the domain or the account.</li>
        <li>Export your data from <strong>Settings, Data and account</strong>.</li>
        <li>Delete your account from <strong>Settings, Data and account</strong>: key, aliases, destination addresses and associated data are erased immediately from the database, then from the encrypted backups at most 15 days later, unless backups fail for a long time (see the table). All that remains at Veilix are anonymous totals, anti-abuse counters (IP address or email address, reduced to a fingerprint), erased within 2 days, the fingerprint of the card used for a free trial, kept for 3 years, and two exceptions: for an account suspended for abuse, the fingerprint of its destination addresses (see the table); for an account banned for fraud, its revoked access code, with no time limit, and, until the end of the beta phase, the fingerprint of its contact address. Scaleway’s sending log is not erased with the account: ask for its erasure at legal@veilix.fr, giving the address concerned.</li>
        <li>For any question: <a href="mailto:legal@veilix.fr">legal@veilix.fr</a>.</li>
      </ul>
    ),
  },
  verify: {
    title: 'Check for yourself',
    body: <p>Everything described here can be checked in the <a href="https://github.com/VeilixHQ/Veilix">Veilix source code</a>: the database tables in <code>Backend/app/models</code>, per-account encryption in <code>Backend/app/core/envelope.py</code> and <code>Backend/app/core/kek.py</code>, recovery by passkey or file in <code>veilix-frontend/lib/recovery.ts</code> and the relay in <code>Backend/app/services/inbound_service.py</code>. See also the <Link href={en('/securite')}>Security</Link> page, the <Link href={en('/confidentialite')}>privacy policy</Link> and the <Link href={en('/feuille-de-route')}>roadmap</Link> of upcoming features.</p>,
  },
  faqSection: { title: 'Frequently asked questions' },
}

export const TRANSPARENCE = { fr, en: enContent }
