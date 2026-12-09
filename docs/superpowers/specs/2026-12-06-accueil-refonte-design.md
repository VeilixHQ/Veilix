# Refonte de l'organisation de la page d'accueil

Date : 6 décembre 2026. Validée par le propriétaire du projet.

## Intention

Faire de la page d'accueil de veilix.fr une page premium qui inspire confiance : elle raconte, dans l'ordre, la promesse, la preuve que le service fonctionne, la preuve qu'on peut lui faire confiance, puis l'action. Chaque section se termine par une action claire, sans que les boutons se fassent concurrence.

## Objectifs

- Un parcours en 7 sections, dans cet ordre : hero, trois gestes, fonctionnalités, vitrine, trajet d'un e-mail (avec la confidentialité), preuves, appel final.
- Un schéma animé du trajet réel d'un e-mail (inspiration : le schéma d'architecture de Stripe), honnête sur ce qui est gardé et sur les limites.
- Une section « preuves » faite uniquement d'éléments vérifiables : chiffres sourcés, code public avec le vrai compteur d'étoiles, état du service en direct.
- Une page plus courte sur mobile (frise réduite de 9 à 6 fonctionnalités).

## Non-objectifs

- Aucun changement de backend, d'API, de chiffrement, d'authentification ou de paiement.
- Pas de nouvelle page ; `/securite`, `/transparence`, `/pricing` et `/beta` restent tels quels (`/beta` garde son formulaire de pré-inscription).
- Pas de nouvelle dépendance npm.

## Anti-objectifs (échec même si « ça marche »)

- Des avis, logos clients, chiffres ou captures inventés.
- Un schéma qui promet plus que l'architecture réelle (par exemple « zéro connaissance » ou « chiffré de bout en bout »).
- Des animations en boucle, décoratives ou impossibles à couper ; un rendu sombre, violet ou néon façon Stripe.
- Plusieurs gros boutons principaux concurrents sur la page.

## Contraintes

- Charte Veilix : site clair uniquement, palette `--veil-*`, `--ink`, `--link`, jetons d'espacement, de rayon et de mouvement ; pas de commentaires dans le code ; textes en français et en anglais (`lib/translations-home.ts`).
- Accessibilité : zéro violation axe-core, schéma compréhensible sans animation et par lecteur d'écran, `prefers-reduced-motion` respecté.
- Mobile et bureau traités à égalité (360, 390 et 1280 px sans débordement).
- SEO : titre, description et données structurées de l'accueil inchangés.

## Approches considérées pour le schéma animé

1. **HTML + CSS, animation déclenchée une fois par `IntersectionObserver`** (retenue). Le schéma est une liste ordonnée d'étapes, lisible sans style ; une enveloppe parcourt le trajet une seule fois, les étiquettes « gardé / jamais gardé » apparaissent en cascade. Coût faible, accessible, aucune dépendance, réutilise les jetons de mouvement.
2. Animation SVG de tracés (stroke-dashoffset, SMIL). Plus fine visuellement, mais plus difficile à rendre responsive (horizontal au bureau, vertical sur mobile) et à rendre accessible.
3. Bibliothèque d'animation (Lottie, Framer Motion). Écartée : dépendance lourde, contraire à la charte.

## Décisions

### Ordre et boutons

