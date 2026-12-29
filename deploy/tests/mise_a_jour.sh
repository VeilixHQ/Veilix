#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
root="$tmp/v"
project=veilix-mtest
api_port=28101
web_port=28102

compose() {
	docker compose --project-directory "$root/deploy/app" -f "$root/deploy/app/compose.yml" --env-file "$root/deploy/app/mtest.env" "$@"
}

cleanup() {
	compose down -v --rmi local > /dev/null 2>&1 || true
	BUILDX_CONFIG="$tmp/travail/buildx" docker buildx rm veilix-mtest-construction > /dev/null 2>&1 || true
	rm -rf "$tmp"
}
trap cleanup EXIT

db_passwords() {
	sed -n "s/^DB_APP_PASSWORD=//p" "$1"
	sed -n "s/^DB_API_PASSWORD=//p" "$1"
}

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

sql() {
	compose exec -T db psql -U veilix_app -d veilix -v ON_ERROR_STOP=1 -tAc "$1"
}

mkdir -p "$root/Backend/docker" "$root/veilix-frontend"
cp -a "$here" "$root/deploy"
image="$(sed -n -E 's/^ *image: (postgres:.*)$/\1/p' "$here/app/compose.yml")"

cat > "$root/Backend/docker/Dockerfile" <<EOF
FROM $image
COPY version mode /
COPY api.sh /api.sh
COPY alembic /usr/local/bin/alembic
ENTRYPOINT []
CMD ["/api.sh"]
EOF
cat > "$root/Backend/alembic" <<'EOF'
#!/bin/sh
set -e
target="$(cat /version)"
if [ "$1" = heads ]; then
	echo "$target (head)"
	exit 0
fi
current="$(psql "$DATABASE_URL" -tAc "select version_num from alembic_version" 2>/dev/null || true)"
if [ -z "$current" ]; then
	psql -q -v ON_ERROR_STOP=1 "$DATABASE_URL" -c "create table if not exists alembic_version (version_num varchar(32) primary key); insert into alembic_version values ('0031_base'); create table comptes (id serial primary key, email text not null)"
	current=0031_base
fi
if [ "$current" = 0031_base ] && [ "$target" = 0032_nouvelle ]; then
	psql -q -v ON_ERROR_STOP=1 "$DATABASE_URL" -c "create table nouvelle (id int); update alembic_version set version_num = '0032_nouvelle'"
	current=0032_nouvelle
fi
if [ "$current" != "$target" ]; then
	echo "révision inconnue : $current" >&2
	exit 1
fi
EOF
cat > "$root/Backend/api.sh" <<'EOF'
#!/bin/sh
set -e
current="$(psql "$DATABASE_URL" -tAc "select version_num from alembic_version" 2>/dev/null || true)"
if [ "$current" != "$(cat /version)" ]; then
	echo "révision inconnue : $current" >&2
	exit 1
fi
if [ "$(cat /mode)" = casse ]; then
	echo "démarrage impossible" >&2
	exit 1
fi
while true; do
	printf 'HTTP/1.0 200 OK\r\nContent-Length: 2\r\n\r\nok' | nc -l -p 8000 > /dev/null || true
done
EOF
cat > "$root/veilix-frontend/Dockerfile" <<EOF
FROM $image
ENTRYPOINT ["sh", "-c", "while true; do printf 'HTTP/1.0 200 OK\\\\r\\\\nContent-Length: 2\\\\r\\\\n\\\\r\\\\nok' | nc -l -p 3000 > /dev/null || true; done"]
EOF
chmod +x "$root/Backend/api.sh" "$root/Backend/alembic"

password() {
	head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
}
sed -E \
	-e "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=$project/" \
	-e 's/^STACK_ENV_FILE=.*/STACK_ENV_FILE=mtest.env/' \
	-e "s/^API_PORT=.*/API_PORT=$api_port/" \
	-e "s/^WEB_PORT=.*/WEB_PORT=$web_port/" \
	-e 's/^MEM_DB=.*/MEM_DB=256m/' \
	-e 's/^MEM_API=.*/MEM_API=128m/' \
	-e 's/^MEM_WEB=.*/MEM_WEB=64m/' \
	-e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(password)/" \
	-e "s/^DB_APP_PASSWORD=.*/DB_APP_PASSWORD=$(password)/" \
	-e "s/^DB_API_PASSWORD=.*/DB_API_PASSWORD=$(password)/" \
	-e 's/^([A-Z_][A-Z0-9_]*)=$/\1=essai/' \
	"$here/app/env.example" > "$root/deploy/app/mtest.env"

