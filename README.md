<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="veilix-frontend/public/vlx-white.svg">
    <img src="veilix-frontend/public/vlx-black.svg" alt="Veilix" width="96">
  </picture>
  <br>
  Veilix
</h1>

<p align="center">
  <strong>Des alias e-mail pour protéger votre adresse e-mail personnelle.</strong><br>
  Sans journal d'activité, sans e-mail ni mot de passe, Open source et hébergé en Europe.
</p>

<p align="center">
  <a href="https://veilix.fr">veilix.fr</a> ·
  <a href="https://veilix.fr/alias-email-anonyme">Alias email anonyme</a> ·
  <a href="https://veilix.fr/transparence">Transparence</a> ·
  <a href="https://veilix.fr/securite">Sécurité</a> ·
  <a href="LICENSE">Licence AGPL-3.0</a>
</p>

<p align="center"><a href="README.en.md">English version</a></p>

<p align="center">
  <a href="LICENSE"><img alt="Licence AGPL-3.0" src="https://img.shields.io/badge/licence-AGPL--3.0-7c3aed"></a>
  <a href="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml"><img alt="Tests" src="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/VeilixHQ/Veilix/stargazers"><img alt="Étoiles GitHub" src="https://img.shields.io/github/stars/VeilixHQ/Veilix?style=flat&color=7c3aed"></a>
</p>

---

