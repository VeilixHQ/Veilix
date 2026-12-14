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
mkdir -p "$tmp/remote" "$tmp/work" "$tmp/conf/app" "$tmp/conf/mail"
secret_canary="canari-secret-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf 'HMAC_SECRET=%s\nENCRYPTION_KEY=cle\n' "$secret_canary" > "$tmp/conf/app/prod.env"
printf 'INBOUND_SECRET_PROD=%s-mail\n' "$secret_canary" > "$tmp/conf/mail/mail.env"
chmod 600 "$tmp/conf/app/prod.env" "$tmp/conf/mail/mail.env"

AGE_RECIPIENT="$recipient" \
	STORAGEBOX_TARGET="$tmp/remote" \
	BACKUP_SOURCES="veilix-bt:db:veilix:veilix" \
	BACKUP_SECRETS="$tmp/conf/app/prod.env $tmp/conf/mail/mail.env" \
	BACKUP_WORKDIR="$tmp/work" \
	"$here/backup/backup.sh"

file="$tmp/remote/veilix-bt-db-$(date +%u).age"
[ -s "$file" ] || fail "sauvegarde absente : $file"
head -c 21 "$file" | grep -q "age-encryption.org/v1" || fail "fichier non chiffré par age"
if grep -aq "alpha-confidentiel" "$file"; then fail "donnée lisible en clair"; fi
[ -z "$(ls -A "$tmp/work")" ] || fail "copie locale non supprimée"

secrets_file="$(find "$tmp/remote" -name 'secrets-*.age' | head -n 1)"
[ -s "$secrets_file" ] || fail "secrets de reprise non sauvegardés"
head -c 21 "$secrets_file" | grep -q "age-encryption.org/v1" || fail "secrets de reprise non chiffrés par age"
if grep -aq "$secret_canary" "$secrets_file"; then fail "secret lisible en clair dans la sauvegarde"; fi
mkdir -m 700 "$tmp/reprise"
age -d -i "$tmp/key.txt" "$secrets_file" | tar -xf - -C "$tmp/reprise" || fail "secrets de reprise illisibles avec la clé privée"
cmp -s "$tmp/conf/app/prod.env" "$tmp/reprise/${tmp#/}/conf/app/prod.env" || fail "prod.env restauré différent de l'original"
cmp -s "$tmp/conf/mail/mail.env" "$tmp/reprise/${tmp#/}/conf/mail/mail.env" || fail "mail.env restauré différent de l'original"
[ "$(stat -c %a "$tmp/reprise/${tmp#/}/conf/app/prod.env")" = "600" ] || fail "droits de prod.env non conservés"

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

if AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote3" BACKUP_SOURCES="veilix-bt:db:veilix:veilix" BACKUP_SECRETS="$tmp/conf/app/prod.env $tmp/conf/absent.env" BACKUP_WORKDIR="$tmp/work" "$here/backup/backup.sh" 2>/dev/null; then
	fail "un fichier de secrets introuvable doit faire échouer la sauvegarde"
fi
[ -z "$(find "$tmp/remote3" -name 'secrets-*.age' 2>/dev/null)" ] || fail "archive de secrets incomplète envoyée"

echo "OK : sauvegarde chiffrée, envoyée, restaurée (3 lignes), secrets de reprise chiffrés et relus avec la clé privée, échecs détectés"
