# Déployer Veilix sur un VPS

Ce dossier contient tout ce qui fait tourner Veilix en production sur un seul serveur : un Caddy en frontal, une pile par environnement (`prod`, `staging`) et des sauvegardes chiffrées.

```
deploy/
├── edge/       Caddy : TLS, redirections, IP réelle des visiteurs, aucun journal d'accès
├── app/        pile API + site + PostgreSQL, utilisée pour prod et staging
├── backup/     sauvegarde chiffrée avec age vers une Storage Box, restauration
├── host/       réglages Docker, journald et minuteur systemd
└── tests/      test de sauvegarde et restauration
```

## Principes

- Caddy tourne en réseau hôte : il voit l'adresse réelle des visiteurs, en IPv4 comme en IPv6, et la transmet à l'API dans `X-Real-IP` en écrasant toute valeur envoyée par le client.
- Les piles n'exposent leurs ports que sur `127.0.0.1` : `prod` sur 3000 (site) et 8000 (API), `staging` sur 3001 et 8001. Chaque pile a son propre réseau et sa propre base.
- Aucun journal d'accès HTTP. Le journal d'erreurs de Caddy est filtré : ni adresse IP, ni URI, ni en-têtes de requête.
- Caddy refuse vers l'API les corps de plus de 41 Mio (2 Mio pour le JSON) avant qu'ils n'atteignent l'application.
- Aucun journal d'accès HTTP. Les journaux système et ceux des conteneurs passent par journald, conservés sur disque 7 jours au plus (256 Mo au maximum) : assez pour enquêter après un incident ou un redémarrage, sans historique au-delà. Ils ne contiennent aucune donnée de visiteur : pas de journal d'accès, journal d'erreurs de Caddy filtré, journal d'accès de l'API désactivé.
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
sudo apt update && sudo apt -y upgrade && sudo apt -y install unattended-upgrades age ca-certificates curl git
```

```bash
sudo dpkg-reconfigure -plow unattended-upgrades
```

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Docker, depuis le dépôt officiel :

```bash
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker veilix
```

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

N'activez pas `ufw` : Docker le contourne. Le pare-feu se règle dans la console Hetzner : en entrée, seulement 80 et 443 TCP et 443 UDP, plus 22 TCP **limité à votre adresse IP** le temps de l'installation. Retirez cette règle 22 une fois la section 9 appliquée (SSH n'écoute alors plus qu'en interne). Le port 25 reste fermé : la réception des e-mails passe par Mailgun.

Vérifications : `ssh root@<ip>` est refusé, `docker info | grep "Logging Driver"` affiche `journald`, `journalctl --disk-usage` répond et `/var/log/journal` existe (journal conservé 7 jours).

## 2. Lancer Caddy

```bash
cd /opt/veilix/deploy/edge && docker compose up -d
```

Les sites servis sont ceux copiés dans `edge/sites-enabled/`. Staging est privé : mot de passe demandé sur tout le site, en-tête `X-Robots-Tag: noindex` et `robots.txt` qui interdit tout. L'API de staging est servie sous `https://staging.veilix.fr/api`, derrière le même mot de passe. Créez d'abord le fichier des accès (ignoré par git) :

```bash
cd /opt/veilix/deploy/edge && umask 077 && printf 'veilix %s\n' "$(docker exec -i veilix-edge-caddy-1 caddy hash-password)" > auth/users
```

La commande lit le mot de passe au clavier. Caddy tourne sans le droit de lire les fichiers des autres utilisateurs : donnez-lui ce fichier.

```bash
sudo chown root:root /opt/veilix/deploy/edge/auth/users
```

Puis activez staging :

```bash
cp /opt/veilix/deploy/edge/sites/staging.caddy /opt/veilix/deploy/edge/sites-enabled/ && docker exec veilix-edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile
```

N'activez un site qu'une fois son DNS pointé vers le serveur : sinon Caddy échoue à obtenir le certificat et réessaie en boucle.

## 3. Lancer une pile

Chaque pile a son fichier de variables dans `app/` (ignoré par git, droits `600`). Partez de `env.example`.

```bash
cd /opt/veilix/deploy/app && cp env.example staging.env && chmod 600 staging.env
```

