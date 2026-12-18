#!/usr/bin/env bash
set -uo pipefail

ROOT=$(git rev-parse --show-toplevel)
WORK="$ROOT/.agent-seo"
TRUSTED="${AGENT_SEO_DIR:?AGENT_SEO_DIR doit désigner la copie protégée des scripts}"
source "$TRUSTED/fonctions.sh"
BUILDER="${AGENT_SEO_BUILDER:-seo-build}"
SITE="/home/$BUILDER/site"
AGENT="${AGENT_SEO_USER:-seo-agent}"
AGENT_HOME="/home/$AGENT"
AGENT_REPO="$AGENT_HOME/repo"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
MAX_ATTEMPTS=${AGENT_MAX_ATTEMPTS:-3}
PORT=3123
mkdir -p "$WORK"
cd "$ROOT" || exit 1

RESEAU=()
for v in HTTPS_PROXY HTTP_PROXY NO_PROXY https_proxy http_proxy no_proxy NODE_EXTRA_CA_CERTS SSL_CERT_FILE; do
  [ -n "${!v:-}" ] && RESEAU+=("$v=${!v}")
done
RESEAU_AGENT=("${RESEAU[@]}")

stop_user() {
  local _
  for _ in $(seq 1 20); do
    sudo pkill -KILL -u "$1" > /dev/null 2>&1 || return 0
    sleep 0.2
  done
}

stop_everything() {
  stop_user "$BUILDER"
  stop_user "$AGENT"
}
trap stop_everything EXIT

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

prepare_agent() {
  stop_user "$AGENT"
  sudo rm -rf "$AGENT_REPO" "$AGENT_HOME/.claude" "$AGENT_HOME/.claude.json"
  sudo mkdir -p "$AGENT_REPO/.agent-seo" "$AGENT_HOME/.claude"
  sudo rsync -a --no-links --no-specials --no-devices --exclude node_modules --exclude .next "$ROOT/veilix-frontend/" "$AGENT_REPO/veilix-frontend/"
  local f
  for f in brief.json audit.txt; do
    if [ -f "$WORK/$f" ] && [ ! -L "$WORK/$f" ]; then
      sudo cp "$WORK/$f" "$AGENT_REPO/.agent-seo/$f"
    fi
  done
  sudo chown -R "$AGENT:$AGENT" "$AGENT_HOME"
  sudo install -o root -g root -m 644 "$TRUSTED/claude-settings.json" "$AGENT_HOME/.claude/settings.json"
}

run_agent() {
  sudo -u "$AGENT" env -i PATH="$PATH" HOME="$AGENT_HOME" "${RESEAU_AGENT[@]}" \
    bash -c 'IFS= read -r ANTHROPIC_API_KEY; export ANTHROPIC_API_KEY; cd "$0" && exec "$@" < /dev/null' "$AGENT_REPO" claude "$@" <<< "${ANTHROPIC_API_KEY:-}"
}

collect_agent() {
  stop_user "$AGENT"
  sudo rsync -a --delete --no-links --no-specials --no-devices --chmod=D755,F644 --exclude node_modules --exclude .next \
    "$AGENT_REPO/veilix-frontend/" "$ROOT/veilix-frontend/"
  sudo chown -R "$(id -u):$(id -g)" "$ROOT/veilix-frontend"
  retirer_fichiers_ignores
  rm -f "$WORK/summary.md"
  local summary="$AGENT_REPO/.agent-seo/summary.md"
  if sudo test -f "$summary" && ! sudo test -L "$summary"; then
    sudo cat -- "$summary" | head -c 8000 > "$WORK/summary.md"
  fi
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
  stop_user "$BUILDER"
}

build_site() {
  as_builder npm run build > "$WORK/build.log" 2>&1 || { tail -n 80 "$WORK/build.log" | sed 's/^/| /'; return 1; }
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
  start_site || { echo "Le site ne démarre pas"; tail -n 40 "$WORK/next.log" | sed 's/^/| /'; return 1; }
  node "$TRUSTED/seo-check.mjs" "http://127.0.0.1:$PORT" https://veilix.fr --baseline "$TRUSTED/baseline.json"
  local rc=$?
  stop_site
  return $rc
}

echo "== État de départ"
restore_environment
if [ -e "$WORK/brief.json" ] && ! node "$TRUSTED/brief-check.mjs" "$WORK/brief.json"; then
  rm -f "$WORK/brief.json"
fi
sync_site
as_builder npm ci --no-audit --no-fund > "$WORK/npm.log" 2>&1 || { tail -n 40 "$WORK/npm.log" | sed 's/^/| /'; exit 1; }
isolate_builder_network || { echo "Impossible de couper le réseau du compte de compilation"; exit 1; }
build_site || exit 1
start_site || exit 1
node "$TRUSTED/seo-check.mjs" "http://127.0.0.1:$PORT" https://veilix.fr --write-baseline "$WORK/baseline.json" > "$WORK/audit.txt"
stop_site
sudo install -m 644 "$WORK/baseline.json" "$TRUSTED/baseline.json"
afficher_journal "$WORK/audit.txt"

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
  prepare_agent
  run_agent -p "$PROMPT" "${MODEL_ARGS[@]}" \
    --permission-mode acceptEdits \
    --allowedTools "Read(./veilix-frontend/**)" "Read(./.agent-seo/**)" "Edit(./veilix-frontend/**)" "Write(./veilix-frontend/**)" "Write(./.agent-seo/summary.md)" "Glob" "Grep" \
    --disallowedTools "Bash" "WebFetch" "WebSearch" "NotebookEdit" "Task" \
    --max-turns "${AGENT_MAX_TURNS:-80}" > "$WORK/agent-$attempt.log" 2>&1
  echo "Réponse de l'agent : $(wc -l < "$WORK/agent-$attempt.log") lignes, non affichées"
  collect_agent
  restore_environment

  if grep -q "AUCUN CHANGEMENT" <<< "$(scope_check)"; then
    echo "Aucune modification proposée"
    echo "none" > "$WORK/result"
    exit 0
  fi

  if verify > "$WORK/verify-$attempt.log" 2>&1; then
    afficher_journal "$WORK/verify-$attempt.log"
    PASSED=1
    break
  fi
  stop_site
  afficher_journal "$WORK/verify-$attempt.log"
  FEEDBACK="$(retour_pour_agent "$WORK/verify-$attempt.log")"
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
if grep -qiE 'claude|anthropic|co-authored-by|généré par' <<< "$TITLE
$BODY"; then
  TITLE="SEO : améliorations du référencement"
  BODY=""
fi
printf '%s' "$TITLE" > "$WORK/title"
printf '%s' "$BODY" > "$WORK/body"
git "${GIT_SAFE[@]}" add -A -- veilix-frontend
git "${GIT_SAFE[@]}" -c user.name="VeilixHQ" -c user.email="${VEILIX_GIT_EMAIL}" commit -q -m "$TITLE" -m "$BODY"
echo "committed" > "$WORK/result"
git "${GIT_SAFE[@]}" log -1 --format='%H %an | %s'
