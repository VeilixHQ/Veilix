#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

mkdir "$tmp/bin"
cat > "$tmp/bin/docker" <<'FAUX'
#!/usr/bin/env bash
[ -n "${UTILISE:-}" ] || exit 1
case "$*" in
	*"query Account"*) printf '{"id":"a","name":"postmaster"}\n{"id":"b","name":"bounces"}\n' ;;
	*"get Account a"*) printf '{\n  "name": "postmaster",\n  "quotas": {"maxDiskQuota": 1073741824},\n  "usedDiskQuota": %s\n}\n' "$UTILISE" ;;
	*"get Account b"*) printf '{"name":"bounces","quotas":{},"usedDiskQuota":999999999999}\n' ;;
	*) exit 1 ;;
esac
FAUX
chmod 755 "$tmp/bin/docker"

controle() {
	UTILISE="$1" VEILIX_MAIL="$tmp" PATH="$tmp/bin:$PATH" "$here/host/postmaster.sh" > "$tmp/sortie" 2>&1
}

controle 55751 || fail "boîte presque vide signalée : $(cat "$tmp/sortie")"
controle 536870911 || fail "boîte sous la moitié signalée : $(cat "$tmp/sortie")"
if controle 536870912; then fail "boîte à moitié pleine non signalée"; fi
grep -q 'remplie à 50 %' "$tmp/sortie" || fail "message d'alerte : $(cat "$tmp/sortie")"
if controle ""; then fail "remplissage illisible non signalé"; fi
grep -q 'illisible' "$tmp/sortie" || fail "message d'illisibilité : $(cat "$tmp/sortie")"
grep -qx 'OnFailure=veilix-alerte@%n.service' "$here/host/veilix-postmaster.service" || fail "service sans alerte"
grep -qx 'ExecStart=/opt/veilix/deploy/host/postmaster.sh' "$here/host/veilix-postmaster.service" || fail "script du service"
grep -qx 'OnUnitActiveSec=1h' "$here/host/veilix-postmaster.timer" || fail "fréquence du minuteur"

echo "OK : boîte postmaster signalée dès la moitié de sa limite ou si son remplissage est illisible"