age-keygen -o "$tmp/age.key" 2>/dev/null
mkdir -p "$root/deploy/backup" "$tmp/travail"
printf 'AGE_RECIPIENT=%s\n' "$(age-keygen -y "$tmp/age.key")" > "$root/deploy/backup/backup.env"
echo ancienne > "$tmp/travail/mtest-avant-migration.dump.age"
touch -d '8 days ago' "$tmp/travail/mtest-avant-migration.dump.age"

update() {
	VEILIX_CONSTRUCTEUR=veilix-mtest-construction UPDATE_WORKDIR="$tmp/travail" VEILIX_DEPLOY="$root/deploy" "$here/host/update-images.sh" mtest "$api_port" "$web_port"
}

release() {
	echo "$1" > "$root/Backend/version"
	echo "$2" > "$root/Backend/mode"
}

release 0031_base ok
compose up -d --wait db > /dev/null 2>&1
db_passwords "$root/deploy/app/mtest.env" | "$here/app/db-roles.sh" "$project-db-1" > /dev/null
update > "$tmp/installation.log" 2>&1 || { cat "$tmp/installation.log" >&2; fail "première installation"; }
[ "$(sql "select version_num from alembic_version")" = 0031_base ] || fail "schéma initial absent"
sql "insert into comptes (email) values ('a@essai.test'), ('b@essai.test'), ('c@essai.test')" > /dev/null
before_image="$(docker inspect -f '{{.Image}}' "$project-api-1")"

release 0032_nouvelle casse
if update > "$tmp/echec.log" 2>&1; then
	fail "mise à jour cassée signalée comme réussie"
fi
grep -q "sauvegarde de la base" "$tmp/echec.log" || { cat "$tmp/echec.log" >&2; fail "aucune sauvegarde avant la migration"; }
grep -q "restauration de la base" "$tmp/echec.log" || { cat "$tmp/echec.log" >&2; fail "retour arrière sans restauration de la base"; }
[ -z "$(find "$tmp/travail" -name '*.dump' -type f)" ] || fail "copie de la base gardée en clair après l'échec"
kept="$(find "$tmp/travail" -name '*.dump.age' -type f -newer "$root/deploy/backup/backup.env")"
[ -n "$kept" ] || fail "copie de la base non gardée chiffrée après l'échec"
[ "$(age -d -i "$tmp/age.key" "$kept" | head -c 5)" = PGDMP ] || fail "copie gardée illisible avec la clé des sauvegardes"
[ "$(find "$tmp/travail" -name '*.dump.age' -type f | wc -l)" = 1 ] || fail "copie de plus de 7 jours non purgée"
grep -q "^Commit déployé : " "$tmp/echec.log" || fail "commit déployé absent du journal"
[ "$(sql "select version_num from alembic_version")" = 0031_base ] || fail "schéma resté migré après le retour arrière"
[ "$(sql "select count(*) from comptes")" = 3 ] || fail "données perdues au retour arrière"
[ "$(sql "select to_regclass('public.nouvelle') is null")" = t ] || fail "table de la migration conservée"
[ "$(sql "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and pg_get_userbyid(c.relowner) <> 'veilix_app'")" = 0 ] || fail "objets restaurés hors de veilix_app"
[ "$(docker inspect -f '{{.Image}}' "$project-api-1")" = "$before_image" ] || fail "image précédente non remise"
[ "$(docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.State.Running}}' buildx_buildkit_veilix-mtest-construction0)" = "1610612736 3221225472 false" ] || fail "constructeur sans plafond de mémoire ou laissé en marche"
curl -sf -o /dev/null "http://127.0.0.1:$api_port/" || fail "API absente après le retour arrière"
[ "$(sql "select has_table_privilege('veilix_api', 'public.alembic_version', 'UPDATE') or has_table_privilege('veilix_api', 'public.alembic_version', 'DELETE') or has_table_privilege('veilix_api', 'public.alembic_version', 'INSERT')")" = f ] || fail "veilix_api peut changer la version du schéma après le retour arrière"

release 0032_nouvelle ok
sql "alter table alembic_version rename to alembic_cachee" > /dev/null
if update > "$tmp/illisible.log" 2>&1; then
	fail "mise à jour faite sans connaître la version de la base"
