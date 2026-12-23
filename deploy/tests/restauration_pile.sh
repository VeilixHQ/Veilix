#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
project=veilix-rt
db="$project-db-1"
stack="$tmp/rt.env"

compose() {
	docker compose --project-directory "$here/app" -f "$here/app/compose.yml" --env-file "$stack" "$@"
}

cleanup() {
	compose down -v >/dev/null 2>&1 || true
	rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

sql() {
	docker exec -e PGOPTIONS="-c search_path=pg_catalog,pg_temp" "$db" psql -tA -v ON_ERROR_STOP=1 -U veilix -d veilix -c "$1"
}

secret() {
	head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'
}

sed -E 's/^([A-Z_][A-Z0-9_]*)=$/\1=essai/' "$here/app/env.example" \
	| sed -E "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=$project/; s#^STACK_ENV_FILE=.*#STACK_ENV_FILE=$stack#; s/^API_PORT=.*/API_PORT=28095/; s/^WEB_PORT=.*/WEB_PORT=28096/; s/^MEM_DB=.*/MEM_DB=256m/" \
	| grep -vE '^(POSTGRES_PASSWORD|DB_[A-Z]+_PASSWORD)=' > "$stack"
for name in $(sed -n -E 's/^(POSTGRES_PASSWORD|DB_[A-Z]+_PASSWORD)=.*/\1/p' "$here/app/env.example"); do
	printf '%s=%s\n' "$name" "$(secret)" >> "$stack"
done

start_db() {
	compose up -d --wait --wait-timeout 120 db >/dev/null 2>&1 || fail "base de la pile indisponible"
}

db_roles() {
	cd "$here/app" && { sed -n 's/^DB_APP_PASSWORD=//p' "$stack"; sed -n 's/^DB_API_PASSWORD=//p' "$stack"; } | ./db-roles.sh "$db" >/dev/null
}

age-keygen -o "$tmp/key.txt" 2>/dev/null
mkdir -p "$tmp/remote" "$tmp/work"
start_db
db_roles
docker exec -i "$db" psql -q -v ON_ERROR_STOP=1 -U veilix_app -d veilix <<'SQL'
CREATE TABLE public.comptes (id serial PRIMARY KEY, nom text NOT NULL);
INSERT INTO public.comptes (nom) VALUES ('alice'), ('bruno'), ('chloe');
CREATE TABLE IF NOT EXISTS public.alembic_version (version_num varchar(32) PRIMARY KEY);
INSERT INTO public.alembic_version VALUES ('0031');
SQL

AGE_RECIPIENT="$(age-keygen -y "$tmp/key.txt")" STORAGEBOX_TARGET="$tmp/remote" BACKUP_SOURCES="$project:db:veilix:veilix" BACKUP_WORKDIR="$tmp/work" HEARTBEAT_URL=aucune \
	"$here/backup/backup.sh" || fail "sauvegarde de la pile en échec"
backup="$(find "$tmp/remote" -name "$project-db-*.age" | head -n 1)"
[ -s "$backup" ] || fail "sauvegarde de la pile absente"

docker exec -i "$db" psql -q -v ON_ERROR_STOP=1 -U veilix_app -d veilix <<'SQL'
INSERT INTO public.comptes (nom) VALUES ('apres-sauvegarde');
CREATE TABLE public.ajoutee_par_migration (id int);
UPDATE public.alembic_version SET version_num = '0032';
SQL

version_protegee() {
	if docker exec "$db" psql -q -U veilix_api -d veilix -c "UPDATE public.alembic_version SET version_num = 'faux'" >/dev/null 2>&1; then
		fail "$1 : veilix_api peut changer la version du schéma"
	fi
}

check_restored() {
	[ "$(sql "SELECT string_agg(nom, ',' ORDER BY id) FROM public.comptes")" = "alice,bruno,chloe" ] || fail "$1 : lignes de la sauvegarde non retrouvées"
	[ "$(sql "SELECT version_num FROM public.alembic_version")" = "0031" ] || fail "$1 : version du schéma non restaurée"
	[ "$(sql "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename = 'ajoutee_par_migration'")" = "0" ] || fail "$1 : table postérieure à la sauvegarde conservée"
	[ "$(sql "SELECT string_agg(DISTINCT tableowner, ',') FROM pg_tables WHERE schemaname = 'public'")" = "veilix_app" ] || fail "$1 : tables restaurées hors de veilix_app"
	[ "$(sql "SELECT nextval('public.comptes_id_seq')")" = "4" ] || fail "$1 : séquence non restaurée"
	[ "$(sql "SELECT rolpassword IS NULL FROM pg_authid WHERE rolname = 'veilix'")" = "t" ] || fail "$1 : mot de passe du superutilisateur rétabli"
	[ "$(docker exec "$db" psql -tA -U veilix_api -d veilix -c "SELECT count(*) FROM public.comptes" 2>/dev/null)" = "3" ] || fail "$1 : lignes restaurées illisibles par veilix_api"
	version_protegee "$1"
	if docker exec "$db" psql -q -U veilix_api -d veilix -c "DROP TABLE public.comptes" >/dev/null 2>&1; then
		fail "$1 : veilix_api peut supprimer une table restaurée"
	fi
}

compose stop api web >/dev/null 2>&1 || true
start_db
db_roles
"$here/backup/restore.sh" "$backup" "$tmp/key.txt" "$db" || fail "restauration sur place en échec"
version_protegee "juste après la restauration"
db_roles
check_restored "restauration sur place"

compose down -v >/dev/null 2>&1
start_db
db_roles
"$here/backup/restore.sh" "$backup" "$tmp/key.txt" "$db" || fail "restauration sur une pile neuve en échec"
db_roles
check_restored "restauration sur une pile neuve"

echo "OK : procédure de restauration du README déroulée sur la pile de deploy/app (sur place et sur une pile neuve) : données et version du schéma de la sauvegarde, tables postérieures supprimées, objets à veilix_app, lignes accessibles à veilix_api sans droit sur le schéma, superutilisateur sans mot de passe"
