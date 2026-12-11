#!/usr/bin/env bash
set -euo pipefail
umask 077

target="${1:-veilix-prod-db-1}"
image="${PG_IMAGE:-$(sed -n 's/^[[:space:]]*image: //p' "$(dirname "$0")/compose.yml")}"
dump="$(mktemp -p /dev/shm veilix-dump.XXXXXX)"
trap 'rm -f "$dump" "$dump.src" "$dump.dst"' EXIT
safe_path="-c search_path=pg_catalog,pg_temp"

IFS= read -r source_url
if [[ ! "$source_url" =~ ^(postgres(ql)?://[^:/@]+):([^@]*)@(.+)$ ]]; then
	echo "Adresse refusée : postgresql://utilisateur:motdepasse@hôte:port/base attendue." >&2
	exit 2
fi
SRC="${BASH_REMATCH[1]}@${BASH_REMATCH[4]}"
encoded_password="${BASH_REMATCH[3]}"
printf -v PGPASSWORD '%b' "${encoded_password//%/\\x}"
export SRC PGPASSWORD

echo "Source : PostgreSQL $(docker run --rm -e SRC -e PGPASSWORD -e PGOPTIONS="$safe_path" "$image" sh -c 'psql "$SRC" -tAc "SHOW server_version"')"
docker run --rm -e SRC -e PGPASSWORD "$image" sh -c 'pg_dump -Fc "$SRC"' > "$dump"
echo "Copie : $(stat -c %s "$dump") octets"
docker exec -i "$target" pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error -U veilix --role=veilix_app -d veilix < "$dump"

query="SELECT pg_catalog.string_agg(pg_catalog.format('SELECT %L, count(*) FROM %I.%I', table_name, table_schema, table_name), ' UNION ALL ') FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
sql="$(docker exec -e PGOPTIONS="$safe_path" "$target" psql -U veilix -d veilix -tAc "$query")"
docker run --rm -e SRC -e PGPASSWORD -e SQL="$sql" -e PGOPTIONS="$safe_path" "$image" sh -c 'psql "$SRC" -tAF " " -c "$SQL"' | LC_ALL=C sort > "$dump.src"
docker exec -e PGOPTIONS="$safe_path" "$target" psql -U veilix -d veilix -tAF " " -c "$sql" | LC_ALL=C sort > "$dump.dst"

if diff "$dump.src" "$dump.dst" > /dev/null; then
	echo "Comptes identiques sur $(wc -l < "$dump.dst") tables."
else
	echo "Comptes différents :" >&2
	diff "$dump.src" "$dump.dst" >&2
	exit 1
fi
