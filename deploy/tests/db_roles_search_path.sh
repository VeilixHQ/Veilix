#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
image="$(sed -n 's/^[[:space:]]*image: //p' "$here/app/compose.yml")"
db=veilix-dr-db-1
password="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"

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

printf '%s\n' "$password" | "$here/app/db-roles.sh" "$db" >/dev/null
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

printf '%s\n' "$password" | "$here/app/db-roles.sh" "$db" >/dev/null
super="$(docker exec "$db" psql -tA -U veilix -d veilix -c "SELECT rolsuper FROM pg_roles WHERE rolname = 'veilix_app'")"
[ "$super" = "f" ] || fail "veilix_app est devenu superutilisateur en relançant db-roles.sh"
owner="$(docker exec "$db" psql -tA -U veilix -d veilix -c "SELECT tableowner FROM pg_tables WHERE tablename = 'reste_a_veilix'")"
[ "$owner" = "veilix_app" ] || fail "db-roles.sh n'a pas transféré la table : $owner"

echo "OK : db-roles.sh n'exécute aucune fonction de l'application en superutilisateur"
