# Tests manuels

À faire avant chaque publication, dans Chrome puis Firefox, avec un compte de test.

| Test | Résultat attendu |
|---|---|
| Installer l'extension | La page de connexion s'ouvre et nomme le bon navigateur |
| Connecter, puis ouvrir les paramètres du site | L'appareil est listé |
| Cliquer dans le champ e-mail d'un formulaire d'inscription réel | La proposition s'affiche sous le champ, sans décaler la page ni gêner la saisie |
| Le même champ, avec des adresses déjà enregistrées dans le navigateur | Les suggestions du navigateur peuvent recouvrir la proposition : vérifier qu'elle reste accessible par l'icône |
| Cliquer sur l'icône du champ | Le panneau complet s'ouvre |
| Créer un alias | Il est inséré dans ce champ seulement, rien n'est envoyé |
| Revenir sur le même site | Le même alias est proposé |
| Champ dans une fenêtre modale, page qui défile, zoom à 200 % | L'icône suit le champ, le panneau reste entier |
| Désactiver l'alias sur le site, attendre une minute, puis rouvrir l'extension | Il n'est plus proposé comme utilisable |
| Couper le réseau et créer un alias | Message clair ; après « Réessayer », un seul alias |
| Déconnecter l'appareil depuis le site, puis agir | L'extension demande de se reconnecter |
| Connecter un appareil de trop | Le site propose d'en déconnecter un |
| Ouvrir l'extension sur un site connu | L'accueil nomme le site et insère son alias en un clic |
| Générer un alias avec une note et une adresse courte | L'alias créé porte la note, l'adresse a 8 caractères |
| Activer les notifications depuis la fenêtre | L'autorisation du navigateur s'affiche, puis le réglage reste activé en rouvrant l'extension |
| « Ouvrir en grand » | L'onglet ouvert montre la même rubrique que la fenêtre |
| Parcourir la fenêtre et les réglages au clavier et avec un lecteur d'écran | Tout est atteignable et nommé |
| Thème sombre du système | Textes lisibles partout |
| Navigation privée (extension autorisée) | La session est séparée dans Chrome |

Sites utiles à vérifier : un formulaire HTML simple, un site React ou Vue, une page avec une politique de sécurité stricte, un formulaire de paiement (l'icône ne doit pas gêner).
