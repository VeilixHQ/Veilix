# Films produit Veilix

Courts films d’animation qui montrent le produit, réalisés avec [Remotion](https://www.remotion.dev). Ce dossier est indépendant du site : rien ici n’est livré avec `veilix-frontend`.

## Films

| Identifiant | Durée | Ce qu’il montre |
|---|---|---|
| `creer-un-alias` | 15 s | Créer un alias, le copier, s’inscrire avec, recevoir un e-mail |
| `couper-un-alias` | 6 s | Désactiver un alias : les messages suivants sont bloqués |
| `repondre-depuis-alias` | 8 s | Répondre depuis sa boîte, Veilix remplace l’adresse par l’alias |
| `alerte-de-fuite` | 8 s | Alerte quand un expéditeur inconnu écrit à l’alias (Pack de lancement) |

Chaque film existe en deux formats : `carre` (1080 × 1080) et `vertical` (1080 × 1920), en français et en anglais (propriété `lang`). Toutes les données affichées sont des exemples et chaque image porte la mention « Exemple ».

## Utilisation

```bash
npm install
npm run studio
npm run stills
npm run render
```

- `studio` ouvre l’éditeur Remotion pour prévisualiser les films.
- `stills` produit des images fixes de contrôle dans `out/`.
- `render` produit, pour chaque film, un MP4 (H.264), un WebM (VP9) et une affiche JPEG dans `out/`. Options : `--lang=fr,en`, `--formats=carre,vertical`, `--only=creer-un-alias`.

Les couleurs viennent directement de `veilix-frontend/app/globals.css` (copiées dans `src/tokens.css` à chaque lancement) et les polices sont les mêmes que sur le site.

Le rendu utilise le Chromium installé par Playwright. Pour en utiliser un autre, définir `REMOTION_BROWSER` avec le chemin de l’exécutable.

## Licence de Remotion

Remotion est gratuit pour les particuliers et les entreprises de trois salariés au plus. Au-delà, une licence entreprise est nécessaire : voir [remotion.pro](https://www.remotion.pro).

## Plans utilisés dans le film d’accueil

Tous les plans viennent de [Mixkit](https://mixkit.co) et sont sous « Mixkit Stock Video Free License » : usage commercial autorisé, sans attribution obligatoire. Le script `footage/fetch.mjs` refuse tout clip dont la page n’affiche pas cette licence. Les fichiers téléchargés (`public/footage/`) ne sont pas versionnés.

| Clip | Page Mixkit | Moment du film |
|---|---|---|
| 100325 | person-talking-on-a-phone-looking-concerned-100325 | visages agacés |
| 39790 | worried-and-sad-woman-during-a-phone-call-39790 | visages agacés |
| 8744 | young-man-upset-and-frustrated-receiving-a-message-8744 | visages agacés |
| 4517 | annoyed-woman-working-in-a-room-4517 | visages agacés |
| 25575 | young-very-frustrated-woman-in-front-of-her-computer-25575 | l’héroïne |
| 4939 | hands-of-a-woman-typing-on-a-laptop-4939 | les mains de l’héroïne |
| 41171 | hands-typing-on-a-macbook-pro-41171 | tout le monde fait pareil |
| 1787 | a-woman-writing-an-email-on-her-smartphone-1787 | tout le monde fait pareil |
| 39774 | hands-of-a-young-woman-typing-on-her-smartphone-39774 | tout le monde fait pareil |
| 42121 | man-and-woman-buying-online-on-a-laptop-42121 | remplaçant |
| 100065 | a-young-smiling-woman-enjoys-her-morning-coffee-while-watching-100065 | visages soulagés |
| 41174 | happy-man-texting-on-his-smartphone-41174 | visages soulagés |
| 100053 | a-young-smiling-woman-sitting-on-a-comfy-couch-using-100053 | visages soulagés |

Pages : `https://mixkit.co/free-stock-video/<page>/`. Les comédiens ne sont jamais présentés comme des clients de Veilix.

```bash
node footage/fetch.mjs
```

Chaque fichier est téléchargé avec `fetch` dans `footage/cache/` (non versionné), seulement depuis `https://assets.mixkit.co/`, redirections comprises, puis son SHA-256 est comparé au champ `sha256` de `footage/clips.json` **avant** que ffmpeg ne l'ouvre (en local, `-protocol_whitelist file`). Un écart arrête le script et supprime le fichier. Un clip sans empreinte est accepté avec un avertissement : regardez-le, puis lancez `node footage/fetch.mjs --figer`, qui écrit les empreintes manquantes dans `clips.json`, et versionnez ce fichier. Un fichier de `public/footage/` modifié après sa production est aussi refusé. Tests : `node --test footage/*.test.mjs`.
