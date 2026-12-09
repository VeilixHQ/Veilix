# Film du hero et engagements de confiance — conception

Date : 8 décembre 2026
Statut : validé par le propriétaire le 8 décembre 2026

## 1. Intention

Veilix veut devenir la référence des alias e-mail. Un service d’alias demande une confiance totale : on lui confie ses e-mails. Le site actuel est propre mais « anonyme » : tout ce qu’il montre est une maquette marquée « Exemple », le problème des spams est expliqué mais pas ressenti, et rien n’indique qui est derrière le service.

Ce projet apporte deux réponses :

1. **Un film de hero muet (environ 24 s, en boucle)** qui fait vivre le problème puis montre de vraies personnes utiliser le vrai produit et en ressentir le soulagement.
2. **Des engagements de confiance vérifiables** (dont une garantie de continuité de 60 jours) et des mentions légales honnêtes, en attendant que le fondateur se montre.

Critère du propriétaire : « si on inclut une vidéo, je veux une vraie vidéo très bien faite, avec montage, qui apporte une vraie valeur ; sinon on ne la fait pas ». Le niveau visé est celui des films produit des grands sites (Apple, Stripe, Linear), dans la limite de ce qui est faisable sans tournage.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**

- Un visiteur comprend en moins de 25 s, sans son ni texte à lire : tout le monde subit les spams → on crée un alias Veilix → on le donne à la place de son adresse → les spams sont bloqués → on respire.
- Le produit est au centre : les écrans Veilix montrés sont la **vraie interface** de veilix-frontend, filmée en fonctionnement.
- Le film est intégré au hero sans dégrader la performance ni l’accessibilité.
- Un bloc « Nos engagements » et des mentions légales sans crochets renforcent la confiance.

**Non-objectifs (décidés par le propriétaire)**

- Pas de section « histoire du fondateur », pas de photo du fondateur pour l’instant (prévu plus tard).
- Pas d’avatar ou de visage généré par IA.
- Pas de son, pas de musique, pas de voix off, pas de version longue sonore.
- Pas de version verticale pour les réseaux sociaux dans ce projet.

**Anti-objectifs (échec même si « ça marche »)**

- Un film qui sent la publicité de banque d’images (sourires forcés, plans clichés, montage plat) ou l’« IA générique ».
- Toute tromperie : comédiens présentés comme clients, interface imitant Gmail, Outlook ou une marque réelle, faux chiffres présentés comme réels, faux fondateur.
- Une régression mesurable du LCP ou du CLS de l’accueil, une vidéo qui démarre sans possibilité de pause, une page plus lourde sur mobile sans raison.
- Une utilisation hors licence des plans.

## 3. Contraintes

- Charte Veilix (`.claude/skills/charte-veilix/SKILL.md`) : palette officielle uniquement, Instrument Sans et IBM Plex Mono, site en clair, aucun violet ni néon, aucun commentaire dans le code, textes FR et EN, typographie française.
- Règles projet : ne pas modifier le backend, les contrats d’API, le chiffrement ; aucun secret côté client ; aucune fonctionnalité réelle remplacée par une simulation ; pas de dépendance npm ajoutée au site sans nécessité.
- Le film est produit dans le paquet séparé `video/` (Remotion 4.0.549), jamais livré avec le site. Seuls les fichiers encodés finaux sont copiés dans `veilix-frontend/public/`.
- Remotion est gratuit pour un particulier ou une entreprise de 3 personnes au plus ; au-delà, licence entreprise (déjà signalé au propriétaire).
- Plans vidéo : banque **Mixkit**, uniquement des clips sous « Mixkit Stock Video Free License » (usage commercial, sans attribution). Les clips sous licence restreinte sont exclus. Les termes de la licence sont relus et la référence de chaque clip consignée dans `video/README.md` avant publication.
- La CSP actuelle (`veilix-frontend/proxy.ts`) contient `media-src 'none'` : il faut passer à `media-src 'self'`, et seulement cela.
- Le film est muet : aucune piste audio dans les fichiers livrés.

## 4. Approches envisagées

| Approche | Pour | Contre | Décision |
|---|---|---|---|
| A. Motion design 2D seul (écrans animés, sans humains) | Entièrement maîtrisé | Froid, ressemble à ce qui existe déjà sur le site, pas de « vrais gens » | Écartée |
| B. Personnage dessiné (Open Peeps) | Vivant, aucun souci de droit à l’image | Le propriétaire veut des personnes réelles | Écartée par le propriétaire |
| C. Avatar IA photoréaliste | Personnage unique et constant | Perçu comme « IA générique », mention obligatoire probable (AI Act art. 50), risque de confusion avec le fondateur, outil externe | Écartée (déconseillée, le propriétaire a choisi D) |
| D. Vrais comédiens (banque Mixkit) + vraie interface Veilix + habillage motion design, monté dans Remotion | Humain, authentique, produit réel au centre, aucune mention IA | Plusieurs comédiens différents ; pas d’incrustation dans les écrans filmés | **Retenue par le propriétaire** |

