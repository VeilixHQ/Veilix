#!/usr/bin/env bash
set -uo pipefail
umask 077

if [ $# -ne 1 ]; then
  echo "Usage : bash outils.sh <dossier_sortie_hors_depot>" >&2
  exit 1
fi

RACINE=$(git rev-parse --show-toplevel)
SORTIE=$(realpath -m "$1")
RACINE_REELLE=$(realpath "$RACINE")

case "$SORTIE/" in
  "$RACINE_REELLE"/*)
    echo "Refus : le dossier de sortie $SORTIE est dans le dépôt." >&2
    exit 2
    ;;
esac

ICI=$(cd "$(dirname "$0")" && pwd)
OUTILS="$SORTIE/outils"
LIMITES="$SORTIE/limites.txt"
VENV="$SORTIE/venv"
mkdir -p "$OUTILS"
: > "$LIMITES"
supprimer_historique() {
  rm -f "$OUTILS/historique.patch"
}
supprimer_historique
trap supprimer_historique EXIT
export PATH="$VENV/bin:$PATH"
cd "$RACINE" || exit 1

limite() {
  printf '%s\n' "$1" | tee -a "$LIMITES" >&2
}

installer_outils() {
  local outil manquant=0
  for outil in semgrep bandit pip-audit zizmor detect-secrets; do
    [ -x "$VENV/bin/$outil" ] || manquant=1
  done
  [ "$manquant" -eq 0 ] && return 0
  python3 -m venv "$VENV" > /dev/null 2>&1 \
    && "$VENV/bin/pip" install -q --require-hashes --no-deps --only-binary :all: -r "$ICI/outils-requirements.txt" > /dev/null 2>&1
}

disponible() {
  [ -x "$VENV/bin/$1" ]
}

installer_outils || limite "outils d'analyse : installation épinglée impossible dans $VENV."

lancer() {
  local nom="$1" duree="$2"
  shift 2
  echo "== $nom"
  timeout "$duree" "$@"
  local rc=$?
  if [ "$rc" -eq 124 ]; then
    limite "$nom : interrompu après $duree secondes, résultats partiels ou absents."
  fi
  return 0
}

if disponible semgrep; then
  lancer semgrep 1200 semgrep scan --metrics=off --json -q \
    --config p/default --config p/python --config p/typescript --config p/react \
    --config p/nextjs --config p/secrets --config p/dockerfile --config p/github-actions \
    --exclude node_modules --exclude .next \
    --output "$OUTILS/semgrep.json" .
  [ -s "$OUTILS/semgrep.json" ] || limite "semgrep : aucune sortie (règles injoignables ou erreur)."
else
  limite "semgrep : installation impossible, analyse statique multi-langage non faite."
fi

if disponible bandit; then
  lancer bandit 600 bandit -r Backend/app Backend/scripts -f json -q -o "$OUTILS/bandit.json"
  [ -s "$OUTILS/bandit.json" ] || limite "bandit : aucune sortie."
else
  limite "bandit : installation impossible, analyse statique Python non faite."
fi

if disponible pip-audit; then
  for req in Backend/requirements.txt Backend/requirements-dev.txt; do
    nom=$(basename "$req" .txt)
    if ! grep -q -- '--hash=' "$req" || grep -qE '^\s*(-e|--editable|-r|-c|--index-url|--extra-index-url|-i|-f|--find-links)\b|(git\+|https?://|file:)' "$req"; then
      limite "pip-audit $nom : fichier sans empreintes ou avec une source externe, non résolu."
      continue
    fi
    lancer "pip-audit $nom" 900 pip-audit --disable-pip --require-hashes -r "$req" -f json -o "$OUTILS/pip-audit-$nom.json" --progress-spinner off
    [ -s "$OUTILS/pip-audit-$nom.json" ] || limite "pip-audit $nom : aucune sortie."
  done
else
  limite "pip-audit : installation impossible, dépendances Python non auditées."
fi

if [ -e veilix-frontend/.npmrc ]; then
  limite "npm audit : veilix-frontend/.npmrc présent, audit non lancé."
elif command -v npm > /dev/null 2>&1; then
  echo "== npm audit"
  (cd veilix-frontend && timeout 300 npm audit --json --registry=https://registry.npmjs.org/ --userconfig /dev/null > "$OUTILS/npm-audit.json" 2> /dev/null)
  [ -s "$OUTILS/npm-audit.json" ] || limite "npm audit : aucune sortie (registre injoignable ?)."
else
  limite "npm audit : npm absent, dépendances JavaScript non auditées."
fi

if disponible zizmor; then
  lancer zizmor 300 sh -c 'zizmor --offline --format json .github/workflows > "$1"' sh "$OUTILS/zizmor.json"
  [ -s "$OUTILS/zizmor.json" ] || limite "zizmor : aucune sortie."
else
  limite "zizmor : installation impossible, workflows GitHub Actions non analysés par outil."
fi

if command -v gitleaks > /dev/null 2>&1; then
  lancer "gitleaks arbre" 600 gitleaks dir . --redact --no-banner --report-format json --report-path "$OUTILS/gitleaks-arbre.json" --exit-code 0
  lancer "gitleaks historique" 900 gitleaks git . --redact --no-banner --report-format json --report-path "$OUTILS/gitleaks-historique.json" --exit-code 0
else
  limite "gitleaks : absent, remplacé par detect-secrets (arbre et historique exporté)."
fi

if disponible detect-secrets; then
  lancer "detect-secrets arbre" 600 sh -c 'detect-secrets scan --all-files --exclude-files "$2" > "$1"' sh "$OUTILS/detect-secrets-arbre.json" '(^|/)node_modules/|(^|/)package-lock\.json$|^\.github/sitemap-hashes\.json$'
  git -c core.attributesFile=/dev/null log --all -p --no-color --no-ext-diff --no-textconv > "$OUTILS/historique.patch"
  lancer "detect-secrets historique" 900 sh -c 'cd "$1" && detect-secrets scan --all-files historique.patch > detect-secrets-historique.json' sh "$OUTILS"
  python3 -I - "$OUTILS" <<'PY'
import json, re, sys
from pathlib import Path
o = Path(sys.argv[1])
try:
    arbre = json.loads((o / "detect-secrets-arbre.json").read_text())
    hist = json.loads((o / "detect-secrets-historique.json").read_text())
except Exception as e:
    print(f"Filtre historique impossible : {e}", file=sys.stderr)
    sys.exit(0)
connus = {r["hashed_secret"] for rs in arbre["results"].values() for r in rs}
lignes = (o / "historique.patch").read_text(errors="replace").splitlines()
uniques = {}
for r in hist["results"].get("historique.patch", []):
    h = r["hashed_secret"]
    if h in connus or h in uniques:
        continue
    n = r["line_number"] - 1
    commit = fichier = ""
    for i in range(n, -1, -1):
        if not fichier and lignes[i].startswith("+++ b/"):
            fichier = lignes[i][6:]
        m = re.match(r"commit ([0-9a-f]{40})", lignes[i])
        if m:
            commit = m.group(1)
            break
    if re.search(r"(^|/)package-lock\.json$|^\.github/sitemap-hashes\.json$", fichier):
        continue
    uniques[h] = {"type": r["type"], "commit": commit, "fichier": fichier, "ligne_patch": r["line_number"], "hashed_secret": h}
(o / "secrets-historique-disparus.json").write_text(json.dumps(list(uniques.values()), indent=2, ensure_ascii=False))
print(f"Secrets présents dans l'historique mais plus dans l'arbre : {len(uniques)}")
PY
  supprimer_historique
else
  limite "detect-secrets : installation impossible, secrets non recherchés par outil."
fi

echo
echo "Sorties : $OUTILS"
ls -la "$OUTILS"
echo
echo "Limites :"
cat "$LIMITES"
exit 0
