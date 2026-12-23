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

cat > "$tmp/controle.py" <<'PY'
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
for stack in ("app", "mail", "edge", "racine"):
    for name, service in json.loads((tmp / f"{stack}.json").read_text())["services"].items():
        if service.get("privileged"):
            problems.append(f"{stack}/{name} : conteneur privilégié")
        for volume in service.get("volumes") or []:
            source = str(volume.get("source") or "").rstrip("/")
            if volume.get("type") == "bind" and (source in ("", "/run", "/var/run", "/var", "/etc", "/proc", "/sys", "/dev") or source.endswith("docker.sock") or source.startswith("/var/lib/docker")):
                problems.append(f"{stack}/{name} : dossier du serveur monté dans le conteneur ({source or '/'})")
        for setting in ("pid", "ipc", "userns_mode"):
            if service.get(setting) == "host":
                problems.append(f"{stack}/{name} : {setting} partagé avec le serveur")
        if service.get("devices"):
            problems.append(f"{stack}/{name} : périphérique du serveur ouvert au conteneur")
        extra = set(service.get("cap_add") or []) - {"CHOWN", "DAC_OVERRIDE", "FOWNER", "SETGID", "SETUID", "NET_BIND_SERVICE"}
        if extra:
            problems.append(f"{stack}/{name} : capacités inattendues ({', '.join(sorted(extra))})")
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
if api_env.get("TRUSTED_PROXIES") != "passerelle":
    problems.append("app/api : l'adresse du visiteur est crue venant d'un autre conteneur que la passerelle")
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
python3 -I "$tmp/controle.py" "$tmp" || fail "durcissement des fichiers Compose"

affaibli() {
	mkdir -p "$tmp/affaibli"
	cp "$tmp"/*.json "$tmp/affaibli/"
	python3 -I - "$tmp/affaibli/app.json" "$1" <<'PY'
import json
import sys

config = json.load(open(sys.argv[1]))
config["services"]["api"].update(json.loads(sys.argv[2]))
json.dump(config, open(sys.argv[1], "w"))
PY
	if python3 -I "$tmp/controle.py" "$tmp/affaibli" 2> "$tmp/affaibli/refus"; then
		fail "réglage dangereux accepté : $1"
	fi
	grep -q "$2" "$tmp/affaibli/refus" || fail "réglage dangereux non nommé : $1"
}
affaibli '{"privileged": true}' "conteneur privilégié"
affaibli '{"volumes": [{"type": "bind", "source": "/var/run/docker.sock", "target": "/var/run/docker.sock"}]}' "docker.sock"
affaibli '{"volumes": [{"type": "bind", "source": "/", "target": "/hote"}]}' "monté dans le conteneur"
affaibli '{"pid": "host"}' "pid partagé"
affaibli '{"cap_add": ["SYS_ADMIN"]}' "SYS_ADMIN"

echo "OK : aucun conteneur limité en mémoire ne peut utiliser le swap"
echo "OK : aucun port publié hors de 127.0.0.1, sauf le SMTP de Stalwart"
echo "OK : API sans droits sur le schéma ni mot de passe du superutilisateur"
echo "OK : capacités, processus et mémoire limités, y compris dans docker-compose.yml"
echo "OK : no-new-privileges sur chaque service, systèmes de fichiers en lecture seule, base sur un réseau interne que le site n'atteint pas"
echo "OK : PostgreSQL n'écrit ni les requêtes en erreur ni leurs valeurs dans le journal"
echo "OK : ni conteneur privilégié, ni accès à Docker ou aux dossiers du serveur, ni capacité inattendue"
