#!/usr/bin/env bash
set -uo pipefail
ROOT="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)/veilix-frontend"
cd "$ROOT" || exit 1
if [ ! -d node_modules ]; then
  echo "Dépendances absentes : npm ci requis dans veilix-frontend avant la vérification." >&2
  exit 1
fi
status=0
step() { printf '\n== %s ==\n' "$1"; }

step "Types"
npx --no-install tsc --noEmit -p . || status=1

step "Lint"
npx --no-install eslint . --max-warnings=0 || status=1

step "Commentaires hors crédits Uiverse"
grep -rnE '^\s*(//|/\*|\{/\*)' app components lib hooks proxy.ts --include='*.ts' --include='*.tsx' --include='*.css' \
  | grep -vE 'From Uiverse.io|MIT License|^\S+:[0-9]+:\s*\*/|^\S+:[0-9]+:\s*/\*$' && status=1 || echo "aucun"

step "Couleurs violettes ou néon"
grep -rniE '#(8b5cf6|7c3aed|a855f7|9333ea|6d28d9|c026d3|d946ef|39ff14|00ff00|ff00ff)|\bpurple\b|\bviolet\b' app components --include='*.css' --include='*.tsx' && status=1 || echo "aucune"

step "Styles en ligne (dette visuelle)"
grep -rc 'style={{' app components --include='*.tsx' | awk -F: '$2>0' | sort -t: -k2 -nr | head -15
printf 'total : '; grep -ro 'style={{' app components --include='*.tsx' | wc -l

step "Tests navigateur"
if [ "${SKIP_E2E:-0}" != "1" ]; then npx --no-install playwright test "$@" || status=1; else echo "ignorés (SKIP_E2E=1)"; fi

exit $status
