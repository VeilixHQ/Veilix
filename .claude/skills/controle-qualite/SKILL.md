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
- L'API n'est jamais appelée réellement : `tests/fixtures.ts` intercepte `http://127.0.0.1:8000`, `/api/github-stars`, `/api/status` et `/_vercel/insights/*` (présent seulement une fois déployé sur Vercel), garde un état en mémoire (alias, offre) et enregistre chaque appel dans `api.calls` pour vérifier ce qui est envoyé. `api.failures.set('/alias', 1)` simule une panne sur le prochain appel.
- `signIn(page)` crée une identité locale de test dans IndexedDB (base `veilix`, magasin `identity`, clé `current`), sans clé secrète.
- `pageErrors` collecte erreurs JavaScript et erreurs console : chaque test doit finir avec un tableau vide.

Pour toute fonctionnalité ajoutée, écrire un test qui exerce le vrai parcours (clic, clavier, appel API attendu, retour visuel) plutôt qu'une simple présence d'élément.

## 3. Régression visuelle

- `tests/visual.spec.ts` compare 21 captures (accueil, tarifs, sécurité, accès, article, 404, tableau de bord en français et en anglais, fenêtre de suppression, palette de commandes, paramètres ; bureau et mobile) aux références de `tests/__screenshots__/<projet>/`.
- Les captures ne sont comparées que dans l'image officielle `mcr.microsoft.com/playwright:v1.63.0-noble`, sur un build de production : polices, moteur de rendu et version de Chromium y sont figés, donc le rendu est identique au pixel près d'une exécution à l'autre. Hors de cette image (variable `CI` absente), le fichier est ignoré.
- Tolérance : 100 pixels par capture, avec la tolérance de couleur par défaut de Playwright. Un pourcentage serait trop permissif sur les pages longues (1 % de l'accueil = 120 000 pixels, soit plusieurs boutons).
- Vérifier en local (Docker requis, dépendances installées dans un volume séparé, le `node_modules` de la machine n'est pas touché) :
  ```bash
  cd veilix-frontend && npm run test:visual
  ```
- Après un changement visuel **voulu**, régénérer puis ouvrir et relire chaque image modifiée avant de la committer :
  ```bash
  cd veilix-frontend && npm run test:visual:update
  ```
  Sans Docker : lancer le workflow « Frontend » depuis l'onglet Actions sur la branche, case « Régénérer les captures » cochée. Il enregistre les nouvelles images sur la branche (jamais sur `main`) ; les relire dans le diff de la pull request.
- Les données variables viennent des fixtures (alias, offre, état du service, étoiles GitHub, script Vercel Analytics simulé) : rien d'aléatoire ni de dépendant de l'heure n'apparaît dans les captures.
- En CI (`.github/workflows/frontend.yml`) : types, lint, puis toute la suite Playwright, captures comprises, à chaque push touchant le frontend. En cas d'échec, l'artefact `rapport-playwright` contient pour chaque capture l'image attendue, l'image obtenue et la différence.
- Monter `@playwright/test` impose de monter la même version dans l'image Docker (workflow et scripts `test:visual*`), puis de régénérer les références.

## 4. Contrôle visuel manuel

Pour chaque écran modifié, prendre une capture en 1280 px et en 390 px et la regarder réellement : alignements, hiérarchie, débordements, textes coupés, contraste, états survol / focus / désactivé / chargement / erreur / vide. Vérifier aussi la navigation au clavier (Tab, Entrée, Espace, Échap) et `prefers-reduced-motion`.

Puis lancer le détecteur d'Impeccable (lecture seule, sans appel réseau) depuis `veilix-frontend` : `../.claude/skills/impeccable/scripts/impeccable detect app components`, et sur la page servie (`… detect http://localhost:3100/<page>`) quand un écran change beaucoup. Un nouveau signalement dans les fichiers modifiés se corrige ou se justifie dans le rapport. Signalements connus et assumés : les maquettes de produit de l’accueil (`div.demo-alias`, `div.showcase__app`), cartes dans un cadre parce qu’elles représentent une interface, et le voile du hero (`div.veil-under__label`), masquage voulu dont le texte reste lu par les lecteurs d’écran.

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
