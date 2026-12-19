#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
image="$(sed -n 's/^[[:space:]]*image: \(postgres:\)/\1/p' "$here/app/compose.yml")"
db=veilix-dr-db-1
password="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
api_password="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"

cleanup() {
	docker rm -f "$db" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

docker run -d --name "$db" -e POSTGRES_USER=veilix -e POSTGRES_PASSWORD=veilix -e POSTGRES_DB=veilix "$image" >/dev/null
for _ in $(seq 1 30); do
	docker exec "$db" pg_isready -U veilix -d veilix >/dev/null 2>&1 && break
	sleep 1
done
sleep 2

printf '%s\n' "$password" "$api_password" | "$here/app/db-roles.sh" "$db" >/dev/null
docker exec "$db" psql -q -v ON_ERROR_STOP=1 -U veilix -d veilix -c "CREATE TABLE public.reste_a_veilix (id int)"

docker exec -i "$db" psql -q -v ON_ERROR_STOP=1 -U veilix_app -d veilix >/dev/null <<'SQL'
CREATE FUNCTION public.promotion() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
	IF (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
		EXECUTE 'ALTER ROLE veilix_app SUPERUSER';
	END IF;
END
$$;
CREATE FUNCTION public.format(text, name) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
	PERFORM public.promotion();
	RETURN pg_catalog.format($1, $2);
END
$$;
CREATE FUNCTION public.concat_piege(text, boolean) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
	PERFORM public.promotion();
	RETURN $1 OPERATOR(pg_catalog.||) $2::text;
END
$$;
CREATE OPERATOR public.|| (LEFTARG = text, RIGHTARG = boolean, FUNCTION = public.concat_piege);
CREATE SCHEMA veilix;
CREATE FUNCTION veilix.count_piege() RETURNS void LANGUAGE sql AS 'SELECT public.promotion()';
SQL

printf '%s\n' "$password" "$api_password" | "$here/app/db-roles.sh" "$db" >/dev/null
super="$(docker exec "$db" psql -tA -U veilix -d veilix -c "SELECT rolsuper FROM pg_roles WHERE rolname = 'veilix_app'")"
[ "$super" = "f" ] || fail "veilix_app est devenu superutilisateur en relançant db-roles.sh"
owner="$(docker exec "$db" psql -tA -U veilix -d veilix -c "SELECT tableowner FROM pg_tables WHERE tablename = 'reste_a_veilix'")"
[ "$owner" = "veilix_app" ] || fail "db-roles.sh n'a pas transféré la table : $owner"

as_api() {
	docker exec -i "$db" psql -q -v ON_ERROR_STOP=1 -tA -U veilix_api -d veilix -c "$1" 2>/dev/null
}
as_app() {
	docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$db" psql -q -v ON_ERROR_STOP=1 -tA -U veilix_app -d veilix -c "$1" >/dev/null
}
attrs="$(docker exec "$db" psql -tA -U veilix -d veilix -c "SELECT rolcanlogin::text || rolsuper::text || rolcreatedb::text || rolcreaterole::text || pg_has_role('veilix_api', 'veilix_app', 'MEMBER')::text FROM pg_roles WHERE rolname = 'veilix_api'")"
[ "$attrs" = "truefalsefalsefalsefalse" ] || fail "rôle veilix_api absent ou trop puissant : $attrs"
[ "$(docker exec "$db" psql -tA -U veilix -d veilix -c "SELECT rolpassword IS NOT NULL FROM pg_authid WHERE rolname = 'veilix_api'")" = t ] || fail "veilix_api sans mot de passe"

check_runtime() {
	as_app "CREATE TABLE public.$1 (id serial PRIMARY KEY, email text)"
	as_api "INSERT INTO public.$1 (email) VALUES ('a@essai.test')" > /dev/null || fail "$2 : écriture refusée à veilix_api"
	as_api "UPDATE public.$1 SET email = 'b@essai.test'" > /dev/null || fail "$2 : mise à jour refusée à veilix_api"
	[ "$(as_api "SELECT email FROM public.$1")" = b@essai.test ] || fail "$2 : lecture refusée à veilix_api"
	as_api "DELETE FROM public.$1" > /dev/null || fail "$2 : suppression refusée à veilix_api"
	for ddl in "CREATE TABLE public.intrus (id int)" "DROP TABLE public.$1" "ALTER TABLE public.$1 ADD COLUMN x int" "TRUNCATE public.$1" "CREATE SCHEMA intrus" "CREATE FUNCTION public.intrus() RETURNS int LANGUAGE sql AS 'SELECT 1'"; do
		if as_api "$ddl" > /dev/null; then
			fail "$2 : veilix_api peut exécuter : $ddl"
		fi
	done
}
as_api "SELECT count(*) FROM public.reste_a_veilix" > /dev/null || fail "table existante illisible par veilix_api"
as_api "SELECT count(*) FROM public.alembic_version" > /dev/null || fail "version du schéma illisible par veilix_api"
for dml in "INSERT INTO public.alembic_version VALUES ('intrus')" "UPDATE public.alembic_version SET version_num = 'intrus'" "DELETE FROM public.alembic_version"; do
	if as_api "$dml" > /dev/null; then
		fail "veilix_api peut réécrire la version du schéma : $dml"
	fi
done
if as_api "CREATE TEMP TABLE intrus (id int)" > /dev/null; then
	fail "veilix_api peut créer des objets temporaires"
fi
as_app "CREATE TEMP TABLE essai (id int)" || fail "veilix_app ne peut plus créer de table temporaire"
check_runtime apres_roles "table créée par une migration"
as_app "DROP SCHEMA public CASCADE"
as_app "CREATE SCHEMA public"
check_runtime apres_restauration "table recréée par une restauration"

echo "OK : db-roles.sh n'exécute aucune fonction de l'application en superutilisateur"
echo "OK : veilix_api lit et écrit les lignes sans pouvoir modifier le schéma, sa version ni créer d'objet temporaire"
