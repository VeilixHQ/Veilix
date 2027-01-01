# Sécurité de l'extension

## Permissions

| Permission | Raison |
|---|---|
| `storage` | Garder le jeton de l'appareil et les réglages |
| `activeTab` | Connaître le site de l'onglet et y insérer un alias quand vous ouvrez l'extension |
| `alarms` | Vérifier une fois par heure l'état de la session et les alertes, seulement si les notifications sont activées. Réessayer toutes les 15 minutes de révoquer un appareil refusé, seulement si Veilix n'a pas répondu |
| `notifications` (facultative) | Signaler une session terminée ou une fuite, demandée seulement si vous l'activez |
| `https://api.veilix.fr/*` | Seul serveur contacté |
| Scripts sur `http://*/*` et `https://*/*` | Afficher l'icône dans les champs e-mail, quel que soit le site |
| Script sur `https://veilix.fr/extension` | Connecter l'extension à votre espace |

L'accès à toutes les pages est la permission la plus forte. Elle est nécessaire à l'icône dans les champs. Le script lit les attributs et les libellés des champs, l'adresse d'envoi du formulaire et le chemin de la page pour distinguer une connexion d'une inscription. Il regarde si les champs e-mail sont vides, et ne remplit ou ne vide que celui où vous agissez. Après une insertion, il regarde aussi si ce que vous copiez, coupez ou glissez dans la page contient l'alias inséré, pour ne pas le supprimer ensuite. Pendant que la proposition est ouverte, il change aussi l'attribut `autocomplete` de ce champ pour que les suggestions du navigateur ne la recouvrent pas. Rien de tout cela n'est envoyé. La page peut voir ce changement d'attribut. Les champs placés dans un cadre (`iframe`) ne sont pas pris en charge. Pas d'accès à l'historique, aux cookies, aux onglets ni au presse-papiers en lecture.

## Connexion

1. L'extension tire un jeton de 256 bits et n'en donne que l'empreinte SHA-256 à la page `veilix.fr/extension/connexion`.
2. Vous confirmez sur cette page. Le site enregistre l'empreinte avec votre clé.
3. L'extension vérifie son jeton auprès de l'API avant de s'en servir. Si la demande a été annulée ou date de plus de 30 minutes, elle refuse la connexion et révoque l'appareil. Si Veilix ne répond pas à ce moment-là, elle réessaie toutes les 15 minutes et au démarrage du navigateur, jusqu'à ce que ce soit fait, pendant 30 jours au plus. Passé ce délai, l'appareil se retire dans les paramètres du site.

La clé de votre compte n'est jamais transmise à l'extension, et le jeton n'est jamais transmis à la page. Rien ne passe par l'adresse de la page. Un avis est envoyé par e-mail à chaque nouvel appareil.

Le jeton expire après 90 jours sans usage. Il ne donne accès qu'aux alias, à la liste des domaines et à l'état de l'offre. Il ne permet pas de lire la clé, de changer de boîte de réception, d'exporter le compte ni de le supprimer. Il est révoqué par la déconnexion depuis l'extension ou les paramètres du site, par le renouvellement de la clé et par la suppression du compte.

## Stockage local

| Donnée | Où | Durée |
|---|---|---|
| Jeton de l'appareil | Chrome, Edge, Brave, Opera : `storage.local`, réservé aux pages de l'extension. Firefox : base IndexedDB de l'extension, hors de portée des scripts qu'elle place dans les sites | Jusqu'à la déconnexion |
| Demande de connexion en cours | Au même endroit que le jeton | Jusqu'à la connexion ; après une annulation ou 30 minutes, elle ne peut plus servir et la demande suivante la remplace |
| Jetons refusés dont l'appareil reste à révoquer, 20 au plus | Au même endroit que le jeton | Jusqu'à la révocation, 30 jours au plus. Au-delà de 20, le plus ancien est oublié et son appareil se retire dans les paramètres du site |
| Réglages, sites où l'icône est masquée | `storage.local` | Jusqu'au rétablissement ou à la désinstallation |
| Derniers alias : numéro, date, « créé » ou « utilisé » | `storage.local` | Jusqu'à l'effacement ou la déconnexion ; désactivable |
| Remplacements à terminer : numéros de l'ancien et du nouvel alias | `storage.local` | Jusqu'à la déconnexion, ou jusqu'à « Garder les deux » |
| Alertes dont vous avez reconnu l'expéditeur : numéro de l'alias et date de l'alerte | `storage.local` | Jusqu'à la déconnexion |
| Alertes déjà notifiées : numéro de l'alias et date de l'alerte | `storage.local` | Jusqu'à la déconnexion |
| Domaine personnalisé devenu indisponible : oui ou non | `storage.local` | Jusqu'au prochain choix de domaine ou à la déconnexion |
| Liste des alias, sites associés, opérations en cours, sites masqués en navigation privée (sans effet dans les fenêtres normales), avancement d'un traitement groupé, formulaire « Créer » et notes non enregistrés (jamais en navigation privée), alerte en cours d'examen | `storage.session`, en mémoire | Fermeture du navigateur |

