#!/usr/bin/env bash
set -euo pipefail
umask 077

source_url="${INDEXNOW_SITEMAP:-http://127.0.0.1:3000/sitemap.xml}"
endpoint="${INDEXNOW_ENDPOINT:-https://api.indexnow.org/indexnow}"
keys="${INDEXNOW_KEY_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/veilix-frontend/public}"
state="${INDEXNOW_STATE:-${STATE_DIRECTORY:-/var/lib/veilix-indexnow}}"
sent="$state/sitemap.xml"
fresh="$state/sitemap-nouveau.xml"

entries() {
	[ -s "$1" ] || return 0
	sed 's/</\n</g' "$1" | awk '
		/^<url>/ { loc = ""; mod = "" }
		/^<loc>/ { loc = substr($0, 6) }
		/^<lastmod>/ { mod = substr($0, 10) }
		/^<\/url>/ && loc != "" { print loc " " mod }
	' | LC_ALL=C sort -u
}

mkdir -p "$state"
if ! curl -sf -m 20 --retry 2 -o "$fresh" "$source_url"; then
	rm -f "$fresh"
	echo "IndexNow : sitemap injoignable ($source_url), nouvel essai au prochain passage." >&2
	exit 1
fi

new="$(entries "$fresh")"
if [ -z "$new" ]; then
	rm -f "$fresh"
	echo "IndexNow : sitemap illisible, nouvel essai au prochain passage." >&2
	exit 1
fi
undated="$(printf '%s\n' "$new" | awk '$2 == "" { print $1 }')"
[ -z "$undated" ] || printf 'IndexNow : page(s) sans date lastmod, jamais renvoyée(s) :\n%s\n' "$undated" >&2
if [ ! -s "$sent" ]; then
	mv "$fresh" "$sent"
	echo "IndexNow : sitemap de référence enregistré, aucune page envoyée."
	exit 0
fi

host="$(sed 's/</\n</g' "$fresh" | sed -n -E 's#^<loc>https://([A-Za-z0-9.-]+)(/.*)?$#\1#p' | head -n 1)"
urls="$(LC_ALL=C comm -13 <(entries "$sent") <(printf '%s\n' "$new") | cut -d ' ' -f 1 \
	| grep -E "^https://${host//./\\.}(/[A-Za-z0-9._~/-]*)?$" | LC_ALL=C sort -u || true)"

if [ -z "$host" ] || [ -z "$urls" ]; then
	mv "$fresh" "$sent"
	exit 0
fi

key=""
for file in "$keys"/*.txt; do
	name="$(basename "$file" .txt)"
	[[ "$name" =~ ^[A-Za-z0-9-]{8,128}$ ]] || continue
	if [ "$(tr -d '[:space:]' < "$file")" = "$name" ]; then
		key="$name"
		break
	fi
done
if [ -z "$key" ]; then
	rm -f "$fresh"
	echo "IndexNow : fichier de clé absent de $keys, nouvel essai au prochain passage." >&2
	exit 1
fi

published="${INDEXNOW_KEY_BASE:-https://$host}/$key.txt"
if [ "$(curl -sf -m 20 --retry 2 "$published" | tr -d '[:space:]' || true)" != "$key" ]; then
	rm -f "$fresh"
	echo "IndexNow : clé absente de $published, nouvel essai au prochain passage." >&2
	exit 1
fi

list="$(printf '%s\n' "$urls" | sed 's/.*/"&"/' | paste -sd ,)"
body="{\"host\":\"$host\",\"key\":\"$key\",\"keyLocation\":\"https://$host/$key.txt\",\"urlList\":[$list]}"
code="$(printf '%s' "$body" | curl -sS -m 30 --retry 3 -o /dev/null -w '%{http_code}' -X POST \
	-H 'Content-Type: application/json; charset=utf-8' --data-binary @- "$endpoint" || true)"

echo "IndexNow : $(printf '%s\n' "$urls" | wc -l) page(s) modifiée(s), réponse ${code:-absente}."
printf '%s\n' "$urls"
if [ "$code" = 200 ] || [ "$code" = 202 ]; then
	mv "$fresh" "$sent"
else
	rm -f "$fresh"
	echo "IndexNow : envoi refusé, nouvel essai au prochain passage." >&2
	exit 1
fi
