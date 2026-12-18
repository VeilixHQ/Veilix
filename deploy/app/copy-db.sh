#!/usr/bin/env bash
set -euo pipefail
umask 077

target="${1:-veilix-prod-db-1}"
image="${PG_IMAGE:-$(sed -n 's/^[[:space:]]*image: \(postgres:\)/\1/p' "$(dirname "$0")/compose.yml")}"
dump="$(mktemp -p /dev/shm veilix-dump.XXXXXX)"
trap 'rm -f "$dump" "$dump.src" "$dump.dst"' EXIT
safe_path="-c search_path=pg_catalog,pg_temp"

url_decode() {
	local rest="$1" decoded="" byte
	while [[ "$rest" == *%* ]]; do
		decoded+="${rest%%"%"*}"
		rest="${rest#*"%"}"
		if [[ "$rest" =~ ^[0-9A-Fa-f]{2} ]]; then
			printf -v byte '%b' "\\x${rest:0:2}"
			decoded+="$byte"
			rest="${rest:2}"
		else
			decoded+="%"
		fi
	done
	printf -v "$2" '%s' "$decoded$rest"
}

IFS= read -r source_url
if [[ ! "$source_url" =~ ^(postgres(ql)?://[^:/@]+):([^@]*)@(.+)$ ]]; then
	echo "Adresse refusée : postgresql://utilisateur:motdepasse@hôte:port/base attendue." >&2
	exit 2
fi
SRC="${BASH_REMATCH[1]}@${BASH_REMATCH[4]}"
encoded_password="${BASH_REMATCH[3]}"
url_decode "$encoded_password" PGPASSWORD

if [ "${COPY_DB_LOCAL:-0}" = 1 ]; then
	PGSSLMODE=prefer
	echo "Copie locale (COPY_DB_LOCAL=1) : connexion à l'ancienne base sans TLS obligatoire." >&2
else
	PGSSLMODE=require
	params=""
	[[ "$SRC" == *\?* ]] && params="${SRC#*\?}"
	IFS='&' read -r -a encoded_params <<< "$params"
	for encoded_param in "${encoded_params[@]}"; do
		url_decode "$encoded_param" param
		if [[ "${param%%=*}" == sslmode && ! "${param#*=}" =~ ^(require|verify-ca|verify-full)$ ]]; then
			echo "Adresse refusée : sslmode=${param#*=} laisserait passer la copie en clair. Retirez-le (TLS imposé par défaut) ou utilisez sslmode=verify-full. Pour une copie locale sans TLS : COPY_DB_LOCAL=1." >&2
			exit 2
		fi
	done
fi
export SRC PGPASSWORD PGSSLMODE

if [ "$(docker exec -e PGOPTIONS="$safe_path" "$target" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM pg_roles WHERE rolname = 'veilix_app' AND NOT rolsuper")" != "1" ]; then
	echo "Rôle veilix_app absent de $target : lancez d'abord db-roles.sh." >&2
	exit 1
fi

echo "Source : PostgreSQL $(docker run --rm -e SRC -e PGPASSWORD -e PGSSLMODE -e PGOPTIONS="$safe_path" "$image" sh -c 'psql "$SRC" -tAc "SHOW server_version"')"
docker run --rm -e SRC -e PGPASSWORD -e PGSSLMODE "$image" sh -c 'pg_dump -Fc "$SRC"' > "$dump"
echo "Copie : $(stat -c %s "$dump") octets"
docker exec -i "$target" pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error -U veilix_app -d veilix < "$dump"
docker exec -e PGOPTIONS="$safe_path" "$target" psql -q -v ON_ERROR_STOP=1 -U veilix_app -d veilix -c "DO \$\$ BEGIN IF to_regclass('public.alembic_version') IS NOT NULL THEN REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.alembic_version FROM veilix_api; END IF; END \$\$"

query="SELECT pg_catalog.string_agg(pg_catalog.format('SELECT %L, count(*) FROM %I.%I', table_name, table_schema, table_name), ' UNION ALL ') FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
sql="$(docker exec -e PGOPTIONS="$safe_path" "$target" psql -U veilix -d veilix -tAc "$query")"
docker run --rm -e SRC -e PGPASSWORD -e PGSSLMODE -e SQL="$sql" -e PGOPTIONS="$safe_path" "$image" sh -c 'psql "$SRC" -tAF " " -c "$SQL"' | LC_ALL=C sort > "$dump.src"
docker exec -e PGOPTIONS="$safe_path" "$target" psql -U veilix -d veilix -tAF " " -c "$sql" | LC_ALL=C sort > "$dump.dst"

if diff "$dump.src" "$dump.dst" > /dev/null; then
	echo "Comptes identiques sur $(wc -l < "$dump.dst") tables."
else
	echo "Comptes différents :" >&2
	diff "$dump.src" "$dump.dst" >&2
	exit 1
fi
