#!/usr/bin/env bash
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "Usage : bash inventaire.sh <dossier_sortie_hors_depot>" >&2
  exit 1
fi

RACINE=$(git rev-parse --show-toplevel)
SORTIE=$(realpath -m "$1")
RACINE_REELLE=$(realpath "$RACINE")

case "$SORTIE/" in
  "$RACINE_REELLE"/*)
    echo "Refus : le dossier de sortie $SORTIE est dans le dépôt. Le rapport ne doit jamais pouvoir être commité." >&2
    exit 2
    ;;
esac

mkdir -p "$SORTIE"

classer() {
  local f="$1"
  case "$f" in
    Backend/tests/*) echo tests ;;
    skills-lock.json|.github/*|*/Dockerfile|*Dockerfile*|*.dockerignore|docker-compose*.yml|Backend/alembic.ini|Backend/pytest.ini|Backend/.python-version|veilix-frontend/eslint.config.mjs|veilix-frontend/postcss.config.mjs|veilix-frontend/tsconfig.json|.claude/*) echo infra-ci ;;
    *requirements*.txt|*package.json|*package-lock.json|*.env.example|.gitignore|*/.gitignore|.gitattributes) echo dependances-secrets ;;
    deploy/*) echo infra-ci ;;
    Backend/app/core/security.py|Backend/app/core/keys.py|Backend/app/routes/key.py|Backend/app/routes/recovery.py|Backend/app/routes/admin.py|Backend/app/services/key_service.py|Backend/app/services/recovery_service.py|Backend/app/services/api_token_service.py|Backend/app/services/access_service.py|Backend/app/models/key.py|Backend/app/models/recovery.py|Backend/app/models/api_token.py|Backend/app/models/access_code.py|Backend/app/schemas/key.py|Backend/app/schemas/recovery.py|Backend/scripts/beta_codes.py|Backend/scripts/set_plan.py|veilix-frontend/lib/crypto.ts|veilix-frontend/lib/recovery.ts|veilix-frontend/lib/api.ts|veilix-frontend/hooks/useAuth.ts|veilix-frontend/hooks/useInactivityTimeout.ts|veilix-frontend/hooks/usePasskeyAvailable.ts|veilix-frontend/components/settings/RecoveryPanel.tsx|veilix-frontend/components/settings/ApiTokensPanel.tsx) echo auth-recuperation ;;
    Backend/app/core/encryption.py|Backend/app/core/envelope.py|Backend/app/core/kek.py|Backend/app/services/privacy.py|Backend/app/services/pgp_service.py|Backend/app/services/reencryption_service.py|Backend/app/routes/pgp.py|Backend/scripts/chiffrement_par_compte.py|veilix-frontend/components/settings/PgpPanel.tsx) echo chiffrement-cles ;;
    Backend/app/routes/mail_hook.py|Backend/app/core/dedupe.py|Backend/app/core/dmarc.py|Backend/app/services/inbound_service.py|Backend/app/services/delivery_service.py|Backend/app/services/smtp_inbound.py|Backend/app/services/stalwart_service.py|Backend/app/services/relay_service.py|Backend/app/services/reply_service.py|Backend/app/services/email_service.py|Backend/app/services/sender_auth.py|Backend/app/services/leak_service.py|Backend/app/services/sender_block_service.py|Backend/app/services/digest_service.py|Backend/app/models/delivery.py|Backend/app/models/reply_route.py|Backend/app/models/alias_sender.py|Backend/app/models/blocked_sender.py|Backend/scripts/confirm_destination.py) echo email-webhooks ;;
    Backend/*) echo api-metier ;;
    veilix-frontend/*) echo frontend ;;
    README*|LICENSE*|*.md) echo documentation ;;
    *) echo "" ;;
  esac
}

rm -rf "$SORTIE/domaines"
mkdir -p "$SORTIE/domaines"
: > "$SORTIE/inventaire.tsv"
: > "$SORTIE/non-attribues.txt"

binaire() {
  [ -f "$1" ] && [ -s "$1" ] && ! LC_ALL=C grep -Iq . -- "$1"
}

cd "$RACINE"
while IFS= read -r -d '' fichier; do
  case "$fichier" in
    *$'\n'*|*$'\t'*)
      echo "Refus : un fichier suivi a un nom qui contient une tabulation ou un retour à la ligne." >&2
      exit 2
      ;;
  esac
done < <(git ls-files -z)

while IFS= read -r -d '' fichier; do
  if binaire "$fichier"; then
    domaine=binaires
  else
    domaine=$(classer "$fichier")
  fi
  if [ -z "$domaine" ]; then
    printf '%s\n' "$fichier" >> "$SORTIE/non-attribues.txt"
  else
    printf '%s\t%s\n' "$domaine" "$fichier" >> "$SORTIE/inventaire.tsv"
    printf '%s\n' "$fichier" >> "$SORTIE/domaines/$domaine.txt"
  fi
done < <(git ls-files -z)

rm -rf "$SORTIE/lots"
mkdir -p "$SORTIE/lots"
TAILLE_LOT=${TAILLE_LOT:-20}
for d in "$SORTIE"/domaines/*.txt; do
  nom=$(basename "$d" .txt)
  [ "$nom" = binaires ] && continue
  split -l "$TAILLE_LOT" -d -a 2 --additional-suffix=.txt "$d" "$SORTIE/lots/$nom-"
done

total=$(git ls-files -z | tr -cd '\0' | wc -c)
attribues=$(wc -l < "$SORTIE/inventaire.tsv")
non_attribues=$(wc -l < "$SORTIE/non-attribues.txt")

{
  echo "Commit audité : $(git rev-parse HEAD)"
  echo "Fichiers suivis : $total"
  echo "Fichiers attribués : $attribues"
  echo "Fichiers non attribués : $non_attribues"
  echo
  for d in "$SORTIE"/domaines/*.txt; do
    printf '%s\t%s\n' "$(basename "$d" .txt)" "$(wc -l < "$d")"
  done
  echo
  echo "Lots de lecture (au plus $TAILLE_LOT fichiers) : $(find "$SORTIE/lots" -name "*.txt" | wc -l)"
} > "$SORTIE/couverture.txt"

cat "$SORTIE/couverture.txt"

if [ "$non_attribues" -gt 0 ]; then
  echo >&2
  echo "Fichiers non attribués à un domaine :" >&2
  cat "$SORTIE/non-attribues.txt" >&2
  exit 3
fi
