---
name: charte-veilix
description: Charte visuelle, éditoriale et technique de Veilix. À charger avant toute modification du frontend (veilix-frontend) — page, composant, style, texte d'interface, animation — et avant tout commit sur ce dépôt. Couvre la palette officielle, la typographie, les composants du design system, le mouvement, l'accessibilité, les composants tiers Uiverse et les règles Git du projet.
---

# Charte Veilix

Veilix est un service premium d'alias e-mail : le site doit avoir le niveau de finition de Stripe ou d'Apple. Calme, précis, lumineux, jamais tape-à-l'œil. Chaque élément doit avoir une raison d'exister.

## Règles absolues

- Site **uniquement en clair** (pas de mode sombre).
- **Aucun violet, aucun néon**, aucun effet « IA générique » (dégradés arc-en-ciel, lueurs criardes, cartes identiques empilées, étiquettes en capitales au-dessus de chaque titre).
- **Aucune donnée fictive présentée comme réelle** : pas de faux chiffres, faux avis, faux logos clients, fausses captures. Une démo ou un aperçu porte explicitement la mention « Exemple » ou « Aperçu ».
- Ne jamais modifier le backend, les contrats d'API, le chiffrement, l'authentification, Stripe, les règles métier sans demande explicite. Aucun secret côté client.
- Aucune dépendance npm ajoutée sans nécessité réelle.
- **Aucun commentaire dans le code**, sauf les crédits obligatoires des composants Uiverse (voir plus bas).

## Palette officielle

| Jeton | Valeur | Usage |
|---|---|---|
| `--veil-1` | `#edf2fb` | fonds doux, sections |
| `--veil-2` | `#e2eafc` | |
| `--veil-3` | `#d7e3fc` | bordures douces |
| `--veil-4` | `#ccdbfd` | |
| `--veil-5` | `#c1d3fe` | sélection, accents |
| `--veil-6` | `#b6ccfe` | anneau de focus |
| `--veil-7` | `#abc4ff` | accent principal clair |
| `--ink` | `#0b1630` | texte, boutons principaux |
| `--ink-2` / `--ink-3` | `#3f4b68` / `#5d6888` | texte secondaire / tertiaire |
| `--link` | `#2348c9` | liens, état actif |
| `--ok` `--warn` `--err` | `#12794b` `#8a5a00` `#b8232a` | états (avec `-bg` et `-line`) |

- Toujours utiliser les **jetons CSS** de `app/globals.css`, jamais de couleur en dur dans un composant Veilix.
- Les variables `--c-xxxxxx` sont un pont hérité : ne plus en ajouter, les remplacer quand on touche un fichier.
- Les dégradés sont **continus** (jamais de bandes de couleur) : utiliser `--grad-veil-*` ou le dégradé du hero.

## Typographie

- Texte : `Instrument Sans Variable` (`--font-sans`). Code, alias, clés : `IBM Plex Mono` (`--font-mono`). Polices auto-hébergées (CSP `font-src 'self'`) : jamais de Google Fonts ni de CDN. Chargées par `next/font/local` dans `app/layout.tsx` (fichiers des paquets `@fontsource`), sans préchargement : mesuré, le préchargement retarde le LCP mobile d'environ 0,7 s car il concurrence le CSS. IBM Plex Mono n'existe qu'en 400 et 500 : jamais de graisse supérieure en mono.
- Échelle : `--t-xs` 13 · `--t-sm` 14 · `--t-md` 16 · `--t-lg` 18 · `--t-xl` 22 · `--t-2xl` · `--t-3xl` · `--t-display`. Pas de tailles arbitraires (12.5, 13.5…).
- Classes : `.ui-display`, `.ui-h1`, `.ui-h2`, `.ui-h3`, `.ui-lead`, `.ui-muted`.
- Casse de phrase partout, pas de capitales pour les étiquettes. Lignes de texte < 75 caractères.

## Espacement, rayons, ombres

- Espacements : `--s-1` à `--s-24` (grille de 4 px).
- Rayons : `--r-xs` 6 · `--r-sm` 10 · `--r-md` 12 · `--r-lg` 16 · `--r-xl` 20 · `--r-pill`. La hiérarchie compte : un conteneur a un rayon plus grand que ce qu'il contient.
- Ombres : `--shadow-1/2/3` (teinte encre, jamais noir pur).
- Verre (Liquid Glass) : `.ui-glass` / variables `--glass-*`, toujours avec repli `@supports` et `prefers-reduced-transparency`.

## Composants du design system (`components/ui`)

Toujours réutiliser avant de créer :

- `Button` / `ButtonLink` : variantes `primary | secondary | ghost | danger | danger-solid | success | glass | nav`, tailles `sm | md | lg`, prop `action` qui choisit l'icône et l'animation (generate, add, copy, save, edit, reply, back, login, signup, logout, search, filter, block, unblock, refresh, download, upload, send, pay, forward, external, confirm, reveal, key, close). États : `loading`, `pendingLabel`, `successLabel`, `errorLabel`.
- `CopyButton`, `ConfirmButton`, `DeleteButton` (suppression, `open` dans une fenêtre de confirmation), `BackButton` (« Retour »).
- `Switch` (interrupteur sobre aux couleurs de la palette, `size="sm"` dans les listes), `Checkbox` pour les consentements.
- `Input`, `Textarea`, `Select`, `EmailSubmitField` (champ e-mail + envoi).
- `Dialog`, `Popover`, `Toast` / `Notification` (success, error, warning, info), `announce()` pour les lecteurs d'écran.
- `Container`, `PageHeader`, `Panel`, `Notice`, `Status`, `Tag`, `Meter`, `Segmented`, `Tabs`, `Accordion`, `EmptyState`, `Spinner`, `Kbd`, `Logo`, `LogoMark`.

