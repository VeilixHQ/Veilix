# Domaine : infrastructure, conteneurs et CI

Le dépôt contient deux Dockerfiles, un docker-compose, trois workflows GitHub Actions et un agent SEO qui s'exécute en CI. Cet agent tourne avec `contents: write`, une clé d'API de modèle, un brief téléchargé depuis une URL secrète, et pousse directement sur `main`. C'est le point le plus sensible du domaine.

## CI-01 Agent SEO : injection de prompt
- Vérifier : quelles données non fiables l'agent lit (brief JSON téléchargé, pages de production, contenu du dépôt, sorties d'outils), et si une instruction cachée dans ces données peut lui faire modifier un fichier hors du périmètre SEO, exfiltrer un secret (variables d'environnement, `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` du checkout) ou pousser du code.
- Où : `.github/workflows/agent-seo.yml`, `.github/agent-seo/run.sh`, `.github/agent-seo/prompt.md`, `.github/agent-seo/guard.json`.
- Faille si : l'agent a des outils (Bash, réseau, écriture) plus larges que nécessaire, ou un contenu externe peut l'orienter.

## CI-02 Agent SEO : garde-fous
- Vérifier : `scope-check.mjs` est impossible à contourner. Regarder comment il calcule la liste des fichiers modifiés (fichiers non suivis, renommages, sous-modules, liens symboliques, `.github/`, `package.json`, scripts de build), si l'agent peut modifier le garde-fou lui-même, et si la vérification est refaite après le dernier passage de l'agent.
- Où : `.github/agent-seo/scope-check.mjs`, `guard.json`, `run.sh`.
- Faille si : un fichier hors périmètre (workflow, backend, dépendance, `next.config.ts`, `proxy.ts`) peut être poussé sur `main`.

## CI-03 Agent SEO : chaîne de publication
- Vérifier : `git pull --rebase` puis `git push` vers `main`, le retour arrière automatique, l'artefact téléversé (`.agent-seo/`, qui contient le brief et peut-être des secrets), et la notification Telegram (contenu injecté depuis un titre de commit).
- Où : `agent-seo.yml`.
- Faille si : l'artefact public expose le brief ou un secret, ou un titre de commit contrôlé par l'agent est interpolé dans un script shell.

## CI-04 Injection de script dans les workflows
- Vérifier : chaque `${{ … }}` interpolé dans un bloc `run:` (inputs, `github.event.*`, outputs d'étapes, titres de commit). Toute valeur contrôlable doit passer par `env:`.
- Où : `.github/workflows/*.yml`, sortie `zizmor.json` (`template-injection`).
- Faille si : interpolation directe d'une valeur contrôlable par un tiers ou par l'agent.

## CI-05 Permissions et jetons
- Vérifier : `permissions:` minimal par workflow et par job, `persist-credentials: false` sur `actions/checkout` quand le jeton n'est pas nécessaire, et aucun `pull_request_target` ni `workflow_run` qui exécute du code de fork avec des secrets.
- Où : `.github/workflows/*.yml`, sortie zizmor (`excessive-permissions`, `artipacked`).
- Faille si : jeton en écriture exposé à du code non fiable.

## CI-06 Actions et outils épinglés
- Vérifier : les actions sont épinglées par SHA complet, et les outils installés en CI (`npm install -g`, `pip install`) sont épinglés par version, idéalement avec empreinte.
- Où : `.github/workflows/*.yml`, `run.sh`, sorties semgrep et zizmor (`unpinned-uses`).
- Faille si : tag mobile, donc une compromission en amont exécute du code avec les secrets du dépôt.

## CI-07 Dockerfiles
- Vérifier : image de base épinglée (idéalement par digest), utilisateur non root, aucun secret en `ARG` ou `ENV` ni copié dans une couche, `.dockerignore` excluant `.env`, `.git` et les tests, construction en plusieurs étapes sans outils de build dans l'image finale.
- Où : `Backend/docker/Dockerfile`, `Backend/docker/Dockerfile.dockerignore`, `veilix-frontend/Dockerfile`, `veilix-frontend/.dockerignore`.
- Faille si : exécution en root, secret dans l'image, `.env` copié.

## CI-08 docker-compose
- Vérifier : mot de passe PostgreSQL par défaut (`veilix`), ports exposés sur toutes les interfaces (`8000`, `3000`, et la base doit rester interne), `APP_ENV`, et ce qui se passe si un auto-hébergeur l'utilise tel quel sur un serveur public.
- Où : `docker-compose.yml`, `.env.example`.
- Faille si : valeur par défaut faible utilisable en production, base exposée.

## CI-09 Script de dates du sitemap et outils SEO
- Vérifier : `sitemap_dates.py` et `seo-check.mjs` ne lisent pas d'entrée non fiable vers `eval`, `exec`, un shell ou une regex non bornée (ReDoS, signalé par semgrep `detect-non-literal-regexp`).
- Où : `.github/scripts/sitemap_dates.py`, `.github/agent-seo/seo-check.mjs`, `.github/workflows/seo.yml`.
- Faille si : exécution de code ou déni de service à partir d'une page distante.

## CI-10 Configuration des outils
- Vérifier : `alembic.ini` sans URL de base contenant un mot de passe réel, `pytest.ini` sans secret, la version de Python (`.python-version`) encore supportée, et la configuration TypeScript et ESLint sans règles de sécurité désactivées.
- Où : `Backend/alembic.ini`, `Backend/pytest.ini`, `Backend/.python-version`, `veilix-frontend/tsconfig.json`, `veilix-frontend/eslint.config.mjs`.
- Faille si : secret en dur, version en fin de vie.

## CI-11 Configuration de l'agent de développement
- Vérifier : les fichiers sous `.claude/` (skills, réglages) ne contiennent ni secret ni instruction qui élargisse les permissions d'un agent ou désactive une protection.
- Où : `.claude/**`.
- Faille si : permission trop large commitée, ou secret.

## CI-12 Ce que le dépôt ne montre pas
- Lister sans conclure ce qui ne peut pas être vérifié depuis le dépôt : protection de branche `main`, revue obligatoire, secrets GitHub définis, réglages Railway et Vercel, en-tête d'IP de confiance en production. Les mettre dans « Limites » avec la question précise à poser au propriétaire.
