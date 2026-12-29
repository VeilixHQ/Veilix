#!/bin/bash
set -euo pipefail

mail="${VEILIX_MAIL:-/opt/veilix/deploy/mail}"
seuil="${VEILIX_POSTMASTER_SEUIL:-50}"

cli() {
	docker compose --env-file mail.env --profile outils run --rm --no-deps -T cli --no-color "$@" --json < /dev/null 2> /dev/null
}

cd "$mail"
utilise=""
quota=""
for id in $(cli query Account | grep -oE '"id": ?"[^"]+"' | sed -E 's/.*"([^"]+)"$/\1/'); do
	compte="$(cli get Account "$id")"
	grep -qE '"name": ?"postmaster"' <<< "$compte" || continue
	utilise="$(grep -oE '"usedDiskQuota": ?[0-9]+' <<< "$compte" | grep -oE '[0-9]+$' || true)"
	quota="$(grep -oE '"maxDiskQuota": ?[0-9]+' <<< "$compte" | grep -oE '[0-9]+$' || true)"
done
if [ -z "$utilise" ] || [ -z "$quota" ] || [ "$quota" -eq 0 ]; then
	echo "Remplissage de la boîte postmaster illisible." >&2
	exit 1
fi
part=$((utilise * 100 / quota))
echo "Boîte postmaster : $((utilise / 1024 / 1024)) Mio sur $((quota / 1024 / 1024)), $part %"
if [ "$part" -ge "$seuil" ]; then
	echo "Boîte postmaster remplie à $part % : lisez-la et videz-la avant qu'elle ne refuse les messages." >&2
	exit 1
fi
