#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
	echo "Usage : restore.sh <sauvegarde.age> <clé-privée-age>, adresse DATABASE_URL sur l'entrée standard" >&2
	exit 2
fi

file="$1"
key="$2"
image="${PG_IMAGE:-$(sed -n 's/^[[:space:]]*image: //p' "$(dirname "$0")/../app/compose.yml")}"

IFS= read -rs database_url
if [[ ! "$database_url" =~ ^(postgres(ql)?://[^:/@]+):([^@]*)@(.+)$ ]]; then
	echo "Adresse refusée : postgresql://utilisateur:motdepasse@hôte:port/base attendue." >&2
	exit 2
fi
TARGET_URL="${BASH_REMATCH[1]}@${BASH_REMATCH[4]}"
encoded_password="${BASH_REMATCH[3]}"
printf -v PGPASSWORD '%b' "${encoded_password//%/\\x}"
export TARGET_URL PGPASSWORD

age -d -i "$key" "$file" | docker run --rm -i --network host -e TARGET_URL -e PGPASSWORD "$image" sh -c 'pg_restore --clean --if-exists --no-owner --no-privileges -d "$TARGET_URL"'
