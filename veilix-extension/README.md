# Extension navigateur Veilix

Créer, retrouver et insérer un alias Veilix directement dans les champs e-mail. L'extension est une interface : la création, les limites et les droits sont décidés par l'API de Veilix.

État : prototype 0.1.0, pas encore publié sur les magasins.

| Navigateur | État |
|---|---|
| Chrome 120 et plus | Parcours testés automatiquement avec Chromium |
| Edge, Brave | Même paquet que Chrome, non testés |
| Firefox 140 et plus | Connexion, icône, création et insertion vérifiées à la main dans Firefox 153 ; paquet contrôlé par `web-ext lint` |
| Safari, mobile | Non pris en charge |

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
├── popup/        fenêtre de la barre d'outils
├── options/      réglages
├── lib/          client de l'API, messages, textes FR et EN, règles de domaine
└── styles/       jetons repris de la charte du site
```

Aucune dépendance n'est embarquée, hormis les deux polices du site. React, Vite et Tailwind, proposés à titre indicatif, n'ont pas été retenus : le script injecté dans chaque page doit rester léger, et le site n'utilise pas Tailwind.

## API utilisée

Avec le jeton de l'extension : `GET /key/me`, `GET /domains`, `GET` et `POST /alias`, `PATCH /alias/{id}`, `PATCH /alias/{id}/enable`, `PATCH /alias/{id}/disable`, `DELETE /alias/{id}`, et, ajoutés pour elle, `PUT /alias/{id}/sites` et `DELETE /extension/session`.

Avec la clé, depuis le site seulement : `GET` et `POST /extension/devices`, `DELETE /extension/devices/{id}`.

Limite : 3 appareils avec le Pro, 10 avec le Pack de lancement. Elle est appliquée par l'API, dans `Backend/app/plans.py`.

## Limites connues

- Les champs placés dans un cadre (`iframe`) ou dans le Shadow DOM d'une page ne sont pas repérés. L'alias peut être copié depuis la fenêtre de l'extension.
- Un site peut refuser la valeur insérée : l'extension le signale et propose de copier l'adresse.
- L'icône n'entre pas dans l'ordre de tabulation des pages. Au clavier, entrer dans le champ avec Tab puis presser flèche bas pour atteindre la proposition, ou utiliser les raccourcis, modifiables dans `chrome://extensions/shortcuts`.
- Après une déconnexion à distance, l'API refuse aussitôt l'appareil, mais la liste déjà chargée peut rester affichée jusqu'à la prochaine action ou synchronisation.
- Les alias modifiés sur le site apparaissent à la prochaine synchronisation : au démarrage, à l'ouverture de l'extension si la liste date de plus d'une minute, ou à la prochaine action.

## Documentation

- [Sécurité : permissions, stockage, modèle de menace](docs/securite.md)
- [Confidentialité](docs/confidentialite.md)
- [Publication et mises à jour](docs/publication.md)
- [Tests manuels](docs/tests-manuels.md)

Licence : [GNU AGPL-3.0](../LICENSE), comme le reste du dépôt.