La structure « plusieurs visages » (idée du propriétaire) transforme la limite de D en force : le problème est universel.

## 5. Le film

### 5.1 Format et rendu

- Maître : 1920×1080, 30 i/s, sans audio.
- Durée cible : 24 s (tolérance ±2 s), en boucle sans couture : le dernier plan (titre) se fond vers le premier (boîte de réception) en 12 à 18 images.
- Deux langues : FR et EN (textes à l’écran, notifications, formulaire, phrase finale, données affichées).
- Typographie : Instrument Sans et IBM Plex Mono (mêmes fichiers que le site), jetons de couleur synchronisés depuis `veilix-frontend/app/globals.css` (script `video/tokens.mjs` existant).

### 5.2 Plan par plan (validé par le propriétaire le 8 décembre 2026)

Identifiants = clips Mixkit (licence gratuite vérifiée sur la page du clip).

**Acte 1 — Le problème (0–6 s)**

| Temps | Plan | Source | Habillage |
|---|---|---|---|
| 0–2 s | Écran : une boîte de réception qui se remplit de spams, compteur qui s’emballe | Motion design | Client mail **inventé et neutre** (aucune ressemblance avec Gmail, Outlook ou une autre marque). Objets de spams génériques sans marque réelle (« −70 % aujourd’hui seulement », « Votre colis est bloqué », « Vous avez gagné »…) |
| 2–4,5 s | Quatre visages agacés, ~0,55 s chacun | 100325, 39790, 8744, 4517 | Notifications de spam qui s’empilent sur chaque plan, compteur qui continue de monter d’un plan à l’autre : c’est ce qui relie les visages au sujet e-mail (deux plans sont des appels téléphoniques) |
| 4,5–6 s | L’héroïne devant son ordinateur, elle soupire | 25575 | Dernière notification, puis calme avant l’acte 2 |

**Acte 2 — Le produit (6–17 s)**

| Temps | Plan | Source | Habillage |
|---|---|---|---|
| 6–9,5 s | Écran Veilix : clic sur la génération d’alias, libellé « Boutique », l’alias apparaît, il est copié | **Capture de la vraie interface** (voir 5.4) | Curseur lisible, léger mouvement de caméra (zoom/panoramique) pour guider l’œil, confirmation de copie visible |
| 9,5–10 s | Gros plan sur des mains de femme au clavier | 4939 (vertical, recadré 16:9) | — |
| 10–12,5 s | Écran : formulaire d’inscription d’un site **fictif**, l’alias est collé dans le champ e-mail ; le voile Veilix passe sur l’adresse personnelle | Motion design | Moment signature : le voile (dégradé continu de la palette + flou d’arrière-plan) |
| 12,5–14,5 s | « Tout le monde fait pareil » : trois personnes sur téléphone ou ordinateur | 41171, 1787, 39774 (42121 en remplaçant) | Un alias différent apparaît à côté de chaque plan |
| 14,5–17 s | Écran Veilix : la liste des alias, le compteur « bloqués » qui monte | **Capture de la vraie interface** | Écran Veilix seul, sans boîte mail dans le même cadre (le calme de la boîte est montré à 17 s). Le tableau de bord ne se rafraîchit pas en direct : la montée du compteur est obtenue en capturant la vraie interface avec des états de données successifs (par exemple 12 → 47 → 112 bloqués), sans modifier le code du site |

**Acte 3 — Le soulagement (17–24 s)**

| Temps | Plan | Source | Habillage |
|---|---|---|---|
| 17–19 s | Écran : la même boîte de réception qu’au début, quelques vrais messages seulement, compteur de spams arrêté | Motion design | Même interface qu’à 0 s, pour que la comparaison soit immédiate |
| 19–22 s | Trois visages détendus | 100065, 41174 (vertical, recadré), 100053 | Aucune notification |
| 22–24 s | « Le site voit l’alias. Vous seul voyez votre adresse. » + logo | Motion design | Fondu vers le plan 0 pour la boucle |

### 5.3 Langage visuel

