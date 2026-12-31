<h1 align="center">
  <img src="veilix-frontend/public/vlx-black.svg" alt="Veilix" width="88">
  <br>
  Veilix
</h1>

<p align="center">
  <strong>Un alias e-mail par site. Votre adresse personnelle reste privée.</strong><br>
  Sans mot de passe, sans archive de vos e-mails, open source et hébergé en Europe. L'adresse de contact est facultative dès la bêta publique.
</p>

<p align="center">
  <a href="https://veilix.fr/?utm_source=github">veilix.fr</a> ·
  <a href="https://veilix.fr/pricing">Tarifs</a> ·
  <a href="https://veilix.fr/transparence">Transparence</a> ·
  <a href="https://veilix.fr/securite">Sécurité</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence AGPL-3.0" src="https://img.shields.io/badge/licence-AGPL--3.0-0b1630"></a>
  <a href="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml"><img alt="Tests de l'API" src="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/VeilixHQ/Veilix/actions/workflows/frontend.yml"><img alt="Tests du site" src="https://github.com/VeilixHQ/Veilix/actions/workflows/frontend.yml/badge.svg"></a>
</p>

## Présentation

Veilix vous donne une adresse différente pour chaque site où vous vous inscrivez, par exemple `x7k2m9pl4q@alias.veilix.fr`. Les e-mails reçus sur cet alias sont relayés vers votre boîte personnelle, dont l'adresse n'est jamais communiquée au site. Si un alias reçoit du spam ou apparaît dans une fuite, vous le coupez : votre vraie adresse reste intacte.

Calendrier : bêta privée sur invitation depuis le 1er décembre 2026, bêta publique ouverte à tous le 5 janvier 2027, lancement officiel le 1er février 2027.

## Fonctionnalités

| | |
|---|---|
| **Alias en un clic** | Une adresse aléatoire par site, avec une note pour savoir qui l'utilise |
| **Boîtes de réception** | Plusieurs adresses de destination confirmées, dont une par défaut |
| **Relais des e-mails** | Pièces jointes incluses |
| **Réponse depuis l'alias** | Vous répondez sans dévoiler votre adresse personnelle, aux expéditeurs authentifiés (SPF, DKIM ou DMARC) |
| **Blocage d'expéditeurs** | Par adresse ou par domaine entier, et par un lien dans les e-mails d'expéditeurs authentifiés |
| **Coupure depuis l'e-mail** | Un lien en bas de chaque message désactive l'alias, après confirmation |
| **Statistiques** | Messages transférés et bloqués par alias, signalement d'un expéditeur inhabituel |
| **Chiffrement PGP** | E-mails relayés chiffrés avec votre clé publique (PGP/MIME), objet et expéditeur compris si vous le souhaitez (RFC 9788) |
| **Clés API** | Jetons `vlx_…` pour gérer vos alias par programme, valables 30, 90 ou 365 jours |
| **Extension navigateur** | Créer, retrouver et insérer un alias dans les champs e-mail, sur 3 appareils avec le Pro et 10 avec le Pack de lancement (prototype, pas encore publié sur les magasins) |
| **Rapport hebdomadaire et export** | Résumé de l'activité et export complet de vos données en JSON |
| **Domaines personnalisés** | Jusqu'à 3 domaines : alias au nom de votre choix, catch-all, réponses signées DKIM par votre domaine, contrôle DNS quotidien |

## Offres

Tous les prix sont TTC. TVA non applicable, article 293 B du CGI.

