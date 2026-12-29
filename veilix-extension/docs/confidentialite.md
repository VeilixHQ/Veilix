# Confidentialité de l'extension

Ce texte sert aussi de base aux déclarations demandées par les magasins.

**Ce qui est envoyé à Veilix**, uniquement à `api.veilix.fr` :

- le jeton de l'appareil, pour s'identifier ;
- le nom de domaine du site, seulement quand vous y créez ou utilisez un alias, ou que vous l'associez vous-même. Il est enregistré chiffré, 10 au plus par alias ;
- vos actions sur les alias : création, note, activation, suppression ;
- à la connexion, le nom du navigateur et du système, par exemple « Chrome sur Windows ».

**Ce qui n'est jamais envoyé** : l'adresse des pages visitées, leur contenu, les autres champs des formulaires, vos mots de passe, votre historique.

Visiter un autre site ne provoque aucune requête. L'extension contacte Veilix :

- au démarrage du navigateur, après une mise à jour de l'extension, quand vous l'ouvrez et quand vous agissez ;
- quand vous ouvrez `veilix.fr/extension` ;
- quand vous entrez dans le champ e-mail d'une page de connexion, si votre liste d'alias n'est pas encore chargée ;
- une fois par heure si vous avez activé les notifications ;
- toutes les 15 minutes après une connexion refusée, tant que l'appareil n'a pas pu être retiré de votre espace.

Sauf le retrait d'un appareil, ces lectures demandent votre liste d'alias, vos domaines et l'état de votre offre, sans jamais nommer le site.

En navigation privée, aucun alias n'est ajouté à l'historique des alias récents.

Pas de mesure d'audience, de publicité, de rapport d'erreur automatique ni de service tiers.

Pour tout effacer : « Déconnecter cet appareil » dans les réglages, puis désinstaller l'extension. Les sites associés se retirent dans les détails de chaque alias, ou disparaissent avec lui.