- **Étalonnage commun** de tous les plans filmés avec `colorCorrection()` de `@remotion/effects` (ou une LUT unique) : neutre légèrement froid, ombres relevées, saturation modérée, pour qu’ils semblent tournés ensemble et s’accordent à la palette Veilix.
- **Coupes franches** sur le rythme du mouvement (pas de musique : le rythme vient de la durée des plans et des mouvements dans l’image). Le **voile** est la seule transition « signature ». Pas de fondus enchaînés génériques, pas de transitions tape-à-l’œil.
- **Écrans en plein cadre** montés entre les visages (visage → écran → réaction). Pas d’incrustation dans les écrans filmés : les caméras bougent et aucun outil de suivi de mouvement n’est disponible.
- Flou de mouvement (`motionBlur` des transitions ou `<HtmlInCanvasMotionBlur>`) sur les déplacements rapides d’interface.
- Textes à l’écran rares et courts ; aucun texte ne doit être indispensable pour comprendre l’histoire.

### 5.4 Les écrans Veilix (« montrer le vrai produit »)

- Les écrans Veilix sont produits à partir du **vrai code de veilix-frontend** lancé en local, et non redessinés.
- Données affichées : données de démonstration (prénom fictif, adresses en `@exemple.fr`, alias au format réel `xxxxxxxxxx@alias.veilix.fr`), fournies par l’API simulée déjà utilisée pour les captures de contrôle qualité. Le backend réel n’est ni lancé ni modifié.
- Pendant les écrans Veilix, une mention discrète apparaît dans un coin : « Interface réelle de Veilix, données de démonstration » (EN : « Real Veilix interface, demo data »). C’est la seule mention : pas de « Exemple » sur les visages ni sur les écrans de mise en scène (boîte mail, formulaire).
- Niveau de qualité exigé : texte net à 1080p, 30 i/s réguliers, aucun artefact de compression visible, aucune donnée réelle ni information de développement à l’écran.

### 5.5 Honnêteté

- Les comédiens ne sont jamais présentés comme des clients : pas de nom, pas de citation, pas de chiffre attribué.
- Le site du formulaire et le client mail sont fictifs ; leurs noms ne doivent pas correspondre à une marque connue (à vérifier avant le rendu).
- Les compteurs du film sont des illustrations, jamais présentés comme des statistiques Veilix.

## 6. Intégration dans le hero

### 6.1 Mise en page

- Le hero devient un « hero cinéma » : titre, sous-titre, boutons et faits clés en haut ; le film en 16:9, sur toute la largeur du conteneur, juste en dessous, avec le rayon `--r-xl` et une boîte à `aspect-ratio: 16/9` réservée dès le premier rendu (aucun décalage de mise en page).
- Le composant `VeilScene` quitte le hero. Il n’est pas réutilisé ailleurs sur l’accueil (le film reprend son rôle) ; son code est supprimé s’il n’est plus utilisé, en mettant à jour les tests concernés.
- Sur mobile (≤ 640 px), le film reste en 16:9 sous les boutons ; aucune version verticale.

### 6.2 Lecture

- L’image fixe (affiche) s’affiche immédiatement et sert de candidat LCP ; la vidéo ne se charge qu’après le chargement de la page, et seulement si le lecteur est visible.
- Lecture automatique muette, `playsinline`, en boucle tant que la vidéo est visible ; pause automatique hors écran.
- **Bouton pause/lecture** toujours visible et accessible au clavier (critère WCAG 2.2.2), libellés FR/EN.
- `prefers-reduced-motion: reduce` : pas de lecture automatique, l’affiche et un bouton « Lire le film ».
- Économie de données (`Save-Data` ou connexion lente annoncée par le navigateur) : même comportement que le mouvement réduit.
- Le film a un équivalent textuel : une description courte de l’histoire, lisible par les lecteurs d’écran.

### 6.3 Fichiers et poids

| Fichier | Cible |
|---|---|
| Affiche (AVIF + repli WebP ou JPEG), FR et EN | ≤ 80 Ko chacune |
| Bureau 1280×720 AV1 (MP4) | ≤ 1,5 Mo |
| Bureau 1280×720 H.264 (MP4, faststart) | ≤ 2,5 Mo |
| Mobile 960×540 AV1 et H.264 | ≤ 1,2 Mo chacun |

- L’encodeur AV1 disponible est `libsvtav1` (ffmpeg système).
- Les fichiers sont servis depuis `veilix-frontend/public/` (même origine, d’où `media-src 'self'`).

### 6.4 Exigences de qualité mesurées

- axe-core : zéro violation sur l’accueil, bureau et mobile, FR et EN.
- Lighthouse mobile de l’accueil : LCP au plus 0,1 s au-dessus de la mesure avant changement, CLS inchangé (0).
- Tests Playwright existants verts ; nouveaux tests : présence de l’affiche, bouton pause fonctionnel, pas de lecture automatique en mouvement réduit, CSP autorisant le média.
- Captures de régression visuelle régénérées (dans Docker) et relues.

