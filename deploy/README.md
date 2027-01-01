# Déployer Veilix sur un VPS

Ce dossier contient tout ce qui fait tourner Veilix en production sur un seul serveur : un Caddy en frontal, une pile par environnement (`prod`, `staging`) et des sauvegardes chiffrées.

```
deploy/
├── edge/       Caddy : TLS, redirections, IP réelle des visiteurs, aucun journal d'accès
├── app/        pile API + site + PostgreSQL, utilisée pour prod et staging
├── mail/       Stalwart : réception SMTP (port 25), signature DKIM, envoi par le relais
├── backup/     sauvegarde chiffrée avec age vers une Storage Box, restauration
├── host/       réglages Docker, journald et minuteur systemd
└── tests/      tests de sauvegarde, de Caddy et de la messagerie de bout en bout
```

## Principes

- Caddy tourne en réseau hôte : il voit l'adresse réelle des visiteurs, en IPv4 comme en IPv6, et la transmet à l'API dans `X-Real-IP` en écrasant toute valeur envoyée par le client.
- L'API ne croit `X-Real-IP` (nom fixé par `CLIENT_IP_HEADER`) que si la connexion vient d'un proxy de confiance : `TRUSTED_PROXIES`, liste d'adresses ou de réseaux séparés par des virgules, vaut par défaut `127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7` (boucle locale et réseaux privés de Docker, d'où arrivent les requêtes de Caddy par le port publié). Les fichiers Compose du serveur fixent la valeur `passerelle` : seule l'adresse de la passerelle du conteneur, par laquelle Caddy arrive, est crue, pas les autres conteneurs. Venue d'ailleurs, la requête est comptée sous l'adresse de son pair direct et l'en-tête est ignoré. Une valeur invalide empêche l'API de démarrer.
- Les piles n'exposent leurs ports que sur `127.0.0.1` : `prod` sur 3000 (site) et 8000 (API), `staging` sur 3001 et 8001. Chaque pile a son propre réseau et sa propre base. La base est seule sur un réseau `donnees` interne (sans accès à Internet), partagé avec l'API et les migrations : le site ne l'atteint pas. Chaque conteneur tourne avec `no-new-privileges`, et l'API, les migrations, le site, Stalwart et Caddy avec un système de fichiers en lecture seule (seul `/tmp` est modifiable, en mémoire).
- Seul Stalwart publie un port hors Caddy : le 25 (réception SMTP). Son serveur HTTP (`127.0.0.1:8080`) ne sert que le défi ACME : l'administration n'est ouverte qu'à l'intérieur de son conteneur.
- Aucun journal d'accès HTTP. Le journal d'erreurs de Caddy est filtré : ni adresse IP, ni URI, ni en-têtes de requête.
- Caddy refuse vers l'API les corps de plus de 256 Kio (512 Kio pour les notifications de paiement, `/billing/webhook`) avant qu'ils n'atteignent l'application.
- Caddy envoie `Strict-Transport-Security: max-age=31536000; includeSubDomains` pour `veilix.fr`, `api.veilix.fr` et staging, à la place de l'en-tête des applications : un navigateur qui a visité le site n'ouvre plus aucun sous-domaine de `veilix.fr` en HTTP clair pendant un an. Tout nouveau sous-domaine ouvert dans un navigateur doit donc être servi en HTTPS. `mx.veilix.fr` reste en HTTP pour le défi ACME de Stalwart : Let's Encrypt n'applique pas HSTS, le renouvellement n'est pas touché. `preload` n'est pas activé : l'inscription dans la liste des navigateurs se retire difficilement et demande l'accord du propriétaire du domaine.
- Sur `veilix.fr` et le site de staging, Caddy ajoute des en-têtes de sécurité de repli (`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, `Cross-Origin-Resource-Policy: same-origin`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` fermée, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`) seulement quand la réponse n'en porte pas (`header ?…`). Les en-têtes que le site pose lui-même (CSP à nonce, CORP `cross-origin` des logos, `Permissions-Policy` étendue) restent tels quels. Une réponse qui échapperait au proxy de Next.js ne peut donc exécuter aucun script.
- Aucun journal d'accès HTTP. Les journaux système et ceux des conteneurs passent par journald, conservés sur disque 7 jours au plus (256 Mo au maximum : un fichier par jour, `MaxFileSec=1day`, effacé à la rotation qui suit ses 5 jours, `MaxRetentionSec=5day`) : assez pour enquêter après un incident ou un redémarrage, sans historique au-delà. Ils ne contiennent aucune donnée de visiteur : pas de journal d'accès, journal d'erreurs de Caddy filtré, journal d'accès de l'API désactivé, et PostgreSQL lancé avec `log_min_error_statement=panic` et `log_error_verbosity=terse` : une requête en erreur n'y laisse que le message d'erreur, sans le texte de la requête (`STATEMENT`) ni le détail qui cite les valeurs (`DETAIL`, par exemple la clé en doublon).
- Les sauvegardes sont chiffrées sur le serveur avec la clé publique age. La clé privée reste hors du serveur.

## 1. Préparer le serveur (Ubuntu 24.04)

Connecté en `root` la première fois :

```bash
adduser --disabled-password --gecos "" veilix && usermod -aG sudo veilix
```

```bash
mkdir -p /home/veilix/.ssh && cp ~/.ssh/authorized_keys /home/veilix/.ssh/ && chown -R veilix:veilix /home/veilix/.ssh && chmod 700 /home/veilix/.ssh
```

```bash
passwd veilix
```

```bash
printf 'PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n' > /etc/ssh/sshd_config.d/10-veilix.conf && systemctl restart ssh
```

Ouvrez une **seconde** session SSH en `veilix` pour vérifier l'accès avant de fermer la première. Ensuite, en `veilix` :

```bash
sudo apt update && sudo apt -y upgrade && sudo apt -y install unattended-upgrades age ca-certificates curl git gnupg
```

```bash
sudo dpkg-reconfigure -plow unattended-upgrades
```

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Ce swap ne sert qu'aux processus de l'hôte : chaque conteneur limité en mémoire a `memswap_limit` égal à `mem_limit`. Une API saturée est arrêtée par le noyau à sa limite au lieu de pousser la base, Stalwart et staging dans le swap, et la mémoire des conteneurs (messages, clés de compte déchiffrées) n'est jamais écrite sur le disque par le swap.

Docker, depuis son dépôt apt officiel (procédure « Install using the apt repository » de la documentation Docker), sans exécuter de script téléchargé. D'abord la clé de signature du dépôt :

```bash
sudo install -m 0755 -d /etc/apt/keyrings && sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc && sudo chmod a+r /etc/apt/keyrings/docker.asc
```

Vérifiez son empreinte avant de lui faire confiance. Elle doit être `9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88` (celle publiée par Docker) ; sinon, la commande supprime la clé et rien d'autre ne doit être lancé :

```bash
gpg --show-keys --with-colons /etc/apt/keyrings/docker.asc | awk -F: '$1 == "fpr" { print $10; exit }' | grep -qx 9DC858229FC7DD38854AE2D88D81803C0EBFCD88 && echo "Clé Docker vérifiée" || { echo "Empreinte inattendue : clé supprimée"; sudo rm -f /etc/apt/keyrings/docker.asc; }
```

Puis le dépôt, limité à cette clé, et les paquets :

```bash
printf 'Types: deb\nURIs: https://download.docker.com/linux/ubuntu\nSuites: %s\nComponents: stable\nSigned-By: /etc/apt/keyrings/docker.asc\n' "$(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")" | sudo tee /etc/apt/sources.list.d/docker.sources > /dev/null
```

```bash
sudo apt update && sudo apt -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin && sudo usermod -aG docker veilix
```

Les mises à jour de Docker arrivent ensuite par `sudo apt update && sudo apt upgrade`, signées par cette même clé.

Le code et les réglages de l'hôte :

```bash
sudo git clone https://github.com/VeilixHQ/Veilix.git /opt/veilix && sudo chown -R veilix:veilix /opt/veilix
```

```bash
sudo cp /opt/veilix/deploy/host/daemon.json /etc/docker/daemon.json && sudo mkdir -p /etc/systemd/journald.conf.d && sudo cp /opt/veilix/deploy/host/journald.conf /etc/systemd/journald.conf.d/veilix.conf
```

```bash
sudo systemctl restart systemd-journald docker && sudo apt -y purge rsyslog
```

N'activez pas `ufw` : Docker le contourne. Le pare-feu se règle dans la console Hetzner : en entrée, seulement 80 et 443 TCP, plus 22 TCP **limité à votre adresse IP** le temps de l'installation. Retirez cette règle 22 une fois la section 9 appliquée (SSH n'écoute alors plus qu'en interne). Le port 25 s'ouvre avec Stalwart (section 10).

`host/daemon.json` limite aussi le cache de construction de Docker (`builder.gc`) : après une construction, Docker supprime le cache en trop au-delà de 8 Go, ou dès qu'il reste moins de 15 Go libres sur le disque, en gardant toujours jusqu'à 2 Go. Les images, les conteneurs et les volumes ne sont pas concernés. Pour appliquer ces seuils tout de suite, sans attendre une construction : `docker builder prune -a -f --reserved-space 2GB --max-used-space 8GB --min-free-space 15GB`.

`host/daemon.json` interdit aussi les vidages mémoire dans les conteneurs (`default-ulimits`, `core` à 0) : la mémoire d'un processus qui plante (messages, clés déchiffrées) n'est jamais écrite sur le disque. Après une modification de ce fichier, `sudo systemctl restart docker` suffit (`live-restore` garde les conteneurs en marche) ; les conteneurs n'en héritent qu'à leur recréation.

Vérifications : `ssh root@<ip>` est refusé, `docker info | grep "Logging Driver"` affiche `journald`, `journalctl --disk-usage` répond et `/var/log/journal` existe (journal conservé 7 jours).

## 2. Lancer Caddy

```bash
cd /opt/veilix/deploy/edge && docker compose up -d
```

Les sites servis sont ceux copiés dans `edge/sites-enabled/`. Staging est privé : réservé aux adresses de `STAGING_ALLOWED_IPS`, mot de passe demandé sur tout le site, en-tête `X-Robots-Tag: noindex` et `robots.txt` qui interdit tout. L'API de staging est servie sous `https://staging.veilix.fr/api`, derrière le même mot de passe. Seule exception, pour essayer l'extension : les routes dont elle se sert (`/key/me`, `/alias`, `/domains`, `/extension/session`) ne le demandent pas à une requête qui porte un jeton d'appareil (`Authorization: Bearer vlx_…`), vérifié par l'API et toujours réservé aux mêmes adresses.

**Adresses autorisées.** Caddy coupe la connexion de toute adresse absente de `STAGING_ALLOWED_IPS` avant de lire le mot de passe : un inconnu ne peut pas faire calculer de hachage bcrypt, donc pas occuper le processeur du serveur de production. Par défaut (variable absente ou vide), seule la boucle locale est autorisée : staging est fermé à Internet tant que vous n'avez pas renseigné vos adresses (IPv4 ou IPv6, plages CIDR séparées par des espaces) dans `edge/.env`, ignoré par git. Le conteneur est recréé, ce qui coupe Caddy quelques secondes :

```bash
cd /opt/veilix/deploy/edge && umask 077 && printf 'STAGING_ALLOWED_IPS=203.0.113.4/32 2001:db8:1234::/48\n' > .env && docker compose up -d
```

