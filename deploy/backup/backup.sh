#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${AGE_RECIPIENT:?AGE_RECIPIENT manquant}"
: "${STORAGEBOX_TARGET:?STORAGEBOX_TARGET manquant}"
: "${BACKUP_SOURCES:?BACKUP_SOURCES manquant}"
: "${HEARTBEAT_URL:?HEARTBEAT_URL manquant : URL de battement de cœur, ou « aucune » pour ne pas en utiliser}"
workdir="${BACKUP_WORKDIR:-/var/lib/veilix-backup}"
slot="$(date -u +%Y%m%d-%H)"
retention_days=7
partiel=.partiel
declare -A failed=()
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
		cp "$file" "$STORAGEBOX_TARGET/$name$partiel"
		mv -f "$STORAGEBOX_TARGET/$name$partiel" "$STORAGEBOX_TARGET/$name"
	else
		local host="${STORAGEBOX_TARGET%%:*}" dir="${STORAGEBOX_TARGET#*:}"
		printf 'put %s %s/%s\nrename %s/%s %s/%s\n' "$file" "$dir" "$name$partiel" "$dir" "$name$partiel" "$dir" "$name" | sftp -q -P 23 -b - "$host"
	fi
}

remote_list() {
	if [[ "$STORAGEBOX_TARGET" == /* ]]; then
		ls -1 "$STORAGEBOX_TARGET"
	else
		local host="${STORAGEBOX_TARGET%%:*}" dir="${STORAGEBOX_TARGET#*:}" line
		printf 'ls -1 %s\n' "$dir" | sftp -q -P 23 -b - "$host" | while IFS= read -r line; do
			[[ "$line" == "sftp>"* ]] || printf '%s\n' "${line##*/}"
		done
		return "${PIPESTATUS[1]}"
	fi
}

remote_remove() {
	if [[ "$STORAGEBOX_TARGET" == /* ]]; then
		rm -f -- "$STORAGEBOX_TARGET/$1"
	else
		local host="${STORAGEBOX_TARGET%%:*}" dir="${STORAGEBOX_TARGET#*:}"
		printf 'rm %s/%s\n' "$dir" "$1" | sftp -q -P 23 -b - "$host" > /dev/null
	fi
}

purge() {
	local names name stamp limit oldest="" left=()
	local -A newest=()
	limit=$(( $(date -u +%s) - retention_days * 86400 ))
	if ! names="$(remote_list)"; then
		echo "Échec de la purge : liste des sauvegardes illisible." >&2
		status=1
		return
	fi
	while IFS= read -r name; do
		if [[ "$name" =~ -([0-9]{8})-([0-9]{2})\.age$ ]]; then
			stamp="$(date -u -d "${BASH_REMATCH[1]} ${BASH_REMATCH[2]}:00" +%s)"
			if [ -z "$oldest" ] || [ "$stamp" -lt "$oldest" ]; then
				oldest="$stamp"
			fi
			if [ "$stamp" -gt "${newest[${name%-*-*}]:-0}" ]; then
				newest[${name%-*-*}]="$stamp"
			fi
		fi
	done <<<"$names"
	while IFS= read -r name; do
		if [[ "$name" == *.age"$partiel" ]]; then
			echo "Envoi interrompu effacé de la Storage Box : $name" >&2
			remote_remove "$name" || left+=("$name")
			continue
		fi
		[[ "$name" == *.age ]] || continue
		if [[ "$name" =~ -([0-9]{8})-([0-9]{2})\.age$ ]]; then
			stamp="$(date -u -d "${BASH_REMATCH[1]} ${BASH_REMATCH[2]}:00" +%s)"
			[ "$stamp" -lt "$limit" ] || continue
			if [ -n "${failed[${name%-*-*}]:-}" ] && [ "$stamp" -eq "${newest[${name%-*-*}]}" ]; then
				echo "Conservé au-delà de $retention_days jours : $name, dernière sauvegarde de ${name%-*-*} tant que la nouvelle échoue." >&2
				continue
			fi
		elif [[ "$name" =~ -[1-7](-([01][0-9]|2[0-3]))?\.age$ ]]; then
			[ -n "$oldest" ] && [ "$oldest" -le "$limit" ] || continue
		else
			echo "Fichier inconnu sur la Storage Box, ni sauvegarde ni purge : $name" >&2
			status=1
			continue
		fi
		remote_remove "$name" || left+=("$name")
	done <<<"$names"
	if [ "${#left[@]}" -gt 0 ]; then
		echo "Échec de la purge : ${left[*]} conservé au-delà de $retention_days jours." >&2
		status=1
	fi
}

fail_entry() {
	echo "Échec de la sauvegarde : $1" >&2
	rm -f "$workdir/$2"
	failed[${2%-"$slot".age}]=1
	status=1
}

status=0

for source in $BACKUP_SOURCES; do
	IFS=: read -r project service database user <<<"$source"
	name="$project-$service-$slot.age"
	if docker exec "$project-$service-1" pg_dump -U "$user" -Fc --exclude-table-data=public.relay_copies "$database" | age -r "$AGE_RECIPIENT" -o "$workdir/$name" && upload "$workdir/$name" "$name"; then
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
	secrets_recipient="${AGE_RECIPIENT_SECRETS:-}"
	if [ -z "$secrets_recipient" ] || [ "$secrets_recipient" = "$AGE_RECIPIENT" ]; then
		echo "Échec de la sauvegarde : AGE_RECIPIENT_SECRETS absent ou égal à AGE_RECIPIENT, secrets chiffrés pour la clé de la base en attendant une clé distincte." >&2
		secrets_recipient="$AGE_RECIPIENT"
		status=1
	fi
	if grep -qv '^/' <<< "$(printf '%s\n' "${secrets[@]}")"; then
		fail_entry "secrets (chemins absolus attendus)" "$name"
	elif tar -C / -cf - -- "${secrets[@]#/}" | age -r "$secrets_recipient" -o "$workdir/$name" && upload "$workdir/$name" "$name"; then
		rm -f "$workdir/$name"
	else
		fail_entry secrets "$name"
	fi
fi

purge

if [ "$status" -eq 0 ]; then
	heartbeat ""
else
	heartbeat /fail
fi

exit "$status"
