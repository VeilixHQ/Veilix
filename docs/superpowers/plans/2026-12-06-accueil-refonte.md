# Refonte de l'accueil : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** réorganiser l'accueil de veilix.fr en 7 sections avec une action par section, un schéma animé du trajet d'un e-mail et une section de preuves vérifiables.

**Architecture :** tout se passe dans `veilix-frontend/components/home` et `lib/translations-home.ts`. Deux nouveaux composants (`Journey`, `Proofs`) remplacent `Privacy` et `Figures` ; `Timeline`, `HowItWorks` et `Showcase` reçoivent un bouton d'action. Animation en CSS déclenchée une fois par `IntersectionObserver`.

**Tech Stack :** Next.js 16 (App Router), React 19, TypeScript strict, CSS global à jetons, lucide-react, Playwright.

**Spec :** `docs/superpowers/specs/2026-12-06-accueil-refonte-design.md`

## Global Constraints

- Aucun commentaire dans le code ; aucune couleur, durée ou taille en dur : jetons de `app/globals.css` uniquement.
- Site clair uniquement ; aucun violet, aucun néon ; pas de boucle d'animation.
- Tous les textes en français et en anglais dans `lib/translations-home.ts` (typographie française : `’`, « », espaces insécables).
- Aucune nouvelle dépendance npm ; aucun changement de backend, d'API, d'authentification ou de paiement ; `/beta` inchangé.
- Libellé principal identique partout : `signupOpen ? t.cta1 : t.waitlist.cta`, lien `startHref(signupOpen)`.
- Zéro violation axe-core ; aucun débordement horizontal à 360, 390 et 1280 px ; `prefers-reduced-motion` respecté.
- Commits signés avec l’identité publique du projet (voir la charte), titres courts en français, aucune mention de l'outil.

## Review Focus

- Inscription fermée (`signup_open: false`) : le bouton de la démo mène à `#vitrine` avec « Essayer le tableau de bord », jamais à une création impossible.
- État du service indisponible (`/api/status` renvoie `{status:null}`) : la carte affiche seulement « Consulter la page d'état », sans rien affirmer.
- Compteur d'étoiles indisponible (`{stars:null}`) : aucun chiffre, aucun « 0 ».
- Mouvement réduit : les 5 étapes sont visibles et allumées dès l'affichage, l'enveloppe ne bouge pas.
- Schéma déjà visible au chargement ou atteint par ancre : l'animation se joue une fois et finit allumée, jamais bloquée éteinte.

---

### Task 1 : Fonctionnalités réduites à 6 et bouton « Comparer les offres »

**Files :**
- Modify : `lib/translations-home.ts` (features.items fr/en, ajout `features.cta`)
- Modify : `components/home/Timeline.tsx` (retrait des cas `compare`, `stats`, `api` ; bouton en bas de section)
- Modify : `components/home/home.css` (retrait des styles propres à ces illustrations)
- Test : `tests/home.spec.ts`

**Interfaces :**
- Produces : `HomeText['features']['cta']: { label: string; href: '/pricing' }`.

- [ ] Test `la frise présente six fonctionnalités et mène aux offres` : `.tl-item` a 6 éléments ; titres dans l'ordre « Un alias par site », « Relais vers votre boîte », « Répondre depuis l’alias », « Garder le contrôle », « Alertes de fuite », « Chiffrement PGP » ; le lien « Comparer les offres » pointe vers `/pricing`.
- [ ] Lancer `npx playwright test tests/home.spec.ts --trace off` : échec attendu (9 éléments).
- [ ] Retirer les 3 éléments en fr et en, les cas d'illustration et les icônes inutilisées (`Lock`, `Code`), le CSS `.tl-art__kv--veiled`, `.tl-art__bar*`, `.tl-art__caption` s'il n'est plus utilisé ; libellés `art.personal`, `art.seen`, `art.relayed`, `art.blockedCount`, `art.sample` supprimés. Ajouter sous la liste `<div className="home-cta">` contenant `ButtonLink variant="secondary" action="forward"`.
- [ ] Relancer le test : succès. `npx tsc --noEmit` sans erreur.
- [ ] Commit « Frise réduite à six fonctionnalités ».

### Task 2 : Actions de la démo et de la vitrine

**Files :**
- Modify : `components/home/HowItWorks.tsx`, `components/home/Showcase.tsx`, `app/page.tsx`, `lib/translations-home.ts` (how.cta fr/en), `components/home/home.css` (`.home-cta`)
- Test : `tests/home.spec.ts`

**Interfaces :**
- Produces : `HowItWorks({ text, signupOpen, startHref })`, `Showcase({ lang, startHref, startLabel })` ; `<section id="vitrine">`.
- `how.cta = { create: 'Créer mon premier alias', tryDemo: 'Essayer le tableau de bord' }` (en : `Create my first alias`, `Try the dashboard`).

