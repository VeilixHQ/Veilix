#!/usr/bin/env bash
set -uo pipefail

ROOT=$(git rev-parse --show-toplevel)
WORK="$ROOT/.agent-seo"
TRUSTED="${AGENT_SEO_DIR:?AGENT_SEO_DIR doit désigner la copie protégée des scripts}"
BUILDER="${AGENT_SEO_BUILDER:-seo-build}"
SITE="/home/$BUILDER/site"
MAX_ATTEMPTS=${AGENT_MAX_ATTEMPTS:-3}
PORT=3123
GIT_SAFE=(-c core.hooksPath=/dev/null -c core.fsmonitor=false)
mkdir -p "$WORK"
cd "$ROOT" || exit 1

RESEAU=()
for v in HTTPS_PROXY HTTP_PROXY NO_PROXY https_proxy http_proxy no_proxy NODE_EXTRA_CA_CERTS SSL_CERT_FILE; do
  [ -n "${!v:-}" ] && RESEAU+=("$v=${!v}")
done

as_builder() {
  sudo -u "$BUILDER" env -i PATH="$PATH" HOME="/home/$BUILDER" NEXT_TELEMETRY_DISABLED=1 "${RESEAU[@]}" bash -c 'cd "$0" && exec "$@"' "$SITE" "$@"
}

sync_site() {
  sudo rsync -a --delete --exclude node_modules --exclude .next "$ROOT/veilix-frontend/" "$SITE/"
  sudo chown -R "$BUILDER:$BUILDER" "$SITE"
}

restore_environment() {
  sudo cp "$TRUSTED/git-config" "$ROOT/.git/config"
  sudo chown "$(id -u):$(id -g)" "$ROOT/.git/config"
  find "$ROOT/.git/hooks" -type f -delete 2>/dev/null
  rm -f "$ROOT/.git/info/attributes"
  cp "$TRUSTED/claude-settings.json" "$HOME/.claude/settings.json"
  git "${GIT_SAFE[@]}" checkout -q HEAD -- .claude 2>/dev/null
  git "${GIT_SAFE[@]}" clean -fdxq -- .claude CLAUDE.md ':(glob)**/CLAUDE.md' ':(glob)**/AGENTS.md' ':(glob)**/.claude/**' 2>/dev/null
}

isolate_builder_network() {
  RESEAU=()
  local table
  for table in iptables ip6tables; do
    sudo "$table" -I OUTPUT 1 -m owner --uid-owner "$BUILDER" ! -o lo -j REJECT || return 1
  done
}

