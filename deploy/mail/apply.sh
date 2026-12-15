#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
env_file="$(realpath "${1:-$here/mail.env}")"
variables=(MAIL_HOSTNAME PROD_DOMAIN STAGING_DOMAIN STAGING_ZONE PROD_SYSTEM_DOMAIN STAGING_SYSTEM_DOMAIN BOUNCE_LOCAL_PART PROD_INBOUND_HOST STAGING_INBOUND_HOST INBOUND_PORT INBOUND_MEMORY_MB_PROD INBOUND_MEMORY_MB_STAGING SMTP_PASSWORD_PROD SMTP_PASSWORD_STAGING RELAY_HOST RELAY_PORT RELAY_STARTTLS RELAY_INVALID_CERTS RELAY_USER_PROD RELAY_USER_STAGING)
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
for name in SMTP_PASSWORD_PROD SMTP_PASSWORD_STAGING; do
	[ "${#values[$name]}" -ge 24 ] || fail "$name doit contenir au moins 24 caractères"
done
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
"${compose[@]}" up -d --wait --wait-timeout 120 stalwart
printf '%s\n' "$plan" | "${compose[@]}" --profile outils run --rm -T cli --no-color apply --stdin --quiet
"${compose[@]}" restart stalwart
"${compose[@]}" up -d --wait --wait-timeout 120 stalwart
echo "Configuration de Stalwart appliquée."
