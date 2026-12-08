#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 3 ]; then
	echo "Usage : restore.sh <sauvegarde.age> <clé-privée-age> <DATABASE_URL>" >&2
	exit 2
fi

file="$1"
key="$2"
database_url="$3"

age -d -i "$key" "$file" | docker run --rm -i --network host "${PG_IMAGE:-postgres:18-alpine}" pg_restore --clean --if-exists --no-owner --no-privileges -d "$database_url"