start_site() {
  as_builder npx next start -p "$PORT" > "$WORK/next.log" 2>&1 &
  for _ in $(seq 1 60); do
    curl -fsS "http://127.0.0.1:$PORT/sitemap.xml" > /dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

stop_site() {
  sudo pkill -u "$BUILDER" > /dev/null 2>&1 || true
  sleep 1
}

build_site() {
  as_builder npm run build > "$WORK/build.log" 2>&1 || { tail -n 80 "$WORK/build.log"; return 1; }
}

scope_check() {
  node "$TRUSTED/scope-check.mjs"
}

verify() {
  echo "== Contrôle du périmètre"
  scope_check || return 1
  sync_site
  echo "== Lint"
  as_builder npm run lint || return 1
  echo "== Types"
  as_builder npx tsc --noEmit || return 1
  echo "== Compilation"
  build_site || return 1
  echo "== Contrôle SEO"
  start_site || { echo "Le site ne démarre pas"; tail -n 40 "$WORK/next.log"; return 1; }
  node "$TRUSTED/seo-check.mjs" "http://127.0.0.1:$PORT" https://veilix.fr --baseline "$TRUSTED/baseline.json"
  local rc=$?
  stop_site
  return $rc
}

echo "== État de départ"
restore_environment
sync_site
as_builder npm ci --no-audit --no-fund > "$WORK/npm.log" 2>&1 || { tail -n 40 "$WORK/npm.log"; exit 1; }
isolate_builder_network || { echo "Impossible de couper le réseau du compte de compilation"; exit 1; }
build_site || exit 1
start_site || exit 1
node "$TRUSTED/seo-check.mjs" "http://127.0.0.1:$PORT" https://veilix.fr --write-baseline "$WORK/baseline.json" > "$WORK/audit.txt"
stop_site
sudo install -m 644 "$WORK/baseline.json" "$TRUSTED/baseline.json"
cat "$WORK/audit.txt"

FEEDBACK=""
PASSED=0
for attempt in $(seq 1 "$MAX_ATTEMPTS"); do
  echo "== Passage $attempt / $MAX_ATTEMPTS"
  restore_environment
  PROMPT="$(cat "$TRUSTED/prompt.md")"
  if [ -n "$FEEDBACK" ]; then
    PROMPT="$PROMPT

## Correction demandée
La vérification automatique a échoué. Corrige précisément ces erreurs sans annuler le travail utile :
$FEEDBACK"
  fi
  MODEL_ARGS=()
  [ -n "${AGENT_MODEL:-}" ] && MODEL_ARGS=(--model "$AGENT_MODEL")
  claude -p "$PROMPT" "${MODEL_ARGS[@]}" \
    --permission-mode acceptEdits \
    --allowedTools "Read(./veilix-frontend/**)" "Read(./.agent-seo/**)" "Edit(./veilix-frontend/**)" "Write(./veilix-frontend/**)" "Write(./.agent-seo/summary.md)" "Glob" "Grep" \
    --disallowedTools "Bash" "WebFetch" "WebSearch" "NotebookEdit" "Task" \
    --max-turns "${AGENT_MAX_TURNS:-80}" > "$WORK/agent-$attempt.log" 2>&1
  tail -n 30 "$WORK/agent-$attempt.log"
  restore_environment

  if scope_check | grep -q "AUCUN CHANGEMENT"; then
    echo "Aucune modification proposée"
    echo "none" > "$WORK/result"
    exit 0
  fi

  if verify > "$WORK/verify-$attempt.log" 2>&1; then
    cat "$WORK/verify-$attempt.log"
    PASSED=1
    break
  fi
  stop_site
  cat "$WORK/verify-$attempt.log"
  FEEDBACK="$(grep -E "ERREUR|error|Error|ÉCHEC|Type error|Failed" "$WORK/verify-$attempt.log" | head -n 60)"
  [ -z "$FEEDBACK" ] && FEEDBACK="$(tail -n 60 "$WORK/verify-$attempt.log")"
done

if [ "$PASSED" != 1 ] || ! scope_check > "$WORK/scope-final.log" 2>&1; then
  echo "Échec après $MAX_ATTEMPTS passages : modifications abandonnées"
  git "${GIT_SAFE[@]}" checkout -- . && git "${GIT_SAFE[@]}" clean -fdq -- veilix-frontend
  echo "failed" > "$WORK/result"
  exit 1
fi

TITLE="$(head -n 1 "$WORK/summary.md" 2>/dev/null | tr -d '\r' | cut -c1-90)"
[ -z "$TITLE" ] && TITLE="SEO : améliorations du référencement"
BODY="$(tail -n +2 "$WORK/summary.md" 2>/dev/null | head -n 40)"
if printf '%s\n%s' "$TITLE" "$BODY" | grep -qiE 'claude|anthropic|co-authored-by|généré par'; then
  TITLE="SEO : améliorations du référencement"
  BODY=""
fi
printf '%s' "$TITLE" > "$WORK/title"
printf '%s' "$BODY" > "$WORK/body"
git "${GIT_SAFE[@]}" add -A -- veilix-frontend
git "${GIT_SAFE[@]}" -c user.name="VeilixHQ" -c user.email="${VEILIX_GIT_EMAIL}" commit -q -m "$TITLE" -m "$BODY"
echo "committed" > "$WORK/result"
git "${GIT_SAFE[@]}" log -1 --format='%H %an | %s'
