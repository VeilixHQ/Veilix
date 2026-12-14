#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${AGE_RECIPIENT:?AGE_RECIPIENT manquant}"
: "${STORAGEBOX_TARGET:?STORAGEBOX_TARGET manquant}"
: "${BACKUP_SOURCES:?BACKUP_SOURCES manquant}"
workdir="${BACKUP_WORKDIR:-/run/veilix-backup}"
day="$(date +%u)"

mkdir -p "$workdir"

upload() {
	local file="$1" name="$2"
	if [[ "$STORAGEBOX_TARGET" == /* ]]; then
		mkdir -p "$STORAGEBOX_TARGET"
		cp "$file" "$STORAGEBOX_TARGET/$name"
	else
		local host="${STORAGEBOX_TARGET%%:*}" dir="${STORAGEBOX_TARGET#*:}"
		printf 'put %s %s/%s\n' "$file" "$dir" "$name" | sftp -q -P 23 -b - "$host"
	fi
}

fail_entry() {
	echo "Échec de la sauvegarde : $1" >&2
	rm -f "$workdir/$2"
	status=1
}

status=0

for source in $BACKUP_SOURCES; do
	IFS=: read -r project service database user <<<"$source"
	name="$project-$service-$day.age"
	if docker exec "$project-$service-1" pg_dump -U "$user" -Fc "$database" | age -r "$AGE_RECIPIENT" -o "$workdir/$name" && upload "$workdir/$name" "$name"; then
		rm -f "$workdir/$name"
	else
		fail_entry "$project-$service" "$name"
	fi
done

for entry in ${BACKUP_PATHS:-}; do
	label="${entry%%=*}"
	path="${entry#*=}"
	name="$label-$day.age"
	if tar -C "$path" -cf - . | age -r "$AGE_RECIPIENT" -o "$workdir/$name" && upload "$workdir/$name" "$name"; then
		rm -f "$workdir/$name"
	else
		fail_entry "$label" "$name"
	fi
done

if [ -n "${BACKUP_SECRETS:-}" ]; then
	read -ra secrets <<<"$BACKUP_SECRETS"
	name="secrets-$day.age"
	if printf '%s\n' "${secrets[@]}" | grep -qv '^/'; then
		fail_entry "secrets (chemins absolus attendus)" "$name"
	elif tar -C / -cf - -- "${secrets[@]#/}" | age -r "$AGE_RECIPIENT" -o "$workdir/$name" && upload "$workdir/$name" "$name"; then
		rm -f "$workdir/$name"
	else
		fail_entry secrets "$name"
	fi
fi

if [ "$status" -eq 0 ] && [ -n "${HEARTBEAT_URL:-}" ]; then
	curl -fsS -m 10 -o /dev/null "$HEARTBEAT_URL" || true
fi

exit "$status"
