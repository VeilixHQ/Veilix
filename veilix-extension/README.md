# Extension navigateur Veilix

Créer, retrouver et insérer un alias Veilix directement dans les champs e-mail. L'extension est une interface : la création, les limites et les droits sont décidés par l'API de Veilix.

État : prototype 0.1.0, pas encore publié sur les magasins.

| Navigateur | État |
|---|---|
| Chrome 120 et plus | Parcours testés automatiquement avec Chromium |
| Edge, Brave | Même paquet que Chrome, non testés |
| Firefox 140 et plus | Connexion, icône, création et insertion vérifiées à la main dans Firefox 153 ; paquet contrôlé par `web-ext lint` |
| Safari, mobile | Non pris en charge |

## Les cinq onglets

| Onglet | Rôle |
|---|---|
| Accueil | Créer ou insérer l'alias du site ouvert, alerte si un nouvel expéditeur lui écrit, alias récents |
| Alias | Rechercher, filtrer, trier, copier, activer, désactiver ou supprimer un ou plusieurs alias, modifier |
| Créer | Créer un alias en choisissant le site, la note, la longueur et le domaine |
| Protection | Alias à vérifier, alias en attente de confirmation, e-mails bloqués |
| Réglages | Formulaires, nouveaux alias, affichage, confidentialité, appareil connecté, raccourcis |

La fenêtre mesure 480 × 600 px, la hauteur maximale admise par les navigateurs. « Ouvrir en grand » affiche la même application dans un onglet. Thème clair ou sombre selon le système, modifiable dans les réglages. L'aide, dans l'en-tête, répond aux questions courantes, même sans connexion.

Au clavier : `/` ou `Ctrl+F` pour rechercher, flèches pour passer d'un alias à l'autre, `Ctrl+C` pour copier, `Ctrl+Entrée` pour insérer dans la page, `Échap` pour revenir, `Ctrl+Z` pour annuler la dernière action. Seule la suppression d'un alias est définitive : elle demande une confirmation.

## Lancer l'extension

Il faut Node.js 22.18 ou plus récent et la commande `zip`.

```bash
npm ci && npm run build
```

- **Chrome, Edge, Brave** : ouvrir `chrome://extensions`, activer le mode développeur, « Charger l'extension non empaquetée », choisir `dist/chrome`.
- **Firefox** : ouvrir `about:debugging#/runtime/this-firefox`, « Charger un module complémentaire temporaire », choisir `dist/firefox/manifest.json`. Il est retiré à la fermeture de Firefox.

La page de connexion de `veilix.fr` s'ouvre après l'installation. Pour une API et un site locaux :

```bash
VEILIX_API_URL=http://127.0.0.1:8000 VEILIX_SITE_URL=http://localhost:3000 node build.mjs --test
```

Le résultat est dans `dist/test-chrome` et `dist/test-firefox`. Cette version ouvre le Shadow DOM aux tests : elle ne doit jamais être distribuée.

## Commandes

| Commande | Rôle |
|---|---|
| `npm run build` | Paquets de production et archives dans `dist/` |
| `npm run types` | Vérification TypeScript |
| `npm test` | Tests unitaires |
| `npm run test:navigateur` | Tests dans un vrai Chromium avec l'extension installée |
| `npm run verifier` | Tout ce qui précède |
| `npm run staging` | Paquets reliés à `staging.veilix.fr`, dans `dist/staging-chrome` et `dist/staging-firefox` |
| `npm run publier` | Copie l'archive Chrome dans le site (`veilix-frontend/public/extension/`) |
| `npm run sources` | Prépare l'archive des sources demandée par Mozilla |
| `npm run captures` | Refait les images du magasin, l'aperçu du site et la galerie de tous les écrans dans `dist/galerie` |

Si Playwright n'a pas son propre navigateur, indiquer un Chromium avec la variable `CHROMIUM`.

## Organisation

```
src/
├── background/   service worker : session, API, stockage, règles anti-doublon
├── content/      repérage des champs, icône et panneau dans la page
├── connexion/    pont avec la page de connexion de veilix.fr
├── popup/        l'application : accueil, alias, créer, protection, réglages, aide (fenêtre et grand format)
├── lib/          client de l'API, messages, textes FR et EN, règles de domaine
└── styles/       jetons repris de la charte du site
```

Aucune dépendance n'est embarquée, hormis les deux polices du site. React, Vite et Tailwind, proposés à titre indicatif, n'ont pas été retenus : le script injecté dans chaque page doit rester léger, et le site n'utilise pas Tailwind.

## API utilisée

Avec le jeton de l'extension : `GET /key/me`, `GET /domains`, `GET` et `POST /alias`, `PATCH /alias/{id}`, `PATCH /alias/{id}/enable`, `PATCH /alias/{id}/disable`, `DELETE /alias/{id}`, et, ajoutés pour elle, `PUT /alias/{id}/sites` et `DELETE /extension/session`.

Avec la clé, depuis le site seulement : `GET` et `POST /extension/devices`, `DELETE /extension/devices/{id}`.

Limite : 3 appareils avec le Pro, 10 avec le Pack de lancement. Elle est appliquée par l'API, dans `Backend/app/plans.py`.

## Limites connues

- Une alerte de fuite s'affiche dans l'extension mais s'ignore sur `veilix.fr` : l'API réserve cette action à la clé du compte. Le lien ouvre directement l'alias concerné. L'icône du navigateur porte le nombre d'alias à vérifier.
- Les champs placés dans un cadre (`iframe`) ou dans le Shadow DOM d'une page ne sont pas repérés. L'alias peut être copié depuis la fenêtre de l'extension.
- Un site peut refuser la valeur insérée : l'extension le signale et propose de copier l'adresse.
- Un clic dans un champ e-mail vide ouvre toujours la proposition : les alias du site, la création d'un nouveau et l'accès aux autres. Sur une page de connexion, les alias du site passent en premier.
- Le navigateur dessine ses propres suggestions par-dessus les pages. Veilix les fait taire tant que sa proposition est ouverte, en changeant l'attribut `autocomplete` du champ, puis le rétablit ; un champ d'e-mail qui n'en avait pas garde `email`. Les mots de passe enregistrés restent toujours affichés : la proposition passe alors au-dessus du champ, si la place le permet.
- Une page ouverte avant l'installation doit être rechargée : l'accueil le signale et propose de le faire.
- L'icône n'entre pas dans l'ordre de tabulation des pages. Au clavier, entrer dans le champ avec Tab puis presser flèche bas pour atteindre la proposition et la parcourir, ou utiliser les raccourcis, modifiables dans `chrome://extensions/shortcuts`.
- Après une déconnexion à distance, l'API refuse aussitôt l'appareil, mais la liste déjà chargée peut rester affichée jusqu'à la prochaine action ou synchronisation.
- Les alias modifiés sur le site apparaissent à la prochaine synchronisation : au démarrage, à l'ouverture de l'extension si la liste date de plus d'une minute, ou à la prochaine action.

## Documentation

- [Sécurité : permissions, stockage, modèle de menace](docs/securite.md)
- [Confidentialité](docs/confidentialite.md)
- [Publication et mises à jour](docs/publication.md)
- [Tests manuels](docs/tests-manuels.md)

Licence : [GNU AGPL-3.0](../LICENSE), comme le reste du dépôt.