**Administration.** Les routes `/admin` et `/stats` de l'API de production ne sont servies qu'aux adresses de `ADMIN_ALLOWED_IPS` (même format, dans le même `edge/.env`) : ailleurs, Caddy répond `404` sans joindre l'API. Par défaut (variable absente ou vide), ces routes sont fermées à Internet, y compris le panneau d'administration du site, que votre navigateur ouvre par `https://api.veilix.fr/admin`. Mettez-y votre adresse et celle du service qui lit `/stats`, puis recréez le conteneur (`0.0.0.0/0 ::/0` admet toutes les adresses ; il reste alors la clé d'administration ou le jeton de statistiques). `edge/env.example` liste toutes les variables de ce fichier. `ADMIN_ALLOWED_IPS` existe aussi dans `app/prod.env`, contrôlée par l'API elle-même : adresses exactes, séparées par des virgules. Commande pour Caddy :

```bash
cd /opt/veilix/deploy/edge && umask 077 && printf 'ADMIN_ALLOWED_IPS=203.0.113.4/32\n' >> .env && docker compose up -d
```

**Corps des requêtes.** Caddy reçoit en entier le corps d'une requête vers l'API (256 Kio au plus, 512 Kio pour le webhook de paiement, `413` au-delà) avant d'ouvrir la connexion vers elle : un client qui envoie son corps au compte-gouttes occupe Caddy, pas l'une des places de l'API (`API_LIMIT_CONCURRENCY`), et il est coupé au bout de 30 secondes (`read_body`). Caddy ne parle que HTTP/1.1 et HTTP/2 : en HTTP/3 ce délai n'est pas garanti. L'API n'est servie qu'en HTTP/1.1, une requête à la fois par connexion : avec le plafond de connexions du pare-feu, une adresse ne peut pas y faire garder plus de 256 corps en mémoire. `strict_sni_host` refuse (`421`) une requête vers l'API passée par une connexion ouverte pour le site. Le site n'accepte pas de corps de plus de 1 Mio et compresse lui-même ses pages : Caddy ne compresse rien, ce qui coûterait plus de 1 Mio par réponse lue lentement. Caddy est limité à `MEM_CADDY` (512 Mio par défaut, à mettre dans `edge/.env`) ; `GOMEMLIMIT_CADDY` (400 Mio) lui fait libérer sa mémoire avant ce plafond et doit rester en dessous.

**Disque presque plein.** Le service `veilix-disque` regarde l'espace libre toutes les 5 secondes : sous 3 Go, il arrête les conteneurs de staging (jamais ceux de la production) et déclenche l'alerte, pour qu'une base ou un journal de staging qui gonfle ne bloque pas la production. Staging ne repart pas seul : libérez de la place, puis redéployez-le. `sudo veilix-disque etat` affiche la situation. Installation (après `veilix-alerte@.service`, section 9) :

```bash
sudo install -m 755 -o root -g root /opt/veilix/deploy/host/disque.sh /usr/local/sbin/veilix-disque && sudo install -m 644 /opt/veilix/deploy/host/veilix-disque.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-disque
```

**HTTP/2 sur le site.** Le site garde HTTP/2 : sans lui, l'affichage de la page d'accueil prend 33 à 52 % de temps en plus. En contrepartie, une connexion HTTP/2 porte jusqu'à 250 requêtes, que Caddy ne permet pas de réduire : 64 connexions lues au ralenti lui font occuper plus de 1 Gio, donc aucune limite de mémoire raisonnable ne protège, même d'une seule adresse. Le service `veilix-bordure` suit les événements de Docker : dès que Caddy est tué faute de mémoire, il crée `/var/lib/veilix-bordure/http1`, relance Caddy, que `edge/demarrer.sh` démarre alors en HTTP/1.1 seul, et déclenche l'alerte. La coupure mesurée est d'environ 2 secondes, puis le site et l'API restent servis pendant l'attaque (`tests/caddy_api.sh` rejoue ce scénario) : en HTTP/1.1, une connexion ne porte qu'une requête et coûte environ 0,15 Mio. HTTP/2 ne revient pas seul, même après un redémarrage du serveur : une fois l'attaque passée, rétablissez-le.

```bash
sudo veilix-bordure etat
```

```bash
sudo veilix-bordure http2
```

`sudo veilix-bordure http1` coupe HTTP/2 à la main. Installation (après `veilix-alerte@.service`, section 9) :

```bash
sudo install -m 755 -o root -g root /opt/veilix/deploy/host/bordure.sh /usr/local/sbin/veilix-bordure && sudo install -m 644 /opt/veilix/deploy/host/veilix-bordure.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-bordure
```

Si ces attaques se répètent, l'étape suivante est de séparer le site et l'API dans deux Caddy distincts, chacun avec sa mémoire et son adresse.

Créez ensuite le fichier des accès (ignoré par git) :

```bash
cd /opt/veilix/deploy/edge && umask 077 && printf 'veilix %s\n' "$(docker exec -i veilix-edge-caddy-1 caddy hash-password --algorithm bcrypt --bcrypt-cost 10)" > auth/users
```

La commande lit le mot de passe au clavier : prenez un mot de passe aléatoire d'au moins 20 caractères tiré par le gestionnaire de mots de passe. Le coût bcrypt 10 vérifie un essai environ 16 fois plus vite que le coût 14 par défaut de Caddy (0,9 s de processeur par essai) : avec un tel mot de passe il suffit, et un mauvais essai depuis une adresse autorisée ne pèse presque plus sur la production. Un fichier existant au coût 14 (hachage commençant par `$2a$14$`) se remplace par la même commande. Caddy tourne sans le droit de lire les fichiers des autres utilisateurs : donnez-lui ce fichier.

```bash
sudo chown root:root /opt/veilix/deploy/edge/auth/users
```

Puis activez staging :

```bash
cp /opt/veilix/deploy/edge/sites/staging.caddy /opt/veilix/deploy/edge/sites-enabled/ && docker exec veilix-edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile
```

N'activez un site qu'une fois son DNS pointé vers le serveur : sinon Caddy échoue à obtenir le certificat et réessaie en boucle.

**API d'administration.** Caddy n'écoute pas son API d'administration en TCP (`127.0.0.1:2019`, joignable par tout processus de l'hôte puisque Caddy partage son réseau) : elle passe par la socket Unix `/config/caddy-admin.sock`, dans le volume du conteneur, que seuls `docker exec` et root atteignent. `caddy reload` lit cette adresse dans le `Caddyfile` et fonctionne comme avant. Sur un Caddy démarré avant ce réglage, le premier rechargement échoue (l'ancienne configuration écoute encore en TCP) : redémarrez une fois le conteneur, `cd /opt/veilix/deploy/edge && docker compose restart caddy`.

## 3. Lancer une pile

Chaque pile a son fichier de variables dans `app/` (ignoré par git, droits `600`). Partez de `env.example`.

```bash
cd /opt/veilix/deploy/app && cp env.example staging.env && chmod 600 staging.env
```

Pour **staging**, changez au minimum : `COMPOSE_PROJECT_NAME=veilix-staging`, `STACK_ENV_FILE=staging.env`, `APP_ENV=staging` et `KEK_PROVIDER=local` (staging garde les contrôles de production, mais sa clé maîtresse peut rester sur le serveur), `API_HOST=staging.veilix.fr/api`, `DOMAIN` et `REPLY_DOMAIN` à `alias.staging.veilix.fr` (domaine sans réception d'e-mails, pour ne jamais créer d'adresse de production), `API_PORT=8001`, `WEB_PORT=3001`, `FRONTEND_URL` et `CORS_ORIGINS` à `https://staging.veilix.fr`, `BETA_SCHEDULER_ENABLED=false`, `LAUNCH_NOTIFY_ENABLED=false`, des `ENCRYPTION_KEY`, `HMAC_SECRET` et `POSTGRES_PASSWORD` propres à staging. Staging, comme la production, utilise Stalwart (section 10) : il envoie depuis son propre domaine `alias.staging.veilix.fr` (relais TEM de staging) et, pour les domaines de la zone de test, en direct depuis l'IP du serveur : réservez staging aux comptes de test. Sur un serveur à 4 Go, réduisez aussi les limites de mémoire de staging (`MEM_DB=256m`, `MEM_API=320m`, `MEM_WEB=256m`) et, avec cette limite, le budget de la réception de Stalwart (`STALWART_INBOUND_MEMORY_MB=120`, et la même valeur dans `INBOUND_MEMORY_MB_STAGING` de `mail.env`, section 10).

Pour **prod** : `prod.env`, `COMPOSE_PROJECT_NAME=veilix-prod`, `STACK_ENV_FILE=prod.env`, **les mêmes** `ENCRYPTION_KEY` et `HMAC_SECRET` que l'ancienne production, et la clé maîtresse chez Scaleway : `KEK_PROVIDER=scaleway`, `KEK_SCALEWAY_KEY_ID` et `KEK_SCALEWAY_SECRET_KEY`. Avec `APP_ENV=production`, l'API refuse de démarrer si la clé maîtresse est locale. Si la base vient d'une installation en clé locale, ré-enveloppez ensuite les clés de compte avec Scaleway :

```bash
docker compose --env-file prod.env exec api python -m scripts.chiffrement_par_compte --rewrap
```

En production, l'API ne relit que les clés de compte enveloppées par le fournisseur configuré : une clé restée en local renvoie 503 jusqu'à ce `--rewrap`, seul chemin qui relit encore les autres fournisseurs. La même commande lie chaque clé de compte à son compte et réécrit les données chiffrées au format lié à leur colonne (`v4:`). Après le déploiement de ce format, lancez-la, puis vérifiez que `--dry-run` affiche `Champs à convertir : 0. Clés à ré-envelopper : 0.` ; les anciens formats sont refusés par défaut (`ENCRYPTION_BOUND_ONLY=true`). Pour relire une ancienne base le temps de la convertir, mettez `ENCRYPTION_BOUND_ONLY=false` dans `prod.env`, puis retirez cette ligne.

Après une compromission possible de la mémoire de l'API, renouvelez aussi la clé de chaque compte et rechiffrez ses données. Faites une sauvegarde, arrêtez l'API, lancez la commande (elle demande confirmation), puis redémarrez :

```bash
docker compose --env-file prod.env stop api
```

```bash
docker compose --env-file prod.env run --rm --no-deps api python -m scripts.chiffrement_par_compte --rotate-dek
```

```bash
docker compose --env-file prod.env up -d api
```

Chaque compte est traité dans une seule transaction : un échec le laisse avec son ancienne clé. Les sauvegardes antérieures restent lisibles avec l'ancienne clé jusqu'à leur purge. Pour changer de clé maîtresse, faites tourner la clé dans Scaleway Key Manager avant `--rotate-dek` ; la section suivante décrit le passage à une autre clé.

**Changer de clé maîtresse Scaleway.** Dans la pile, mettez l'ancien identifiant dans `KEK_SCALEWAY_PREVIOUS_KEY_ID` et le nouveau dans `KEK_SCALEWAY_KEY_ID` (la clé d'API doit avoir accès aux deux), puis recréez l'API : elle lit avec les deux clés et n'écrit plus qu'avec la nouvelle. Lancez ensuite `--rewrap`, puis `--dry-run`, qui doit afficher `Clés à ré-envelopper : 0`. Videz alors `KEK_SCALEWAY_PREVIOUS_KEY_ID` et recréez l'API. Gardez l'ancienne clé dans Scaleway tant que des sauvegardes d'avant le changement existent (15 jours) : elles ne se lisent qu'avec elle.

Trois comptes PostgreSQL, sans aucun privilège d'administration pour les deux premiers :

- `veilix_api`, le compte de l'API : lecture et écriture des lignes, rien d'autre. Une faille dans l'API ne permet ni de modifier le schéma (créer, modifier, vider ou supprimer une table, créer une fonction ou un déclencheur), ni d'exécuter des commandes, ni de lire des fichiers du conteneur.
- `veilix_app`, propriétaire de la base et du schéma, utilisé seulement par le conteneur ponctuel `migrate` (`alembic upgrade head`) qui tourne avant chaque démarrage de l'API, et par les restaurations.
- `veilix`, le superutilisateur, utilisable seulement depuis l'intérieur du conteneur de la base (sauvegardes, maintenance).

