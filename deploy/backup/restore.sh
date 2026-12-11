#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
	echo "Usage : restore.sh <sauvegarde.age> <clé-privée-age>, adresse DATABASE_URL sur l'entrée standard" >&2
	exit 2
fi

file="$1"
key="$2"
image="${PG_IMAGE:-$(sed -n 's/^[[:space:]]*image: //p' "$(dirname "$0")/../app/compose.yml")}"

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

IFS= read -rs database_url
if [[ ! "$database_url" =~ ^(postgres(ql)?://[^:/@]+):([^@]*)@(.+)$ ]]; then
	echo "Adresse refusée : postgresql://utilisateur:motdepasse@hôte:port/base attendue." >&2
	exit 2
fi
TARGET_URL="${BASH_REMATCH[1]}@${BASH_REMATCH[4]}"
encoded_password="${BASH_REMATCH[3]}"
url_decode "$encoded_password" PGPASSWORD
export TARGET_URL PGPASSWORD

age -d -i "$key" "$file" | docker run --rm -i --network host -e TARGET_URL -e PGPASSWORD "$image" sh -c 'pg_restore --clean --if-exists --no-owner --no-privileges -d "$TARGET_URL"'