Pour **staging**, changez au minimum : `COMPOSE_PROJECT_NAME=veilix-staging`, `STACK_ENV_FILE=staging.env`, `APP_ENV=staging` et `KEK_PROVIDER=local` (staging garde les contrôles de production, mais sa clé maîtresse peut rester sur le serveur), `API_HOST=staging.veilix.fr/api`, `DOMAIN` et `REPLY_DOMAIN` à `alias.staging.veilix.fr` (domaine sans réception d'e-mails, pour ne jamais créer d'adresse de production), `API_PORT=8001`, `WEB_PORT=3001`, `FRONTEND_URL` et `CORS_ORIGINS` à `https://staging.veilix.fr`, `BETA_SCHEDULER_ENABLED=false`, `LAUNCH_NOTIFY_ENABLED=false`, des `ENCRYPTION_KEY`, `HMAC_SECRET` et `POSTGRES_PASSWORD` propres à staging, et des valeurs factices pour Mailgun (`MAILGUN_DOMAIN=staging.invalid`, `MAILGUN_API_KEY=staging-desactive`, `MAILGUN_SIGNING_KEY=staging-desactive`) : l'API démarre, mais tout envoi échoue, staging ne peut jamais écrire à de vrais utilisateurs. Sur un serveur à 4 Go, réduisez aussi les limites de mémoire de staging (`MEM_DB=256m`, `MEM_API=320m`, `MEM_WEB=256m`).

Pour **prod** : `prod.env`, `COMPOSE_PROJECT_NAME=veilix-prod`, `STACK_ENV_FILE=prod.env`, **les mêmes** `ENCRYPTION_KEY` et `HMAC_SECRET` que l'ancienne production, et la clé maîtresse chez Scaleway : `KEK_PROVIDER=scaleway`, `KEK_SCALEWAY_KEY_ID` et `KEK_SCALEWAY_SECRET_KEY`. Avec `APP_ENV=production`, l'API refuse de démarrer si la clé maîtresse est locale. Si la base vient d'une installation en clé locale, ré-enveloppez ensuite les clés de compte avec Scaleway :

```bash
docker compose --env-file prod.env exec api python -m scripts.chiffrement_par_compte --rewrap
```

L'API se connecte avec le compte `veilix_app`, propriétaire de la base mais sans aucun privilège d'administration : une faille dans l'API ne permet ni d'exécuter des commandes, ni de lire des fichiers du conteneur. `veilix` reste le superutilisateur, utilisable seulement depuis l'intérieur du conteneur (sauvegardes, maintenance). Renseignez `DB_APP_PASSWORD` (au moins 32 caractères alphanumériques), démarrez la base seule, créez le compte, puis lancez toute la pile :

```bash
docker compose --env-file staging.env up -d db
```

```bash
grep '^DB_APP_PASSWORD=' staging.env | cut -d= -f2- | ./db-roles.sh veilix-staging-db-1
```

```bash
docker compose --env-file staging.env up -d --build
```

Le script est idempotent : relancez-le après chaque restauration ou copie de base faite autrement qu'avec `copy-db.sh`.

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

La première renvoie `401`, la deuxième `"Veilix running"` après saisie du mot de passe, la troisième `404` une fois la production en place.

## 4. Copier une base