Quand Firefox est réglé pour ne jamais conserver l'historique, il refuse IndexedDB : le jeton est alors gardé dans `storage.local`, que les scripts placés dans les sites par l'extension pourraient techniquement lire. Les pages elles-mêmes n'y ont accès dans aucun cas.

Le navigateur ne chiffre aucun de ces stockages : une personne ou un logiciel qui lit votre profil peut y prendre le jeton. C'est pourquoi il est limité et révocable.

## Modèle de menace

| Menace | Réponse |
|---|---|
| Une page lit les alias ou commande l'extension | Le panneau est une page de l'extension, affichée dans un cadre isolé que le site ne peut ni lire ni commander. Ce cadre ne s'active qu'avec un jeton à usage unique, lié à l'onglet. Clics réels exigés, messages contrôlés champ par champ |
| Une page cache le panneau pour détourner des clics | Les actions sont refusées si le panneau est transparent, masqué ou sorti du premier plan, ou s'il l'était moins de 0,4 seconde plus tôt. Le contrôle a lieu au moment du clic, puis de nouveau juste avant l'insertion. Créer, remplacer ou insérer un alias d'un autre site est aussi refusé si la page vient de déplacer le panneau. Toute action est refusée si plus de la moitié du panneau sort de la fenêtre, et rien n'est proposé dans un champ rendu presque transparent par la page. Un alias qui n'est pas associé au site n'est inséré qu'après une confirmation qui nomme l'alias et le site, et son bouton ne répond qu'au bout d'une seconde : des clics détournés à l'aveugle ne suffisent pas. Chrome, Edge, Brave et Opera détectent un calque posé par-dessus. Firefox ne le permet pas : l'insertion d'un alias qui n'est pas associé au site y est refusée dès que la page affiche un autre élément au premier plan. Dans Firefox, une page qui cache le panneau peut encore détourner un clic sur « Créer » ou sur un alias déjà associé à ce site. Elle obtient au pire une adresse destinée à ce site, jamais le jeton |
| Une page imite le panneau | Possible, mais l'imitation n'obtient aucune donnée |
| Un site devine que vous utilisez Veilix, ou que vous avez déjà un alias chez lui | Il peut voir l'icône et la proposition s'afficher, et déduire de sa hauteur combien d'alias lui sont associés, jusqu'à trois. La liste « Mes autres alias » garde la même hauteur quel que soit leur nombre. La proposition ne s'ouvre que si vous cliquez dans le champ ou y entrez au clavier, jamais quand c'est la page qui le sélectionne. Elle se désactive dans les réglages |
| Une page pousse à créer un alias | Rien n'est créé sans un clic réel ou une touche dans Veilix : « Créer », « Remplacer », ou l'icône si vous avez choisi la création directe |
| Suppression d'un alias utile par « Remplacer par une autre » | N'est plus proposé dès que l'adresse a été copiée ou glissée depuis Veilix. L'ancienne adresse n'est pas supprimée tant qu'elle est encore dans le champ, ni après une copie depuis la page, un envoi, ou un clic sur un bouton ou dans un cadre qui a pu la transmettre, même si le formulaire reste affiché. Exceptions, que l'extension ne détecte pas toujours : un site qui envoie l'adresse de lui-même dès qu'elle est saisie, un bouton placé dans un cadre qui bloque l'appui de la souris, un bouton que la page retire dès l'appui de la barre d'espace, un élément cliquable placé dans l'étiquette d'un champ, et un toucher dont la page annule le clic. Réservé aux alias créés par l'extension depuis moins de 30 minutes, sans message reçu et sans autre site, vérifiés auprès de l'API juste avant |
| Injection de code par une réponse de l'API | Réponses validées, aucun HTML interprété, politique de sécurité sans code distant |
| Création en double | Une création à la fois par site, vérification de la liste après une réponse perdue, puis de nouveau avant chaque reprise |
| Alias proposé au mauvais site | Comparaison de domaines entiers ; le domaine principal est calculé par l'API avec la liste des suffixes publics. Un site est reconnu à son nom, sans tenir compte du port ni de `https` : sur une page `http`, le panneau prévient avant de proposer un alias déjà associé, et l'icône n'insère rien sans choix |
| Vol du jeton | Portée réduite, liste des appareils, révocation à distance, expiration |
| Appareils connectés sans limite | Limite appliquée par l'API |
| Extension reliée à l'espace de quelqu'un d'autre | Les réglages montrent l'offre, la date d'ouverture et les boîtes de réception masquées de l'espace relié. La page `veilix.fr/extension` reçoit la date d'ouverture, la compare à celle de l'espace ouvert et prévient si elle diffère |
| Extension oubliée sur un ordinateur partagé | Quand l'appareil est déclaré partagé sur le site, « Se déconnecter » et les 15 minutes d'inactivité révoquent aussi l'extension connectée depuis ce navigateur. En cas de panne, la page réessaie deux fois, tant qu'elle reste ouverte ; sinon, l'appareil se retire dans les paramètres du site. Fermer la fenêtre ne suffit pas : la page de connexion le dit |

Hors de portée : un navigateur ou un ordinateur compromis, une autre extension ayant accès aux mêmes pages, et un site qui lit l'alias une fois inséré, ce qui est son but.

Signaler une faille : voir la section « Signaler une faille » du [README](../../README.md).
