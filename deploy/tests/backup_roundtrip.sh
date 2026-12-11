#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
src=veilix-bt-db-1
dst=veilix-bt-restore-1
image="$(sed -n 's/^[[:space:]]*image: //p' "$here/app/compose.yml")"

cleanup() {
	docker rm -f "$src" "$dst" >/dev/null 2>&1 || true
	rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

wait_db() {
	for _ in $(seq 1 30); do
		docker exec "$1" pg_isready -U veilix -d veilix >/dev/null 2>&1 && return 0
		sleep 1
	done
	fail "base $1 indisponible"
}

docker run -d --name "$src" -e POSTGRES_USER=veilix -e POSTGRES_PASSWORD=veilix -e POSTGRES_DB=veilix "$image" >/dev/null
restore_secret="$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
restore_password="restau\\ration\\n@\\x41%-$restore_secret"
docker run -d --name "$dst" -p 127.0.0.1:55432:5432 -e POSTGRES_USER=veilix -e POSTGRES_PASSWORD="$restore_password" -e POSTGRES_DB=veilix "$image" >/dev/null
wait_db "$src"
wait_db "$dst"
sleep 2
docker exec "$src" psql -q -U veilix -d veilix -c "CREATE TABLE secrets (valeur text); INSERT INTO secrets VALUES ('alpha-confidentiel'), ('beta'), ('gamma');"

age-keygen -o "$tmp/key.txt" 2>/dev/null
recipient="$(age-keygen -y "$tmp/key.txt")"
mkdir -p "$tmp/remote" "$tmp/work"

AGE_RECIPIENT="$recipient" \
	STORAGEBOX_TARGET="$tmp/remote" \
	BACKUP_SOURCES="veilix-bt:db:veilix:veilix" \
	BACKUP_WORKDIR="$tmp/work" \
	"$here/backup/backup.sh"

file="$tmp/remote/veilix-bt-db-$(date +%u).age"
[ -s "$file" ] || fail "sauvegarde absente : $file"
head -c 21 "$file" | grep -q "age-encryption.org/v1" || fail "fichier non chiffré par age"
if grep -aq "alpha-confidentiel" "$file"; then fail "donnée lisible en clair"; fi
[ -z "$(ls -A "$tmp/work")" ] || fail "copie locale non supprimée"

encoded_password="${restore_password//%/%25}"
printf 'postgresql://veilix:%s@127.0.0.1:55432/veilix\n' "${encoded_password//@/%40}" | "$here/backup/restore.sh" "$file" "$tmp/key.txt" &
restore_pid=$!
while kill -0 "$restore_pid" 2>/dev/null; do
	if pgrep -f -- "$restore_secret" >/dev/null; then
		kill "$restore_pid" 2>/dev/null || true
		fail "mot de passe de la base visible dans la liste des processus"
	fi
done
wait "$restore_pid" || fail "restauration en échec"
count="$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM secrets")"
[ "$count" = "3" ] || fail "restauration incomplète : $count ligne(s)"

if AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote2" BACKUP_SOURCES="veilix-absent:db:veilix:veilix" BACKUP_WORKDIR="$tmp/work" "$here/backup/backup.sh" 2>/dev/null; then
	fail "une source introuvable doit faire échouer la sauvegarde"
fi
[ ! -e "$tmp/remote2" ] || [ -z "$(ls -A "$tmp/remote2")" ] || fail "fichier envoyé malgré l'échec"

echo "OK : sauvegarde chiffrée, envoyée, restaurée (3 lignes), échec détecté"
