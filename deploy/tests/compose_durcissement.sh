#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

filled_env() {
	sed -E 's/^([A-Z_][A-Z0-9_]*)=$/\1=essai/' "$1" > "$2"
	printf 'STACK_ENV_FILE=%s\n' "$2" >> "$2"
}

filled_env "$here/app/env.example" "$tmp/app.env"
filled_env "$here/mail/env.example" "$tmp/mail.env"
: > "$tmp/edge.env"

render() {
	docker compose --project-directory "$here/$1" -f "$here/$1/compose.yml" --env-file "$tmp/$1.env" config --format json 2>"$tmp/$1.err" > "$tmp/$1.json" || fail "$1/compose.yml invalide : $(cat "$tmp/$1.err")"
}

for stack in app mail edge; do
	render "$stack"
done

python3 -I - "$tmp" <<'PY' || fail "durcissement des fichiers Compose"
import json
import sys
from pathlib import Path

tmp = Path(sys.argv[1])
problems = []
for stack in ("app", "mail", "edge"):
    services = json.loads((tmp / f"{stack}.json").read_text())["services"]
    for name, service in services.items():
        limit = service.get("mem_limit")
        if limit is not None and str(service.get("memswap_limit")) != str(limit):
            problems.append(f"{stack}/{name} : memswap_limit ({service.get('memswap_limit')}) différent de mem_limit ({limit})")
for problem in problems:
    print(problem, file=sys.stderr)
sys.exit(1 if problems else 0)
PY

echo "OK : aucun conteneur limité en mémoire ne peut utiliser le swap"
