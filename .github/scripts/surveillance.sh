#!/usr/bin/env bash
set -uo pipefail

MARGE_JOURS="${MARGE_JOURS:-14}"
SITES="${SITES:-veilix.fr api.veilix.fr}"
MX="${MX:-mx.veilix.fr}"
PORT_SMTP="${PORT_SMTP:-25}"
ATTENTE_SMTP="${ATTENTE_SMTP:-30}"
TEMOINS_SMTP="${TEMOINS_SMTP-gmail-smtp-in.l.google.com:25 mx1.mail.ovh.net:25}"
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

port_ouvert() {
  timeout 10 bash -c 'exec 3<>"/dev/tcp/$0/$1"' "$1" "$2" 2>/dev/null
}

port_sortant_ouvert() {
  local temoin
  for temoin in $TEMOINS_SMTP; do
    port_ouvert "${temoin%:*}" "${temoin##*:}" && return 0
  done
  return 1
}

for site in $SITES; do
  verifier_certificat "https://$site" "$(certificat "$site" 443)"
  entetes="$(curl -sS -o /dev/null -D - --max-time 20 ${CAFILE:+--cacert "$CAFILE"} "https://$site/" 2>&1)" || { echec "https://$site : injoignable"; continue; }
  code="$(printf '%s\n' "$entetes" | awk 'toupper($1) ~ /^HTTP\// {c=$2} END {print c}')"
  [ "$code" = "200" ] || echec "https://$site : réponse $code au lieu de 200"
  printf '%s\n' "$entetes" | grep -qi '^strict-transport-security: max-age=[0-9]' || echec "https://$site : en-tête HSTS absent"
done

smtp_verifie=1
if ! getent hosts "$MX" >/dev/null; then
  echec "$MX : nom introuvable"
elif port_ouvert "$MX" "$PORT_SMTP" || { sleep "$ATTENTE_SMTP"; port_ouvert "$MX" "$PORT_SMTP"; }; then
  verifier_certificat "smtp://$MX:$PORT_SMTP (STARTTLS)" "$(certificat "$MX" "$PORT_SMTP" -starttls smtp)"
elif port_sortant_ouvert; then
  echec "$MX:$PORT_SMTP : injoignable, alors que ce runner joint le port 25 d'un autre serveur de messagerie"
else
  smtp_verifie=0
  echo "::warning::$MX:$PORT_SMTP : contrôle impossible depuis ce runner, qui ne joint aucun serveur témoin sur le port 25. L'état du serveur de messagerie est inconnu"
fi

if [ "$echecs" -gt 0 ]; then
  echo "$echecs contrôle(s) en échec"
  exit 1
fi
if [ "$smtp_verifie" = 0 ]; then
  echo "Contrôles des sites passés. Serveur de messagerie NON VÉRIFIÉ : port 25 sortant fermé sur ce runner"
  exit 0
fi
echo "Tous les contrôles sont passés"
