#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 3 ]; then
	echo "Usage : restore.sh <sauvegarde.age> <clé-privée-age> <conteneur de la base, par exemple veilix-prod-db-1>" >&2
	exit 2
fi

file="$1"
key="$2"
target="$3"
safe_path="-c search_path=pg_catalog,pg_temp"

if [ "$(docker exec -e PGOPTIONS="$safe_path" "$target" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM pg_roles WHERE rolname = 'veilix_app' AND NOT rolsuper")" != "1" ]; then
	echo "Rôle veilix_app absent de $target : lancez d'abord db-roles.sh." >&2
	exit 1
fi

age -d -i "$key" "$file" | docker exec -i "$target" pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error -U veilix_app -d veilix