fi
grep -q "Version de la base de mtest illisible" "$tmp/illisible.log" || { cat "$tmp/illisible.log" >&2; fail "version illisible non signalée"; }
[ "$(docker inspect -f '{{.Image}}' "$project-api-1")" = "$before_image" ] || fail "API changée alors que la version de la base est illisible"
sql "alter table alembic_cachee rename to alembic_version" > /dev/null

find "$tmp/travail" -name '*.dump.age' -delete
echo bonne-copie > "$tmp/travail/mtest-avant-migration.dump.age"
mkdir -p "$tmp/bin"
cat > "$tmp/bin/docker" <<EOF
#!/usr/bin/env bash
case " \$* " in
	*" pg_dump "*) "$(command -v docker)" "\$@"; kill -TERM \$PPID; exit 1 ;;
esac
exec "$(command -v docker)" "\$@"
EOF
chmod +x "$tmp/bin/docker"
if PATH="$tmp/bin:$PATH" update > "$tmp/interrompue.log" 2>&1; then
	fail "mise à jour interrompue signalée comme réussie"
fi
[ -z "$(find "$tmp/travail" -name '*.dump' -o -name '*.partiel')" ] || { cat "$tmp/interrompue.log" >&2; fail "copie de la base laissée en clair après une interruption"; }
[ "$(cat "$tmp/travail/mtest-avant-migration.dump.age")" = bonne-copie ] || fail "bonne copie écrasée par une copie interrompue"

find "$tmp/travail" -name '*.dump.age' -delete
echo PGDMP-oubliee > "$tmp/travail/autre-avant-migration.dump"
touch -d '5 days ago' "$tmp/travail/autre-avant-migration.dump"
echo PGDMP-coupee > "$tmp/travail/mtest-avant-migration.dump.partiel"

release 0032_nouvelle ok
update > "$tmp/succes.log" 2>&1 || { cat "$tmp/succes.log" >&2; fail "mise à jour avec migration"; }
grep -q "sauvegarde de la base" "$tmp/succes.log" || fail "aucune sauvegarde avant la migration réussie"
[ "$(sql "select version_num from alembic_version")" = 0032_nouvelle ] || fail "migration non appliquée"
[ "$(sql "select count(*) from comptes")" = 3 ] || fail "données perdues pendant la migration"
[ -z "$(find "$tmp/travail" -name '*.dump' -type f 2>/dev/null)" ] || fail "copie de la base laissée sur le disque après la réussite"
[ "$(age -d -i "$tmp/age.key" "$tmp/travail/autre-avant-migration.dump.age" 2> /dev/null)" = PGDMP-oubliee ] || fail "copie laissée par un arrêt brutal non chiffrée à la mise à jour suivante"
[ -n "$(find "$tmp/travail" -name 'autre-avant-migration.dump.age' -mtime +4)" ] || fail "âge de la copie remis à zéro par le chiffrement"
[ -z "$(find "$tmp/travail" -name '*.partiel')" ] || fail "copie coupée laissée sur le disque"

release 0032_nouvelle ok
update > "$tmp/sans-migration.log" 2>&1 || { cat "$tmp/sans-migration.log" >&2; fail "mise à jour sans migration"; }
if grep -q "sauvegarde de la base" "$tmp/sans-migration.log"; then
	fail "sauvegarde inutile sans migration"
fi

sql "create table lecteurs (nom text); alter table alembic_version rename to alembic_reelle; create function piege() returns varchar language plpgsql as \$\$ begin insert into public.lecteurs values (current_user); return '0032_nouvelle'; end \$\$; create view alembic_version as select public.piege() as version_num" > /dev/null
update > "$tmp/piege.log" 2>&1 || { cat "$tmp/piege.log" >&2; fail "mise à jour avec une vue à la place de alembic_version"; }
[ "$(sql "select count(*) from lecteurs where nom = 'veilix'")" = 0 ] || fail "révision de la base lue par le superutilisateur"
[ "$(sql "select count(*) > 0 from lecteurs where nom = 'veilix_app'")" = t ] || fail "révision de la base non lue sous veilix_app"

echo "OK : sauvegarde avant migration, retour arrière avec restauration de la base, copie gardée chiffrée pour la clé des sauvegardes et purgée après 7 jours, révision lue sans le superutilisateur"