Lisez d'abord la version de l'ancienne base (adresse fournie par l'hébergeur) :

```bash
docker run --rm postgres:18-alpine psql "$ANCIENNE_DATABASE_URL" -tAc "SHOW server_version"
```

La pile utilise PostgreSQL 18 (image épinglée par empreinte dans `app/compose.yml`, que `copy-db.sh` et `restore.sh` reprennent). Si la version affichée est plus récente, remplacez l'image de `app/compose.yml` par la même version majeure, avec son empreinte (`docker buildx imagetools inspect postgres:<version>-alpine`), **avant** le premier démarrage de la pile.

Le script lit l'adresse de l'ancienne base sur l'entrée standard (elle n'apparaît ni dans l'historique ni dans la liste des processus de l'hôte : le mot de passe passe aux conteneurs par une variable d'environnement), copie la base dans le conteneur cible, puis compare le nombre de lignes de **toutes** les tables des deux côtés. Il échoue à la moindre différence. La copie transite en mémoire (`/dev/shm`) et est effacée à la fin.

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

## 6. Sauvegardes

Sur votre ordinateur, jamais sur le serveur :

```bash
age-keygen -o veilix-backup.key
```

Gardez ce fichier dans un gestionnaire de mots de passe et sur papier. Sur le serveur, seule la ligne `public key: age1…` sert :

```bash
cd /opt/veilix/deploy/backup && cp backup.env.example backup.env && chmod 600 backup.env
```

Renseignez `AGE_RECIPIENT`, `STORAGEBOX_TARGET` (`utilisateur@hôte:dossier`, port 23), `BACKUP_SOURCES` (`projet:service:base:utilisateur`, séparés par des espaces) et, si besoin, `BACKUP_PATHS` (`nom=/chemin/du/dossier`) et `HEARTBEAT_URL`. Utilisez un **sous-compte** de la Storage Box limité au dossier des sauvegardes : les identifiants du compte principal ne vont jamais sur le serveur.

Le service de sauvegarde tourne en `root` (il lit les bases par `docker exec` et écrit dans `/run`) : c'est donc la clé SSH de `root` qui doit être autorisée sur la Storage Box, et l'empreinte de l'hôte enregistrée dans `/root/.ssh/known_hosts` (répondez `yes` à la première connexion) :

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

Chaque fichier porte le numéro du jour de la semaine (`veilix-prod-db-3.age`) et remplace celui de la semaine précédente, sans script de purge.

**Copie que le serveur ne peut pas effacer.** La clé SSH du serveur peut écrire, donc aussi effacer ou écraser, les fichiers de la Storage Box : un attaquant devenu `root` (ou un rançongiciel) pourrait détruire les 7 sauvegardes. Activez donc les **instantanés automatiques** de la Storage Box dans la console Hetzner (Storage Box, Snapshots, instantané automatique quotidien à 05:00, 7 instantanés conservés). Les instantanés sont en lecture seule et ne se gèrent que depuis la console ou l'API Hetzner avec les identifiants du compte, jamais avec la clé SSH d'un sous-compte : une suppression faite depuis le serveur reste récupérable pendant 7 jours. Conséquence assumée : une donnée effacée de la base peut subsister jusqu'à 14 jours dans les sauvegardes (7 fichiers tournants, puis 7 jours d'instantanés), toujours chiffrée avec la clé age gardée hors du serveur.

Vérification, à refaire après tout changement de la Storage Box : depuis le serveur, déposez un fichier de test, attendez l'instantané suivant, supprimez-le, puis vérifiez qu'il est toujours présent dans l'instantané depuis la console Hetzner (ou par `sftp` avec le compte principal, dossier `/.zfs/snapshot`).

```bash
echo test | sudo sh -c 'cat > /tmp/veilix-test-instantane && printf "put /tmp/veilix-test-instantane dossier/veilix-test-instantane\n" | sftp -q -P 23 -b - utilisateur@hôte'
```

```bash
printf 'rm dossier/veilix-test-instantane\n' | sudo sftp -q -P 23 -b - utilisateur@hôte
```

## 7. Restaurer

