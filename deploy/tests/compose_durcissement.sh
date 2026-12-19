#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

filled_env() {
	sed -E 's/^([A-Z_][A-Z0-9_]*)=$/\1=essai/' "$1" > "$2"
	printf 'STACK_ENV_FILE=%s\n' "$2" >> "$2"
}

filled_env "$here/app/env.example" "$tmp/app.env"
filled_env "$here/mail/env.example" "$tmp/mail.env"
: > "$tmp/edge.env"
printf 'POSTGRES_PASSWORD=essai\nENCRYPTION_KEY=essai\nHMAC_SECRET=essai\n' > "$tmp/racine.env"

render() {
	docker compose --project-directory "$here/$1" -f "$here/$1/compose.yml" --env-file "$tmp/$1.env" config --format json 2>"$tmp/$1.err" > "$tmp/$1.json" || fail "$1/compose.yml invalide : $(cat "$tmp/$1.err")"
}

for stack in app mail edge; do
	render "$stack"
done
docker compose --project-directory "$here/.." -f "$here/../docker-compose.yml" --env-file "$tmp/racine.env" config --format json 2>"$tmp/racine.err" > "$tmp/racine.json" || fail "docker-compose.yml invalide : $(cat "$tmp/racine.err")"

python3 -I - "$tmp" <<'PY' || fail "durcissement des fichiers Compose"
import json
import sys
from pathlib import Path

tmp = Path(sys.argv[1])
problems = []
for stack in ("app", "mail", "edge", "racine"):
    services = json.loads((tmp / f"{stack}.json").read_text())["services"]
    for name, service in services.items():
        limit = service.get("mem_limit")
        if limit is not None and str(service.get("memswap_limit")) != str(limit):
            problems.append(f"{stack}/{name} : memswap_limit ({service.get('memswap_limit')}) différent de mem_limit ({limit})")
allowed_public = {("mail", "stalwart", "25")}
for stack in ("app", "mail", "edge", "racine"):
    config = json.loads((tmp / f"{stack}.json").read_text())
    networks = config.get("networks", {})
    for name, service in config["services"].items():
        ports = service.get("ports", [])
        for port in ports:
            target = str(port.get("target"))
            host_ip = port.get("host_ip", "")
            if not host_ip:
                problems.append(f"{stack}/{name} : port {target} publié sans adresse explicite")
            elif host_ip not in ("127.0.0.1", "::1") and (stack, name, target) not in allowed_public:
                problems.append(f"{stack}/{name} : port {target} publié sur {host_ip}")
        if ports:
            for net in service.get("networks", {}) or {"default": None}:
                definition = networks.get(net, {})
                if definition.get("external") or definition.get("internal"):
                    continue
                binding = (definition.get("driver_opts") or {}).get("com.docker.network.bridge.host_binding_ipv4")
                if binding != "127.0.0.1":
                    problems.append(f"{stack}/{net} : réseau sans publication par défaut sur 127.0.0.1")
for stack in ("app", "mail", "edge", "racine"):
    for name, service in json.loads((tmp / f"{stack}.json").read_text())["services"].items():
        if "ALL" not in (service.get("cap_drop") or []):
            problems.append(f"{stack}/{name} : capacités non retirées (cap_drop: ALL)")
        if not service.get("pids_limit"):
            problems.append(f"{stack}/{name} : nombre de processus non limité")
        if service.get("mem_limit") is None and "outils" not in (service.get("profiles") or []):
            problems.append(f"{stack}/{name} : mémoire non limitée")
        if "no-new-privileges:true" not in (service.get("security_opt") or []):
            problems.append(f"{stack}/{name} : no-new-privileges absent")
for stack, name in (("edge", "caddy"), ("app", "api"), ("app", "migrate"), ("app", "web"), ("mail", "stalwart")):
    if not json.loads((tmp / f"{stack}.json").read_text())["services"][name].get("read_only"):
        problems.append(f"{stack}/{name} : système de fichiers modifiable")
app_config = json.loads((tmp / "app.json").read_text())
app = app_config["services"]
db_networks = set(app["db"].get("networks") or {"default": None})
for net in db_networks:
    if not app_config.get("networks", {}).get(net, {}).get("internal"):
        problems.append(f"app/db : réseau {net} avec sortie vers Internet")
for name, service in app.items():
    shared = db_networks & set(service.get("networks") or {"default": None})
    if name in ("db", "api", "migrate"):
        if name != "db" and not shared:
            problems.append(f"app/{name} : n'atteint pas la base")
    elif shared:
        problems.append(f"app/{name} : atteint la base par {', '.join(sorted(shared))}")
db_command = app["db"].get("command") or []
for setting in ("log_min_error_statement=panic", "log_error_verbosity=terse"):
    if setting not in db_command:
        problems.append(f"app/db : {setting} absent, les requêtes en erreur et leurs valeurs vont dans le journal")
api_env = app["api"].get("environment") or {}
for var in ("POSTGRES_PASSWORD", "DB_APP_PASSWORD"):
    if api_env.get(var):
        problems.append(f"app/api : {var} transmis à l'API")
if not str(api_env.get("DATABASE_URL", "")).startswith("postgresql://veilix_api:"):
    problems.append("app/api : l'API ne se connecte pas avec le rôle d'exécution veilix_api")
migrate = app.get("migrate")
if migrate is None:
    problems.append("app : aucun service de migration")
else:
    migrate_env = migrate.get("environment") or {}
    if not str(migrate_env.get("DATABASE_URL", "")).startswith("postgresql://veilix_app:"):
        problems.append("app/migrate : les migrations ne tournent pas avec veilix_app")
    if migrate_env.get("POSTGRES_PASSWORD"):
        problems.append("app/migrate : POSTGRES_PASSWORD transmis aux migrations")
    if migrate.get("build") != app["api"].get("build"):
        problems.append("app/migrate : construit autrement que l'API")
    api_env = app["api"].get("environment") or {}
    for name in sorted(set(api_env) - {"DATABASE_URL", "POSTGRES_PASSWORD", "DB_APP_PASSWORD", "DB_API_PASSWORD"}):
        if migrate_env.get(name) != api_env[name]:
            problems.append(f"app/migrate : {name} différent de l'API, la configuration de production peut refuser de démarrer")
    if migrate.get("env_file") != app["api"].get("env_file"):
        problems.append("app/migrate : fichier de variables différent de l'API")
    if (app["api"].get("depends_on") or {}).get("migrate", {}).get("condition") != "service_completed_successfully":
        problems.append("app/api : démarre sans attendre la fin des migrations")
for problem in sorted(set(problems)):
    print(problem, file=sys.stderr)
sys.exit(1 if problems else 0)
PY

echo "OK : aucun conteneur limité en mémoire ne peut utiliser le swap"
echo "OK : aucun port publié hors de 127.0.0.1, sauf le SMTP de Stalwart"
echo "OK : API sans droits sur le schéma ni mot de passe du superutilisateur"
echo "OK : capacités, processus et mémoire limités, y compris dans docker-compose.yml"
echo "OK : no-new-privileges sur chaque service, systèmes de fichiers en lecture seule, base sur un réseau interne que le site n'atteint pas"
echo "OK : PostgreSQL n'écrit ni les requêtes en erreur ni leurs valeurs dans le journal"
