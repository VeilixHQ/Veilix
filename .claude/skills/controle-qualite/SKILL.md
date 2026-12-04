---
name: controle-qualite
description: Procédure de contrôle qualité de Veilix avant tout commit ou toute livraison du frontend. À charger dès qu'une modification de veilix-frontend est terminée, avant de dire qu'un travail est fini, avant un commit, et quand on demande de vérifier, tester ou valider l'interface. Couvre types, lint, tests navigateur Playwright (bureau 1280 px et mobile 390 px), captures de régression visuelle, accessibilité, performance et rapport honnête de ce qui a été testé.
---

# Contrôle qualité Veilix

Un travail n'est terminé que lorsqu'il a été **vu fonctionner**. Ne jamais écrire « testé » pour quelque chose qui ne l'a pas été : distinguer ce qui a été vérifié automatiquement, vérifié visuellement, et non vérifié.

## 1. Vérification automatique

Depuis la racine du dépôt :

```bash
.claude/skills/controle-qualite/scripts/verifier.sh
```

Le script enchaîne : types TypeScript, ESLint sans avertissement, recherche de commentaires interdits (seuls les crédits Uiverse sont admis), recherche de couleurs violettes ou néon, mesure des styles en ligne, puis la suite Playwright. Variante rapide sans navigateur : `SKIP_E2E=1 .claude/skills/controle-qualite/scripts/verifier.sh`. Arguments supplémentaires transmis à Playwright, par exemple `--project=mobile tests/dashboard.spec.ts`.

Avant de livrer, lancer aussi `npm run build` dans `veilix-frontend`.

## 2. Tests navigateur (Playwright)

- Configuration : `veilix-frontend/playwright.config.ts`. Deux projets : `desktop` (1280 × 900) et `mobile` (390 × 844, tactile). Mouvement réduit activé, locale `fr-FR`.
- En local, Playwright réutilise un serveur déjà lancé sur le port 3100 :
  ```bash
  cd veilix-frontend && NODE_USE_ENV_PROXY=1 npx next dev -p 3100
  ```
  Après une modification de CSS importé globalement, redémarrer le serveur et supprimer `.next/dev`.
- L'API n'est jamais appelée réellement : `tests/fixtures.ts` intercepte `http://127.0.0.1:8000` et `/api/github-stars`, garde un état en mémoire (alias, offre) et enregistre chaque appel dans `api.calls` pour vérifier ce qui est envoyé. `api.failures.set('/alias', 1)` simule une panne sur le prochain appel.
- `signIn(page)` crée une identité locale de test dans IndexedDB (base `veilix`, magasin `identity`, clé `current`), sans clé secrète.
- `pageErrors` collecte erreurs JavaScript et erreurs console : chaque test doit finir avec un tableau vide.

Pour toute fonctionnalité ajoutée, écrire un test qui exerce le vrai parcours (clic, clavier, appel API attendu, retour visuel) plutôt qu'une simple présence d'élément.

## 3. Régression visuelle

- `tests/visual.spec.ts` compare des captures de référence stockées dans `tests/__screenshots__/<projet>/`.
- Après un changement visuel **voulu**, régénérer et relire chaque image avant de la committer :
  ```bash
  npx playwright test tests/visual.spec.ts --update-snapshots
  ```
- Les zones variables (compteur d'étoiles, dates relatives) sont masquées ou fixées par les fixtures.
- En CI (`.github/workflows/frontend.yml`), les écarts sont joints au rapport Playwright téléchargeable.

## 4. Contrôle visuel manuel

Pour chaque écran modifié, prendre une capture en 1280 px et en 390 px et la regarder réellement : alignements, hiérarchie, débordements, textes coupés, contraste, états survol / focus / désactivé / chargement / erreur / vide. Vérifier aussi la navigation au clavier (Tab, Entrée, Espace, Échap) et `prefers-reduced-motion`.

## 5. Accessibilité

- Un seul `h1` par page, titres dans l'ordre, `lang` sur `html`.
- Noms accessibles sur tous les contrôles, `aria-hidden` sur les icônes décoratives, `aria-live` pour les retours d'action.
- Contraste AA (texte 4,5:1, grands textes et composants 3:1).
- Audit ponctuel avec axe-core chargé temporairement depuis le dossier de travail (jamais ajouté au projet) quand un écran change beaucoup. Attendu : zéro violation.
- Espace connecté en anglais (`localStorage.veilix_lang = 'en'`) : `html lang="en"`, aucun texte français restant dans `main`, les fenêtres et les notifications (couvert par `tests/dashboard.spec.ts`).

## 6. Performance

- Préférer les composants serveur ; `'use client'` seulement là où il y a de l'interactivité.
- Pas de nouvelle dépendance sans justification écrite.
- Images en `next/image` avec dimensions, polices auto-hébergées en `font-display: swap`.
- Mesure Lighthouse ponctuelle sur `npm run build && npm run start` (mobile) quand une page publique change.

## 7. Rapport final

Toujours conclure par :

1. ce qui a été modifié (fichiers, raisons) ;
2. ce qui a été vérifié et comment (commande, capture, test) ;
3. ce qui n'a pas pu être vérifié et pourquoi ;
4. les risques restants ;
5. une section « Prochaines étapes » numérotée, ou la mention explicite qu'aucune action n'est nécessaire.

Puis committer selon les règles Git de la charte (skill `charte-veilix`).