> ⭐ **Veilix vous est utile ?** 
Une [étoile sur GitHub](https://github.com/VeilixHQ/Veilix) aide d'autres personnes à découvrir un service d'alias e-mail open source et hébergé en Europe.

## Présentation

Veilix vous donne une adresse différente pour chaque site où vous vous inscrivez, par exemple `x7k2m9pl4q@alias.veilix.fr`.
Les e-mails reçus sur cet alias sont relayés vers votre boîte e-mail personnelle, qui n'est jamais communiquée au site. Si un alias reçoit du spam ou fuite, vous le désactivez : votre adresse e-mail personnelle reste intacte.

> Veilix est en **bêta privée**. Il ouvre à tous le **5 janvier 2027** en bêta publique, avec 14 jours d'essai, puis sort officiellement le **1er février 2027**. [Être prévenu de l'ouverture](https://veilix.fr/beta).

## Fonctionnalités

| | |
|---|---|
| **Alias à la demande** | Une adresse aléatoire par site, avec libellé et tags personnalisés |
| **Relais des e-mails** | Pièces jointes incluses, vers une ou plusieurs boîtes de destination |
| **Réponse depuis l'alias** | Vous répondez aux mails sans dévoiler votre adresse personnelle |
| **Activation et désactivation** | Un alias désactivé ne relaie plus aucun mail |
| **Boîtes de réception** | Adresses confirmées une fois, boîte par défaut, création d'un alias en un clic |
| **Blocage d'expéditeurs** | Par adresse ou par domaine entier, sous-domaines inclus, et en un clic depuis chaque e-mail transféré |
| **Désactivation depuis l'e-mail** | Chaque message transféré contient un lien signé pour couper l'alias, avec confirmation |
| **Statistiques par alias** | Messages transférés et messages bloqués |
| **Expéditeur inhabituel** | Après 7 jours, un nouvel expéditeur sur un alias est signalé dans l'objet du message et dans le tableau de bord |
| **Chiffrement PGP** | Les e-mails relayés peuvent être chiffrés avec votre clé publique (PGP/MIME) |
| **Clés API** | Jetons `vlx_…` pour créer et gérer vos alias par programme |
| **Rapport hebdomadaire** | Résumé de l'activité de vos alias, option désactivable |
| **Export de vos données** | Export RGPD depuis les paramètres |
| **Domaines personnalisés** | Bientôt disponible |

## Confidentialité et sécurité

- **Aucun mot de passe.** Votre navigateur génère une clé. Pour la retrouver sur un autre appareil, vous choisissez une **passkey** (WebAuthn, extension PRF), un **fichier de récupération** ou une **phrase de 12 mots** ([bip39](https://github.com/bitcoinjs/bip39)), et vous pouvez les cumuler. Pour la passkey et le fichier, le serveur ne garde qu'un bloc chiffré sur votre appareil, qu'il ne peut pas ouvrir et que vous pouvez révoquer. Il n'existe pas de récupération par e-mail : si vous perdez tous vos moyens, l'accès ne peut pas être restauré. Pendant la bêta, une adresse e-mail de contact, chiffrée, sert uniquement à communiquer avec vous.
- **Une clé de chiffrement par compte.** Adresses de destination, adresse de contact, expéditeurs bloqués et correspondants sont chiffrés en AES-256-GCM avec une clé propre à chaque compte, elle-même chiffrée par une clé maîtresse gardée hors de la base (variable d'environnement, ou service de gestion de clés : OpenBao/Vault Transit ou Scaleway Key Manager via `KEK_PROVIDER`).
- **Chiffré au repos, pas « zéro connaissance ».** Pour relayer vos e-mails quand vous êtes déconnecté, le serveur doit pouvoir lire votre adresse de destination. Une copie volée de la base ne suffit pas à lire les adresses, mais un serveur compromis en fonctionnement le pourrait.
- **Contenu non conservé.** Les e-mails sont relayés, pas stockés.
- **Aucun cookie de suivi.** La mesure d'audience (Vercel Analytics, sans cookie) ne concerne que les pages publiques ; le tableau de bord, les paramètres et l'inscription en sont exclus.
- **Serveurs en Europe, souveraineté partielle** : API et base de données chez Railway (Amsterdam), site chez Vercel (servi depuis Paris), e-mails par Mailgun (région européenne). Ces trois prestataires sont des sociétés américaines soumises au CLOUD Act : la localisation des serveurs ne suffit pas à garantir une souveraineté européenne. Le passage à des prestataires européens est sur la [feuille de route](https://veilix.fr/feuille-de-route), et vous pouvez héberger Veilix vous-même.
- **Code public** : tout ce qui tourne en production est dans ce dépôt.

### Signaler une faille

Écrivez à **security@veilix.fr** en décrivant le problème et comment le reproduire, sans le rendre public avant sa correction. Toute faille confirmée est corrigée sous une semaine. Détails sur [veilix.fr/securite](https://veilix.fr/securite) et dans [`security.txt`](veilix-frontend/public/.well-known/security.txt).

## Architecture

### Parcours d'un e-mail

<img src=".github/architecture/parcours-email-sombre.png" alt="Parcours d'un e-mail : expéditeur, Mailgun réception, API Veilix, Mailgun envoi, votre boîte e-mail personnelle" width="100%">

1. Un e-mail arrive sur `…@alias.veilix.fr`. Mailgun le transmet à l'API (`POST /email/inbound`) avec une signature vérifiée.
2. L'API retrouve l'alias, applique les blocages, les quotas et la détection de fuite, chiffre en PGP si demandé, puis renvoie l'e-mail vers votre boîte.
3. Quand vous répondez, le message repart par le même chemin et l'expéditeur ne voit que l'alias.
4. Les échecs et les plaintes remontent par `POST /email/events`.

### Site et compte

<img src=".github/architecture/site-et-compte-sombre.png" alt="Votre navigateur charge les pages depuis veilix.fr et appelle directement api.veilix.fr" width="70%">

Le site ne fait qu'afficher l'interface : c'est votre navigateur qui parle directement à l'API, avec la clé qu'il a générée.

## Pile technique

| Partie | Technologies |
|---|---|
| Site | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| API | Python 3.12, FastAPI, SQLAlchemy 2, Alembic |
| Base de données | PostgreSQL |
| E-mail | Mailgun (routes entrantes, envoi, webhooks) |
| Chiffrement | `cryptography` (AES-256-GCM), Sequoia PGP (`pysequoia`) |

## Structure du dépôt

```
Veilix/
├── Backend/                API FastAPI
│   ├── app/
│   │   ├── core/           configuration, chiffrement, sécurité, limites
│   │   ├── models/         modèles SQLAlchemy
│   │   ├── routes/         points d'entrée HTTP
│   │   ├── schemas/        schémas Pydantic
│   │   └── services/       logique métier (alias, relais, PGP, domaines…)
│   ├── migrations/         migrations Alembic
│   ├── scripts/            outils d'administration
│   └── tests/              tests pytest
├── veilix-frontend/        site Next.js
│   ├── app/                pages
│   ├── components/         composants
│   ├── lib/                client API, cryptographie, traductions FR et EN
│   └── public/             images et security.txt
└── LICENSE                 GNU AGPL-3.0
```

## Lancer Veilix en local

### Avec Docker (le plus simple)

Prérequis : [Docker](https://docs.docker.com/get-docker/) avec Docker Compose.

```bash
git clone https://github.com/VeilixHQ/Veilix.git && cd Veilix
```

```bash
cp .env.example .env
```

Générez les deux secrets et collez-les dans `.env` (`ENCRYPTION_KEY` puis `HMAC_SECRET`) :

```bash
python3 -c "import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

```bash
docker compose up -d --build
```

Le site est sur `http://localhost:3000` et l'API sur `http://localhost:8000`. La base PostgreSQL et les migrations sont gérées automatiquement.

Pour recevoir et relayer de vrais e-mails, renseignez aussi les variables Mailgun et votre domaine dans `.env` (voir [Configuration](#configuration)). Sans elles, l'interface et la création d'alias fonctionnent, mais aucun e-mail n'est relayé.

### Sans Docker

#### Prérequis

- Python 3.12
- Node.js 22
- PostgreSQL 16 ou plus récent

#### API

```bash
cd Backend
```

```bash
python3.12 -m venv .venv && source .venv/bin/activate
```

```bash
pip install -r requirements-dev.txt
```

```bash
cp .env.example .env
```

Renseignez `.env` (voir [Configuration](#configuration)), puis :

```bash
alembic upgrade head
```

```bash
uvicorn app.main:app --reload
```

L'API écoute sur `http://127.0.0.1:8000`.

#### Site

```bash
cd veilix-frontend
```

```bash
npm ci
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

Le site est disponible sur `http://localhost:3000`.

## Tests et vérifications

Les tests de l'API utilisent une base PostgreSQL dédiée, dont le nom doit contenir `test` :

```bash
cd Backend && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/veilix_test python -m pytest -q
```

Pour le site :

```bash
cd veilix-frontend && npx tsc --noEmit && npm run lint && npm run build
```

Les tests de l'API tournent automatiquement sur GitHub Actions à chaque push sur `main` et à chaque pull request.

## Configuration

Toutes les variables de l'API sont listées dans [`Backend/.env.example`](Backend/.env.example). 

Les principales :

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Connexion PostgreSQL |
| `APP_ENV` | `production` active les contrôles de configuration au démarrage |
| `DOMAIN` | Domaine des alias (`alias.veilix.fr`) |
| `REPLY_DOMAIN` | Domaine des adresses de réponse |
| `MAILGUN_API_KEY` | Clé API Mailgun |
| `MAILGUN_DOMAIN` | Domaine d'envoi Mailgun |
| `MAILGUN_SIGNING_KEY` | Clé de signature des webhooks Mailgun |
| `MAILGUN_API_URL` | `https://api.eu.mailgun.net` pour la région européenne |
| `ENCRYPTION_KEY` | 32 octets en base64 url-safe : clé maîtresse locale, qui chiffre la clé de chaque compte (et lit les anciennes données) |
| `KEK_PROVIDER` | Où vit la clé maîtresse : `local` (par défaut, `ENCRYPTION_KEY`), `transit` (OpenBao ou Vault, `KEK_TRANSIT_ADDR`, `KEK_TRANSIT_TOKEN`, `KEK_TRANSIT_KEY`) ou `scaleway` (Scaleway Key Manager, `KEK_SCALEWAY_KEY_ID`, `KEK_SCALEWAY_SECRET_KEY`, `KEK_SCALEWAY_REGION`) |
| `DEK_CACHE_SECONDS` | Durée de cache en mémoire des clés de compte déchiffrées, pour ne pas appeler le service de clés à chaque e-mail (300 par défaut) |
| `HMAC_SECRET` | Secret de signature des jetons et des adresses de réponse |
| `FRONTEND_URL`, `CORS_ORIGINS` | Adresse publique du site |
| `CLIENT_IP_HEADER` | En-tête portant l'IP réelle derrière le proxy de l'hébergeur |
| `CUSTOM_DOMAINS_ENABLED` | Active les domaines personnalisés (désactivé par défaut) |
| `MAILGUN_SETTINGS_CHECK` | Vérifie auprès de Mailgun que le filtre antispam marque les messages avant de croire leurs verdicts SPF/DKIM (actif par défaut en production) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Clés Stripe. Le webhook Stripe pointe vers `https://api.veilix.fr/billing/webhook` (événements `checkout.session.completed` et `customer.subscription.*`) |
| `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_PACK_YEARLY` | Identifiants des prix Stripe des trois offres |
| `STRIPE_PRICE_PREMIUM_YEARLY` | Prix Stripe de l'offre Premium (99 € par an), qui remplace le Pack de lancement une fois les 100 exemplaires vendus (facultatif : sans elle, l'offre reste fermée) |
| `LAUNCH_AT` | Date du lancement officiel. L'inscription sans code s'ouvre à cette date si les cinq variables Stripe sont renseignées |

> Sur Mailgun, réglez le filtre antispam du domaine des alias sur « Mark spam with MIME headers ». Sans ce réglage, aucun verdict SPF/DKIM n'arrive : les réponses via l'alias sont refusées et tous les messages transférés sont marqués « [Expéditeur non vérifié] ».

Le site n'a besoin que de `NEXT_PUBLIC_API_URL`, l'adresse de l'API.

Pour générer les deux secrets :

```bash
python -c "import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

> Conservez `ENCRYPTION_KEY` en lieu sûr : sans elle, les adresses enregistrées deviennent illisibles.

Après la migration `0017`, convertissez les données existantes à une clé par compte. Le script se relance sans risque ; `--dry-run` compte sans rien écrire, et `--rewrap` ré-enveloppe les clés de compte quand vous changez `KEK_PROVIDER` (gardez l'ancien fournisseur configuré le temps du script) :

```bash
python -m scripts.chiffrement_par_compte --dry-run
```

```bash
python -m scripts.chiffrement_par_compte --rewrap
```

### Passer de Mailgun à Amazon SES

L'API sait aussi recevoir et envoyer par Amazon SES (`EMAIL_PROVIDER=ses`), pour quelques centimes par mois au lieu d'un abonnement Mailgun. Mailgun reste utilisé tant que la variable n'est pas changée. Tout se fait dans la région `eu-west-1` (Irlande).

1. **SES, Identités** : vérifier le domaine des alias (`alias.veilix.fr`) avec Easy DKIM (trois enregistrements CNAME), puis demander l'accès « production » pour sortir du bac à sable.
2. **S3** : créer un compartiment privé (par exemple `veilix-entrant`) avec une règle de cycle de vie qui supprime les objets après 1 jour. L'API efface chaque message brut dès qu'il est traité.
3. **SNS** : créer deux sujets, l'un pour la réception, l'autre pour les événements. Abonner en HTTPS `https://api.veilix.fr/email/inbound/ses` au premier et `https://api.veilix.fr/email/events/ses` au second : l'API confirme seule l'abonnement. Dans la politique de livraison HTTP, monter le nombre de tentatives (par exemple 50 sur une heure).
4. **SES, Réception** : un jeu de règles actif avec une règle pour le domaine des alias, analyse antispam et antivirus activée, action « S3 » vers le compartiment avec notification vers le sujet de réception.
5. **SES, Jeu de configuration** : une destination d'événements SNS (rebonds, plaintes, remises) vers le sujet des événements.
6. **IAM** : un utilisateur dédié à l'API, limité à `ses:SendRawEmail`, `ses:SendEmail`, `ses:DeleteSuppressedDestination`, et `s3:GetObject` et `s3:DeleteObject` sur le compartiment.
7. **Variables de l'API** : `EMAIL_PROVIDER=ses`, `SES_REGION`, `SES_INBOUND_BUCKET`, `SES_INBOUND_TOPIC_ARN`, `SES_EVENTS_TOPIC_ARN`, `SES_CONFIGURATION_SET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`. `MAILGUN_DOMAIN` reste le domaine d'envoi.
8. **DNS** en dernier : MX du domaine des alias vers `inbound-smtp.eu-west-1.amazonaws.com` (priorité 10) et `include:amazonses.com` dans le SPF. Une fois les premiers messages transférés, l'abonnement Mailgun peut être résilié.

Avec SES, les verdicts SPF, DKIM et DMARC viennent d'AWS. Les domaines personnalisés reposent encore sur l'API Mailgun et restent désactivés.

## Contribuer

Si le projet vous plaît, le plus simple pour le soutenir est de lui [donner une étoile](https://github.com/VeilixHQ/Veilix) et d'en parler autour de vous.

Les signalements de bugs et les propositions sont les bienvenus dans les [issues](https://github.com/VeilixHQ/Veilix/issues). 
Pour une pull request :

1. Les tests de l'API et la compilation du site doivent passer.
2. Les textes visibles sont rédigés en français et en anglais.
3. Pour une faille de sécurité, écrivez à security@veilix.fr plutôt que d'ouvrir une issue publique.

## Contact

| Sujet | Adresse |
|---|---|
| Questions générales | contact@veilix.fr |
| Assistance | support@veilix.fr |
| Sécurité | security@veilix.fr |
| Juridique, RGPD | legal@veilix.fr |
| Partenariats | partnership@veilix.fr |

## Licence

Veilix est distribué sous la licence **GNU Affero General Public License v3.0** ([texte complet](LICENSE)).

Vous pouvez utiliser, étudier, modifier et redistribuer ce code. Si vous faites tourner une version modifiée de Veilix comme service accessible en ligne, vous devez publier son code source sous la même licence. La marque « Veilix » et son logo ne sont pas couverts par cette licence.
