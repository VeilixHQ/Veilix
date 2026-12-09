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
- Aucun journal d'accès HTTP. Les journaux des conteneurs passent par journald, gardé en mémoire et effacé au redémarrage.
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
sudo rm -rf /var/log/journal && sudo systemctl restart systemd-journald docker && sudo apt -y purge rsyslog
```

N'activez pas `ufw` : Docker le contourne. Le pare-feu se règle dans la console Hetzner (entrées 22, 25, 80, 443 TCP et 443 UDP).

Vérifications : `ssh root@<ip>` est refusé, `docker info | grep "Logging Driver"` affiche `journald`, `/var/log/journal` n'existe pas.

## 2. Lancer Caddy

```bash
cd /opt/veilix/deploy/edge && docker compose up -d
```

Les sites servis sont ceux copiés dans `edge/sites-enabled/`. Staging est privé : mot de passe demandé sur tout le site, en-tête `X-Robots-Tag: noindex` et `robots.txt` qui interdit tout. L'API de staging est servie sous `https://staging.veilix.fr/api`, derrière le même mot de passe. Créez d'abord le fichier des accès (ignoré par git) :

```bash
cd /opt/veilix/deploy/edge && umask 077 && printf 'veilix %s\n' "$(docker exec -i veilix-edge-caddy-1 caddy hash-password)" > auth/users
```

La commande lit le mot de passe au clavier. Puis activez staging :

```bash
cp /opt/veilix/deploy/edge/sites/staging.caddy /opt/veilix/deploy/edge/sites-enabled/ && docker exec veilix-edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile
```

N'activez un site qu'une fois son DNS pointé vers le serveur : sinon Caddy échoue à obtenir le certificat et réessaie en boucle.

## 3. Lancer une pile

Chaque pile a son fichier de variables dans `app/` (ignoré par git, droits `600`). Partez de `env.example`.

```bash
cd /opt/veilix/deploy/app && cp env.example staging.env && chmod 600 staging.env
```

Pour **staging**, changez au minimum : `COMPOSE_PROJECT_NAME=veilix-staging`, `STACK_ENV_FILE=staging.env`, `API_HOST=staging.veilix.fr/api`, `DOMAIN` et `REPLY_DOMAIN` à `alias.staging.veilix.fr` (domaine sans réception d'e-mails, pour ne jamais créer d'adresse de production), `API_PORT=8001`, `WEB_PORT=3001`, `FRONTEND_URL` et `CORS_ORIGINS` à `https://staging.veilix.fr`, `BETA_SCHEDULER_ENABLED=false`, `LAUNCH_NOTIFY_ENABLED=false`, des `ENCRYPTION_KEY`, `HMAC_SECRET` et `POSTGRES_PASSWORD` propres à staging, et des valeurs factices pour Mailgun (`MAILGUN_DOMAIN=staging.invalid`, `MAILGUN_API_KEY=staging-desactive`, `MAILGUN_SIGNING_KEY=staging-desactive`) : l'API démarre, mais tout envoi échoue, staging ne peut jamais écrire à de vrais utilisateurs. Sur un serveur à 4 Go, réduisez aussi les limites de mémoire de staging (`MEM_DB=256m`, `MEM_API=320m`, `MEM_WEB=256m`).

Pour **prod** : `prod.env`, `COMPOSE_PROJECT_NAME=veilix-prod`, `STACK_ENV_FILE=prod.env`, et **les mêmes** `ENCRYPTION_KEY` et `HMAC_SECRET` que l'ancienne production.

```bash
docker compose --env-file staging.env up -d --build
```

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

La pile utilise PostgreSQL 18, comme les bases Railway. Si la version affichée est plus récente, remplacez `postgres:18-alpine` par la même version majeure dans `app/compose.yml` **avant** le premier démarrage de la pile, et dans la commande ci-dessous. Puis :

```bash
docker run --rm postgres:18-alpine pg_dump -Fc "$ANCIENNE_DATABASE_URL" > /run/user/$(id -u)/veilix.dump
```

```bash
docker exec -i veilix-prod-db-1 pg_restore --clean --if-exists --no-owner --no-privileges -U veilix -d veilix < /run/user/$(id -u)/veilix.dump && rm /run/user/$(id -u)/veilix.dump
```

Comparez ensuite le nombre de lignes des tables principales des deux côtés :

```bash
docker exec veilix-prod-db-1 psql -tA -U veilix -d veilix -c "SELECT 'keys', count(*) FROM keys UNION ALL SELECT 'aliases', count(*) FROM aliases UNION ALL SELECT 'destinations', count(*) FROM destinations"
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

Renseignez `AGE_RECIPIENT`, `STORAGEBOX_TARGET` (`utilisateur@hôte:dossier`, port 23), `BACKUP_SOURCES` (`projet:service:base:utilisateur`, séparés par des espaces) et, si besoin, `BACKUP_PATHS` (`nom=/chemin/du/dossier`) et `HEARTBEAT_URL`. La clé SSH du serveur doit être autorisée sur la Storage Box :

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub | ssh -p 23 utilisateur@hôte install-ssh-key
```

```bash
sudo cp /opt/veilix/deploy/host/veilix-backup.service /opt/veilix/deploy/host/veilix-backup.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now veilix-backup.timer
```

Lancer une sauvegarde tout de suite :

```bash
sudo systemctl start veilix-backup.service && systemctl status veilix-backup.service --no-pager
```

Chaque fichier porte le numéro du jour de la semaine (`veilix-prod-db-3.age`) et remplace celui de la semaine précédente : la rétention est de 7 jours sans script de purge. Désactivez les instantanés automatiques de la Storage Box, sinon des données supprimées survivraient au-delà.

## 7. Restaurer

Sur une machine avec Docker, vers une base vide en PostgreSQL 18 (le script utilise `pg_restore` de l'image `postgres:18-alpine`) :

```bash
sftp -P 23 utilisateur@hôte:dossier/veilix-prod-db-3.age .
```

```bash
./restore.sh veilix-prod-db-3.age veilix-backup.key postgresql://veilix:motdepasse@127.0.0.1:5432/veilix
```

Si la clé maîtresse est chez Scaleway (`KEK_PROVIDER=scaleway`), la base restaurée ne se lit qu'avec l'accès à cette clé : testez la restauration avec une API branchée sur Scaleway.

## 8. Tester les sauvegardes

```bash
./deploy/tests/backup_roundtrip.sh
```

Le test crée deux bases jetables, sauvegarde, vérifie que le fichier est chiffré et qu'aucune donnée n'y est lisible, restaure, compte les lignes, puis vérifie qu'une source introuvable fait échouer la sauvegarde sans rien envoyer.