| # | Section | Bouton |
|---|---|---|
| 1 | Hero (inchangé) | Principal : libellé de démarrage existant (`Être prévenu de l'ouverture` vers `/beta` tant que l'inscription est fermée, `Essayer 14 jours` ensuite) ; secondaire : « Voir le fonctionnement » |
| 2 | Trois gestes (démo existante) | Secondaire : « Créer mon premier alias » quand l'inscription est ouverte ; tant qu'elle est fermée, « Essayer le tableau de bord » vers la vitrine (`#vitrine`), pour ne pas promettre une action impossible (choix du constructeur) |
| 3 | Fonctionnalités (frise) | Secondaire : « Comparer les offres » vers `/pricing` |
| 4 | Vitrine du tableau de bord | Principal, identique au hero |
| 5 | Trajet d'un e-mail et confidentialité | Secondaire : « Lire la page Transparence » vers `/transparence` |
| 6 | Preuves | Secondaire : « Voir le code sur GitHub » (nouvel onglet) |
| 7 | Appel final | Principal, identique au hero |

Les boutons secondaires utilisent `ButtonLink variant="secondary"` avec une icône d'action ; le principal reste `ButtonLink` primaire. Le même libellé principal partout.

### Fonctionnalités

Gardées (6) : Un alias par site, Relais vers votre boîte, Répondre depuis l'alias, Garder le contrôle, Alertes de fuite (Pack), Chiffrement PGP (Pack). Retirées de l'accueil : « Votre adresse personnelle reste privée » (redit le hero), « Des compteurs par alias » (visible dans la vitrine), « Clés API » (public technique, présent sur Tarifs). Les illustrations correspondantes et leur CSS sont supprimés.

### Trajet d'un e-mail

- Cinq étapes réelles, conformes à la page Transparence (le message passe deux fois par Mailgun) : Expéditeur ; Mailgun reçoit (région européenne) ; Relais Veilix (Railway, Amsterdam) ; Mailgun remet ; Votre boîte. *Choix du constructeur après relecture : un schéma à 4 étapes aurait masqué le second passage par Mailgun.*
- Sous chaque étape, une étiquette factuelle : expéditeur « ne connaît que votre alias » ; Mailgun reçoit « voit le message le temps de l'acheminement » ; Veilix « déchiffre votre adresse en mémoire, n'enregistre pas le contenu » ; Mailgun remet « garde un journal de remise (expéditeur, destinataire, statut) » ; votre boîte « votre vraie adresse n'a jamais été donnée au site ». Aucune étiquette ne dit « ne garde que des compteurs », ce qui contredirait la liste « Conservé ».
- En dessous, les listes « Jamais conservé » et « Conservé, le strict nécessaire », puis la note sur les limites : chiffrement au repos et non « zéro connaissance », journaux des prestataires, et sans PGP l'e-mail n'est pas chiffré de bout en bout. Les deux liens texte actuels sont remplacés par le seul bouton secondaire « Lire la page Transparence » (choix du constructeur : une action par section).
- Bureau : étapes en ligne, reliées par une ligne fine ; mobile (< 900 px) : étapes en colonne, ligne verticale.
- Animation : quand le schéma entre à l'écran, une enveloppe parcourt la ligne d'étape en étape (durées issues des jetons, total d'environ 2,5 s), chaque étape s'allume à son passage. Une seule fois. Sous `prefers-reduced-motion`, tout est affiché d'emblée sans mouvement. L'enveloppe est décorative (`aria-hidden`) ; la liste ordonnée porte le sens.

### Preuves

Une section avec : les 4 chiffres vérifiables existants (avec leur lien « Vérifier ») ; une carte « Code public » (licence AGPL-3.0, lien vers le dépôt, compteur d'étoiles réel via `/api/github-stars`, rien affiché si indisponible) ; une carte « État en direct » (`useServiceStatus`, texte de `STATUS_TEXT`, lien vers la page d'état ; rien n'est affirmé tant que l'état n'est pas chargé). Si l'état ne se charge pas, la carte reste en place et affiche un lien neutre « Consulter la page d'état » sans rien affirmer ; si le service est perturbé, l'état est affiché tel quel (choix du constructeur : la grille ne bouge pas et l'honnêteté prime).

## Laissé au constructeur

Les nouveaux textes (titres des sections Trajet et Preuves, cartes, boutons, traductions anglaises) sont rédigés par le constructeur selon la charte et validés par le propriétaire sur la préversion. Le détail des espacements, la forme exacte de l'enveloppe et des étapes, la répartition des cartes de preuves en grille, le nommage CSS, dans le respect de la charte.

## Vérification attendue

Types, lint, tests Playwright existants, captures de référence régénérées dans l'image Playwright officielle, axe-core sans violation sur l'accueil (bureau et mobile), aucun débordement à 360 et 390 px, comportement sous `prefers-reduced-motion` vérifié, préversion Vercel envoyée au propriétaire.