## 7. Engagements de confiance

### 7.1 Engagements sur l’accueil (FR et EN)

Pas de nouvelle section : la section existante `Proofs` (« Rien à croire sur parole », juste avant l’appel final) reçoit les engagements, pour éviter les doublons (elle montre déjà le code ouvert sous AGPL et l’état du service). Deux engagements s’ajoutent, chacun vérifiable et relié à son explication :

1. **Exportez tout, à tout moment** : l’export de compte existe déjà (`GET /account/export`).
2. **Préavis de 60 jours** : si Veilix devait fermer, vous seriez prévenu au moins 60 jours avant, par e-mail dans vos boîtes de destination, et vos alias continueraient de relayer jusqu’à la date de fermeture. Engagement confirmé par le propriétaire.

Le préavis s’appuie sur l’existant : Veilix connaît les boîtes de destination (nécessaires au relais) et le rapport hebdomadaire les utilise déjà. Aucune donnée supplémentaire n’est collectée et le backend n’est pas modifié.

L’engagement « votre domaine vous appartient » est écarté pour l’instant : les domaines personnalisés dépendent d’un réglage serveur (`CUSTOM_DOMAINS_ENABLED`, désactivé par défaut) et d’une offre payante, ce n’est donc pas vérifiable par tous. Il sera ajouté quand la fonction sera ouverte.

Le préavis est un engagement public, pas une clause des conditions d’utilisation (décision du propriétaire) ; le texte le dit clairement. Le texte complet de la garantie de continuité est ajouté à la section existante `#engagements` de la page `/transparence`, sous l’ancre `#continuite`.

### 7.2 Mentions légales

Tous les champs entre crochets de `app/mentions-legales/page.tsx` (identité de l’éditeur, statut juridique, SIRET, adresse, en FR et EN) ainsi que la phrase actuelle « …publiées lors du lancement officiel » sont remplacés par une phrase honnête : « Entreprise en cours d’immatriculation. Les informations de l’éditeur seront publiées dès réception du numéro SIRET. » (EN équivalent). Les informations sur l’hébergeur et le reste de la page sont conservés. Le propriétaire complétera l’identité dès que l’entreprise sera immatriculée.

### 7.3 Ordre et indépendance

Les engagements (7.1) et les mentions légales (7.2) forment un chantier indépendant du film. Ils sont construits et contrôlés en premier et peuvent être livrés seuls. Si le film est abandonné (étape 2 ou 4 de la section 8), le hero actuel reste inchangé, `VeilScene` compris, et la CSP n’est pas modifiée.

## 8. Méthode de production et contrôle

1. Préparation : téléchargement des clips retenus en 1080p, vérification de la licence de chaque clip, consignation dans `video/README.md`.
2. **Essai de 10 s entièrement habillé** (6–14 s : création de l’alias → voile sur le formulaire), envoyé au propriétaire pour juger la qualité. **Si la qualité n’est pas au niveau, le film est abandonné** (critère du propriétaire).
3. Film complet FR, relu image par image et par l’agent de relecture du mouvement (`impeccable-motion-reviewer`), puis version EN.
4. Validation du film par le propriétaire, puis seulement intégration dans le hero.
5. Contrôle qualité selon le skill `controle-qualite` et les exigences de 6.4.
6. Aucun commit ni push sans autorisation explicite du propriétaire.

### Remplacement d’un plan

Un clip peut être remplacé sans nouvelle validation si : il est indisponible, sous licence restreinte, inférieur à 1080p après recadrage, ou de qualité insuffisante une fois étalonné. Le remplaçant doit être sous licence gratuite Mixkit, dans le même acte, avec la même émotion et la même action (pour les mains de l’héroïne : des mains de femme). Chaque remplacement est signalé au propriétaire avec l’envoi de l’essai ou du film. Les plans verticaux (4939, 41174) sont remplacés par un équivalent horizontal s’il en existe un de qualité égale.

## 9. Laissé au constructeur

- La technique exacte de capture des écrans Veilix (enregistrement navigateur image par image, captures haute résolution animées dans Remotion, ou rendu des composants dans Remotion), tant que l’exigence de 5.4 est tenue.
- Les points d’entrée et de sortie précis dans chaque clip, et les durées au sein de chaque acte (±0,3 s).
- Le nom du site fictif et les objets exacts des spams, dans le respect de 5.5.
- Les réglages précis de l’étalonnage et de l’encodage, dans le respect des poids cibles.
- La formulation exacte des textes du bloc d’engagements et de la section `#continuite`, dans le ton de la charte.
