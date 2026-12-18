#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
project=veilix-rp
stack="$tmp/rp.env"
db="$project-db-1"
api="$project-api-1"

compose() {
	docker compose --project-directory "$here/app" -f "$here/app/compose.yml" --env-file "$stack" "$@"
}

cleanup() {
	compose down -v > /dev/null 2>&1 || true
	docker rmi "$project-api" "$project-migrate" > /dev/null 2>&1 || true
	rm -rf "$tmp"
}
trap cleanup EXIT

db_passwords() {
	sed -n "s/^DB_APP_PASSWORD=//p" "$1"
	sed -n "s/^DB_API_PASSWORD=//p" "$1"
}

fail() {
	echo "ÉCHEC : $1" >&2
	compose logs --no-color migrate api 2>&1 | tail -30 >&2 || true
	exit 1
}

password() {
	head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
}

if [ -n "${API_IMAGE:-}" ]; then
	docker tag "$API_IMAGE" "$project-api"
else
	docker build -q -f "$here/../Backend/docker/Dockerfile" -t "$project-api" "$here/../Backend" > /dev/null
fi
docker tag "$project-api" "$project-migrate"

sed -E \
	-e "s/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=$project/" \
	-e "s#^STACK_ENV_FILE=.*#STACK_ENV_FILE=$stack#" \
	-e 's/^API_PORT=.*/API_PORT=58103/' \
	-e 's/^WEB_PORT=.*/WEB_PORT=58104/' \
	-e 's/^MEM_DB=.*/MEM_DB=256m/' \
	-e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(password)/" \
	-e "s/^DB_APP_PASSWORD=.*/DB_APP_PASSWORD=$(password)/" \
	-e "s/^DB_API_PASSWORD=.*/DB_API_PASSWORD=$(password)/" \
	-e 's/^APP_ENV=.*/APP_ENV=development/' \
	-e "s/^ENCRYPTION_KEY=.*/ENCRYPTION_KEY=$(head -c 32 /dev/urandom | base64 | tr '+/' '-_')/" \
	-e "s/^HMAC_SECRET=.*/HMAC_SECRET=$(password)/" \
	-e 's/^KEK_PROVIDER=.*/KEK_PROVIDER=local/' \
	-e 's/^BETA_SCHEDULER_ENABLED=.*/BETA_SCHEDULER_ENABLED=false/' \
	-e 's/^LAUNCH_NOTIFY_ENABLED=.*/LAUNCH_NOTIFY_ENABLED=false/' \
	-e 's/^MAILGUN_DOMAIN=$/MAILGUN_DOMAIN=essai.invalid/' \
	-e 's/^MAILGUN_API_KEY=$/MAILGUN_API_KEY=essai/' \
	-e 's/^MAILGUN_SIGNING_KEY=$/MAILGUN_SIGNING_KEY=essai/' \
	"$here/app/env.example" > "$stack"

compose up -d --wait db > /dev/null 2>&1 || fail "base indisponible"
db_passwords "$stack" | "$here/app/db-roles.sh" "$db" > /dev/null
compose up -d --no-build --wait --wait-timeout 120 api > "$tmp/up.log" 2>&1 || { cat "$tmp/up.log" >&2; fail "API indisponible"; }

[ "$(docker inspect -f '{{.State.ExitCode}}' "$project-migrate-1")" = 0 ] || fail "migrations en échec"
psql_su() {
	docker exec "$db" psql -tA -U veilix -d veilix -c "$1"
}
[ "$(psql_su "SELECT count(*) FROM alembic_version")" = 1 ] || fail "migrations non appliquées"
[ "$(psql_su "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'S', 'v') AND pg_get_userbyid(c.relowner) <> 'veilix_app'")" = 0 ] || fail "objets créés hors de veilix_app"
[ "$(psql_su "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'")" -gt 10 ] || fail "schéma incomplet"

for var in POSTGRES_PASSWORD DB_APP_PASSWORD DB_API_PASSWORD; do
	[ -z "$(docker exec "$api" printenv "$var" 2>/dev/null || true)" ] || fail "$var présent dans l'environnement de l'API"
done

cat > "$tmp/sonde.py" <<'PY'
import sys
from sqlalchemy import text
from app.db.session import engine

with engine.connect() as conn:
    user = conn.execute(text("SELECT current_user")).scalar()
    tables = conn.execute(text("SELECT count(*) FROM alembic_version")).scalar()
print(user, tables)
for statement in ("CREATE TABLE public.intrus (id int)", "DROP TABLE public.alembic_version", "ALTER TABLE public.alembic_version ADD COLUMN x int", "TRUNCATE public.alembic_version"):
    try:
        with engine.begin() as conn:
            conn.execute(text(statement))
    except Exception:
        continue
    print("autorisé :", statement)
    sys.exit(1)
PY
result="$(docker exec -i -w /app -e PYTHONPATH=/app "$api" python -W ignore - < "$tmp/sonde.py")" || fail "l'API peut modifier le schéma : $result"
[ "$result" = "veilix_api 1" ] || fail "connexion de l'API : $result"

temoin="temoin-journal-$(password)@exemple.test"
docker exec "$db" psql -q -U veilix -d veilix -c "CREATE TABLE public.essai_journal (valeur text UNIQUE)" -c "INSERT INTO public.essai_journal VALUES ('$temoin')" > /dev/null
! docker exec "$db" psql -q -U veilix -d veilix -c "INSERT INTO public.essai_journal VALUES ('$temoin')" > /dev/null 2>&1 || fail "doublon accepté"
docker exec "$db" psql -q -U veilix -d veilix -c "DROP TABLE public.essai_journal" > /dev/null
journal="$(docker logs "$db" 2>&1)"
[[ "$journal" == *"duplicate key"* ]] || fail "erreur absente du journal de la base"
[[ "$journal" != *"$temoin"* && "$journal" != *STATEMENT* && "$journal" != *DETAIL* ]] || fail "le journal de la base contient la requête en erreur ou sa valeur"

for _ in $(seq 1 60); do
	curl -sf -o /dev/null "http://127.0.0.1:58103/" && break
	sleep 1
done
curl -sf -o /dev/null "http://127.0.0.1:58103/" || fail "API sans réponse sur son port"

echo "OK : migrations sous veilix_app, API sous veilix_api sans droit sur le schéma ni mot de passe du superutilisateur"