| Offre | Prix | Contenu |
|---|---|---|
| **Pro** | 4,50 € par mois ou 36 € par an (soit 3 € par mois) | 100 alias actifs, 3 boîtes de réception, réponse depuis l'alias |
| **Pack de lancement** | 49 € par an, limité à 100 exemplaires | Tout le Pro, alias illimités, 10 boîtes, PGP, API, domaines personnalisés (jusqu'à 3) et catch-all, prix garanti tant que l'abonnement reste actif |

Essai gratuit de 14 jours, moyen de paiement requis. Il n'y a pas d'offre gratuite permanente : Veilix est financé uniquement par ses abonnés.

## Confidentialité et sécurité

- **Aucun mot de passe.** Votre navigateur génère une clé. Pour la retrouver sur un autre appareil, vous choisissez une **passkey** (WebAuthn, extension PRF), un **fichier de récupération** ou une **phrase de 12 mots** (BIP39), cumulables. Le serveur ne garde qu'un bloc chiffré qu'il ne peut pas ouvrir. Il n'existe pas de récupération par e-mail.
- **Une adresse de contact, facultative dès la bêta publique.** Demandée pendant la bêta privée, l'adresse e-mail de contact sert uniquement à vous écrire au sujet de votre compte (bêta, paiement et contrat, alertes sur vos domaines, renouvellement de votre clé, avis de sécurité), est chiffrée avec la clé du compte, ne sert jamais à se connecter et est supprimée avec le compte. L'adresse saisie pour demander un code d'accès est gardée à part, chiffrée avec une clé du service, jusqu'à la suppression du compte ou, au plus tard, la fin de la phase de bêta.
- **Une clé de chiffrement par compte.** Adresses de destination, adresse de contact, expéditeurs bloqués, expéditeurs à qui vous pouvez répondre et clé PGP publique sont chiffrés en AES-256-GCM avec une clé propre à chaque compte. Cette clé est elle-même chiffrée par une clé maîtresse qui reste dans **Scaleway Key Manager** (société française, Paris) : le serveur ne peut pas l'exporter.
- **Chiffré au repos, pas « zéro connaissance ».** Pour relayer vos e-mails, le serveur doit pouvoir lire votre adresse de destination. Une copie volée de la base ou d'une sauvegarde ne suffit pas à lire les adresses (les secrets du serveur sont sauvegardés à part, pour une autre clé), mais un serveur compromis en fonctionnement ou une image complète de son disque le permettraient.
- **Relayés, jamais archivés.** Avant de confier un message à Scaleway, l'API en garde une copie chiffrée pour pouvoir le renvoyer : elle est effacée dès que la remise est confirmée, au plus tard après 10 minutes, et n'entre jamais dans les sauvegardes. Un message qui ne peut pas être remis tout de suite, par exemple parce que la boîte de destination le refuse temporairement, attend dans la file de Stalwart, 2 jours au plus, et peut alors figurer dans une sauvegarde chiffrée. Veilix ne garde ni objet, ni liste complète des messages ; Scaleway, qui remet la plupart d'entre eux, tient son propre journal d'envoi (expéditeur, destinataire, objet, statut). L'adresse chiffrée de chaque expéditeur authentifié est gardée, sans date, pour permettre la réponse depuis l'alias, avec une empreinte anti-doublon par message, effacée sous 3 jours. Pour que vos échanges restent dans le même fil, l'API garde aussi, chiffrés avec la clé du compte, les derniers identifiants techniques (`Message-ID`) de chaque échange, 10 au plus par sens, et la date de son dernier message : ils sont effacés 30 jours après ce message et figurent dans l'export du compte.
- **Aucun journal des requêtes.** Les journaux techniques de l'API et du site notent des erreurs et des événements comme un message refusé, sans contenu ni adresse IP, et masquent les adresses e-mail ; Stalwart ne note que ses erreurs et n'envoie aucun rapport à des tiers ; pour repérer le spam, il interroge par DNS des listes de blocage publiques sur l'adresse IP du serveur expéditeur, les domaines de l'expéditeur et des liens, et au plus une adresse e-mail et une adresse web du message ; PostgreSQL ne journalise ni les requêtes ni leurs valeurs. Tous ces journaux sont effacés après 7 jours au plus.
- **Hébergement européen.** Site, API, base de données et serveur de messagerie sur un serveur **Hetzner** (société allemande) à Falkenstein, en Allemagne, avec des sauvegardes chiffrées (age) toutes les heures sur un espace de stockage Hetzner à Helsinki, en Finlande. Elles sont conservées 7 jours, plus 7 instantanés quotidiens, soit 15 jours au plus : une donnée supprimée disparaît immédiatement de la base, puis des sauvegardes au plus tard 15 jours après. Seule exception : si la sauvegarde d'une base échoue durablement, sa dernière copie valable, chiffrée, est gardée jusqu'à la reprise des sauvegardes. Les e-mails sont reçus par **Stalwart**, logiciel libre auto-hébergé sur ce serveur, et envoyés par **Scaleway Transactional Email** (société française, Paris), qui tient un journal d'envoi (expéditeur, destinataire, objet, date, statut), gardé tant que notre domaine d'envoi y est actif ; les messages vers les boîtes Microsoft et les réponses depuis un domaine personnalisé partent directement du serveur. Depuis le 13 décembre 2026, Veilix ne confie plus aucun e-mail à un prestataire américain. Les paiements passent par Stripe, société américaine.
- **Code public.** Tout le code du service est dans ce dépôt : API, site, configuration du serveur, de la messagerie et des sauvegardes. Restent hors du dépôt les réglages faits dans les consoles des prestataires (pare-feu Hetzner, DNS, Scaleway) et nos outils internes, extérieurs au service.

### Signaler une faille

Écrivez à **security@veilix.fr** en décrivant le problème et comment le reproduire, sans le rendre public avant sa correction. Détails sur [veilix.fr/securite](https://veilix.fr/securite) et dans [`security.txt`](veilix-frontend/public/.well-known/security.txt).

## Architecture

### Parcours d'un e-mail

<img src=".github/architecture/parcours-email.png" alt="Parcours d'un e-mail : l'expéditeur écrit à l'alias, Stalwart le reçoit sur le serveur Hetzner, vérifie SPF, DKIM et DMARC, puis le remet à l'API Veilix sur un réseau interne. L'API le relaie par Stalwart et Scaleway Transactional Email vers votre boîte. Scaleway Key Manager déchiffre la clé du compte à la demande." width="100%">

1. Un e-mail arrive sur `…@alias.veilix.fr` ou sur votre domaine personnalisé. Stalwart (`mx.veilix.fr`, port 25) refuse dès l'annonce du destinataire une adresse inconnue, vérifie SPF, DKIM et DMARC, filtre le spam, puis remet le message à l'API en SMTP sur un réseau Docker interne, et l'efface de sa file une fois remis. Un message qui ne peut pas être remis tout de suite attend dans la file de Stalwart le temps de sa remise, 2 jours au plus.
2. L'API retrouve l'alias, ou le crée si le catch-all du domaine est actif, applique blocages et quotas, chiffre en PGP si demandé, puis renvoie l'e-mail par Stalwart, qui le signe en DKIM et le remet à votre boîte par Scaleway Transactional Email. Pour un expéditeur vérifié, le message transféré a pour expéditeur son adresse de réponse (`reply+…`) : un simple « Répondre », depuis n’importe quelle messagerie, revient à Veilix.
3. Quand vous répondez, votre message arrive sur une adresse de réponse signée (`reply+…`), puis repart au nom de l'alias : votre correspondant ne voit que l'alias. Depuis un domaine personnalisé, la réponse part directement du serveur, signée en DKIM avec la clé de votre domaine.
4. Les avis de non-remise reviennent par le port 25 et ne sont pris en compte que si leur jeton signé correspond au destinataire en échec.

### Infrastructure

<img src=".github/architecture/infrastructure.png" alt="Votre navigateur parle en HTTPS au serveur Hetzner de Falkenstein. Caddy y sert veilix.fr (site Next.js) et api.veilix.fr (API FastAPI), avec PostgreSQL ; Stalwart y reçoit les e-mails sur le port 25. La clé maîtresse est chez Scaleway, les sauvegardes chiffrées sur une Storage Box Hetzner, les e-mails sortants passent par Scaleway Transactional Email." width="100%">

Le site ne fait qu'afficher l'interface : votre navigateur parle directement à l'API, avec la clé qu'il a générée. Un seul serveur fait tourner deux piles Docker (production et préproduction) derrière Caddy, plus une instance Stalwart partagée entre les deux, avec un pare-feu qui n'accepte en entrée que le web (ports 80 et 443), la réception des e-mails (port 25) et le ping, SSH n'écoutant qu'en interne, des mises à jour hebdomadaires automatiques et une sauvegarde chiffrée toutes les heures, conservée 15 jours au plus sauf l'exception décrite plus haut. Tout est décrit dans [`deploy/`](deploy/README.md).

## Pile technique

| Partie | Technologies |
|---|---|
| Site | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| API | Python 3.15, FastAPI, SQLAlchemy 2, Alembic |
| Base de données | PostgreSQL 18 |
| Chiffrement | `cryptography` (AES-256-GCM), Sequoia PGP (`pysequoia`), Scaleway Key Manager |
| E-mail | Stalwart (auto-hébergé), Scaleway Transactional Email |
| Hébergement | Hetzner, Docker Compose, Caddy |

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
│   ├── components/         composants et design system
│   ├── lib/                client API, cryptographie, traductions FR et EN
│   └── tests/              tests Playwright
├── veilix-extension/       extension navigateur (Manifest V3, TypeScript)
├── deploy/                 serveur de production : piles Docker, Caddy, messagerie Stalwart, sauvegardes, durcissement
├── docker-compose.yml      environnement local
└── LICENSE                 GNU AGPL-3.0
```

## Lancer Veilix en local

Prérequis : [Docker](https://docs.docker.com/get-docker/) avec Docker Compose.

```bash
git clone https://github.com/VeilixHQ/Veilix.git && cd Veilix
```

```bash
cp .env.example .env
```

Générez les secrets et collez-les dans `.env` : le premier dans `ENCRYPTION_KEY`, le deuxième dans `HMAC_SECRET`, le troisième dans `POSTGRES_PASSWORD` :

```bash
python3 -c "import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

```bash
python3 -c "import secrets; print(secrets.token_hex(24))"
```

```bash
docker compose up -d --build
```

Le site est sur `http://localhost:3000` et l'API sur `http://localhost:8000`, joignables seulement depuis cette machine. La base et les migrations sont gérées automatiquement. L'environnement local ne comprend pas de serveur de messagerie : l'interface et la création d'alias fonctionnent, mais aucun e-mail n'est relayé. La messagerie se teste avec le test de bout en bout ci-dessous.

Les conteneurs locaux sont limités comme en production (capacités retirées, mémoire sans swap, nombre de processus, site en lecture seule), mais l'API s'y connecte avec le superutilisateur de la base et expose `/docs` : ce fichier ne sert pas à héberger Veilix. Pour un serveur, suivez [`deploy/README.md`](deploy/README.md).

## Tests

Les tests de l'API utilisent une base PostgreSQL dédiée, désignée par `TEST_DATABASE_URL` (obligatoire), dont le nom doit commencer par `veilix_test` :

```bash
cd Backend && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/veilix_test python -m pytest -q
```

Pour le site :

```bash
cd veilix-frontend && npx tsc --noEmit && npm run lint && npm run build && npm test
```

Pour l'extension navigateur (détails dans [`veilix-extension/README.md`](veilix-extension/README.md)) :

```bash
cd veilix-extension && npm ci && npm run verifier
```

Pour la messagerie, avec Docker : ce test monte un vrai Stalwart, l'API, une base jetable et un faux relais, sans rien envoyer à l'extérieur. Il vérifie le relais, la signature DKIM, le refus des adresses inconnues, du relais ouvert et de l'usurpation, la limite de taille et le traitement des avis de non-remise.

```bash
./deploy/tests/stalwart_bout_en_bout.sh
```

Sur GitHub Actions, les tests de l'API et de la messagerie tournent à chaque push sur `main` et à chaque pull request ; ceux du site, à chaque push et à chaque pull request qui modifient `veilix-frontend/` ; ceux de l'extension, à chaque push et à chaque pull request qui modifient `veilix-extension/`.

## Configuration

Les principales variables de l'API sont dans [`Backend/.env.example`](Backend/.env.example), celles du serveur de production dans [`deploy/app/env.example`](deploy/app/env.example) ; la liste complète se lit dans [`config.py`](Backend/app/core/config.py). Les plus utiles :

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Connexion PostgreSQL |
| `APP_ENV` | `development`, `test`, `staging` ou `production` ; `staging` et `production` activent les contrôles de configuration au démarrage, et `production` exige une clé maîtresse hors du serveur |
| `DOMAIN`, `REPLY_DOMAIN` | Domaine des alias et des adresses de réponse |
| `STALWART_SMTP_HOST`, `STALWART_SMTP_PORT`, `STALWART_SMTP_USER`, `STALWART_SMTP_PASSWORD` | Envoi par Stalwart (port 587 de son réseau interne) |
| `STALWART_INBOUND_SECRET`, `STALWART_INBOUND_PORT`, `STALWART_AUTHSERV_ID` | Réception interne : secret partagé avec Stalwart, port (2525) et identifiant dont l'API croit les résultats SPF, DKIM et DMARC (`mx.veilix.fr`) |
| `SYSTEM_DOMAIN` | Domaine des courriels du service (`noreply@`, enveloppe `bounces+`), distinct de celui des alias ; vide : `DOMAIN` |
| `DIRECT_SEND_LIMIT_PER_HOUR` | Plafond horaire de l'envoi direct depuis le serveur, sans le relais (300 par défaut) ; au-delà, le message est différé |
| `DIRECT_RECIPIENT_DOMAINS`, `DIRECT_RECIPIENT_MX_SUFFIXES` | Destinataires servis en direct plutôt que par le relais : domaines (par défaut ceux d'Outlook.com, Hotmail, Live et MSN) et suffixes de MX (par défaut `olc.protection.outlook.com`), séparés par des virgules |
| `ENCRYPTION_KEY` | Obligatoire en staging et en production, quel que soit `KEK_PROVIDER`. Clé maîtresse quand `KEK_PROVIDER=local` ; sinon, elle sert encore à ouvrir les clés de compte enveloppées localement (`local1:`) et à déchiffrer les anciennes valeurs v1 et v2 lors de leur conversion au chiffrement par compte |
| `KEK_PROVIDER` | Où vit la clé maîtresse : `local`, `transit` (OpenBao ou Vault) ou `scaleway` (Scaleway Key Manager) |
| `HMAC_SECRET` | Secret de signature des jetons et des adresses de réponse |
| `FRONTEND_URL`, `CORS_ORIGINS` | Adresse publique du site |
| `WEBAUTHN_ORIGIN`, `WEBAUTHN_RP_ID` | Origine exacte acceptée dans les assertions de passkey (par défaut `FRONTEND_URL`) et identifiant de la partie de confiance (par défaut le domaine de cette origine) ; à garder égal à `NEXT_PUBLIC_WEBAUTHN_RP_ID` du site |
| `NEXT_PUBLIC_WEBAUTHN_RP_ID` | Site, à la compilation : rpId des passkeys (vide : le domaine de la page, `veilix.fr` en production) |
| `CLIENT_IP_HEADER` | En-tête portant l'IP réelle derrière le proxy (`X-Real-IP` avec Caddy) |
| `CUSTOM_DOMAINS_ENABLED` | Active les domaines personnalisés (désactivé par défaut, activé en production) |
| `CUSTOM_DOMAINS_MX_HOST` | Serveur MX que les domaines personnalisés doivent publier (par défaut `STALWART_AUTHSERV_ID`) |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*` | Paiement par Stripe |

> Conservez la clé maîtresse en lieu sûr : sans elle, les adresses enregistrées deviennent illisibles.

## Contribuer

Les signalements de bugs et les propositions sont les bienvenus dans les [issues](https://github.com/VeilixHQ/Veilix/issues). Pour une pull request, les tests de l'API et du site doivent passer, et les textes visibles doivent exister en français et en anglais. Pour une faille de sécurité, écrivez à security@veilix.fr plutôt que d'ouvrir une issue publique.

Le projet vous plaît ? Une [étoile sur GitHub](https://github.com/VeilixHQ/Veilix) aide d'autres personnes à le découvrir.

## Contact

| Sujet | Adresse |
|---|---|
| Questions générales | contact@veilix.fr |
| Assistance | support@veilix.fr |
| Sécurité | security@veilix.fr |
| Juridique, RGPD | legal@veilix.fr |
| Partenariats | partnership@veilix.fr |

## Licence

Veilix est distribué sous la licence **GNU Affero General Public License v3.0** ([texte complet](LICENSE)). Vous pouvez utiliser, étudier, modifier et redistribuer ce code. Si vous faites tourner une version modifiée de Veilix comme service en ligne, vous devez publier son code source sous la même licence. La marque « Veilix » et son logo ne sont pas couverts par cette licence.
