#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
env_file="$(realpath "${1:-$here/mail.env}")"
variables=(MAIL_HOSTNAME PROD_DOMAIN STAGING_DOMAIN STAGING_ZONE PROD_SYSTEM_DOMAIN STAGING_SYSTEM_DOMAIN BOUNCE_LOCAL_PART PROD_INBOUND_HOST STAGING_INBOUND_HOST INBOUND_PORT INBOUND_MEMORY_MB_PROD INBOUND_MEMORY_MB_STAGING SMTP_PASSWORD_PROD SMTP_PASSWORD_STAGING POSTMASTER_PASSWORD RELAY_HOST RELAY_PORT RELAY_STARTTLS RELAY_INVALID_CERTS RELAY_USER_PROD RELAY_USER_STAGING)
declare -A values=()

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

[ -r "$env_file" ] || fail "fichier de variables introuvable : $env_file"
while IFS= read -r line || [ -n "$line" ]; do
	[[ "$line" =~ ^([A-Z_][A-Z0-9_]*)=(.*)$ ]] || continue
	values["${BASH_REMATCH[1]}"]="${BASH_REMATCH[2]}"
done < "$env_file"

for name in "${variables[@]}"; do
	value="${values[$name]:-}"
	[ -n "$value" ] || fail "$name est vide dans $env_file"
	[[ "$value" =~ ^[A-Za-z0-9._@:/+=-]+$ ]] || fail "$name contient des caractères non autorisés"
done
[[ "${values[RELAY_PORT]}" =~ ^[0-9]+$ ]] || fail "RELAY_PORT doit être un nombre"
[[ "${values[STAGING_SYSTEM_DOMAIN]}" == *".${values[STAGING_ZONE]}" ]] || fail "STAGING_SYSTEM_DOMAIN doit se terminer par .${values[STAGING_ZONE]}"
[[ "${values[PROD_SYSTEM_DOMAIN]}" != *".${values[STAGING_ZONE]}" ]] || fail "PROD_SYSTEM_DOMAIN ne doit pas appartenir à ${values[STAGING_ZONE]}"
for name in PROD_SYSTEM_DOMAIN STAGING_SYSTEM_DOMAIN; do
	[[ "${values[$name]}" != "${values[PROD_DOMAIN]}" && "${values[$name]}" != "${values[STAGING_DOMAIN]}" ]] || fail "$name doit différer des domaines d'alias"
done
[[ "${values[INBOUND_PORT]}" =~ ^[0-9]+$ ]] || fail "INBOUND_PORT doit être un nombre"
for name in INBOUND_MEMORY_MB_PROD INBOUND_MEMORY_MB_STAGING; do
	[[ "${values[$name]}" =~ ^[0-9]+$ ]] && [ "${values[$name]}" -ge 16 ] || fail "$name doit être un nombre d'au moins 16"
done
[[ "${values[RELAY_STARTTLS]}" =~ ^(require|optional)$ ]] || fail "RELAY_STARTTLS doit valoir require ou optional"
[[ "${values[RELAY_INVALID_CERTS]}" =~ ^(true|false)$ ]] || fail "RELAY_INVALID_CERTS doit valoir true ou false"
if [ "${values[MAIL_TEST]:-false}" != "true" ]; then
	[ "${values[RELAY_STARTTLS]}" = "require" ] || fail "RELAY_STARTTLS=optional laisserait partir le courrier en clair vers le relais : réservé au test (MAIL_TEST=true)"
	[ "${values[RELAY_INVALID_CERTS]}" = "false" ] || fail "RELAY_INVALID_CERTS=true accepterait n'importe quel certificat du relais : réservé au test (MAIL_TEST=true)"
fi
for name in SMTP_PASSWORD_PROD SMTP_PASSWORD_STAGING POSTMASTER_PASSWORD STALWART_ADMIN_PASSWORD; do
	[ "${#values[$name]}" -ge 32 ] || fail "$name doit contenir au moins 32 caractères"
