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
	[ "$2" = -i ] && cat > /dev/null
	echo "table 1"
fi
FAUX
chmod +x "$work/bin/docker"

copy() {
	: > "$work/log"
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

echo "copy-db.sh impose TLS vers l'ancienne base, sauf copie locale explicite."
