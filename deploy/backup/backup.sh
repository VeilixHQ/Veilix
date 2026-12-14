#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${AGE_RECIPIENT:?AGE_RECIPIENT manquant}"
: "${STORAGEBOX_TARGET:?STORAGEBOX_TARGET manquant}"
: "${BACKUP_SOURCES:?BACKUP_SOURCES manquant}"
: "${HEARTBEAT_URL:?HEARTBEAT_URL manquant : URL de battement de cœur, ou « aucune » pour ne pas en utiliser}"
workdir="${BACKUP_WORKDIR:-/var/lib/veilix-backup}"
slot="$(date +%u-%H)"
paused=""

mkdir -p "$workdir"
trap '[ -z "$paused" ] || docker unpause "$paused" >/dev/null 2>&1 || true' EXIT

heartbeat() {
	[ "$HEARTBEAT_URL" = aucune ] && return 0
	curl -fsS -m 10 --retry 3 -o /dev/null "$HEARTBEAT_URL$1" || echo "Battement de cœur injoignable : $HEARTBEAT_URL$1" >&2
}

archive() {
	local rc=0
	tar "$@" || rc=$?
	if [ "$rc" -eq 1 ]; then
		echo "Avertissement : fichiers modifiés pendant la copie, archive envoyée quand même." >&2
		return 0
	fi
	return "$rc"
}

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
	name="$project-$service-$slot.age"
	if docker exec "$project-$service-1" pg_dump -U "$user" -Fc "$database" | age -r "$AGE_RECIPIENT" -o "$workdir/$name" && upload "$workdir/$name" "$name"; then
		rm -f "$workdir/$name"
	else
		fail_entry "$project-$service" "$name"
	fi
done

for entry in ${BACKUP_PATHS:-}; do
	label="${entry%%=*}"
	path="${entry#*=}"
	container=""
	if [[ "$path" == *@* ]]; then
		container="${path##*@}"
		path="${path%@*}"
	fi
	name="$label-$slot.age"
	copied=0
	if [ -n "$container" ] && docker pause "$container" >/dev/null; then
		paused="$container"
	fi
	if { [ -z "$container" ] || [ -n "$paused" ]; } && archive -C "$path" -cf - . | age -r "$AGE_RECIPIENT" -o "$workdir/$name"; then
		copied=1
	fi
	if [ -n "$paused" ]; then
		docker unpause "$paused" >/dev/null || echo "Impossible de relancer le conteneur $paused" >&2
		paused=""
	fi
	if [ "$copied" -eq 1 ] && upload "$workdir/$name" "$name"; then
		rm -f "$workdir/$name"
	else
		fail_entry "$label" "$name"
	fi
done

if [ -n "${BACKUP_SECRETS:-}" ]; then
	read -ra secrets <<<"$BACKUP_SECRETS"
	name="secrets-$slot.age"
	if printf '%s\n' "${secrets[@]}" | grep -qv '^/'; then
		fail_entry "secrets (chemins absolus attendus)" "$name"
	elif tar -C / -cf - -- "${secrets[@]#/}" | age -r "$AGE_RECIPIENT" -o "$workdir/$name" && upload "$workdir/$name" "$name"; then
		rm -f "$workdir/$name"
	else
		fail_entry secrets "$name"
	fi
fi

if [ "$status" -eq 0 ]; then
	heartbeat ""
else
	heartbeat /fail
fi

exit "$status"