done
memory="${values[MEM_STALWART]:-}"
[[ "$memory" =~ ^([0-9]+)([bBkKmMgG]?)$ ]] || fail "MEM_STALWART doit être une taille Docker, par exemple 512m"
case "${BASH_REMATCH[2],,}" in
	k) memory=$((BASH_REMATCH[1] * 1024)) ;;
	m) memory=$((BASH_REMATCH[1] * 1024 * 1024)) ;;
	g) memory=$((BASH_REMATCH[1] * 1024 * 1024 * 1024)) ;;
	*) memory=$((BASH_REMATCH[1])) ;;
esac
values[STALWART_BUFFER_BYTES]=$((memory / 4))
[ "${values[STALWART_BUFFER_BYTES]}" -ge $((64 * 1024 * 1024)) ] || fail "MEM_STALWART doit valoir au moins 256m"
variables+=(STALWART_BUFFER_BYTES)
for name in INBOUND_SECRET_PROD INBOUND_SECRET_STAGING; do
	[ "${#values[$name]}" -ge 32 ] || fail "$name doit contenir au moins 32 caractères"
done

render() {
	local plan name
	plan="$(cat "$1")"
	for name in "${variables[@]}"; do
		plan="${plan//\$\{$name\}/${values[$name]}}"
	done
	if [[ "$plan" == *"\${"* ]]; then
		fail "variable non remplacée dans $1"
	fi
	printf '%s\n' "$plan"
}

plan="$(render "$here/plan.ndjson")"
if [ "${values[ACME]:-false}" = "true" ]; then
	[[ "${values[ACME_CONTACT]:-}" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || fail "ACME_CONTACT doit être une adresse e-mail"
	variables+=(ACME_CONTACT)
	plan+=$'\n'"$(render "$here/plan-tls.ndjson")"
fi

compose=(docker compose --project-directory "$here" -f "$here/compose.yml")
if [ -n "${2:-}" ]; then
	compose+=(-f "$(realpath "$2")")
fi
compose+=(--env-file "$env_file")
cli=("${compose[@]}" --profile outils run --rm -T cli --no-color)
"${compose[@]}" up -d --wait --wait-timeout 120 stalwart
printf '%s\n' "$plan" | "${cli[@]}" apply --stdin --quiet || fail "plan refusé par Stalwart : les lignes qui précèdent l'erreur sont appliquées, Stalwart n'a pas été redémarré. Corrigez le plan, puis relancez apply.sh."
"${compose[@]}" restart stalwart
"${compose[@]}" up -d --wait --wait-timeout 120 stalwart

readback="$(mktemp -d)"
trap 'rm -rf "$readback"' EXIT
printf '%s\n' "$plan" > "$readback/plan"
for object in $(python3 -I -c 'import json, sys; print(" ".join(sorted({o["object"] for o in map(json.loads, filter(str.strip, open(sys.argv[1]))) if o["@type"] == "update"})))' "$readback/plan"); do
	"${cli[@]}" get "$object" --json > "$readback/$object.json" || fail "lecture de $object impossible"
done
python3 -I - "$readback" <<'PY' || fail "Stalwart ne reflète pas le plan (voir ci-dessus) : relancez apply.sh, puis vérifiez la version de Stalwart"
import json
import sys
from pathlib import Path

folder = Path(sys.argv[1])


def normalized(value):
    if isinstance(value, dict) and "else" in value and set(value) <= {"match", "else"}:
        return {"match": value.get("match") or {}, "else": value["else"]}
    return value


differences = []
for line in (folder / "plan").read_text().splitlines():
    if not line.strip():
        continue
    operation = json.loads(line)
    if operation["@type"] != "update":
        continue
    current = json.loads((folder / f"{operation['object']}.json").read_text())
    for name, expected in operation["value"].items():
        if isinstance(expected, str) and expected.startswith("#"):
            continue
        if normalized(current.get(name)) != normalized(expected):
            differences.append(f"{operation['object']}.{name}")
for difference in differences:
    print(f"Réglage différent du plan : {difference}", file=sys.stderr)
sys.exit(1 if differences else 0)
PY
echo "Configuration de Stalwart appliquée et relue."
