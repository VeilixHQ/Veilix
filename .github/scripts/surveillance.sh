#!/usr/bin/env bash
set -uo pipefail

MARGE_JOURS="${MARGE_JOURS:-14}"
SITES="${SITES:-veilix.fr api.veilix.fr}"
MX="${MX:-mx.veilix.fr}"
echecs=0

echec() {
  echo "::error::$1"
  echecs=$((echecs + 1))
}

certificat() {
  local hote="$1" port="$2"
  shift 2
  timeout 20 openssl s_client -connect "$hote:$port" -servername "$hote" -verify_hostname "$hote" -verify_return_error ${CAFILE:+-CAfile "$CAFILE"} "$@" </dev/null 2>/dev/null | openssl x509 2>/dev/null
}

verifier_certificat() {
  local nom="$1" pem="$2"
  if [ -z "$pem" ]; then
    echec "$nom : certificat absent ou invalide"
    return
  fi
  if ! printf '%s\n' "$pem" | openssl x509 -noout -checkend $((MARGE_JOURS * 86400)) >/dev/null; then
    echec "$nom : le certificat expire dans moins de $MARGE_JOURS jours ($(printf '%s\n' "$pem" | openssl x509 -noout -enddate))"
    return
  fi
  echo "$nom : certificat valide, $(printf '%s\n' "$pem" | openssl x509 -noout -enddate)"
}

for site in $SITES; do
  verifier_certificat "https://$site" "$(certificat "$site" 443)"
  entetes="$(curl -sS -o /dev/null -D - --max-time 20 ${CAFILE:+--cacert "$CAFILE"} "https://$site/" 2>&1)" || { echec "https://$site : injoignable"; continue; }
  code="$(printf '%s\n' "$entetes" | awk 'toupper($1) ~ /^HTTP\// {c=$2} END {print c}')"
  [ "$code" = "200" ] || echec "https://$site : réponse $code au lieu de 200"
  printf '%s\n' "$entetes" | grep -qi '^strict-transport-security: max-age=[0-9]' || echec "https://$site : en-tête HSTS absent"
done

if timeout 10 bash -c "exec 3<>/dev/tcp/$MX/25" 2>/dev/null; then
  verifier_certificat "smtp://$MX:25 (STARTTLS)" "$(certificat "$MX" 25 -starttls smtp)"
else
  echo "::warning::$MX:25 injoignable depuis ce runner (port 25 sortant fermé) : STARTTLS non vérifié"
fi

if [ "$echecs" -gt 0 ]; then
  echo "$echecs contrôle(s) en échec"
  exit 1
fi
echo "Tous les contrôles sont passés"