L'API ne reçoit ni le mot de passe du superutilisateur ni celui de `veilix_app` (vidés dans `compose.yml`, bien qu'ils soient dans le fichier de la pile). Renseignez `DB_APP_PASSWORD` et `DB_API_PASSWORD` (deux valeurs différentes d'au moins 32 caractères alphanumériques, `openssl rand -hex 32`), démarrez la base seule, créez les comptes, puis lancez toute la pile :

```bash
docker compose --env-file staging.env up -d db
```

```bash
for v in DB_APP_PASSWORD DB_API_PASSWORD; do sed -n "s/^$v=//p" staging.env; done | ./db-roles.sh veilix-staging-db-1
```

```bash
docker compose --env-file staging.env up -d --build
```

Le script est idempotent : relancez-le après chaque restauration ou copie de base faite autrement qu'avec `copy-db.sh`. Les tables créées ensuite par `veilix_app` (migrations, restaurations) sont ouvertes à `veilix_api` automatiquement (droits par défaut), sauf `alembic_version` : le script la crée vide si elle n'existe pas encore (comme le ferait la première migration) et `veilix_api` ne peut que la lire. `veilix_api` ne peut pas non plus créer de table ou de fonction temporaire (droit `TEMPORARY` retiré à `PUBLIC`, laissé à `veilix_app`).

**Pile déjà en place avant `veilix_api`.** Ajoutez `DB_API_PASSWORD` au fichier de la pile, relancez `db-roles.sh` comme ci-dessus (deux lignes), puis `docker compose --env-file staging.env up -d --build` : Compose lance `migrate`, puis recrée l'API avec le nouveau compte. Sans `DB_API_PASSWORD`, Compose refuse de démarrer la pile.

Facturation : après un paiement en échec, le compte garde l'accès au plus `PAST_DUE_GRACE_DAYS` jours (14 par défaut), puis passe en attente de paiement. Un compte Pack resté en attente de paiement plus de `PACK_SEAT_HOLD_DAYS` jours (30 par défaut) perd sa place, rendue aux autres acheteurs.

Passkeys : l'API vérifie chaque déverrouillage pour l'origine `WEBAUTHN_ORIGIN` (par défaut `FRONTEND_URL`) et le domaine `WEBAUTHN_RP_ID` (par défaut celui de l'origine). Le site lit `NEXT_PUBLIC_WEBAUTHN_RP_ID` à la compilation : laissez-la vide ou donnez-lui la même valeur. Les passkeys ajoutées avant la vérification par le serveur sont signalées « À renouveler » et n'ouvrent plus aucun compte après `PASSKEY_LEGACY_ACCEPTED_UNTIL` (1er février 2027 à minuit, heure de Paris, par défaut ; vide pour ne fixer aucune limite).

`NEXT_PUBLIC_API_URL` est figée dans le site à la compilation : après un changement d'`API_HOST`, relancez avec `--build`.

Vérifications :

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://staging.veilix.fr/
```

```bash
curl -s -u veilix https://staging.veilix.fr/api/
```

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api.veilix.fr/email/inbound/stalwart
```

La première renvoie `401` depuis une adresse de `STAGING_ALLOWED_IPS` (ailleurs, la connexion est coupée : code `000`), la deuxième `"Veilix running"` après saisie du mot de passe, la troisième `404` une fois la production en place.

## 4. Copier une base

Lisez d'abord la version de l'ancienne base (adresse fournie par l'hébergeur) :

```bash
read -rsp "Mot de passe de l'ancienne base : " PGPASSWORD && export PGPASSWORD && echo && docker run --rm -e PGSSLMODE=require -e PGPASSWORD postgres:18-alpine psql "postgresql://utilisateur@hôte:port/base" -tAc "SHOW server_version"; unset PGPASSWORD
```

Le mot de passe est lu au clavier et passe au conteneur par une variable d'environnement : il n'apparaît ni dans l'historique ni dans la liste des processus.

La pile utilise PostgreSQL 18 (image épinglée par empreinte dans `app/compose.yml`, que `copy-db.sh` et `restore.sh` reprennent). Si la version affichée est plus récente, remplacez l'image de `app/compose.yml` par la même version majeure, avec son empreinte (`docker buildx imagetools inspect postgres:<version>-alpine`), **avant** le premier démarrage de la pile.

Le script lit l'adresse de l'ancienne base sur l'entrée standard (elle n'apparaît ni dans l'historique ni dans la liste des processus de l'hôte : le mot de passe passe aux conteneurs par une variable d'environnement), vérifie que `veilix_app` existe dans le conteneur cible (lancez d'abord `db-roles.sh`), y restaure la base avec ce compte, jamais en superutilisateur, retire à `veilix_api` l'écriture dans `alembic_version`, puis compare le nombre de lignes de **toutes** les tables des deux côtés. Il échoue à la moindre différence. La copie transite en mémoire (`/dev/shm`) et est effacée à la fin.

La connexion à l'ancienne base est chiffrée : le script impose `sslmode=require` et refuse une adresse qui contient `sslmode=disable`, `allow` ou `prefer`. Si l'hébergeur présente un certificat signé par une autorité publique, ajoutez `?sslmode=verify-full&sslrootcert=system` à l'adresse : le certificat est alors vérifié, ce qui protège aussi contre un intermédiaire actif. Pour une copie entre deux bases du même hôte ou du même réseau Docker, sans TLS, lancez le script avec `COPY_DB_LOCAL=1` (un avertissement le rappelle).

```bash
/opt/veilix/deploy/app/copy-db.sh veilix-prod-db-1
```

## 5. Bascule de la production

1. La veille : TTL de `veilix.fr`, `www` et `api` à 300 secondes chez OVH.
2. Instantané manuel du serveur dans la console Hetzner.
3. Arrêter l'ancienne API et vérifier qu'elle ne répond plus : sinon des écritures seraient perdues.
4. Copier la base (section 4) dans `veilix-prod`, démarrer la pile `prod`.
5. Copier `edge/sites/prod.caddy` dans `edge/sites-enabled/`, puis faire pointer `api.veilix.fr` vers le serveur (A et AAAA). Recharger Caddy une fois le DNS propagé.
6. Vérifier l'API, puis faire pointer `veilix.fr` et `www.veilix.fr`.
7. Tester : connexion par passkey, création d'alias, relais d'un e-mail, événement test Stripe vers `/billing/webhook`.

**Retour arrière** : remettre les anciens enregistrements DNS et redémarrer l'ancienne API. Sans risque dans les deux premières heures ; au-delà, des comptes créés sur le nouveau serveur seraient perdus, il faut d'abord y recopier la base.

**Après la bascule.** `ENCRYPTION_KEY` et `HMAC_SECRET` sont repris de l'ancien hébergeur : tant que l'ancienne base, ses sauvegardes ou ses variables existent là-bas, un accès à ce compte ouvre une copie des données. Une fois le retour arrière exclu (au plus tard 7 jours après la bascule) :

1. Chez l'ancien hébergeur : supprimer la base et ses sauvegardes (instantanés, copies, bases de test ou de démonstration tirées de la production), puis le service et ses variables d'environnement. Pour chaque clé d'API qu'il détenait (Stripe, Scaleway, Mailgun) : en créer une nouvelle, la mettre dans `prod.env`, recréer l'API (`docker compose --env-file prod.env up -d`), puis révoquer l'ancienne.
2. Sur le serveur : `--rewrap` puis retrait de `ENCRYPTION_BOUND_ONLY=false` de `prod.env` s'il y figure (section 3). Les anciens formats, les seuls que `ENCRYPTION_KEY` ouvre en production, sont alors refusés : une copie de l'ancienne base qui aurait échappé à la suppression ne s'ouvre plus avec cette seule clé, il faut aussi la clé maîtresse de Scaleway.
3. `HMAC_SECRET` ne peut pas changer sans recalculer les empreintes d'adresses et invalider les jetons de réponse : l'application ne sait pas encore le faire. Il reste donc celui de l'ancien hébergeur, d'où l'importance de l'étape 1.

## 6. Sauvegardes

Sur votre ordinateur, jamais sur le serveur :

```bash
age-keygen -o veilix-backup.key && age-keygen -o veilix-secrets.key
```

La première clé ouvre les bases et les dossiers, la seconde les secrets de reprise (voir plus bas) : une sauvegarde de la base ouverte ne donne pas les clés qui la déchiffrent. Gardez-les à deux endroits différents (par exemple deux coffres du gestionnaire de mots de passe), chacune aussi sur papier. Sur le serveur, seules les lignes `public key: age1…` servent :

```bash
cd /opt/veilix/deploy/backup && cp backup.env.example backup.env && chmod 600 backup.env
```

Renseignez `AGE_RECIPIENT` (clé publique de `veilix-backup.key`), `AGE_RECIPIENT_SECRETS` (clé publique de `veilix-secrets.key`), `STORAGEBOX_TARGET` (`utilisateur@hôte:dossier`, port 23), `BACKUP_SOURCES` (`projet:service:base:utilisateur`, séparés par des espaces), `BACKUP_SECRETS` (voir plus bas), `HEARTBEAT_URL` et, si besoin, `BACKUP_PATHS` (`nom=/chemin/du/dossier`, ou `nom=/chemin/du/dossier@conteneur` pour figer le conteneur par `docker pause` le temps de la copie). Utilisez un **sous-compte** de la Storage Box limité au dossier des sauvegardes : les identifiants du compte principal ne vont jamais sur le serveur.

Le service de sauvegarde tourne en `root` (il lit les bases par `docker exec` et écrit les fichiers, déjà chiffrés, dans `/var/lib/veilix-backup`, sur disque et non en mémoire vive, avant de les envoyer) : c'est donc la clé SSH de `root` qui doit être autorisée sur la Storage Box, et l'empreinte de l'hôte enregistrée dans `/root/.ssh/known_hosts` (répondez `yes` à la première connexion) :

```bash
sudo ssh-keygen -t ed25519 -N "" -f /root/.ssh/id_ed25519
```

```bash
sudo sh -c 'cat /root/.ssh/id_ed25519.pub | ssh -p 23 utilisateur@hôte install-ssh-key'
```

```bash
sudo cp /opt/veilix/deploy/host/veilix-backup.service /opt/veilix/deploy/host/veilix-backup.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-backup.timer
```

Lancer une sauvegarde tout de suite :

```bash
sudo systemctl start veilix-backup.service && systemctl status veilix-backup.service --no-pager
```

**Alerte.** `HEARTBEAT_URL` est obligatoire : sans elle, le script refuse de démarrer, car une sauvegarde qui échoue sans prévenir personne ne se voit qu'au moment d'en avoir besoin. Après une sauvegarde complète, il appelle l'URL ; au moindre échec, il appelle `<URL>/fail`, que Better Stack et Healthchecks traitent comme une alerte immédiate (sinon l'absence de battement alerte à l'expiration du délai de la sonde). `HEARTBEAT_URL=aucune` désactive l'alerte en connaissance de cause, pour un essai.

**Réglage de la sonde.** La sauvegarde est horaire : créez la sonde (Better Stack, Healthchecks) avec une **période d'une heure** et une **marge de 30 minutes**. Le départ peut glisser de 5 minutes (`RandomizedDelaySec`) et la copie dure quelques minutes ; au-delà d'1 h 30 sans battement, l'alerte part. Une sonde réglée sur 24 h laisserait passer près d'une journée de sauvegardes manquées sans prévenir.

**Durée de conservation.** Chaque fichier porte la date et l'heure UTC de la sauvegarde (`veilix-prod-db-20261216-14.age` : 16 décembre 2026, 14 h UTC). À la fin de chaque sauvegarde, le script liste le dossier de la Storage Box et supprime tout fichier de plus de 7 jours : une semaine de sauvegardes est disponible, quelle que soit la fréquence, et un fichier ne reste pas plus de 7 jours et une période du minuteur (une heure par défaut). Seule exception : si la sauvegarde d'une source échoue, sa dernière sauvegarde réussie est gardée, même au-delà de 7 jours, et le script le dit dans le journal ; l'alerte part à chaque passage tant que l'échec dure. Les fichiers de l'ancien nommage (`veilix-prod-db-3-14.age`, `veilix-prod-db-3.age`) sont supprimés dès que les sauvegardes au nouveau nom couvrent 7 jours. La sauvegarde échoue (alerte `/fail`) si la liste est illisible, si un fichier ne peut pas être supprimé ou si un fichier `.age` du dossier n'est ni une sauvegarde ni un fichier de l'ancien nommage : ne déposez rien d'autre dans ce dossier.

**Contenu.** La table `relay_copies` (copies chiffrées des messages confiés au relais, gardées 10 minutes au plus pour pouvoir les renvoyer) est sauvegardée vide : `pg_dump` en garde la structure, pas les lignes. Il en va de même pour la copie faite avant une migration par `update-images.sh`.

**Fréquence.** Le minuteur sauvegarde toutes les heures (à la 17ᵉ minute, avec un délai aléatoire de 5 minutes) : on perd au plus une heure d'écritures (comptes, alias, destinations, paiements) au lieu de 24. Le coût reste faible : un `pg_dump` complet par heure en priorité basse (quelques secondes pour une base de quelques centaines de Mo), 168 fichiers par source sur la Storage Box (168 fois la taille d'une sauvegarde), et Stalwart figé quelques secondes par heure si son volume est dans `BACKUP_PATHS`. Pour changer la fréquence (par exemple une fois par jour sur une grosse base), surchargez le minuteur, le nommage s'adapte seul :

```bash
sudo systemctl edit veilix-backup.timer
```

```ini
[Timer]
OnCalendar=
OnCalendar=*-*-* 03:17:00
```

Réglez alors la sonde de `HEARTBEAT_URL` sur la nouvelle période, avec la même marge (24 h et 30 minutes pour une sauvegarde quotidienne). En dessous de l'heure, il faudrait archiver en continu les journaux de transactions (WAL) de PostgreSQL vers la Storage Box (par exemple avec pgBackRest ou WAL-G), ce qui permettrait aussi la restauration à un instant donné : non mis en place.

**Copie que le serveur ne peut pas effacer.** La clé SSH du serveur peut écrire, donc aussi effacer ou écraser, les fichiers de la Storage Box : un attaquant devenu `root` (ou un rançongiciel) pourrait détruire toutes les sauvegardes. Activez donc les **instantanés automatiques** de la Storage Box dans la console Hetzner (Storage Box, Snapshots, instantané automatique quotidien à 05:00, 7 instantanés conservés). Les instantanés sont en lecture seule et ne se gèrent que depuis la console ou l'API Hetzner avec les identifiants du compte, jamais avec la clé SSH d'un sous-compte : une suppression faite depuis le serveur reste récupérable pendant 7 jours. Conséquence assumée : une donnée effacée de la base peut subsister un peu plus de 14 jours dans les sauvegardes (7 jours et une heure de fichiers, puis 7 jours d'instantanés), toujours chiffrée avec la clé age gardée hors du serveur.

Vérification, à refaire après tout changement de la Storage Box : depuis le serveur, déposez un fichier de test, attendez l'instantané suivant, supprimez-le, puis vérifiez qu'il est toujours présent dans l'instantané depuis la console Hetzner (ou par `sftp` avec le compte principal, dossier `/.zfs/snapshot`).

```bash
echo test | sudo sh -c 'cat > /tmp/veilix-test-instantane && printf "put /tmp/veilix-test-instantane dossier/veilix-test-instantane\n" | sftp -q -P 23 -b - utilisateur@hôte'
```

```bash
printf 'rm dossier/veilix-test-instantane\n' | sudo sftp -q -P 23 -b - utilisateur@hôte
```

**Relecture mensuelle.** Le battement de cœur prouve qu'un fichier est parti, pas qu'il se relit. Une fois par mois, sur votre ordinateur, téléchargez la dernière sauvegarde de la base et listez son contenu (Docker suffit, sans base) ; le nombre de tables doit être celui de la production, et la commande échoue si le fichier ne se déchiffre pas avec la clé :

```bash
mkdir -m 700 -p ~/relecture && cd ~/relecture && sftp -P 23 utilisateur@hôte:dossier/veilix-prod-db-20261216-14.age . && age -d -i veilix-backup.key veilix-prod-db-20261216-14.age | docker run --rm -i postgres:18-alpine pg_restore --list | grep -c "TABLE DATA" ; cd && rm -rf ~/relecture
```

Profitez-en pour vérifier dans la console Hetzner que les 7 instantanés quotidiens existent.

**Secrets de reprise.** Une base restaurée est inutilisable sans `HMAC_SECRET` (adresses hachées, jetons de réponse et d'action), `ENCRYPTION_KEY` (données des anciens formats, clé maîtresse locale de staging), les identifiants de la clé maîtresse (`KEK_SCALEWAY_KEY_ID`, `KEK_SCALEWAY_SECRET_KEY`) et les secrets de Stalwart (`mail.env`). `BACKUP_SECRETS` (chemins absolus séparés par des espaces, valeur d'exemple dans `backup.env.example`) les emporte à chaque sauvegarde dans `secrets-….age`, chiffrés pour `AGE_RECIPIENT_SECRETS`, droits des fichiers conservés ; un fichier absent fait échouer la sauvegarde. Si `AGE_RECIPIENT_SECRETS` manque ou vaut `AGE_RECIPIENT`, les secrets sont chiffrés pour la clé de la base (pour ne jamais en manquer) et la sauvegarde échoue, alerte comprise, jusqu'à ce qu'une clé distincte soit renseignée. Les secrets comprennent les identifiants Scaleway de la clé maîtresse : pour ne plus les sauvegarder, retirez `prod.env` de `BACKUP_SECRETS` et gardez ce fichier dans le gestionnaire de mots de passe. Restent hors des sauvegardes, à conserver dans le gestionnaire de mots de passe : la clé privée age elle-même, les identifiants du compte principal de la Storage Box et les accès aux consoles Hetzner, OVH et Scaleway (la clé maîtresse doit toujours exister chez Scaleway). Pour relire l'archive, sur votre ordinateur :

```bash
mkdir -m 700 -p ~/restauration && age -d -i veilix-secrets.key secrets-20261216-14.age | tar -xf - -C ~/restauration
```

Les fichiers reprennent leur chemin d'origine sous `~/restauration/opt/veilix/deploy/`.

## 7. Restaurer

La restauration se fait dans le conteneur de base de la pile : la base n'écoute sur aucun port de l'hôte et le superutilisateur `veilix` n'a plus de mot de passe (`db-roles.sh`). La sauvegarde est déchiffrée sur votre ordinateur : la clé privée ne va jamais sur le serveur, où seul le contenu déchiffré arrive, par SSH, et ne passe que par la mémoire (`/dev/shm`). `restore.sh` vérifie que ce contenu est bien une sauvegarde PostgreSQL lisible, **vide le schéma `public`** (les tables créées après la sauvegarde disparaissent, sinon les migrations échoueraient au redémarrage), puis restaure en une seule transaction avec le compte `veilix_app`, jamais en superutilisateur : du code glissé dans la sauvegarde (fonction appelée par une contrainte, ou commande d'un fichier forgé) ne s'exécute qu'avec les droits de `veilix_app`, jamais du superutilisateur. Les commandes ci-dessous visent `prod` ; pour staging, remplacez `prod` par `staging`.

1. Sur votre ordinateur, dans un dossier hors du dépôt (la sauvegarde et la clé privée ne doivent jamais se retrouver dans un clone git), récupérez la sauvegarde, puis copiez-y `veilix-backup.key` depuis le gestionnaire de mots de passe :

```bash
mkdir -m 700 -p ~/restauration && cd ~/restauration && sftp -P 23 utilisateur@hôte:dossier/veilix-prod-db-20261216-14.age .
```

2. Arrêtez l'API et le site, pour qu'aucune écriture ne se perde pendant la restauration :

```bash
cd /opt/veilix/deploy/app && docker compose --env-file prod.env stop api web
```

3. Démarrez la base et créez ou mettez à jour les comptes `veilix_app` et `veilix_api` (nécessaire même sur une base neuve) :

```bash
docker compose --env-file prod.env up -d --wait db && for v in DB_APP_PASSWORD DB_API_PASSWORD; do sed -n "s/^$v=//p" prod.env; done | ./db-roles.sh veilix-prod-db-1
```

4. Restaurez, depuis votre ordinateur (`serveur` : votre accès SSH au serveur, section 9) :

```bash
age -d -i ~/restauration/veilix-backup.key ~/restauration/veilix-prod-db-20261216-14.age | ssh serveur sudo /opt/veilix/deploy/backup/restore.sh - veilix-prod-db-1
```

L'ancienne forme, `restore.sh <sauvegarde.age> <clé> <conteneur>`, fonctionne toujours mais demande la clé sur le serveur : réservez-la aux essais.

5. Relancez `db-roles.sh` (droits sur les objets restaurés), puis toute la pile : le conteneur `migrate` applique les migrations postérieures à la sauvegarde avant le démarrage de l'API.

```bash
for v in DB_APP_PASSWORD DB_API_PASSWORD; do sed -n "s/^$v=//p" prod.env; done | ./db-roles.sh veilix-prod-db-1 && docker compose --env-file prod.env up -d
```

6. Effacez le dossier de votre ordinateur (`rm -rf ~/restauration`), puis vérifiez : `curl -s https://api.veilix.fr/` répond, connexion et liste des alias depuis le site.

**Serveur perdu.** Sur un serveur neuf : sections 1 et 2, puis relisez les secrets de reprise (section 6) et remettez `prod.env`, `staging.env`, `mail.env` et `auth/users` à leur place dans `/opt/veilix/deploy/` (droits `600`) ; section 3 jusqu'à `db-roles.sh` (sans lancer toute la pile), puis les étapes 4 et 5 ci-dessus. Pour Stalwart (section 10), restaurez son volume avant `./apply.sh`, Stalwart arrêté :

```bash
age -d -i ~/restauration/veilix-backup.key ~/restauration/stalwart-20261216-14.age | ssh serveur sudo tar -xf - -C /var/lib/docker/volumes/veilix-mail_data/_data
```

Si la clé maîtresse est chez Scaleway (`KEK_PROVIDER=scaleway`), la base restaurée ne se lit qu'avec l'accès à cette clé : testez la restauration avec une API branchée sur Scaleway.

## 8. Tester les sauvegardes et les scripts

```bash
./deploy/tests/backup_roundtrip.sh
```

Le test crée deux bases jetables, sauvegarde (base et secrets de reprise), vérifie que les fichiers sont chiffrés et qu'aucune donnée n'y est lisible, relit les secrets avec leur clé privée (et non avec celle de la base), refuse de restaurer tant que `veilix_app` n'existe pas, restaure une base contenant une fonction piégée (appelée par une contrainte) sans qu'elle s'exécute en superutilisateur, refuse une entrée standard illisible sans toucher à la base puis restaure depuis l'entrée standard, compte les lignes, puis vérifie qu'une source ou un fichier de secrets introuvable fait échouer la sauvegarde sans rien envoyer.

```bash
./deploy/tests/sauvegarde_rotation.sh
```

Ce test, sans Docker (faux `docker` et faux `sftp`), vérifie le nommage par date et heure UTC, la purge des fichiers de plus de 7 jours sur la Storage Box et dans un dossier local, le retrait de l'ancien nommage une fois 7 jours couverts, la conservation de la dernière sauvegarde d'une source en échec, l'échec signalé pour un fichier inconnu ou une purge impossible, l'exclusion des lignes de `relay_copies`, et le chiffrement des secrets pour une clé distincte de celle de la base (repli signalé si elle manque).

```bash
./deploy/tests/db_roles_search_path.sh
```

Ce test vérifie que `db-roles.sh` reste sûr quand `veilix_app` a placé des fonctions ou des opérateurs piégés dans la base : le script et `copy-db.sh` ne cherchent les fonctions que dans `pg_catalog`, le superutilisateur n'exécute donc jamais de code créé par l'API. Il vérifie aussi que `veilix_api` lit et écrit les lignes, y compris celles de tables créées après coup ou recréées par une restauration, sans pouvoir créer, modifier, vider ou supprimer une table, un schéma ou une fonction, ni réécrire `alembic_version` ou créer un objet temporaire.

```bash
./deploy/tests/copy_db_tls.sh
```

Ce test, sans Docker (un faux `docker` enregistre les appels), vérifie que `copy-db.sh` transmet `PGSSLMODE=require` à chaque connexion vers l'ancienne base, refuse avant toute connexion une adresse en `sslmode=disable`, `allow` ou `prefer` (y compris encodée ou répétée), accepte `verify-full`, n'autorise une copie sans TLS qu'avec `COPY_DB_LOCAL=1`, restaure en `veilix_app` (jamais en superutilisateur, jamais par `--role`) et refuse de lire l'ancienne base tant que ce rôle n'existe pas.

```bash
./deploy/tests/caddy_api.sh
```

Ce test lance Caddy avec le `Caddyfile` du dépôt devant un faux service : staging coupe la connexion d'une adresse absente de `STAGING_ALLOWED_IPS` sans calculer de hachage et ne demande le mot de passe qu'aux adresses autorisées, un jeton de l'extension n'en dispense que sur ses propres routes, la politique MTA-STS n'est servie (en `text/plain`, mode `testing`) que pour les noms de `MTA_STS_SITES`, un corps de plus de 256 Kio (512 Kio pour le webhook de paiement), annoncé ou non, est refusé en `413`, un corps inachevé n'atteint pas l'API, 250 corps inachevés d'un même client ne tuent pas Caddy sous 384 Mio, l'API ne répond qu'en HTTP/1.1 et refuse une connexion ouverte pour le site, Caddy ne compresse rien, le site refuse un corps de 3 Mio, le site reçoit les en-têtes de sécurité de repli quand la réponse n'en a pas et garde ceux qu'elle pose (CSP, CORP, `Permissions-Policy` non doublés ni remplacés), le hook de Stalwart (`/email/inbound/stalwart` et `/email/inbound/stalwart/rcpt`) répond `404` depuis l'extérieur, `/admin` et `/stats` répondent `404` (même encodés ou avec une double barre) à une adresse absente de `ADMIN_ALLOWED_IPS` et sans cette variable, le site `mx.veilix.fr` ne transmet que le défi ACME, l'erreur `502` d'un service arrêté est journalisée sans IP, URI ni en-têtes, le site et l'API envoient un seul en-tête HSTS avec `includeSubDomains` et sans `preload` (même quand l'application envoie le sien ou que Caddy répond seul), et l'API d'administration n'écoute pas en TCP tandis que `caddy reload` fonctionne.

```bash
./deploy/tests/apply_mail.sh
```

Ce test, sans Docker (un faux `docker` joue le rôle de `stalwart-cli`), vérifie que `mail/apply.sh` refuse avant tout appel un relais en TLS facultatif ou à certificat non vérifié (sauf `MAIL_TEST=true`), un mot de passe de moins de 32 caractères et un `MEM_STALWART` illisible, qu'il remplit toutes les variables du plan (dont la mémoire tampon, au quart de `MEM_STALWART`), qu'il ne redémarre pas Stalwart quand le plan est refusé et qu'il signale le réglage relu qui diffère du plan.

```bash
./deploy/tests/stalwart_bout_en_bout.sh
```

Ce test monte la pile `mail` du dépôt (même `compose.yml`, même plan, même `apply.sh`) avec un vrai Stalwart, l'API construite depuis `Backend/`, une base jetable et un faux relais (Mailpit). Il vérifie : relais vers un alias actif (expéditeur réécrit, enveloppe de rebond `bounces+…`, signature DKIM `d=` du domaine, aucun en-tête d'origine), alias inconnu ignoré, relais ouvert, domaine inconnu et usurpation du domaine refusés en `550`, message de plus de 40 Mio refusé en `552`, message que la réception interne refuserait (lignes courtes en CRLF, en LF seul ou en CR seul) refusé par Stalwart dès `DATA` sans avis de non-remise en file, faux `Authentication-Results` ignoré, sur le port 587 chaque compte limité aux adresses de sa propre pile (le compte de staging refusé en `550` avec une enveloppe de production ou du domaine système, le compte de production refusé avec une enveloppe de staging ou d'un domaine tiers, enveloppe vide refusée pour les deux, `503` sans authentification), extension DSN annoncée sur le port 587 et pas sur le port 25, REQUIRETLS non annoncé après STARTTLS et refusé en `501`, plafond global de la file en place, avis de remise réussie revenu à l'API après un envoi avec `NOTIFY=SUCCESS` et copie chiffrée effacée sans attendre son expiration, avis de non-remise traité (destination suspendue), et journal de Stalwart sans adresse ni IP. Stalwart n'y a pas accès au DNS public (fichier Compose ajouté en second argument de `apply.sh`) : le résultat ne dépend donc pas des enregistrements réels des domaines de test. Pour réutiliser une image de l'API déjà construite : `API_IMAGE=<image> ./deploy/tests/stalwart_bout_en_bout.sh`.

```bash
./deploy/tests/restauration_pile.sh
```

Ce test déroule la procédure de la section 7 sur la vraie pile de `deploy/app` (projet jetable, base seule) : `db-roles.sh` avec le mot de passe lu dans le fichier de la pile, sauvegarde par `backup.sh`, écritures et nouvelle table après la sauvegarde, arrêt de l'API, `db-roles.sh`, `restore.sh`, `db-roles.sh`, puis de nouveau sur une pile neuve (volume supprimé). Il vérifie les lignes, la version du schéma et la séquence restaurées, la disparition de la table postérieure, des objets tous à `veilix_app`, lisibles par `veilix_api` qui ne peut pas les supprimer, et un superutilisateur toujours sans mot de passe.

```bash
API_IMAGE=<image> ./deploy/tests/roles_pile.sh
```

Ce test lance la base, `migrate` et l'API de `deploy/app` avec la vraie image de l'API (construite depuis `Backend/` si `API_IMAGE` est vide) : migrations appliquées par `veilix_app`, API connectée en `veilix_api` sans droit sur le schéma, aucun mot de passe de base de données dans l'environnement de l'API, et une insertion en doublon qui laisse l'erreur dans le journal de la base sans la requête ni la valeur témoin.

```bash
./deploy/tests/compose_durcissement.sh
```

Ce test lit les fichiers Compose de `deploy/` tels que Docker les interprète et échoue si un conteneur limité en mémoire peut utiliser le swap, si un port est publié hors de `127.0.0.1` (section 9), si un service n'a pas de limite de mémoire ou pas `no-new-privileges`, si l'API, les migrations, le site, Stalwart ou Caddy peuvent écrire sur leur système de fichiers, si la base a un réseau avec sortie vers Internet ou partage un réseau avec le site, ou si la base de `deploy/app` n'est pas lancée avec les réglages de journal ci-dessus. Il ne demande que le client Docker, pas le démon.

```bash
./deploy/tests/mise_a_jour.sh
```

Ce test lance `host/update-images.sh` sur une pile jetable (copie de `deploy/`, fausses images d'API et de site) : copie de la base avant une migration, retour aux images précédentes et restauration de la base quand la nouvelle API ne démarre pas, puis migration réussie sans copie laissée sur le disque (section 9).

```bash
sudo ./deploy/tests/pare_feu.sh
```

Ce test charge les règles de `host/firewall.nft` entre deux réseaux isolés, avec un plafond abaissé, et vérifie que les connexions web sont comptées par adresse IPv4 et par réseau IPv6 `/64` (partie ignorée, avec un message, sur un noyau sans IPv6).

```bash
sudo ./deploy/tests/staging_separe.sh && sudo ./deploy/tests/agents_acces.sh
```

Le premier test, sans Docker, vérifie sur des dépôts jetables que staging ne peut ni avancer le code de la production ni la reconstruire, et passe en revue chaque refus de la section 9. Le second envoie au compte des agents des ordres permis et des ordres piégés, puis contrôle ses règles `sudo` (compte et fichiers temporaires, retirés à la fin).

```bash
./deploy/tests/indexnow.sh
```

Ce test lance `host/indexnow.sh` contre un faux service IndexNow : sitemap de référence enregistré sans envoi au premier passage, seules les pages ajoutées ou dont la date `lastmod` a changé envoyées et une seule fois, nouvel essai au passage suivant après un refus, rien d'envoyé ni de remplacé avec un sitemap injoignable, illisible ou sans fichier de clé ou avec une clé non publiée, et une page sans date `lastmod` signalée dans le journal. Il vérifie aussi que le service tourne sous `veilix` toutes les 15 minutes.

Ces tests tournent aussi dans la CI (job `deploiement` de `tests.yml`).

## 9. Durcissement de l'hôte

Pare-feu local, en plus de celui de Hetzner : tout est refusé en entrée sauf le web (80, 443 en TCP ; HTTP/3 est coupé), le SMTP (25) et le ping. Une même adresse (ou un même réseau /64 en IPv6) ne peut pas tenir plus de 256 connexions simultanées vers 80 et 443 (au-delà, la connexion reçoit un `RST`). Les conteneurs ne joignent pas le service de métadonnées de Hetzner (`169.254.169.254`, chaîne `forward` placée avant celles de Docker). Ce pare-feu ne voit pas les ports publiés par Docker, qui passent par la chaîne `forward` après une redirection : c'est pourquoi chaque port publié par un fichier Compose de `deploy/` porte son adresse (`127.0.0.1:port:port`), et un port ouvert sur Internet doit être écrit explicitement (`0.0.0.0:port:port`, seul le SMTP de Stalwart l'est) et autorisé dans le pare-feu Hetzner, qui reste la seule barrière pour ces ports. L'option `"ip"` de `host/daemon.json` ne protège que le réseau `bridge` par défaut de Docker, pas les réseaux créés par Compose : ces réseaux portent donc l'option `com.docker.network.bridge.host_binding_ipv4: "127.0.0.1"`, pour qu'un port écrit sans adresse reste local. `tests/compose_durcissement.sh` échoue si un port est publié sans adresse, ailleurs que sur `127.0.0.1` (hors port 25 de Stalwart), ou depuis un réseau sans cette option. Caddy n'est pas concerné : il partage le réseau de l'hôte (`network_mode: host`) et écoute directement 80 et 443. Au premier `docker compose up -d` après cette modification, Compose recrée les réseaux et les conteneurs de la pile.

```bash
sudo install -D -m 644 /opt/veilix/deploy/host/firewall.nft /etc/veilix/firewall.nft && sudo install -m 644 /opt/veilix/deploy/host/veilix-firewall.service /opt/veilix/deploy/host/veilix-alerte@.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable veilix-firewall && sudo systemctl restart veilix-firewall
```

Les règles sont lues dans `/etc/veilix/firewall.nft`, hors du dépôt (que l'utilisateur `veilix` peut modifier) : après une modification de `host/firewall.nft`, relancez la commande ci-dessus. Le service vérifie le fichier (`nft -c`) avant de le charger, ne retire jamais les règles (pas d'`ExecStop` : arrêter le service les laisse en place) et tourne avec la seule capacité `CAP_NET_ADMIN`. S'il échoue, `veilix-alerte@.service` appelle l'URL `ALERT_URL` de `/etc/veilix/alerte.env` (droits `600`), par exemple l'URL d'une sonde Better Stack ou Healthchecks suivie de `/fail` :

```bash
sudo sh -c 'umask 077 && printf "ALERT_URL=%s\n" "https://…/fail" > /etc/veilix/alerte.env'
```

Les services de sauvegarde et de mise à jour sont confinés par systemd (`NoNewPrivileges`, `PrivateTmp`, noyau et groupes de contrôle en lecture seule) : la sauvegarde ne peut écrire que dans `/var/lib/veilix-backup` (`ProtectSystem=strict`, dossiers personnels en lecture seule), la mise à jour ni dans `/usr` ni dans `/etc` (`ProtectSystem=full`, Docker devant écrire dans `/root/.docker`). `BASH_ENV` et `ENV` sont retirés de leur environnement : une ligne ajoutée à `backup.env` ou `update.env` ne fait pas exécuter de script par bash en root. Ces services lisent toutefois leurs scripts dans le dépôt, que `veilix` peut modifier, et `veilix` est membre du groupe `docker` : ce confinement limite une erreur ou un outil défaillant, pas un compte `veilix` compromis. Après une modification de ces unités, recopiez-les dans `/etc/systemd/system/` puis `sudo systemctl daemon-reload`.

SSH n'écoute plus qu'en interne (`127.0.0.1`), seul l'utilisateur `veilix` peut se connecter, par clé, sans redirection :

```bash
sudo install -m 644 /opt/veilix/deploy/host/sshd-veilix.conf /etc/ssh/sshd_config.d/10-veilix.conf && sudo sshd -t && sudo systemctl daemon-reload && sudo systemctl restart ssh.socket
```

Pour ouvrir un accès SSH direct, retirez `ListenAddress` de ce fichier, autorisez le port 22 dans `host/firewall.nft` et dans le pare-feu Hetzner, limité à votre adresse IP. En cas de perte d'accès : mode de secours dans la console Hetzner.

Toutes les images de base (PostgreSQL, Caddy, Stalwart, Python, Node) sont épinglées par empreinte `@sha256` dans les fichiers compose et les Dockerfile : une image republiée en amont, même piégée, n'entre jamais en production sans relecture. Dependabot ouvre chaque lundi une demande de fusion par empreinte ou version à monter (images de `deploy/app`, `deploy/edge` et `deploy/mail`, actions GitHub, dépendances Python et npm du site). Après fusion, sur le serveur :

```bash
sudo veilix-production deployer <commit de main>
```

Le minuteur du dimanche à 4 h 30 UTC reconstruit staging depuis `/srv/veilix-staging`, puis la production depuis `/opt/veilix`. La production n'est reconstruite que si son code est exactement le dernier commit approuvé (`/var/lib/veilix-update/production-approuvee`) et si son dossier n'a pas été modifié. Sinon elle reste telle quelle, le service échoue et la sonde `HEARTBEAT_URL` alerte. Si staging échoue, la production n'est pas touchée.

**Mémoire des constructions.** `update-images.sh` construit les images dans un conteneur BuildKit à part (`veilix-construction-1`), limité à 1,5 Gio de mémoire et 3 Gio avec l'espace d'échange : une construction trop gourmande échoue seule, sans prendre la mémoire de la production, et la version en place continue de tourner. Mesuré sur le serveur : 1,2 Gio pour le site. Ce conteneur est arrêté après chaque construction ; son cache suit les mêmes seuils que celui de Docker (`host/buildkitd.toml`). Après un changement de ces réglages, augmentez le numéro à la fin du nom, sinon l'ancien conteneur reste utilisé.

**Staging et production séparés.** Chaque pile a son dossier et sa seule commande de déploiement :

- `sudo veilix-production deployer <commit>` : le commit doit être sur `main`, signé par une clé approuvée et prolonger le code en place. Le déploiement tourne dans l'unité systemd `veilix-production` : une coupure de la connexion SSH ne l'interrompt pas. La liste des fichiers modifiés dans `deploy/` est affichée. Le commit devient le commit approuvé une fois déployé ; en cas d'échec, le code revient au précédent. `sudo veilix-production etat` affiche le code en place et le commit approuvé.
- `sudo veilix-staging deployer <commit>` : le commit doit être sur `veilix/staging` et signé. Un commit dont `deploy/` diffère de la version approuvée est refusé, car un fichier Compose peut donner accès à tout le serveur : ajoutez `--deploy-modifie` après l'avoir relu. Un lien symbolique dans `Backend` ou `veilix-frontend` est refusé aussi. Il faut au moins 8 Go libres, et la construction est arrêtée après 45 minutes, ou dès qu'il reste moins de 4 Go (le cache de construction est alors vidé, et la version en place continue de tourner). En cas d'échec, le dossier revient au commit précédent.
- `sudo veilix-staging reserver [heures]` bloque les déploiements de staging pendant un essai (24 heures par défaut, 72 au plus), `liberer` les rouvre, `etat` affiche la situation.

Un verrou commun empêche deux déploiements en même temps. N'avancez pas `/opt/veilix` avec `git pull` : la production ne serait plus reconstruite le dimanche.

Installation, une fois. Ces copies appartiennent à root : relancez la première commande après chaque modification approuvée de ces scripts.

```bash
cd /opt/veilix/deploy/host && for s in production staging sante agents; do sudo install -m 755 -o root -g root $s.sh /usr/local/sbin/veilix-$s; done
```

```bash
sed 's/^/veilix namespaces="git" /' /opt/veilix/deploy/signature/cle-publique.pub | sudo tee /etc/veilix/signataires > /dev/null
```

```bash
sudo install -d -o veilix -g veilix /srv/veilix-staging && sudo -u veilix git clone https://github.com/VeilixHQ/Veilix.git /srv/veilix-staging
```

La branche `veilix/staging` doit exister sur GitHub, créée depuis `main` avec un dernier commit signé. Approuvez ensuite la production, puis déployez staging une première fois (sans quoi le passage du dimanche s'arrête avant la production) :

```bash
sudo veilix-production deployer "$(git ls-remote https://github.com/VeilixHQ/Veilix.git refs/heads/main | cut -f1)" && sudo veilix-staging deployer "$(git ls-remote https://github.com/VeilixHQ/Veilix.git refs/heads/veilix/staging | cut -f1)"
```

**Commits relus.** `veilix-production`, `veilix-staging` et `pull-code.sh` vérifient chaque commit apporté, pas seulement le dernier : depuis le code en place pour la production, depuis le commit approuvé pour staging. La tête doit toujours être signée. Un commit intermédiaire sans signature approuvée (Dependabot, captures du workflow Frontend, fusion faite dans l'interface de GitHub) arrête le déploiement, qui le nomme. Relisez-le (`git show <commit>`), puis ajoutez son identifiant complet à `/etc/veilix/commits-relus`, un par ligne, suivi d'une note si vous voulez. Ce fichier appartient à root et reste hors du dépôt ; un fichier que d'autres peuvent modifier est refusé :

```bash
echo "<commit> relu le <date>" | sudo tee -a /etc/veilix/commits-relus > /dev/null && sudo chmod 644 /etc/veilix/commits-relus
```

**Accès des agents.** Réinstallez d'abord `sshd-veilix.conf` (plus haut), qui admet ce compte. Dans une session d'agent, `VEILIX_ORDRE_SIGNATURE=signer` fait passer la signature des commits par le serveur, avec une clé propre aux agents (`veilix-sign-agents`). Staging accepte un commit signé de cette clé ; la production le refuse en tête et ne le prend que sous un commit signé de votre clé, en nommant chaque commit d'agent inclus. Le compte `veilix-agents` n'a ni terminal ni groupe `docker`. Sa clé SSH n'accepte que `signer`, `sante`, `staging etat`, `staging deployer <commit>`, `tester site` et `tester api` (liaison avec staging seulement). `host/agents.sudoers` répète ces limites côté `sudo`, où le commit passe par l'entrée standard (`deployer-entree`) et jamais en argument : ni la production, ni `--deploy-modifie`, ni la réservation de staging ne lui sont ouverts.

```bash
sudo sh -c 'umask 077 && [ -e /root/.veilix-signature/agents ] || ssh-keygen -q -t ed25519 -N "" -C veilix-agents-signature -f /root/.veilix-signature/agents' && sudo install -m 755 -o root -g root /opt/veilix/deploy/signature/veilix-sign /usr/local/sbin/veilix-sign && sudo install -m 755 -o root -g root /opt/veilix/deploy/signature/veilix-sign /usr/local/sbin/veilix-sign-agents && sudo sed 's/^/veilix-agents namespaces="git" /' /root/.veilix-signature/agents.pub | sudo tee /etc/veilix/signataires-agents > /dev/null
```

```bash
sudo useradd --system --create-home --shell /bin/bash veilix-agents && sudo install -m 440 -o root -g root /opt/veilix/deploy/host/agents.sudoers /etc/sudoers.d/veilix-agents && sudo visudo -c
```

La ligne de sa clé, dans `/home/veilix-agents/.ssh/authorized_keys` (dossier et fichier à root, lisibles par tous) :

```
restrict,command="/usr/local/sbin/veilix-agents" ssh-ed25519 AAAA… veilix-agents
```

Pour couper cet accès : `sudo rm /home/veilix-agents/.ssh/authorized_keys`. Pour retirer leur signature : `sudo rm /etc/veilix/signataires-agents /root/.veilix-signature/agents`. Sur GitHub, leurs commits s'affichent « Unverified » tant que `/root/.veilix-signature/agents.pub` n'est pas ajoutée aux clés de signature du compte.

Migrations : avant de démarrer une API dont la révision Alembic (`alembic heads` de la nouvelle image) diffère de celle de la base, le script copie la base (`pg_dump`) dans `/var/lib/veilix-update` (dossier `700`) ; sans copie réussie, rien n'est mis à jour. Si la pile ne répond plus, l'API et le site reviennent aux images précédentes et, si la migration a changé le schéma, la base est restaurée depuis cette copie (sous `veilix_app`, comme `backup/restore.sh`) : les écritures faites entre la migration et le retour arrière sont perdues, et la copie reste dans `/var/lib/veilix-update` pour examen, chiffrée pour la clé publique `AGE_RECIPIENT` de `backup/backup.env` (en clair si ce fichier manque). Une copie laissée en clair par un arrêt brutal du serveur est chiffrée au passage suivant. Chaque passage efface les copies de plus de 7 jours. Comme pour les sauvegardes, la table `relay_copies` y est vide. Après une mise à jour réussie, la copie est supprimée. Le journal du service commence par le commit déployé (`Commit déployé : …`). Pour une empreinte de PostgreSQL ou de Caddy, le retour arrière se fait par `git revert` puis le même service. Stalwart n'est pas mis à jour par ce service : lisez les notes de version (le format de configuration change d'une version majeure à l'autre), puis, après une sauvegarde, `cd /opt/veilix/deploy/mail && ./apply.sh`, qui recrée le conteneur avec la nouvelle image. `tests/mise_a_jour.sh` vérifie la copie avant migration, le retour arrière des images et de la base, la copie gardée chiffrée et purgée après 7 jours, et l'absence de copie quand aucune migration n'est prévue. Une URL de battement de cœur (`HEARTBEAT_URL` dans `host/update.env`, droits `600`) alerte si la mise à jour échoue ou ne passe pas :

```bash
sudo install -m 644 /opt/veilix/deploy/host/veilix-update.service /opt/veilix/deploy/host/veilix-update.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-update.timer
```

**Code vérifié avant déploiement.** Par défaut, le service ne touche pas au code. Dès qu'un commit approuvé existe (`veilix-production`, ci-dessus), `UPDATE_PULL=true` est refusé : une clé qui signe ne doit pas suffire à publier. La suite ne concerne qu'une installation sans commit approuvé. Avec `UPDATE_PULL=true` dans `host/update.env`, il commence par `host/pull-code.sh`, qui récupère `main` (ou `UPDATE_BRANCH`) et ne l'applique (avance rapide seulement) que si la tête est signée par une clé que vous avez approuvée. Il refuse un arbre modifié localement, un historique réécrit, une tête non signée ou signée par une autre clé, et tout tirage si aucune vérification n'est configurée : le service échoue alors, sans mise à jour des images, et la sonde `HEARTBEAT_URL` alerte. Git tourne sous le propriétaire du dépôt (`veilix`), jamais en root, et le script impose ses propres réglages de vérification (programme `gpg`, niveau de confiance `fully`, aucun crochet) : ceux de `.git/config` ne comptent pas. Tous les commits apportés comptent, pas seulement la tête : voir « Commits relus » ci-dessous.

**Signature des commits faits depuis les sessions cloud.** La clé de signature `veilix-signature-serveur` (empreinte `SHA256:VGqd/jKN6RIgaoKGC8rpCHSE+E21MiWS9KIh7nvAahI`) est générée sur le serveur, dans `/root/.veilix-signature/key` (mode 600, root seul), et n'en sort jamais. Sa partie publique, `deploy/signature/cle-publique.pub`, est enregistrée comme clé de signature du compte GitHub VeilixHQ : les commits qu'elle signe y apparaissent « Verified ». Dans une session qui a l'accès SSH (`veilix-ssh`), `./deploy/signature/activer.sh` règle le dépôt et copie le programme de signature dans `~/.config/veilix/signature`, hors de l'arbre de travail : fusionner une branche ne peut pas le remplacer (relancez `activer.sh` depuis `main` si ce programme change). `tests/signature.sh` le vérifie. À chaque commit, git transmet le contenu à signer par SSH à `/usr/local/sbin/veilix-sign` (copie de `deploy/signature/veilix-sign`), qui le signe (`ssh-keygen -Y sign -n git`) et renvoie la signature seule. Sans accès au serveur, le commit échoue au lieu de partir sans signature. Pour retirer la clé : la supprimer des clés de signature du compte GitHub, puis `sudo rm -r /root/.veilix-signature`.

Trois réglages possibles, du plus sûr au moins sûr :

- `UPDATE_GNUPGHOME` : dossier GnuPG de `veilix` qui ne contient que vos clés publiques OpenPGP, chacune marquée de confiance absolue. Une clé présente sans cette confiance est refusée.
- `UPDATE_ALLOWED_SIGNERS` : fichier de signataires SSH au format de Git (`gpg.ssh.allowedSignersFile`), par exemple `vous@exemple.fr namespaces="git" ssh-ed25519 AAAA…`, lisible par `veilix`.
- `UPDATE_ALLOWED_AUTHORS` (adresses séparées par des espaces), seulement à défaut de signature : l'auteur et le committeur de la tête doivent y figurer. Une adresse se déclare librement dans un commit : ce réglage ne protège pas d'un compte GitHub compromis.

Pour une clé OpenPGP (`EMPREINTE` : son empreinte complète), exportée depuis votre ordinateur dans `cle.asc` puis copiée sur le serveur :

```bash
sudo -u veilix sh -c 'umask 077 && mkdir -p ~/.gnupg-deploiement && GNUPGHOME=~/.gnupg-deploiement gpg --batch --import' < cle.asc && echo "EMPREINTE:6:" | sudo -u veilix sh -c 'GNUPGHOME=~/.gnupg-deploiement gpg --batch --import-ownertrust'
```

```bash
printf 'UPDATE_PULL=true\nUPDATE_GNUPGHOME=/home/veilix/.gnupg-deploiement\n' | sudo tee -a /opt/veilix/deploy/host/update.env > /dev/null
```

Le journal du service (`journalctl -u veilix-update`) dit ce qui a été tiré (`Code tiré : … vers …`) ou pourquoi rien ne l'a été. Pour déployer peu après chaque poussée plutôt que le dimanche, rendez le minuteur plus fréquent (`sudo systemctl edit veilix-update.timer`, `OnCalendar=hourly`) : sans nouveau commit vérifié, le passage ne fait que remettre à jour les images. `tests/code_verifie.sh` (sans Docker, en root) vérifie chacun de ces refus avec des clés OpenPGP et SSH de test.


**Envoi des pages modifiées à IndexNow.** Toutes les 15 minutes, `veilix-indexnow.timer` lance `host/indexnow.sh` sous un utilisateur créé pour l'occasion par systemd (`DynamicUser`), sans accès au socket de Docker ni au groupe `docker` ; il lui faut seulement pouvoir lire `/opt/veilix`. Le script lit le sitemap de la production (`http://127.0.0.1:3000/sitemap.xml`) et le compare au dernier sitemap envoyé, gardé dans `/var/lib/veilix-indexnow`. Il envoie à IndexNow (Bing, Yandex, Seznam…) les seules pages ajoutées ou dont la date `lastmod` a changé, avec la clé de `veilix-frontend/public`, après avoir vérifié qu'elle est bien servie en ligne : sans elle, IndexNow accepterait l'envoi puis l'écarterait sans le dire. L'envoi suit donc chaque mise en production, quelle que soit la façon de déployer, et une page inchangée n'est jamais renvoyée. Au premier passage, le sitemap devient la référence sans rien envoyer. Après un refus d'IndexNow, ou avec un sitemap injoignable ou illisible, la référence est gardée et l'envoi est retenté au passage suivant. La date `lastmod` vient de `sitemap_dates.py` (section 11) : une page dont la date ne change pas n'est pas envoyée. Le journal (`journalctl -u veilix-indexnow`) liste les pages envoyées et la réponse d'IndexNow.

```bash
sudo install -m 644 /opt/veilix/deploy/host/veilix-indexnow.service /opt/veilix/deploy/host/veilix-indexnow.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-indexnow.timer
```

## 10. Messagerie avec Stalwart

Stalwart assure seul la réception et l'envoi depuis le 13 décembre 2026 ; Mailgun a été retiré du code le 20 décembre 2026 (routes `/email/inbound` et `/email/events` supprimées, migration `0040_retrait_mailgun`). Les variables `EMAIL_PROVIDER` et `MAILGUN_*` ne sont plus lues : retirez-les des fichiers `prod.env` et `staging.env`.

**Une seule instance pour prod et staging.** Le serveur n'a qu'une adresse IPv4 et le port 25 ne s'ouvre qu'une fois ; deux instances demanderaient une seconde IP et le double de mémoire. L'isolement passe par la configuration : un domaine, un compte d'envoi, une route de réception et un secret par environnement. Chaque API ne voit Stalwart que par son réseau `veilix-<pile>-mail`, interne (sans accès à Internet), créé par sa pile ; le compte d'envoi d'une pile ne peut envoyer qu'avec une adresse de son propre domaine. Le serveur HTTP de Stalwart (port 8080, joignable depuis ces réseaux) répond `403` à toute requête qui ne vient pas de `127.0.0.1` dans son conteneur, sauf `/.well-known/acme-challenge/` : les API n'atteignent ni l'interface ni l'API d'administration. La CLI (`docker compose --profile outils run cli`, qui partage le réseau du conteneur) et le contrôle de santé passent par `127.0.0.1` ; le port publié sur l'hôte ne sert plus que le défi ACME, l'interface web n'est donc pas utilisable par un tunnel SSH.

**Réception.** Le port 25 vérifie SPF, DKIM et DMARC, passe le filtre anti-spam et ajoute en tête du message son `Authentication-Results` (identifiant `mx.veilix.fr`) et `X-Spam-Score`. Le message est mis en file, puis remis tel quel, octet pour octet, en SMTP à la réception interne de la bonne API (`veilix-prod-api:2525` pour `alias.veilix.fr`, `veilix-staging-api:2525` pour `alias.staging.veilix.fr`), joignable seulement sur le réseau `veilix-<pile>-mail`. Stalwart s'y authentifie en `AUTH PLAIN` (utilisateur `stalwart`, secret `INBOUND_SECRET_<PILE>` de `mail.env`, égal au `STALWART_INBOUND_SECRET` de la pile) ; le trafic reste sur ce réseau interne, sans TLS. L'API accepte le message (`250`) une fois traité, y compris pour un alias inconnu, et Stalwart n'en garde aucune copie. En cas de panne passagère (base indisponible, capacité atteinte), elle répond `4xx` : Stalwart garde le message et réessaie pendant 2 jours au plus (voir « Durée de la file »). La réception refuse un message de plus de 41 Mio dès l'annonce `SIZE` ou pendant `DATA` (`552`), plus de 100 destinataires par message et plus de 16 connexions simultanées (`421`). L'API ne croit que le premier `Authentication-Results` du bloc de tête, et seulement s'il porte l'identifiant `STALWART_AUTHSERV_ID` : un en-tête glissé par l'expéditeur est ignoré. Cet en-tête est lu selon la RFC 8601 (guillemets, échappements et commentaires imbriqués) : s'il est mal formé ou contient plus d'un résultat DMARC ou SPF, aucun verdict n'est retenu et le message est transféré comme non vérifié. Un `dmarc=pass` ne vaut que si l'en-tête `From` contient exactement une adresse dont le domaine est celui évalué par Stalwart (`header.from`) ; un `From` illisible ou multiple n'est jamais remplacé par l'expéditeur d'enveloppe : le message est transféré comme non vérifié, sous le nom « Expéditeur illisible », sans réponse possible. Le port 25 refuse aussi en `550` un expéditeur d'enveloppe contenant un guillemet, un point-virgule, une espace ou une parenthèse. Un domaine inconnu est refusé en `550` dès la commande `RCPT`, comme tout relais sans authentification.

**Durée de la file.** `plan.ndjson` fixe l'expiration des plannings de remise `local` (réception, vers l'API) et `remote` (envoi par TEM et envoi direct) à 2 jours (`"expiry":{"@type":"Ttl","expire":172800000}`, en millisecondes), au lieu des 3 jours par défaut. Un message encore en file au bout de 2 jours en est retiré. Pour un message reçu sur le port 25, l'avis de retard (après 24 h) ou d'échec que Stalwart prépare pour l'expéditeur d'enveloppe ne quitte jamais le serveur : voir « Avis et rapports » ci-dessous. Tout message reçu de l'extérieur passe par la file `local`, qu'il vise un domaine d'alias (domaine local de Stalwart) ou un domaine personnalisé (`source == 'unauthenticated'` ou `'dmarc_pass'`, réglage `schedule` de `MtaOutboundStrategy`) ; les messages confiés par l'API (`source == 'authenticated'`) passent par `remote`, les avis et rapports par `dsn` et `report`. Les intervalles de reprise sont raccourcis, car un report de l'API (limite de débit, traitement concurrent, panne passagère, redémarrage) coûtait au moins 2 minutes avec ceux par défaut : 5 s, 15 s, 30 s, 1, 2, 5, 10, 15 et 30 minutes, puis 1 h, 2 h et 24 h pour `local` ; 30 s, 1, 2, 5, 10, 15 et 30 minutes, puis 1 h, 2 h et 24 h pour `remote`, qui ne descend pas sous 30 s pour ne pas marteler TEM ni les serveurs qui pratiquent la liste grise. Dans les deux files, la dernière tentative a lieu environ 28 heures après l'arrivée, comme avec les intervalles par défaut. Le test de bout en bout arrête l'API pendant 3 s juste après l'acceptation d'un message et vérifie qu'il est relayé moins d'une minute plus tard, pour un alias comme pour un domaine personnalisé. Les files `dsn` et `report` gardent leur expiration au nombre de tentatives. Cette ligne est la dernière du plan : si elle échouait (planning renommé dans une future version de Stalwart), les réglages précédents seraient déjà appliqués. Pour vérifier :

```bash
docker compose --env-file mail.env --profile outils run --rm -T cli query MtaDeliverySchedule --json
```

Un message remis est effacé de la file, mais RocksDB peut en garder les octets dans ses fichiers jusqu'à leur prochain compactage, qu'aucun réglage du plan ne déclenche ; les sauvegardes du volume, chiffrées avec `age`, peuvent donc contenir un message déjà remis. La durée maximale de la file borne seulement les messages qui attendent encore.

**Avis et rapports.** Stalwart n'envoie aucun rapport à des tiers : rapports d'échec DMARC, SPF et DKIM (qui reprendraient l'adresse d'alias, l'objet, les en-têtes et l'IP de l'expéditeur d'un message reçu) et rapports agrégés DMARC et TLS sont désactivés dans `plan.ndjson` (`DmarcReportSettings`, `SpfReportSettings`, `DkimReportSettings`, `TlsReportSettings`). La première règle de la route sortante envoie de plus vers la livraison locale, qui les écarte, tout avis de non-remise et tout rapport adressé à un domaine qui n'est pas un domaine de Stalwart : un message reçu sur le port 25 que l'API refuse ou diffère au-delà de 24 h ne fait jamais partir d'avis vers son expéditeur d'enveloppe, peut-être usurpé. Les avis destinés aux enveloppes de Veilix (`bounces+…`, `direct+…`, domaines d'alias et du service, tous locaux) suivent leur route normale vers la réception interne : c'est ainsi que l'API apprend un refus du relais. Le filtre anti-spam ne garde aucun échantillon d'apprentissage (apprentissage automatique désactivé, échantillons gardés un jour au plus), ne conserve pas les rapports DMARC et TLS reçus, garde l'historique de remise un jour au plus, n'interroge aucun raccourcisseur d'adresses et ne lit pas les QR codes. Les adresses IP que Stalwart bannit (balayage de ports, connexions abusives, mots de passe refusés) sont gardées 30 jours au plus (`Security` dans `plan.ndjson`) ; un bannissement prononcé avant ce réglage n'a pas de fin et se retire à la main. Ses listes de blocage (DNSBL) restent consultées par DNS pour l'IP et les domaines de l'expéditeur et des liens, mais pour une seule adresse e-mail et une seule URL par message au plus (Stalwart n'accepte pas zéro).

**Mémoire de Stalwart.** Stalwart tient en mémoire les messages en cours de réception. `apply.sh` fixe `maxBufferedMemory` au quart de `MEM_STALWART` (128 Mio pour 512 Mio) : au-delà, une nouvelle commande `MAIL` reçoit `452 4.3.1` et l'expéditeur réessaie plus tard. Mesuré sur Stalwart 1.2.4 : sans ce plafond, 14 envois inachevés de 38 Mio depuis une seule adresse faisaient monter Stalwart à 700 Mio ; avec lui, deux envois de cette taille sont admis à la fois et la mémoire reste sous 300 Mio. Après un changement de `MEM_STALWART`, relancez `./apply.sh`.

**Plafond de la file.** `plan.ndjson` (`MtaQueueQuota`) limite la file à 20 000 messages et 5 Gio au total, en deux parts séparées : 16 000 messages et 4 Gio pour ce qui arrive de l'extérieur, 4 000 messages et 1 Gio pour ce que l'API envoie vers l'extérieur. Un afflux venu de l'extérieur n'empêche donc pas l'envoi des codes de connexion et des avis. L'adresse postmaster a en plus sa limite propre (500 messages, 200 Mio). Si l'API est arrêtée longtemps, un afflux ne remplit pas le disque. Au-delà, Stalwart répond `452 4.3.1` et l'expéditeur réessaie plus tard. `reconcile` supprime toute règle absente du plan : gardez les trois. Les deux parts se reconnaissent au domaine de l'expéditeur et du destinataire : vérifié sur Stalwart 1.4.0, `local_port` et `authenticated_as` y sont refusées, et `source`, `received_via_port` et `received_from_ip` y sont acceptées mais toujours vides.

**REQUIRETLS.** Le serveur n'annonce pas cette extension (`MtaExtensions`, `requireTls` faux). La remise à l'API se fait sans TLS sur le réseau interne ; depuis la version 1.4.0, Stalwart accepterait un message qui exige TLS de bout en bout, puis ne le remettrait pas, sans prévenir l'expéditeur. Sans l'annonce, `MAIL` avec `REQUIRETLS` est refusé en `501` : l'expéditeur le sait tout de suite.

**Capacité de la réception interne.** Un message est entièrement tenu en mémoire : les données SMTP dans un seul tampon, puis l'analyse MIME et le message relayé. Mesuré dans le conteneur de l'API, l'analyse coûte jusqu'à 11 octets par octet reçu (texte 8 bits) plus environ 50 octets par ligne : un texte 8 bits de 40 Mio en lignes de 40 caractères monte à 510 Mio au-dessus de l'API au repos (70 Mio), et 30 Mio de lignes d'un caractère suffisaient à faire tuer l'API, faute de mémoire, à 768 Mio. La réception estime donc chaque message à 11 octets par octet plus 64 octets par ligne et n'admet pas plus de `STALWART_INBOUND_MEMORY_MB` (480 par défaut) d'estimation en cours : d'abord à `MAIL`, sur la taille annoncée (`SIZE`, sinon 41 Mio), puis à la fin de `DATA`, sur la taille et le nombre de lignes réels. Au-delà, elle répond `452` et Stalwart réessaie plus tard. Un message seul est toujours admis, sauf si son estimation dépasse à elle seule ce budget. Ce cas, Stalwart le refuse lui-même à la fin de `DATA` (`552 5.3.4`, script Sieve `limite-reception` de `plan.ndjson`) : c'est le serveur de l'expéditeur qui le prévient, et aucun avis de non-remise ne part de Veilix vers une adresse d'enveloppe peut-être usurpée. Le script majore l'estimation de l'API : 11 octets par octet du message (un octet 8 bits invalide en UTF-8 en compte 3), 64 par espace, tabulation, retour chariot ou saut de ligne, plus 256 Kio pour les en-têtes ajoutés par Stalwart, comparés à `INBOUND_MEMORY_MB_PROD` ou, si un destinataire relève de staging, à `INBOUND_MEMORY_MB_STAGING` (`mail.env`). Ces deux valeurs doivent être égales au `STALWART_INBOUND_MEMORY_MB` de la pile correspondante, ou plus petites. Chaque fin de ligne compte ainsi au moins autant que pour l'API, qu'elle soit `CRLF`, un saut de ligne seul (`LF`) ou un retour chariot seul (`CR`) : Stalwart transmet les fins de ligne telles quelles, et l'analyseur de l'API voit une ligne à chacune. Un message de 18 Mio fait de lignes terminées par `LF` seul (9,2 millions de lignes) est donc refusé en `552`, alors qu'il passait avec 32 octets par espace et faisait dépasser 768 Mio à l'API. Compter exactement les lignes dans Sieve n'est pas possible : la fonction `lines` fait tuer Stalwart, faute de mémoire, sur 30 Mio de lignes courtes. Avec 480 Mio, un message de 36 Mio portant une pièce jointe en base64 passe, la limite se situant vers 37,9 Mio (environ 480 Mio estimés) ; un texte en clair riche en espaces passe jusqu'à 20 Mio environ, et peut être refusé au-delà alors que l'API l'aurait accepté ; un texte 8 bits de 40 Mio en lignes courtes, ou 30 Mio de lignes d'un caractère, sont refusés. L'image fixe `MALLOC_MMAP_THRESHOLD_=131072` : sans ce réglage, glibc ne rendait pas la mémoire des gros messages et une série de messages de 6 à 40 Mio finissait par dépasser 768 Mio. Avec lui, le pic mesuré sur cette série, messages simultanés compris, est de 620 Mio pour `MEM_API=768m`. Rien ne passe par `/tmp` (tmpfs de 128 Mio). Avec `MEM_API=320m`, mettez `STALWART_INBOUND_MEMORY_MB=120` : pic mesuré de 204 Mio, messages jusqu'à 9 Mio environ (texte 8 bits) ; au-delà, refus en `552`.

**Messages entre alias.** Un message envoyé par une pile (port 587) à un alias de l'autre pile, ou de la même, n'a pas d'`Authentication-Results` de Stalwart : il est transféré comme non vérifié, même si l'expéditeur affiché est un alias Veilix. Faire confiance aux envois authentifiés permettrait à une pile compromise de se faire passer, auprès de l'autre, pour n'importe quel expéditeur ; ce cas reste donc volontairement non vérifié. Un `Authentication-Results` glissé dans un tel message n'est pas cru.

**Envoi et DMARC strict.** `alias.veilix.fr` publie `p=reject; adkim=s; aspf=s`. L'API envoie en SMTP authentifié sur le port 587 de son réseau interne ; Stalwart signe en DKIM avec `d=alias.veilix.fr` (le domaine exact de l'expéditeur : alignement strict) et l'enveloppe est `bounces+<jeton>@alias.veilix.fr` (alignement SPF strict), puis le message part par le relais Scaleway TEM sur le port 587, STARTTLS obligatoire. Le jeton porte le jour d'émission et un HMAC de ce jour, de l'adresse d'expéditeur (l'alias, ou l'adresse de réponse `reply+` d'un transfert) et du destinataire : un avis de non-remise revient au port 25, passe par la réception interne, et n'est pris en compte que si le jeton correspond au destinataire en échec et a moins de `VERP_TOKEN_DAYS` jours (30 par défaut). Les jetons de l'ancien format, sans date, restent acceptés jusqu'à `VERP_LEGACY_ACCEPTED_UNTIL` (15 février 2027 par défaut) pour les messages partis avant la mise à jour, puis sont ignorés. Les adresses de réponse `reply+` n'expirent pas.

**Envoi direct.** Certains messages ne passent pas par TEM : l'API les confie à Stalwart avec l'enveloppe `direct+<jeton>@<domaine d'alias>` (ou `@SYSTEM_DOMAIN` pour un courriel du service), que la route `direct` de `plan.ndjson` remet elle-même aux serveurs MX du destinataire, en IPv4 depuis `49.13.14.239`. Le SPF des domaines d'envoi doit donc contenir `ip4:49.13.14.239` en plus de `include:_spf.tem.scaleway.com`. Sont envoyés en direct :

- les messages vers une boîte grand public de Microsoft : domaine du destinataire dans `DIRECT_RECIPIENT_DOMAINS` (par défaut `outlook.com`, `hotmail.*`, `live.*`, `msn.com`, `windowslive.com` et leurs variantes nationales ; liste séparée par des virgules, qui remplace la liste par défaut), ou MX du destinataire se terminant par un suffixe de `DIRECT_RECIPIENT_MX_SUFFIXES` (par défaut `olc.protection.outlook.com`, ce qui couvre les domaines personnels hébergés par Outlook.com). Le MX est lu une fois par heure et par domaine ; en cas d'échec de la lecture, le message passe par TEM. Une valeur vide désactive le critère correspondant ;
- les messages dont une partie a un type que TEM refuse (seuls les types de `RELAY_TYPES`, dans `relay_service.py`, passent par TEM) ;
- les réponses envoyées depuis un domaine personnalisé (signées par l'API pour ce domaine) ;
- les messages que TEM refuse à cause de leur format (bascule automatique, ci-dessous).

Les courriels du service (`noreply@SYSTEM_DOMAIN`) passent toujours par TEM, sauf vers un destinataire servi en direct.

`DIRECT_SEND_LIMIT_PER_HOUR` (300 par défaut) plafonne l'envoi direct pour l'ensemble de la pile, toutes causes confondues, sur une heure glissante : au-delà, le message est différé (`4xx` côté réception, Stalwart réessaie) au lieu d'être envoyé, pour ne pas abîmer la réputation de l'IP du serveur en cas d'abus. Ce plafond est partagé pour qu'un expéditeur insistant ne bloque pas les autres : 30 % servent aux premiers messages de l'heure (3 par alias et par boîte de destination), 50 % au reste (30 par alias et 60 par boîte, premiers messages compris), et les courriels du service ont leur propre part de 20 % : au-delà, ils passent par TEM au lieu d'attendre. Les messages signés pour un domaine personnalisé ne comptent pas dans ce plafond : ils ont le leur, en plus, égal à la moitié de la limite (150 par heure) et partagé par compte, quel que soit son nombre de domaines. Un tiers sert aux premiers messages de l'heure (3 par compte), le reste est limité à 75 messages par compte et par heure pleine. Un compte très actif ne retarde donc pas les premiers messages des autres.

**Message abandonné.** Un message dont le traitement interrompt l'API trois fois de suite n'est plus essayé, pour ne pas l'arrêter en boucle. Le titulaire de l'alias reçoit alors l'avis de message non remis, dans la limite quotidienne de ces avis, sauf si l'expéditeur est bloqué, si l'alias est désactivé ou si l'adresse, reçue par un catch-all, n'a pas encore d'alias ; l'expéditeur, dont l'adresse peut être usurpée, n'est pas prévenu.

**Bascule automatique et copies de secours.** Avant de confier un message à TEM, l'API en garde une copie chiffrée avec la clé de service (`seal_service_bytes`, liée à son identifiant), dans la table `relay_copies`, sous une empreinte HMAC du `Message-ID` et du destinataire. Si TEM refuse ensuite le message pour son format (avis de non-remise `5.6.x` émis par notre propre Stalwart, revenu par `bounces+<jeton>`), l'API retrouve la copie et la renvoie par l'envoi direct, sans prévenir le titulaire ; sans copie, ou si l'envoi direct la refuse définitivement, le titulaire reçoit un avis indiquant que le message n'a pas pu être remis. Une copie expire au bout de 10 minutes (`COPY_LIFETIME`) et une tâche de l'API efface les copies expirées toutes les minutes ; elle est aussi effacée dès que l'avis de remise de Stalwart, vérifié par son jeton, confirme que TEM a pris le message, dès son renvoi, ou si l'envoi à TEM échoue tout de suite. Les sauvegardes et la copie faite avant une migration n'en contiennent aucune (voir « Contenu » plus haut). Les pages Transparence et Confidentialité du site décrivent ce fonctionnement : à tenir à jour si ces durées changent.

**Avis de remise réussie.** L'effacement à la remise repose sur l'extension SMTP DSN (RFC 3461). `plan.ndjson` l'annonce sur le port 587 seulement (`MtaExtensions`, `dsn` vrai pour `local_port == 587`) : c'est l'EHLO, avant `AUTH`, qui décide, et la règle par défaut de Stalwart (`!is_empty(authenticated_as)`) ne l'annoncerait donc jamais à l'API. Quand l'EHLO annonce `DSN`, l'API demande pour chaque message confié à TEM `NOTIFY=SUCCESS,DELAY,FAILURE` et `RET=HDRS` ; sinon, elle envoie sans ces options, sans erreur, et la copie attend son expiration (10 minutes). Une fois le message accepté par le relais, Stalwart adresse son avis (`Action: relayed`, ou `delivered` s'il vient du serveur final) à `bounces+<jeton>@<domaine d'alias>`. Ce domaine est un domaine de Stalwart : la première règle de `MtaOutboundStrategy` (avis et rapports vers un domaine extérieur) ne le retient pas, et l'avis suit la route `inbound-<pile>` vers la réception interne, qui vérifie le jeton et efface la copie. Le port 25 n'annonce pas l'extension : un expéditeur extérieur ne peut pas demander à Veilix un avis de remise, qui partirait vers une enveloppe peut-être usurpée. Pour vérifier depuis l'API de la pile (réponse attendue : `True`) :

```bash
cd /opt/veilix/deploy/app && docker compose --env-file prod.env exec -T api python -c "import smtplib; s = smtplib.SMTP('stalwart', 587, local_hostname='veilix-api', timeout=10); s.ehlo('veilix-api'); print(s.has_extn('dsn')); s.quit()"
```

`False` signifie que le plan en place sur le serveur précède cette ligne (ajoutée le 18 décembre 2026) : relancez `./apply.sh` dans `deploy/mail`, qui redémarre Stalwart. Le test de bout en bout (section 8) contrôle l'annonce sur les deux ports, puis soumet un message avec `NOTIFY=SUCCESS` et vérifie que l'avis revient à l'API et efface la copie.

**Adresse postmaster.** `postmaster@MAIL_HOSTNAME` est une vraie boîte de Stalwart, hors de l'API : c'est l'adresse de confiance de Microsoft SNDS, qui y envoie ses liens d'autorisation et de renouvellement. La route la garde en local et le hook de réception l'ignore ; toute autre adresse de ce domaine est refusée en 550. Elle est bornée pour ne pas remplir le disque : 10 messages par heure et par adresse IP, 60 en tout, 5 Mio par message, 1 Gio de boîte, 200 Mio en file d'attente. Au-delà, l'expéditeur reçoit un refus temporaire et réessaie : videz la boîte si elle approche de 1 Gio. Toutes les heures, `veilix-postmaster.timer` lance `host/postmaster.sh`, qui déclenche l'alerte (`veilix-alerte@`) dès que la boîte atteint la moitié de sa limite, ou si son remplissage est illisible. Rien n'est effacé automatiquement. Installation :

```bash
sudo install -m 644 /opt/veilix/deploy/host/veilix-postmaster.service /opt/veilix/deploy/host/veilix-postmaster.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-postmaster.timer
```

**Adresses de service du domaine d'alias.** `abuse@` et `postmaster@` du domaine d'alias sont transmises, message d'origine en pièce jointe, à `ROLE_MAILBOX` (par exemple `ROLE_MAILBOX=postmaster@MAIL_HOSTNAME` dans `app/prod.env`), 50 messages par jour et par adresse au plus, dont 10 par adresse IP d'envoi (en IPv6 : 10 par réseau /64 et 20 par réseau /48). Au-delà, l'expéditeur est refusé dès l'annonce du destinataire (`452`), sans rien laisser dans la file. L'original est coupé après 1 Mio. Sans `ROLE_MAILBOX`, elles sont refusées en 550 avec l'adresse du support.

**Plaintes.** TEM ne transmet aucune plainte de destinataire (pas de boucle de rétroaction) : ses webhooks, en bêta, passent par Topics and Events et ne signalent que remises, rebonds et blocages. Aucune route n'est donc branchée : aucune plainte n'est traitée automatiquement. Seule source, pour les messages partis directement de notre adresse IP : le programme JMRP de Microsoft (Outlook, Hotmail), qui envoie ses signalements à `postmaster@MAIL_HOSTNAME`, une boîte lue à la main.

**Certificat de `mx.veilix.fr`.** Stalwart obtient le sien auprès de Let's Encrypt (défi HTTP-01) : Caddy transmet seulement `http://mx.veilix.fr/.well-known/acme-challenge/` à `127.0.0.1:8080` (`edge/sites/mail.caddy`). Réutiliser le certificat de Caddy aurait demandé de lire ses clés privées, propriété de `root`, depuis un autre conteneur, et de recharger Stalwart à chaque renouvellement.

### Installer

Les piles `prod` et `staging` doivent tourner avec la version du dépôt qui crée `veilix-prod-mail` et `veilix-staging-mail` :

```bash
cd /opt/veilix/deploy/app && docker compose --env-file staging.env up -d && docker compose --env-file prod.env up -d
```

Les variables de Stalwart (ignorées par git, droits `600`) :

```bash
cd /opt/veilix/deploy/mail && cp env.example mail.env && chmod 600 mail.env
```

Renseignez `STALWART_ADMIN_PASSWORD`, `INBOUND_SECRET_PROD`, `INBOUND_SECRET_STAGING`, `SMTP_PASSWORD_PROD`, `SMTP_PASSWORD_STAGING` et `POSTMASTER_PASSWORD` avec des valeurs tirées au hasard (`openssl rand -hex 32` pour chacune) ; en `staging` comme en `production`, l'API refuse de démarrer si `STALWART_SMTP_PASSWORD` ou `STALWART_INBOUND_SECRET` compte moins de 32 caractères, comme `STRIPE_WEBHOOK_SECRET` et `STATS_API_TOKEN` lorsqu'ils sont renseignés, puis les accès TEM de chaque environnement : `RELAY_USER_*` est l'identifiant du projet Scaleway, `RELAY_PASSWORD_*` la clé secrète d'une clé d'API limitée à TEM. `PROD_INBOUND_HOST`, `STAGING_INBOUND_HOST` et `INBOUND_PORT` gardent leurs valeurs d'exemple (`veilix-prod-api`, `veilix-staging-api`, `2525`) ; `INBOUND_MEMORY_MB_PROD` et `INBOUND_MEMORY_MB_STAGING` reprennent le `STALWART_INBOUND_MEMORY_MB` de chaque pile (480 et 120 dans l'exemple). Laissez `ACME=false` pour le premier lancement. Puis :

```bash
./apply.sh
```

Le script démarre Stalwart, applique `plan.ndjson` (avec `plan-tls.ndjson` si `ACME=true`) par la CLI de Stalwart, puis le redémarre et relit chaque réglage modifié par le plan (`update`) : il échoue en nommant le réglage si Stalwart ne reflète pas la valeur du plan, et sans redémarrer Stalwart si la CLI refuse une ligne (les lignes précédentes restent appliquées). Il se relance sans risque après chaque modification de `mail.env` ou du plan. Avant tout appel à Docker, il refuse un mot de passe de moins de 32 caractères (`STALWART_ADMIN_PASSWORD`, `SMTP_PASSWORD_*`, comme l'API pour `STALWART_SMTP_PASSWORD`), un `MEM_STALWART` illisible ou inférieur à 256 Mio, et `RELAY_STARTTLS=optional` ou `RELAY_INVALID_CERTS=true` : ces valeurs ne sont admises qu'avec `MAIL_TEST=true`, réservé au test de bout en bout. Après une modification de `plan.ndjson`, relancez `./apply.sh` : les réglages ne s'appliquent qu'ainsi.

Certificat : activez le site de Caddy, puis renseignez dans `mail.env` `ACME_CONTACT` (adresse de contact du compte Let's Encrypt, de préférence une adresse de rôle) et `ACME=true`, et relancez `./apply.sh` :

```bash
cp /opt/veilix/deploy/edge/sites/mail.caddy /opt/veilix/deploy/edge/sites-enabled/ && docker exec veilix-edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile
```

Pare-feu : autorisez le port 25 en TCP entrant dans la console Hetzner, puis rechargez le pare-feu local. Ce dernier ne voit pas les ports publiés par Docker (section 9) : la console Hetzner reste la vraie barrière.

```bash
sudo systemctl restart veilix-firewall
```

Clé DKIM à publier (une par domaine ; ne publiez que la ligne `._domainkey`, pas le reste de la zone proposée) :

```bash
docker compose --env-file mail.env --profile outils run --rm -T cli query Domain --json --where name=alias.staging.veilix.fr --fields dnsZoneFile
```

Sauvegarde : ajoutez le volume de Stalwart (clés DKIM, file d'attente) à `BACKUP_PATHS` dans `backup/backup.env` :

```bash
BACKUP_PATHS=stalwart=/var/lib/docker/volumes/veilix-mail_data/_data@veilix-mail-stalwart-1
```

Stalwart est figé (`docker pause`) le temps de la copie, qui est donc cohérente : les connexions SMTP en cours attendent quelques secondes, rien n'est perdu. Sans `@conteneur`, un fichier modifié pendant la copie n'empêche plus l'envoi de l'archive (avertissement dans le journal), mais la copie peut être incohérente. Si une restauration de ce volume échouait, Stalwart repart d'un volume vide, avec de nouvelles clés DKIM à republier (`./apply.sh`, puis la commande ci-dessus) ; seuls les messages en attente à cet instant seraient perdus.

### DNS d'un domaine d'alias

Pour `alias.staging.veilix.fr` d'abord, puis `alias.veilix.fr`. `mx.veilix.fr` a déjà son A et son PTR ; ne lui donnez **pas** d'AAAA : Docker ne publie le port 25 qu'en IPv4.

| Nom | Type | Valeur |
| --- | --- | --- |
| `alias.staging.veilix.fr` | MX | `10 mx.veilix.fr.` |
| `alias.staging.veilix.fr` | TXT | `v=spf1 include:<SPF indiqué par TEM> -all` |
| `<sélecteur>._domainkey.alias.staging.veilix.fr` | TXT | clé DKIM de Stalwart (commande ci-dessus) |
| `<sélecteur TEM>._domainkey.alias.staging.veilix.fr` | TXT | clé DKIM indiquée par la console TEM |
| `_dmarc.alias.staging.veilix.fr` | TXT | `v=DMARC1; p=none; adkim=s; aspf=s; rua=mailto:<adresse des rapports>` |

Pour `alias.veilix.fr`, mêmes enregistrements, DMARC inchangé (`p=reject; adkim=s; aspf=s`).

Domaine des courriels du service (`notifications.staging.veilix.fr`, puis `notifications.veilix.fr`) : mêmes enregistrements MX, SPF, DKIM de Stalwart (même commande, `--where name=<domaine>`) et DKIM de TEM. DMARC d'abord en `p=none; adkim=s; aspf=s`, puis `p=reject; adkim=s; aspf=s` une fois les premiers envois vérifiés (`dkim=pass`, `spf=pass` et `dmarc=pass` dans les en-têtes reçus). Publiez SPF et DKIM **avant** de changer le MX.

**Échéances.** Une politique laissée en `p=none` permet d'envoyer au nom du domaine sans être rejeté. Notez la date de chaque étape à côté de ce tableau, dans votre suivi :

| Étape | Condition | Au plus tard | Vérification |
| --- | --- | --- | --- |
| `notifications.veilix.fr` en `p=reject; adkim=s; aspf=s` | premiers envois avec `dmarc=pass` | 14 jours après le premier envoi | `dig +short TXT _dmarc.notifications.veilix.fr` |
| `veilix.fr` en `p=reject` (et SPF en `-all`) | tous les envois légitimes de `veilix.fr` alignés (rapports DMARC agrégés) | 30 jours après la mise en place des rapports | `dig +short TXT _dmarc.veilix.fr` et `dig +short TXT veilix.fr` |
| `alias.staging.veilix.fr` et `notifications.staging.veilix.fr` en `p=reject` | envois de staging vérifiés | 14 jours après le premier envoi | `dig +short TXT _dmarc.alias.staging.veilix.fr` |
| MTA-STS en `mode: testing` pour `alias.veilix.fr` | certificat de `mx.veilix.fr` en place (`ACME=true`) | 7 jours après le certificat | `curl -s https://mta-sts.alias.veilix.fr/.well-known/mta-sts.txt` et `dig +short TXT _mta-sts.alias.veilix.fr` |
| MTA-STS en `mode: enforce` | 4 semaines de rapports TLS sans échec | 6 semaines après `testing` | même commande, `mode: enforce` attendu |

### MTA-STS et TLS-RPT (préparés, désactivés)

Sans MTA-STS, un attaquant placé sur le chemin peut retirer `STARTTLS` de la réponse de `mx.veilix.fr` et obtenir la remise en clair. Le `Caddyfile` contient la politique (`mode: testing`, `mx: mx.veilix.fr`, `max_age: 86400`), servie à `https://mta-sts.<domaine>/.well-known/mta-sts.txt` pour les noms de `MTA_STS_SITES` seulement. Variable absente : seul le nom réservé `mta-sts.invalid` est déclaré, en HTTP, et Caddy ne demande aucun certificat.

Prérequis : Stalwart présente un certificat valable pour `mx.veilix.fr` sur le port 25 (`ACME=true`, plus haut). Puis, pour `alias.veilix.fr` (même chose pour `alias.staging.veilix.fr`) :

1. Créer les enregistrements du site de la politique, puis attendre leur propagation :

| Nom | Type | Valeur |
| --- | --- | --- |
| `mta-sts.alias.veilix.fr` | A | IPv4 du serveur (celle de `api.veilix.fr`) |
| `mta-sts.alias.veilix.fr` | AAAA | IPv6 du serveur (servi par Caddy, pas par Stalwart) |

2. Déclarer les sites dans `edge/.env`, puis recréer Caddy, qui obtient les certificats :

```bash
cd /opt/veilix/deploy/edge && printf 'MTA_STS_SITES=mta-sts.alias.veilix.fr, mta-sts.alias.staging.veilix.fr\n' >> .env && docker compose up -d
```

```bash
curl -s https://mta-sts.alias.veilix.fr/.well-known/mta-sts.txt
```

3. Publier la politique et l'adresse des rapports TLS :

| Nom | Type | Valeur |
| --- | --- | --- |
| `_mta-sts.alias.veilix.fr` | TXT | `v=STSv1; id=20261214T000000` |
| `_smtp._tls.alias.veilix.fr` | TXT | `v=TLSRPTv1; rua=mailto:<adresse des rapports>` |

L'`id` (20 caractères alphanumériques au plus) change à chaque modification de la politique, sinon les serveurs gardent l'ancienne jusqu'à `max_age`. Après quelques semaines de rapports TLS sans échec, passer à `mode: enforce` et `max_age: 604800` dans le `Caddyfile`, recharger Caddy, puis changer l'`id`. Les domaines personnalisés des clients publient leur propre politique : elle n'est pas servie ici. DANE (enregistrement TLSA) demanderait DNSSEC sur `veilix.fr` : non préparé.

### Basculer une pile

Dans `staging.env` (pour la production : `prod.env`, domaine `alias.veilix.fr`, secrets `*_PROD`) :

```bash
REPLY_DOMAIN=alias.staging.veilix.fr
STALWART_SMTP_USER=bounces@alias.staging.veilix.fr
STALWART_SMTP_PASSWORD=<SMTP_PASSWORD_STAGING de mail.env>
STALWART_INBOUND_SECRET=<INBOUND_SECRET_STAGING de mail.env>
STALWART_AUTHSERV_ID=mx.veilix.fr
BOUNCE_ADDRESS=bounces@alias.staging.veilix.fr
SYSTEM_DOMAIN=notifications.staging.veilix.fr
```

```bash
cd /opt/veilix/deploy/app && docker compose --env-file staging.env up -d api
```

`STALWART_INBOUND_HOST` est fixé par `compose.yml` (`<pile>-api`, l'alias de l'API sur son réseau de messagerie) : l'API n'écoute le port 2525 que sur ce réseau.

`SYSTEM_DOMAIN` est le domaine des courriels du service (confirmations, rapports, avis) : `Veilix <noreply@SYSTEM_DOMAIN>`, enveloppe `bounces+<jeton>@SYSTEM_DOMAIN`. Les transferts et les réponses restent sur `DOMAIN`. Les deux domaines ont ainsi chacun leur réputation : si celle des transferts baissait chez un fournisseur, les courriels de compte continueraient d'arriver. Sans `SYSTEM_DOMAIN`, ces courriels partent de `DOMAIN` comme avant. Le domaine doit être déclaré dans `mail.env` (`PROD_SYSTEM_DOMAIN`, `STAGING_SYSTEM_DOMAIN`, celui du staging sous `STAGING_ZONE`), vérifié dans la console TEM du même projet que la pile, et publié dans le DNS (tableau ci-dessous) avant d'être activé.

Avec `APP_ENV` à `staging` ou `production`, l'API refuse de démarrer si une de ces valeurs manque, si le secret de réception fait moins de 32 caractères ou si `BOUNCE_ADDRESS` et `REPLY_DOMAIN` ne sont pas dans `DOMAIN`. Changez ensuite le MX du domaine.

### Domaines personnalisés et catch-all

Stalwart accepte le port 25 pour tout destinataire, puis demande à l'API de la pile concernée (`/email/inbound/stalwart/rcpt`, protégé par le secret de réception et masqué par Caddy) si l'adresse existe : alias connu, adresse technique (`reply+`, `bounces+`, `direct+`, `postmaster`) ou catch-all actif. Sinon il répond `550 5.1.1` (adresse inconnue) ou `550 5.7.1` (domaine qui n'est pas un domaine client vérifié). Si l'API ne répond pas, il répond `451` et l'expéditeur réessaie. Les destinataires de `STAGING_DOMAIN` et de `*.STAGING_ZONE` sont confiés au staging, tous les autres à la production.

Le client publie trois enregistrements : le TXT `_veilix.<domaine>`, le MX vers `CUSTOM_DOMAINS_MX_HOST` (par défaut `STALWART_AUTHSERV_ID`) et la clé DKIM `veilix._domainkey.<domaine>`, générée par l'API et chiffrée en base avec la clé de service. Les messages envoyés depuis un domaine client sont signés par l'API pour ce domaine, partent avec l'enveloppe `direct+…@<domaine d'alias>` et sont remis directement par Stalwart (route `direct`, IPv4), car le relais sortant refuse un `From` d'un autre domaine que l'enveloppe. Le SPF du domaine d'alias doit donc autoriser l'IP du serveur (`ip4:…`).

Le catch-all ne crée un alias que pour un expéditeur authentifié (DMARC). Il est plafonné à `CATCH_ALL_CREATIONS_PER_DOMAIN_DAY` créations par jour et par domaine client (200 par défaut), dont au plus `CATCH_ALL_CREATIONS_PER_SENDER_DAY` (10 par défaut) pour un même domaine expéditeur (domaine enregistrable, par exemple `exemple.org` pour `news.exemple.org`), et à `CATCH_ALL_MAX_ALIASES_PER_KEY` alias au total (2 000). Au-delà, le message vers une nouvelle adresse est ignoré ; les alias déjà créés continuent de recevoir.

Pour essayer sur le staging, `CUSTOM_DOMAINS_TEST_ZONE=staging.veilix.fr` dans `staging.env` autorise un domaine de test comme `essai.staging.veilix.fr` (refusé en production). Activez ensuite `CUSTOM_DOMAINS_ENABLED=true` dans le fichier de la pile.

Vérifications : un message envoyé depuis Gmail vers un alias arrive en boîte de réception avec un expéditeur réécrit ; la réponse depuis l'alias arrive avec `dkim=pass header.d=alias.…` et `dmarc=pass` ; un envoi vers une adresse inexistante met la destination en attente ; `journalctl CONTAINER_NAME=veilix-mail-stalwart-1` ne contient aucune adresse ni IP ; depuis l'extérieur, `nc -z mx.veilix.fr 8080` échoue.

### Mesurer le délai de transfert

L'API garde en mémoire, pour les 1000 derniers messages reçus de Stalwart, trois durées et rien d'autre : l'attente avant l'API (de l'horodatage du `Received` ajouté par Stalwart à la prise en charge par l'API, en secondes), le traitement par l'API (de la lecture du message à la remise à Stalwart, en millisecondes, messages différés exclus) et la remise à Stalwart (session SMTP du port 587, en millisecondes). Aucune adresse, aucun objet, aucun identifiant ni aucune heure n'est conservé, rien n'est écrit sur disque, et les mesures repartent de zéro à chaque redémarrage. Le résumé (nombre de mesures, médiane, 90e et 99e centiles, maximum) se lit avec le jeton de statistiques :

```bash
curl -fsS -H "Authorization: Bearer $STATS_API_TOKEN" https://api.veilix.fr/stats/delivery
```

La suite du trajet se lit chez TEM : l'API Scaleway (`GET /transactional-email/v1alpha1/regions/fr-par/emails`) donne pour chaque envoi l'heure d'acceptation (`created_at`) et celle de chaque tentative (`last_tries[].tried_at`). Un écart de plusieurs minutes sans nouvel essai signale le freinage de TEM : nouveau domaine, volume inhabituel ou IP partagée sous pression.

La clé de données d'un compte est déchiffrée par le gestionnaire de clés au premier message après 5 minutes d'inactivité (`DEK_CACHE_SECONDS`). L'API garde ouverte jusqu'à 30 s sa connexion HTTPS vers ce gestionnaire : un même message n'ouvre qu'une connexion pour la clé du compte et la clé de service de la copie de secours. Une connexion fermée par le gestionnaire entre deux appels est rouverte une fois ; un délai dépassé ne l'est pas.

### Retour arrière

Il n'y a plus de second fournisseur : en cas de panne de Stalwart, les messages restent dans la file des serveurs expéditeurs (jusqu'à 5 jours en général) le temps de rétablir le service. Arrêter Stalwart sans supprimer son volume conserve les clés DKIM : `docker compose --env-file mail.env down`.


## 11. Réglages GitHub des workflows

Ces réglages se font dans les paramètres du dépôt GitHub ; les workflows fonctionnent avant qu'ils soient faits, mais sans la protection décrite.

**Secrets de l'agent SEO.** Les jobs de `agent-seo.yml` tournent dans l'environnement GitHub `agent-seo`. Dans *Settings > Environments*, créez-le (GitHub le crée sinon vide au premier passage), limitez *Deployment branches* à `main`, déplacez-y `ANTHROPIC_API_KEY`, `SEO_BRIEF_URL`, `SEO_BRIEF_TOKEN`, `TELEGRAM_BOT_TOKEN` et `TELEGRAM_CHAT_ID`, puis supprimez-les des secrets du dépôt : tant qu'ils y restent, un workflow modifié sur n'importe quelle branche peut les lire.

**Dates du sitemap.** `seo.yml` ne crée plus de branche ni de demande de fusion : sur chaque branche, il vérifie que les dates du sitemap sont à jour et échoue sinon. Les dates partent donc dans le même commit signé que la modification du site : avant de committer un changement de `veilix-frontend`, lancer `python3 .github/scripts/sitemap_dates.py` et ajouter `veilix-frontend/app/sitemap.ts` et `.github/sitemap-hashes.json` au commit. L'envoi des pages modifiées à IndexNow se fait depuis le serveur (section 9), pas depuis GitHub.

**CI des propositions automatiques.** Une branche ou une demande de fusion créée avec le `GITHUB_TOKEN` (agent SEO) ne déclenche aucun workflow : `tests.yml` et `frontend.yml` ne tournent pas avant la relecture. Pour qu'ils tournent, il faut une GitHub App propre au dépôt (droits *Contents* et *Pull requests* en écriture, installée sur ce seul dépôt), son identifiant en variable et sa clé privée en secret de l'environnement `agent-seo`, puis un jeton créé dans le job par `actions/create-github-app-token` (épinglé par empreinte) et utilisé à la place du `GITHUB_TOKEN` pour le `push` et la création de la demande de fusion. Rien de cela n'est en place. En attendant, fermer puis rouvrir la demande de fusion depuis l'interface lance la CI.
