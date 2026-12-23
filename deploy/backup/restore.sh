#!/usr/bin/env bash
set -euo pipefail
umask 077

if [ "$#" -eq 2 ] && [ "$1" = - ]; then
	file=-
	key=""
	target="$2"
elif [ "$#" -eq 3 ]; then
	file="$1"
	key="$2"
	target="$3"
else
	echo "Usage : restore.sh - <conteneur de la base, par exemple veilix-prod-db-1>, sauvegarde déchiffrée sur l'entrée standard" >&2
	echo "        restore.sh <sauvegarde.age> <clé-privée-age> <conteneur de la base>" >&2
	exit 2
fi
safe_path="-c search_path=pg_catalog,pg_temp"

if [ "$(docker exec -e PGOPTIONS="$safe_path" "$target" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM pg_roles WHERE rolname = 'veilix_app' AND NOT rolsuper")" != "1" ]; then
	echo "Rôle veilix_app absent de $target : lancez d'abord db-roles.sh." >&2
	exit 1
fi

if [ "$file" = - ]; then
	plain="$(mktemp -p /dev/shm veilix-restauration.XXXXXX)"
	trap 'rm -f "$plain"' EXIT
	cat > "$plain"
	docker exec -i "$target" pg_restore --list < "$plain" > /dev/null 2>&1 || { echo "Entrée illisible (sauvegarde PostgreSQL déchiffrée attendue) : base $target inchangée." >&2; exit 1; }
else
	age -d -i "$key" "$file" > /dev/null || { echo "Sauvegarde illisible avec cette clé : base $target inchangée." >&2; exit 1; }
fi
docker exec -e PGOPTIONS="$safe_path -c client_min_messages=warning" "$target" psql -q -v ON_ERROR_STOP=1 -U veilix_app -d veilix -c "DROP SCHEMA IF EXISTS public CASCADE" -c "CREATE SCHEMA public"
if [ "$file" = - ]; then
	docker exec -i "$target" pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction -U veilix_app -d veilix < "$plain"
else
	age -d -i "$key" "$file" | docker exec -i "$target" pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction -U veilix_app -d veilix
fi
docker exec -e PGOPTIONS="$safe_path" "$target" psql -q -v ON_ERROR_STOP=1 -U veilix_app -d veilix -c "REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.alembic_version FROM veilix_api"
