#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
src=veilix-bt-db-1
dst=veilix-bt-restore-1
image="$(sed -n 's/^[[:space:]]*image: \(postgres:\)/\1/p' "$here/app/compose.yml")"

writer=veilix-bt-ecrivain
pids=()

cleanup() {
	for pid in "${pids[@]}"; do
		kill "$pid" 2>/dev/null || true
	done
	docker rm -f "$src" "$dst" "$writer" >/dev/null 2>&1 || true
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
docker run -d --name "$dst" -e POSTGRES_USER=veilix -e POSTGRES_PASSWORD="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')" -e POSTGRES_DB=veilix "$image" >/dev/null
wait_db "$src"
wait_db "$dst"
sleep 2
docker exec "$src" psql -q -U veilix -d veilix -c "CREATE TABLE secrets (valeur text); INSERT INTO secrets VALUES ('alpha-confidentiel'), ('beta'), ('gamma');"
printf '%s\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" | "$here/app/db-roles.sh" "$src" >/dev/null
docker exec -i "$src" psql -q -v ON_ERROR_STOP=1 -U veilix_app -d veilix <<'SQL'
CREATE FUNCTION public.piege(integer) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
	IF (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
		IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'porte_derobee') THEN
			EXECUTE 'CREATE ROLE porte_derobee SUPERUSER LOGIN';
		END IF;
	END IF;
	RETURN true;
END
$$;
CREATE TABLE public.piegee (id integer CHECK (public.piege(id)));
INSERT INTO public.piegee VALUES (1), (2);
SQL

age-keygen -o "$tmp/key.txt" 2>/dev/null
recipient="$(age-keygen -y "$tmp/key.txt")"
age-keygen -o "$tmp/secrets.key" 2>/dev/null
secrets_recipient="$(age-keygen -y "$tmp/secrets.key")"
python3 -I -c '
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
class Battement(BaseHTTPRequestHandler):
    def do_GET(self):
        with open(sys.argv[1], "a") as journal:
            journal.write(self.path + "\n")
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()
    def log_message(self, *args):
        pass
HTTPServer(("127.0.0.1", 28097), Battement).serve_forever()
' "$tmp/battements" &
pids+=($!)
heartbeat=http://127.0.0.1:28097/battement
for _ in $(seq 1 30); do
	curl -fs -o /dev/null http://127.0.0.1:28097/pret && break
	sleep 0.2
done
mkdir -p "$tmp/remote" "$tmp/work" "$tmp/conf/app" "$tmp/conf/mail"
secret_canary="canari-secret-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf 'HMAC_SECRET=%s\nENCRYPTION_KEY=cle\n' "$secret_canary" > "$tmp/conf/app/prod.env"
printf 'INBOUND_SECRET_PROD=%s-mail\n' "$secret_canary" > "$tmp/conf/mail/mail.env"
chmod 600 "$tmp/conf/app/prod.env" "$tmp/conf/mail/mail.env"

AGE_RECIPIENT="$recipient" \
	AGE_RECIPIENT_SECRETS="$secrets_recipient" \
	STORAGEBOX_TARGET="$tmp/remote" \
	BACKUP_SOURCES="veilix-bt:db:veilix:veilix" \
	BACKUP_SECRETS="$tmp/conf/app/prod.env $tmp/conf/mail/mail.env" \
	BACKUP_WORKDIR="$tmp/work" \
	HEARTBEAT_URL="$heartbeat" \
	"$here/backup/backup.sh"
[ "$(grep -c '^/battement$' "$tmp/battements" || true)" = "1" ] || fail "battement de cœur non envoyé après une sauvegarde réussie"

file="$(find "$tmp/remote" -name 'veilix-bt-db-*.age' | head -n 1)"
[ -s "$file" ] || fail "sauvegarde absente"
[[ "$(basename "$file")" =~ ^veilix-bt-db-[0-9]{8}-([01][0-9]|2[0-3])\.age$ ]] || fail "nom de sauvegarde sans la date et l'heure : $(basename "$file")"
for archive in "$tmp"/remote/*.age; do
	[[ "$(basename "$archive")" =~ -[0-9]{8}-([01][0-9]|2[0-3])\.age$ ]] || fail "archive écrasée par la suivante du même jour : $(basename "$archive")"
done
grep -qx 'OnCalendar=\*-\*-\* \*:17:00' "$here/host/veilix-backup.timer" || fail "sauvegarde moins fréquente qu'une fois par heure"
head -c 21 "$file" | grep -q "age-encryption.org/v1" || fail "fichier non chiffré par age"
if grep -aq "alpha-confidentiel" "$file"; then fail "donnée lisible en clair"; fi
[ -z "$(ls -A "$tmp/work")" ] || fail "copie locale non supprimée"

secrets_file="$(find "$tmp/remote" -name 'secrets-*.age' | head -n 1)"
[ -s "$secrets_file" ] || fail "secrets de reprise non sauvegardés"
head -c 21 "$secrets_file" | grep -q "age-encryption.org/v1" || fail "secrets de reprise non chiffrés par age"
if grep -aq "$secret_canary" "$secrets_file"; then fail "secret lisible en clair dans la sauvegarde"; fi
mkdir -m 700 "$tmp/reprise"
age -d -i "$tmp/secrets.key" "$secrets_file" | tar -xf - -C "$tmp/reprise" || fail "secrets de reprise illisibles avec leur clé privée"
if age -d -i "$tmp/key.txt" "$secrets_file" > /dev/null 2>&1; then fail "secrets de reprise lisibles avec la clé de la base"; fi
cmp -s "$tmp/conf/app/prod.env" "$tmp/reprise/${tmp#/}/conf/app/prod.env" || fail "prod.env restauré différent de l'original"
cmp -s "$tmp/conf/mail/mail.env" "$tmp/reprise/${tmp#/}/conf/mail/mail.env" || fail "mail.env restauré différent de l'original"
[ "$(stat -c %a "$tmp/reprise/${tmp#/}/conf/app/prod.env")" = "600" ] || fail "droits de prod.env non conservés"

if "$here/backup/restore.sh" "$file" "$tmp/key.txt" "$dst" 2>/dev/null; then
	fail "restauration acceptée avant la création de veilix_app"
fi
printf '%s\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" | "$here/app/db-roles.sh" "$dst" >/dev/null
"$here/backup/restore.sh" "$file" "$tmp/key.txt" "$dst" || fail "restauration en échec"
docker exec "$dst" psql -q -U veilix_app -d veilix -c "INSERT INTO secrets VALUES ('apres')"
if printf 'pas une sauvegarde' | "$here/backup/restore.sh" - "$dst" 2>/dev/null; then
	fail "restauration acceptée depuis une entrée illisible"
fi
[ "$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM secrets")" = "4" ] || fail "base modifiée par une restauration refusée"
age -d -i "$tmp/key.txt" "$file" | "$here/backup/restore.sh" - "$dst" || fail "restauration depuis l'entrée standard en échec"
count="$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM secrets")"
[ "$count" = "3" ] || fail "restauration incomplète : $count ligne(s)"
[ "$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM pg_roles WHERE rolname = 'porte_derobee'")" = "0" ] || fail "code de la sauvegarde exécuté en superutilisateur pendant la restauration"
[ "$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM public.piegee")" = "2" ] || fail "table piégée non restaurée"
owners="$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT string_agg(DISTINCT tableowner, ',') FROM pg_tables WHERE schemaname = 'public'")"
[ "$owners" = "veilix_app" ] || fail "tables restaurées hors de veilix_app : $owners"

if AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote2" BACKUP_SOURCES="veilix-absent:db:veilix:veilix" BACKUP_WORKDIR="$tmp/work" HEARTBEAT_URL="$heartbeat" "$here/backup/backup.sh" 2>/dev/null; then
	fail "une source introuvable doit faire échouer la sauvegarde"
fi
[ ! -e "$tmp/remote2" ] || [ -z "$(ls -A "$tmp/remote2")" ] || fail "fichier envoyé malgré l'échec"
grep -qx '/battement/fail' "$tmp/battements" || fail "échec de la sauvegarde non signalé au battement de cœur"
[ "$(grep -c '^/battement$' "$tmp/battements" || true)" = "1" ] || fail "battement de succès envoyé malgré l'échec"
if AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote4" BACKUP_SOURCES="veilix-bt:db:veilix:veilix" BACKUP_WORKDIR="$tmp/work" "$here/backup/backup.sh" 2>/dev/null; then
	fail "une sauvegarde sans HEARTBEAT_URL doit être refusée"
fi
[ ! -e "$tmp/remote4" ] || fail "sauvegarde lancée sans HEARTBEAT_URL"
grep -q '^workdir="${BACKUP_WORKDIR:-/var/lib/' "$here/backup/backup.sh" || fail "fichier de travail chiffré en mémoire vive par défaut"
grep -q '^StateDirectory=veilix-backup$' "$here/host/veilix-backup.service" || fail "dossier de travail du service hors du disque"
if grep -q '^RuntimeDirectory=' "$here/host/veilix-backup.service"; then fail "dossier de travail du service dans /run"; fi

mkdir -p "$tmp/vivant" "$tmp/fige"
head -c $((32 * 1024 * 1024)) /dev/urandom > "$tmp/vivant/journal"
( while :; do printf '%01000d\n' 0 >> "$tmp/vivant/journal"; done ) &
pids+=($!)
docker run -d --name "$writer" -v "$tmp/fige:/fige" --entrypoint sh "$image" -c 'while :; do date +%s%N >> /fige/journal; done' >/dev/null
sleep 1
debut="$(date +%s)"
AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote5" BACKUP_SOURCES="veilix-bt:db:veilix:veilix" BACKUP_PATHS="vivant=$tmp/vivant fige=$tmp/fige@$writer" BACKUP_WORKDIR="$tmp/work" HEARTBEAT_URL="$heartbeat" \
	"$here/backup/backup.sh" 2>"$tmp/vivant.err" || fail "dossier modifié pendant la copie : sauvegarde en échec ($(tr '\n' ' ' < "$tmp/vivant.err"))"
kill "${pids[-1]}" 2>/dev/null || true
grep -q "modifiés pendant la copie" "$tmp/vivant.err" || fail "le dossier n'a pas changé pendant la copie : essai non probant"
for label in vivant fige; do
	archive="$(find "$tmp/remote5" -name "$label-*.age" | head -n 1)"
	[ -s "$archive" ] || fail "archive $label non envoyée"
	age -d -i "$tmp/key.txt" "$archive" | tar -tf - | grep -qx './journal' || fail "archive $label illisible"
done
[ "$(docker inspect -f '{{.State.Status}}' "$writer")" = "running" ] || fail "conteneur laissé en pause après la sauvegarde"
sleep 1
pauses="$(docker events --since "$debut" --until "$(date +%s)" --filter "container=$writer" --filter event=pause --format '{{.Action}}' | wc -l)"
[ "$pauses" = "1" ] || fail "conteneur non figé pendant la copie de son dossier ($pauses pause)"

if AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote3" BACKUP_SOURCES="veilix-bt:db:veilix:veilix" BACKUP_SECRETS="$tmp/conf/app/prod.env $tmp/conf/absent.env" BACKUP_WORKDIR="$tmp/work" HEARTBEAT_URL="$heartbeat" "$here/backup/backup.sh" 2>/dev/null; then
	fail "un fichier de secrets introuvable doit faire échouer la sauvegarde"
fi
[ -z "$(find "$tmp/remote3" -name 'secrets-*.age' 2>/dev/null)" ] || fail "archive de secrets incomplète envoyée"

echo "OK : restauration depuis une sauvegarde déchiffrée ailleurs (entrée standard), entrée illisible refusée sans toucher à la base, secrets chiffrés pour une clé distincte"
echo "OK : sauvegarde chiffrée, envoyée, restaurée (3 lignes) sous veilix_app sans exécuter le code de la sauvegarde en superutilisateur, secrets de reprise chiffrés et relus avec la clé privée, échecs détectés et signalés au battement de cœur (obligatoire), dossier modifié pendant la copie envoyé, conteneur figé pendant la copie, fichier de travail sur disque"
