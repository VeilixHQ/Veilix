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
