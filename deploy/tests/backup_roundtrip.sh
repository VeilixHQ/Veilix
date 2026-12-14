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
docker run -d --name "$dst" -e POSTGRES_USER=veilix -e POSTGRES_PASSWORD="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')" -e POSTGRES_DB=veilix "$image" >/dev/null
wait_db "$src"
wait_db "$dst"
sleep 2
docker exec "$src" psql -q -U veilix -d veilix -c "CREATE TABLE secrets (valeur text); INSERT INTO secrets VALUES ('alpha-confidentiel'), ('beta'), ('gamma');"
printf '%s\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" | "$here/app/db-roles.sh" "$src" >/dev/null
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

if "$here/backup/restore.sh" "$file" "$tmp/key.txt" "$dst" 2>/dev/null; then
	fail "restauration acceptée avant la création de veilix_app"
fi
printf '%s\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" | "$here/app/db-roles.sh" "$dst" >/dev/null
"$here/backup/restore.sh" "$file" "$tmp/key.txt" "$dst" || fail "restauration en échec"
count="$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM secrets")"
[ "$count" = "3" ] || fail "restauration incomplète : $count ligne(s)"
[ "$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM pg_roles WHERE rolname = 'porte_derobee'")" = "0" ] || fail "code de la sauvegarde exécuté en superutilisateur pendant la restauration"
[ "$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT count(*) FROM public.piegee")" = "2" ] || fail "table piégée non restaurée"
owners="$(docker exec "$dst" psql -tA -U veilix -d veilix -c "SELECT string_agg(DISTINCT tableowner, ',') FROM pg_tables WHERE schemaname = 'public'")"
[ "$owners" = "veilix_app" ] || fail "tables restaurées hors de veilix_app : $owners"

if AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote2" BACKUP_SOURCES="veilix-absent:db:veilix:veilix" BACKUP_WORKDIR="$tmp/work" "$here/backup/backup.sh" 2>/dev/null; then
	fail "une source introuvable doit faire échouer la sauvegarde"
fi
[ ! -e "$tmp/remote2" ] || [ -z "$(ls -A "$tmp/remote2")" ] || fail "fichier envoyé malgré l'échec"

if AGE_RECIPIENT="$recipient" STORAGEBOX_TARGET="$tmp/remote3" BACKUP_SOURCES="veilix-bt:db:veilix:veilix" BACKUP_SECRETS="$tmp/conf/app/prod.env $tmp/conf/absent.env" BACKUP_WORKDIR="$tmp/work" "$here/backup/backup.sh" 2>/dev/null; then
	fail "un fichier de secrets introuvable doit faire échouer la sauvegarde"
fi
[ -z "$(find "$tmp/remote3" -name 'secrets-*.age' 2>/dev/null)" ] || fail "archive de secrets incomplète envoyée"

echo "OK : sauvegarde chiffrée, envoyée, restaurée (3 lignes) sous veilix_app sans exécuter le code de la sauvegarde en superutilisateur, secrets de reprise chiffrés et relus avec la clé privée, échecs détectés"
