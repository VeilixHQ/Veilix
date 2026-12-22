#!/bin/sh
set -eu
if [ "${1:-}" != "-Y" ] || [ "${2:-}" != "sign" ]; then
  exec ssh-keygen "$@"
fi
for argument in "$@"; do
  fichier="$argument"
done
ordre="${VEILIX_ORDRE_SIGNATURE:-sudo -n /usr/local/sbin/veilix-sign}"
veilix-ssh "$ordre" < "$fichier" > "$fichier.sig.tmp"
grep -q "BEGIN SSH SIGNATURE" "$fichier.sig.tmp" || { rm -f "$fichier.sig.tmp"; echo "signer-commit : signature refusée par le serveur" >&2; exit 1; }
mv "$fichier.sig.tmp" "$fichier.sig"