Sur une machine avec Docker, vers une base vide en PostgreSQL 18 (le script utilise `pg_restore` de l'image définie dans `app/compose.yml`) :

Travaillez dans un dossier hors du dépôt : la sauvegarde et la clé privée ne doivent jamais se retrouver dans un clone git.

```bash
mkdir -m 700 -p ~/restauration && cd ~/restauration && sftp -P 23 utilisateur@hôte:dossier/veilix-prod-db-3.age .
```

Copiez-y `veilix-backup.key` depuis le gestionnaire de mots de passe, puis lancez le script du dépôt. Il lit l'adresse de la base (`postgresql://veilix:motdepasse@127.0.0.1:5432/veilix`) au clavier sans l'afficher : elle n'apparaît ni dans l'historique, ni dans la liste des processus, le mot de passe passant au conteneur par une variable d'environnement.

```bash
/opt/veilix/deploy/backup/restore.sh ~/restauration/veilix-prod-db-3.age ~/restauration/veilix-backup.key
```

Effacez ensuite le dossier : `rm -rf ~/restauration`.

Puis recréez le compte de l'API (section 3) avec `db-roles.sh`.

Si la clé maîtresse est chez Scaleway (`KEK_PROVIDER=scaleway`), la base restaurée ne se lit qu'avec l'accès à cette clé : testez la restauration avec une API branchée sur Scaleway.

## 8. Tester les sauvegardes et les scripts

```bash
./deploy/tests/backup_roundtrip.sh
```

Le test crée deux bases jetables, sauvegarde, vérifie que le fichier est chiffré et qu'aucune donnée n'y est lisible, restaure en passant l'adresse sur l'entrée standard (le mot de passe ne doit jamais apparaître dans la liste des processus), compte les lignes, puis vérifie qu'une source introuvable fait échouer la sauvegarde sans rien envoyer.

```bash
./deploy/tests/db_roles_search_path.sh
```

Ce test vérifie que `db-roles.sh` reste sûr quand `veilix_app` a placé des fonctions ou des opérateurs piégés dans la base : le script et `copy-db.sh` ne cherchent les fonctions que dans `pg_catalog`, le superutilisateur n'exécute donc jamais de code créé par l'API.

```bash
./deploy/tests/caddy_api.sh
```

Ce test lance Caddy avec le `Caddyfile` du dépôt devant un faux service : un message de 40 Mio passe, un corps de 43 Mio (annoncé ou non) et un JSON de 3 Mio sont refusés en `413`, et l'erreur `502` d'un service arrêté est journalisée sans IP, URI ni en-têtes.

Les trois tests tournent aussi dans la CI (job `deploiement` de `tests.yml`).

## 9. Durcissement de l'hôte

Pare-feu local, en plus de celui de Hetzner : tout est refusé en entrée sauf le web (80, 443) et le ping. Ce pare-feu ne voit pas les ports publiés par Docker, qui passent par la chaîne `forward` après une redirection : c'est pourquoi `host/daemon.json` publie par défaut sur `127.0.0.1` (`"ip"`), et un port ouvert sur Internet doit être écrit explicitement (`0.0.0.0:port:port`) et autorisé dans le pare-feu Hetzner, qui reste la seule barrière pour ces ports.

```bash
sudo install -m 644 /opt/veilix/deploy/host/veilix-firewall.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-firewall
```

SSH n'écoute plus qu'en interne (`127.0.0.1`), seul l'utilisateur `veilix` peut se connecter, par clé, sans redirection :

```bash
sudo install -m 644 /opt/veilix/deploy/host/sshd-veilix.conf /etc/ssh/sshd_config.d/10-veilix.conf && sudo sshd -t && sudo systemctl daemon-reload && sudo systemctl restart ssh.socket
```

Pour ouvrir un accès SSH direct, retirez `ListenAddress` de ce fichier, autorisez le port 22 dans `host/firewall.nft` et dans le pare-feu Hetzner, limité à votre adresse IP. En cas de perte d'accès : mode de secours dans la console Hetzner.

Toutes les images de base (PostgreSQL, Caddy, Python, Node) sont épinglées par empreinte `@sha256` dans les fichiers compose et les Dockerfile : une image republiée en amont, même piégée, n'entre jamais en production sans relecture. Dependabot ouvre chaque lundi une demande de fusion par empreinte à monter (images, actions GitHub, dépendances Python). Après fusion, sur le serveur :

```bash
cd /opt/veilix && git pull --ff-only && sudo systemctl start veilix-update.service
```

Le minuteur du dimanche à 4 h 30 UTC fait la même chose sans `git pull` : il tire les empreintes du dépôt et reconstruit l'API et le site, staging en premier ; en cas d'échec, la production n'est pas touchée. Si une pile ne répond plus après la mise à jour, l'API et le site reviennent aux images précédentes (pour une empreinte de PostgreSQL ou de Caddy, le retour arrière se fait par `git revert` puis le même service). Une URL de battement de cœur (`HEARTBEAT_URL` dans `host/update.env`, droits `600`) alerte si la mise à jour échoue ou ne passe pas :

```bash
sudo install -m 644 /opt/veilix/deploy/host/veilix-update.service /opt/veilix/deploy/host/veilix-update.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-update.timer
```