Une action = une interaction : un clic déclenche une seule chose, clairement nommée, et le retour (toast, état du bouton) reprend le même verbe.

## Mouvement

- Durées : `--dur-0` 60 ms (appui), `--dur-1` 120 ms (survol, couleur), `--dur-2` 200 ms (bascule, menu), `--dur-3` 320 ms (fenêtre, ligne, page), `--dur-4` 480 ms (geste d'icône, morphose de bouton), `--dur-5` 720 ms (balayage, apparition au défilement). Boucles : `--dur-loop` 800 ms. Décalage en cascade : `--stagger` 45 ms.
- Courbes : `--ease` pour ce qui entre ou répond, `--ease-in` pour ce qui sort, `--ease-in-out` pour une forme qui change dans les deux sens (largeur d'un bouton qui s'ouvre).
- Aucune durée écrite en dur : toujours un jeton. Seules exceptions : la chorégraphie scénarisée de la démo d'accueil, les boucles de progression (squelette, barre) et le pouls de l'état du service.
- Transition de page : `app/template.tsx` fait apparaître `#contenu` en fondu (`--dur-3`) après une navigation interne, jamais au premier affichage (pas d'impact sur le LCP), jamais sous `prefers-reduced-motion`. Opacité seule : une translation créerait un bloc conteneur pour les éléments `position: fixed` (notifications).
- Le mouvement répond à une action ou guide l'attention une seule fois ; pas de « fondu-montée » sur chaque section.
- Toujours respecter `prefers-reduced-motion` (règle globale dans `globals.css`, plus des replis spécifiques si une animation porte du sens).
- Par défaut : CSS, `IntersectionObserver`, `requestAnimationFrame`. Motion seulement quand une animation retenue l'exige (ressorts, mise en page, sorties), GSAP jamais sans accord sur sa licence, et jamais deux systèmes pour la même animation. Règle de choix complète : skill `atelier-ui`, fichier `references/animations.md`.

## Accessibilité

- Contraste AA minimum, focus visible partout (`--focus`, `--link`).
- Tout contrôle a un nom accessible ; les icônes décoratives sont `aria-hidden`.
- Utilisable entièrement au clavier, cibles tactiles ≥ 40 px.
- Liens externes : `target="_blank" rel="noopener noreferrer"` et mention « nouvel onglet » dans le nom accessible.
- Chaque page a un seul `<main id="contenu">`, cible du lien d'évitement (`components/SkipLink.tsx`).
- Tableaux larges : toujours dans `TableScroll` (`components/content`), qui devient une zone nommée et focalisable au clavier seulement quand elle déborde.
- La langue de `<html>` suit la langue affichée : `/en/…` est servi en `lang="en"` dès le HTML (en-tête posé par `proxy.ts`), l'espace connecté suit `useLang`, les pages de contenu imposent la leur.
- Un état désactivé reste lisible : couleur `--ink-3`, jamais d'opacité sur du texte.
- Objectif mesuré : zéro violation axe-core (WCAG 2.2 AA et bonnes pratiques) sur toutes les pages, bureau et mobile.

## Textes d'interface

- Français, vouvoiement, ton direct et calme. Verbes d'action précis (« Créer l'alias », pas « Valider »).
- Typographie française : apostrophe typographique `’`, espace insécable avant `: ; ? !`, guillemets « ».
- Les erreurs disent ce qui s'est passé et quoi faire, sans s'excuser.
- Tous les textes existent en français et en anglais : `lib/translations*.ts` pour le site public, `lib/translations-app.ts` pour le tableau de bord, les paramètres et leurs fenêtres. Aucun texte en dur dans un composant de l'espace connecté : il reçoit `lang` et lit son dictionnaire.
- Dans une phrase ou un libellé lu par un lecteur d'écran, la virgule plutôt que le point médian « · ».

## Composants tiers (Uiverse.io)

- Classes préfixées `vx-` et isolées dans leur propre fichier CSS.
- Crédit obligatoire en commentaire **en tête du fichier TSX et du fichier CSS**, au format :
  `From Uiverse.io by <auteur> - <url>` puis `MIT License, Copyright (c) <auteur> (<nom>)`.
- Ajouter l'entrée correspondante dans `veilix-frontend/THIRD_PARTY_NOTICES.md`.
- Adapter les couleurs à la palette, conserver animations et comportements d'origine.

## Règles Git

- Ne jamais mentionner Claude nulle part : auteur, co-auteur, message, branche, PR, commentaire. Pas de ligne `Co-Authored-By`.
- Signature : `git -c user.name="VeilixHQ" -c user.email="unknown.13kr@gmail.com" commit -m "…"`.
- Avant le premier commit d'une session, lancer `./deploy/signature/activer.sh` : les commits sont alors signés par la clé du serveur et apparaissent « Verified » sur GitHub (détails dans `deploy/README.md`).
- Avant un commit qui touche `veilix-frontend`, lancer `python3 .github/scripts/sitemap_dates.py` et ajouter `veilix-frontend/app/sitemap.ts` et `.github/sitemap-hashes.json` au même commit : le workflow SEO échoue si les dates du sitemap ne sont pas à jour.
- Branches : toujours `veilix/<nom simple>` qui décrit le travail, en français et en minuscules avec des tirets (`veilix/dates-sitemap`, `veilix/alias-courts`), jamais de nom généré (`veilix/ecstatic-wozniak-iyyyjq`). Si la session impose une branche au nom généré, créer la branche au nom simple à partir de celle-ci et y travailler.
- Titres courts, en français, ton naturel (« Correction du menu mobile », « Ajout de la page statut »).
- Pas de pull request sans demande explicite.

## Avant de livrer

Charger le skill `controle-qualite` et suivre sa procédure.
