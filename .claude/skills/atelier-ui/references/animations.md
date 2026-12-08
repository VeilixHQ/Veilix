# Animations : choisir, construire, vérifier

## Deux familles à ne pas confondre

- **Moteurs d'animation** : Motion (`motion`, ex-Framer Motion) et GSAP. Ils ne fournissent pas de composants, ils animent ce qu'on leur donne.
- **Composants déjà animés** : Magic UI, React Bits, Aceternity, Fluid Functionalism, Uiverse. Ils livrent un résultat prêt, qui repose lui-même sur CSS, Motion, GSAP ou WebGL.

## Règle de choix

1. Le mouvement est-il utile ? Il doit répondre à une action ou guider l'attention une seule fois (charte, section Mouvement). Sinon, ne rien animer.
2. Chercher un composant animé existant : d'abord dans Veilix, puis dans les ingrédients.
3. S'il convient, le réutiliser ou l'adapter.
4. Sinon, construire avec le moyen le plus léger qui suffit :
   - **CSS** (transition, `@keyframes`, `@starting-style`) pour les états, survols, apparitions et boucles simples ;
   - **`IntersectionObserver` + `requestAnimationFrame`** pour une chorégraphie pilotée par le défilement ou un enchaînement minuté (exemple : `components/home/Journey.tsx`) ;
   - **Motion** pour les ressorts interruptibles, les transitions de mise en page (`layout`), les sorties (`AnimatePresence`) et les gestes ;
   - **GSAP** pour une timeline longue et complexe ou une scène pilotée finement par le défilement, en dernier recours (voir la licence ci-dessous).
5. Combiner seulement si chaque moyen a un rôle distinct.
6. Jamais deux systèmes pour la même animation (par exemple une transition CSS et Motion sur la même propriété du même élément).
7. Vérifier performance, accessibilité et mobile avant de livrer.

## Motion

- Version testée : `motion@15.0.2` (MIT), compatible avec React 19.2.4 : import `motion/react`, rendu serveur et `useReducedMotion` vérifiés dans un dossier isolé.
- **Non installé dans le projet** : aucune animation actuelle ne le justifie. L'ajouter seulement quand une animation retenue l'exige, avec la justification écrite dans le rapport : `npm i motion@15.0.2` dans `veilix-frontend`.
- Coût : environ 12 Mo sur disque (`framer-motion` inclus). Dans le bundle, importer `LazyMotion` + `domAnimation` et le composant `m` pour ne charger que le nécessaire, et seulement dans un composant client.
- Durées : reprendre les jetons (`--dur-*`) ou des ressorts courts, sans rebond visible sauf pour une grande surface.

## GSAP

- Version vue : `gsap@3.15.1`, `@gsap/react@2.1.2`. Gratuit depuis le rachat par Webflow, mais la page de licence standard consultée le 8 décembre 2026 contient encore la clause « tant que les utilisateurs finaux ne paient pas pour accéder au produit ». Veilix vend des abonnements : **ne pas installer GSAP sans avoir fait confirmer la licence par l'utilisateur**.
- Les composants React Bits ou Aceternity qui dépendent de GSAP tombent sous la même réserve.

## Vérifications obligatoires

- Animer uniquement `transform` et `opacity` (et `clip-path`, `filter` léger) ; jamais `width`, `height`, `top`, `left` en boucle.
- Pas d'animation qui démarre hors écran ou dans un onglet caché : `IntersectionObserver` et `visibilitychange`.
- `prefers-reduced-motion` : état final immédiat, ou version sans déplacement si l'animation porte du sens.
- Une animation qui dure plus de 5 secondes ou se répète doit pouvoir être mise en pause (WCAG 2.2.2).
- Mobile : tester à 390 px, aucun débordement horizontal pendant l'animation.
- Les jetons de durée sont convertis en secondes à la compilation (`.72s`) : un script qui les lit doit accepter `ms` et `s`.
- Tests : un test Playwright qui vérifie l'état final et le comportement en mouvement réduit.
