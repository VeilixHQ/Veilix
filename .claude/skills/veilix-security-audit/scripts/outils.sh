#!/usr/bin/env bash
set -uo pipefail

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

OUTILS="$SORTIE/outils"
LIMITES="$SORTIE/limites.txt"
mkdir -p "$OUTILS"
: > "$LIMITES"
export PATH="$HOME/.local/bin:$PATH"
cd "$RACINE" || exit 1

limite() {
  printf '%s\n' "$1" | tee -a "$LIMITES" >&2
}

installer_pip() {
  command -v "$1" > /dev/null 2>&1 && return 0
  pip install --user -q "$2" > /dev/null 2>&1 || pip install --user -q --break-system-packages "$2" > /dev/null 2>&1
  command -v "$1" > /dev/null 2>&1
}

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

if installer_pip semgrep semgrep; then
  lancer semgrep 1200 semgrep scan --metrics=off --json -q \
    --config p/default --config p/python --config p/typescript --config p/react \
    --config p/nextjs --config p/secrets --config p/dockerfile --config p/github-actions \
    --exclude node_modules --exclude .next \
    --output "$OUTILS/semgrep.json" .
  [ -s "$OUTILS/semgrep.json" ] || limite "semgrep : aucune sortie (règles injoignables ou erreur)."
else
  limite "semgrep : installation impossible, analyse statique multi-langage non faite."
fi

if installer_pip bandit bandit; then
  lancer bandit 600 bandit -r Backend/app Backend/scripts -f json -q -o "$OUTILS/bandit.json"
  [ -s "$OUTILS/bandit.json" ] || limite "bandit : aucune sortie."
else
  limite "bandit : installation impossible, analyse statique Python non faite."
fi

if installer_pip pip-audit pip-audit; then
  for req in Backend/requirements.txt Backend/requirements-dev.txt; do
    nom=$(basename "$req" .txt)
    lancer "pip-audit $nom" 900 pip-audit -r "$req" -f json -o "$OUTILS/pip-audit-$nom.json" --progress-spinner off
    [ -s "$OUTILS/pip-audit-$nom.json" ] || limite "pip-audit $nom : aucune sortie."
  done
else
  limite "pip-audit : installation impossible, dépendances Python non auditées."
fi

if command -v npm > /dev/null 2>&1; then
  echo "== npm audit"
  (cd veilix-frontend && timeout 300 npm audit --json > "$OUTILS/npm-audit.json" 2> /dev/null)
  [ -s "$OUTILS/npm-audit.json" ] || limite "npm audit : aucune sortie (registre injoignable ?)."
else
  limite "npm audit : npm absent, dépendances JavaScript non auditées."
fi

if installer_pip zizmor zizmor; then
  lancer zizmor 300 sh -c "zizmor --offline --format json .github/workflows > '$OUTILS/zizmor.json'"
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

if installer_pip detect-secrets detect-secrets; then
  lancer "detect-secrets arbre" 600 sh -c "detect-secrets scan --all-files --exclude-files 'node_modules|package-lock\.json|sitemap-hashes\.json' > '$OUTILS/detect-secrets-arbre.json'"
  git log --all -p --no-color --no-ext-diff > "$OUTILS/historique.patch"
  lancer "detect-secrets historique" 900 sh -c "cd '$OUTILS' && detect-secrets scan --all-files historique.patch > detect-secrets-historique.json"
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
    if re.search(r"(package-lock|sitemap-hashes)\.json$", fichier):
        continue
    uniques[h] = {"type": r["type"], "commit": commit, "fichier": fichier, "ligne_patch": r["line_number"], "hashed_secret": h}
(o / "secrets-historique-disparus.json").write_text(json.dumps(list(uniques.values()), indent=2, ensure_ascii=False))
print(f"Secrets présents dans l'historique mais plus dans l'arbre : {len(uniques)}")
PY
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