- [ ] Test `la démo propose de créer un alias quand l’inscription est ouverte` : bouton « Créer mon premier alias » vers `/access?mode=new`.
- [ ] Test `la démo renvoie vers la vitrine quand l’inscription est fermée` : route `**/beta/status` → `{signup_open:false, phase:'beta', spots_left:null}` ; bouton « Essayer le tableau de bord » avec `href="#vitrine"`.
- [ ] Lancer : échec attendu.
- [ ] Implémenter : démo `action="signup"` si ouvert, `action="forward"` vers `#vitrine` sinon ; vitrine `id="vitrine"` et bouton principal `size="lg"` sous l'exemple.
- [ ] Relancer : succès. Commit « Actions de la démo et de la vitrine ».

### Task 3 : Trajet d'un e-mail et confidentialité

**Files :**
- Create : `components/home/Journey.tsx`, `components/home/journey.css`
- Modify : `lib/translations-home.ts` (remplace `privacy` par `journey`), `components/home/Sections.tsx` (retrait de `Privacy`), `components/home/home.css` (retrait `.privacy-links`), `app/page.tsx`
- Test : `tests/home.spec.ts`, `tests/motion.spec.ts`

**Interfaces :**
- Produces : `Journey({ text }: { text: HomeText['journey'] })`, racine `<section id="trajet" className="home-section journey">`.
- `journey = { title, sub, steps: { who, where?, fact }[5], dropTitle, drop, keepTitle, keep, note, cta: { label, href: '/transparence' } }`.

- [ ] Test `le trajet montre les cinq étapes réelles` : `.journey__step` ×5, dans l'ordre « Expéditeur », « Mailgun reçoit », « Relais Veilix », « Mailgun remet », « Votre boîte » ; textes « ne connaît que votre alias », « Railway, Amsterdam » ; listes « Jamais conservé » et « Conservé, le strict nécessaire » ; bouton « Lire la page Transparence » vers `/transparence`.
- [ ] Test `motion.spec` : sous `reducedMotion: 'reduce'`, les 5 étapes ont `data-lit="true"` dès le chargement ; sans réduction, après défilement jusqu'au schéma, la section porte `data-played="true"` et la 5e étape `data-lit="true"` (attente ≤ 4 s).
- [ ] Lancer : échec attendu.
- [ ] Implémenter : liste ordonnée `<ol className="journey__track">`, enveloppe `aria-hidden` ; `useEffect` avec `IntersectionObserver` (seuil 0.35) qui pose `data-played` puis allume les étapes en cascade (`--dur-4` par étape via `setTimeout` lu depuis la variable CSS, total ≈ 2,5 s) ; sous `matchMedia('(prefers-reduced-motion: reduce)')`, tout allumé immédiatement ; sans `IntersectionObserver`, tout allumé. Bureau : 5 colonnes reliées par une ligne ; < 900 px : colonne avec ligne verticale.
- [ ] Relancer : succès. Commit « Trajet animé d'un e-mail ».

### Task 4 : Preuves

**Files :**
- Create : `components/home/Proofs.tsx`
- Modify : `lib/translations-home.ts` (`figures` → `proofs`), `components/home/Sections.tsx` (retrait de `Figures`), `components/home/home.css`, `app/page.tsx`
- Test : `tests/trust.spec.ts`

**Interfaces :**
- Consumes : `useServiceStatus()`, `STATUS_TEXT[lang]`, `STATUS_PAGE_URL`, `/api/github-stars`.
- Produces : `Proofs({ text, lang })`, racine `<section className="home-section proofs">`.

- [ ] Test `les preuves affichent les étoiles et l’état réels` : carte code avec « 4 » et lien `https://github.com/VeilixHQ/Veilix` ; carte état avec « Tous les services fonctionnent » ; bouton « Voir le code sur GitHub » ouvrant un nouvel onglet ; 4 liens « Vérifier ».
- [ ] Test `les preuves n’affirment rien sans données` : `{stars:null}` et `{status:null}` ; aucun compteur ; texte « Consulter la page d’état ».
- [ ] Lancer : échec attendu.
- [ ] Implémenter ; le chiffre des étoiles n'apparaît que si `typeof stars === 'number'` ; l'état n'est rendu qu'après `settled`.
- [ ] Relancer : succès. Commit « Section des preuves ».

### Task 5 : Ordre final et vérification

**Files :**
- Modify : `app/page.tsx`, `tests/home.spec.ts`, `tests/__screenshots__/**`

- [ ] Test `l’accueil suit l’ordre prévu avec un seul libellé principal` : identifiants de sections dans l'ordre hero, `fonctionnement`, `home-features`, `vitrine`, `trajet`, preuves, final ; exactement 3 liens `.ui-btn--primary` dans `main`, au même libellé.
- [ ] `verifier.sh --trace off --reporter=line` : types, lint, commentaires, couleurs, Playwright verts.
- [ ] Captures de référence régénérées dans l'image Playwright officielle, puis relancées sans mise à jour : stables.
- [ ] axe-core sur l'accueil bureau et mobile : 0 violation ; captures 360, 390, 1280 sans débordement ; relecture visuelle des captures.
- [ ] Commit « Nouvel ordre de l'accueil », push, préversion Vercel vérifiée prête.
