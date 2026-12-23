#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

mkdir -p "$work/bin"
cat > "$work/bin/docker" <<'FAUX'
#!/usr/bin/env bash
if [ "$1" = run ]; then
	mode=absent
	previous=""
	for arg in "$@"; do
		[ "$previous" = -e ] && [ "$arg" = PGSSLMODE ] && mode="${PGSSLMODE-}"
		previous="$arg"
	done
	echo "run $mode" >> "$FAKE_DOCKER_LOG"
	case "$*" in
		*"SHOW server_version"*) echo 18.1 ;;
		*pg_dump*) echo copie ;;
		*) echo "table 1" ;;
	esac
else
	printf '%s\n' "$*" >> "$FAKE_DOCKER_LOG.exec"
	[ "$2" = -i ] && cat > /dev/null
	case "$*" in
		*pg_roles*) echo "${FAKE_ROLE_COUNT:-1}" ;;
		*) echo "table 1" ;;
	esac
fi
FAUX
chmod +x "$work/bin/docker"

copy() {
	: > "$work/log"
	: > "$work/log.exec"
	printf '%s\n' "$1" | env PATH="$work/bin:$PATH" FAKE_DOCKER_LOG="$work/log" PG_IMAGE=postgres:test "${@:2}" "$here/app/copy-db.sh" cible > "$work/out" 2>&1
}

copy 'postgresql://ancien:secret@ancien.example.invalid:5432/base' || fail "copie refusée sans sslmode dans l'adresse : $(cat "$work/out")"
[ "$(sort -u "$work/log")" = "run require" ] || fail "TLS non imposé par défaut : $(sort -u "$work/log" | tr '\n' ' ')"

for weak in disable allow prefer 'pref%65r' 'require&sslmode=disable'; do
	if copy "postgresql://ancien:secret@ancien.example.invalid:5432/base?sslmode=$weak"; then
		fail "adresse acceptée avec sslmode=$weak"
	fi
	[ ! -s "$work/log" ] || fail "connexion tentée avec sslmode=$weak"
	grep -q "sslmode" "$work/out" || fail "message sans explication pour sslmode=$weak"
done

copy 'postgresql://ancien:secret@ancien.example.invalid:5432/base?sslmode=verify-full&sslrootcert=system' || fail "verify-full refusé : $(cat "$work/out")"
[ "$(sort -u "$work/log")" = "run require" ] || fail "TLS non transmis avec verify-full"

copy 'postgresql://ancien:secret@db:5432/base?sslmode=disable' COPY_DB_LOCAL=1 || fail "copie locale refusée : $(cat "$work/out")"
grep -q "sans TLS" "$work/out" || fail "copie locale sans avertissement"
[ "$(sort -u "$work/log")" = "run prefer" ] || fail "copie locale : mode inattendu $(sort -u "$work/log" | tr '\n' ' ')"

grep -q "pg_restore" "$work/log.exec" || fail "aucune restauration lancée"
restaurations="$(grep "pg_restore" "$work/log.exec")"
grep -q -- "-U veilix_app " <<< "$restaurations" || fail "restauration sans connexion directe en veilix_app : $(grep pg_restore "$work/log.exec")"
if grep -qE -- "--role|-U veilix " <<< "$restaurations"; then
	fail "restauration ouverte en superutilisateur : $(grep pg_restore "$work/log.exec")"
fi

grep -q "REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.alembic_version FROM veilix_api" "$work/log.exec" || fail "version du schéma copiée laissée modifiable par veilix_api"

if copy 'postgresql://ancien:secret@ancien.example.invalid:5432/base' FAKE_ROLE_COUNT=0; then
	fail "copie lancée sans rôle veilix_app limité"
fi
[ ! -s "$work/log" ] || fail "ancienne base lue alors que veilix_app manque"
grep -q "db-roles.sh" "$work/out" || fail "message sans explication quand veilix_app manque"

echo "copy-db.sh restaure en veilix_app, jamais en superutilisateur, et refuse tant que ce rôle limité n'existe pas."
echo "copy-db.sh impose TLS vers l'ancienne base, sauf copie locale explicite."
