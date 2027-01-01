# Tests manuels

À faire avant chaque publication, dans Chrome puis Firefox, avec un compte de test.

| Test | Résultat attendu |
|---|---|
| Installer l'extension | La page de connexion s'ouvre et nomme le bon navigateur |
| Connecter, puis suivre « Épinglez Veilix » | La page confirme d'elle-même dès que l'icône est dans la barre d'outils ; rien n'est demandé si elle y est déjà |
| Connecter, puis ouvrir les paramètres du site | L'appareil est listé |
| Cliquer dans le champ e-mail d'un formulaire d'inscription réel | La proposition s'affiche sous le champ, sans décaler la page ni gêner la saisie |
| Le même champ, avec des adresses déjà enregistrées dans le navigateur | Seule la proposition s'affiche ; dès la première lettre tapée, elle laisse la place aux suggestions du navigateur |
| Page de connexion d'un site dont le mot de passe est enregistré dans le navigateur, champ e-mail vidé | Le mot de passe enregistré s'affiche sous le champ, la proposition au-dessus |
| Cliquer sur l'icône du champ | Le panneau complet s'ouvre |
| Créer un alias | Il est inséré dans ce champ seulement, rien n'est envoyé |
| Revenir sur le même site | Le même alias est proposé |
| Fermer la proposition, recliquer dans le champ, « Masquer sur ce site », puis « Annuler » | L'icône disparaît du site, puis revient |
| Champ dans une fenêtre modale, page qui défile, zoom à 200 % | L'icône suit le champ, le panneau reste entier |
| Désactiver l'alias sur le site, attendre une minute, puis rouvrir l'extension | Il n'est plus proposé comme utilisable |
| Couper le réseau et créer un alias | Message clair ; après « Réessayer », un seul alias |
| Déconnecter l'appareil depuis le site, puis agir | L'extension demande de se reconnecter |
| Connecter un appareil de trop | Le site propose d'en déconnecter un |
| Ouvrir l'extension sur un site connu | L'accueil nomme le site, insère son alias en un clic et la fenêtre se ferme |
| Créer un alias avec une note et une adresse courte | L'alias créé porte la note, l'adresse a 8 caractères |
| Activer les notifications depuis la fenêtre | L'autorisation du navigateur s'affiche, puis le réglage reste activé en rouvrant l'extension |
| Insérer un alias depuis la fenêtre dans un champ déjà rempli | La fenêtre se ferme, « Alias inséré » s'affiche sous le champ, « Retirer » rend l'ancienne valeur |
| Alias à vérifier | L'icône du navigateur en porte le nombre ; la fiche demande si l'expéditeur est reconnu ; « Non » propose un autre alias pour le même site, « Oui » retire l'alias du nombre |
| « Remplacer », puis cliquer aussitôt dans le champ suivant | La nouvelle adresse est insérée et l'ancienne est conservée |
| Page de connexion d'un site connu, puis d'un site inconnu | L'alias du site est proposé en premier, puis la création ; sur le site inconnu, la création seule |
| Page ouverte avant l'installation de l'extension | L'accueil propose de recharger la page, puis l'icône apparaît dans le champ |
| Désactiver plusieurs alias, puis « Arrêter » | L'avancement s'affiche, l'opération s'arrête et « Annuler » rétablit les alias déjà traités |
| Désactiver une dizaine d'alias, puis fermer la fenêtre aussitôt | Le traitement va jusqu'au bout, et la réouverture en donne le résultat avec « Annuler » |
| Modifier une note, puis cliquer ailleurs | La note est enregistrée et « Annuler » rend l'ancienne |
| Raccourci clavier sur une page sans champ e-mail | La fenêtre s'ouvre et le dit |
| Cliquer sur une notification d'alias à vérifier | L'onglet « Protection » s'ouvre en pleine page |
| Effacer l'historique, puis « Annuler » | La liste des alias récents revient |
| Entrer dans un champ e-mail avec Tab, presser flèche bas puis flèche haut | La proposition est parcourue, puis le curseur revient dans le champ |
| Désactiver un alias, puis « Annuler » | L'alias est de nouveau actif |
| Couper le réseau, ouvrir l'extension, puis la fiche d'un alias | Le bandeau « Hors ligne » s'affiche, seule la copie reste possible, et « Réessayer » rétablit les actions |
| En grand format, ouvrir une fiche, changer d'onglet, puis « Précédent » du navigateur | La recherche et la fiche quittées reviennent |
| Remplir « Créer », fermer la fenêtre, la rouvrir | Le formulaire est conservé |
| « Déconnecter cet appareil » | Une confirmation est demandée avant la déconnexion |
| « Ouvrir en grand » | L'onglet ouvert montre la même rubrique que la fenêtre |
| Parcourir la fenêtre et les réglages au clavier et avec un lecteur d'écran | Tout est atteignable et nommé |
| Thème sombre du système | Textes lisibles partout |
| Navigation privée (extension autorisée) | L'appareil reste connecté, comme en fenêtre normale. Rien ne s'ajoute aux alias récents |
| Navigation privée : commencer un alias dans « Créer », ouvrir une note, masquer un site, puis revenir en fenêtre normale | Rien de ce qui a été commencé n'apparaît, le site n'y est pas masqué |
| « Remplacer » après avoir envoyé un formulaire resté affiché | La première adresse est conservée, et Veilix le dit |
| Copier la nouvelle adresse au clavier ou par le menu du navigateur | « Remplacer par une autre » disparaît |
| Glisser la nouvelle adresse vers une autre fenêtre | « Remplacer par une autre » disparaît |
| « Connecter l'extension », couper le réseau, « Ne pas connecter », rétablir le réseau et attendre 15 minutes | L'appareil disparaît des paramètres du site |
| « Connecter l'extension », annuler dans l'extension, puis confirmer sur la page restée ouverte | Aucun appareil de trop dans les paramètres du site |
| Extension reliée à un espace, autre espace ouvert sur veilix.fr/extension | La page prévient ; les réglages, « Cet appareil », montrent l'espace relié |
| Appareil partagé : connecter l'extension, puis « Se déconnecter » du site | L'extension est déconnectée aussi |
| Bandeau de cookies par-dessus le panneau, puis clic sur « Créer » | Dans Chrome, le panneau demande de réessayer ; une fois le bandeau fermé, l'alias est créé |
| Firefox, réglé pour ne jamais conserver l'historique : connecter, puis redémarrer le navigateur | L'extension reste connectée |
| Page en `http` d'un site connu | Le panneau prévient avant de proposer l'alias |
| « Mes autres alias », puis un alias d'un autre site | Le panneau demande une confirmation qui nomme l'alias et le site, et son bouton s'active après une seconde |
| Page assombrie par une extension de thème sombre | Le panneau reste lisible et utilisable |

Sites utiles à vérifier : un formulaire HTML simple, un site React ou Vue, une page avec une politique de sécurité stricte, un formulaire de paiement (l'icône ne doit pas gêner).
