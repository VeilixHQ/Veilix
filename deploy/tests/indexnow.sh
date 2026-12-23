#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
port=28131
server=""

cleanup() {
	[ -z "$server" ] || kill "$server" 2> /dev/null || true
	rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

cat > "$tmp/serveur.py" <<'EOF'
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

dossier = sys.argv[2]

class Requete(BaseHTTPRequestHandler):
    def do_POST(self):
        corps = self.rfile.read(int(self.headers["Content-Length"]))
        with open(f"{dossier}/requetes", "ab") as f:
            f.write(corps + b"\n")
        with open(f"{dossier}/code") as f:
            code = int(f.read())
        self.send_response(code)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        try:
            with open(f"{dossier}/publie{self.path}", "rb") as f:
                corps = f.read()
            self.send_response(200)
        except OSError:
            corps = b""
            self.send_response(404)
        self.send_header("Content-Length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *args):
        pass

HTTPServer(("127.0.0.1", int(sys.argv[1])), Requete).serve_forever()
EOF
echo 202 > "$tmp/code"
python3 -I "$tmp/serveur.py" "$port" "$tmp" &
server=$!
for _ in $(seq 1 50); do
	curl -s -o /dev/null "http://127.0.0.1:$port/" && break
	sleep 0.1
done
curl -s -o /dev/null "http://127.0.0.1:$port/" || fail "faux service IndexNow injoignable sur le port $port"

mkdir "$tmp/cles"
key=0123456789abcdef0123456789abcdef
echo "$key" > "$tmp/cles/$key.txt"
echo "User-Agent: *" > "$tmp/cles/robots.txt"
mkdir "$tmp/publie"
echo "$key" > "$tmp/publie/$key.txt"

sitemap() {
	printf '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
	while [ "$#" -gt 0 ]; do
		printf '<url>\n<loc>%s</loc>\n<xhtml:link rel="alternate" hreflang="en" href="%s/en" />\n<lastmod>%s</lastmod>\n<priority>0.8</priority>\n</url>\n' "$1" "$1" "$2"
		shift 2
	done
	printf '</urlset>\n'
}

send() {
	rm -f "$tmp/requetes"
	INDEXNOW_SITEMAP="file://$tmp/$1" INDEXNOW_STATE="$tmp/etat" INDEXNOW_ENDPOINT="http://127.0.0.1:$port/indexnow" INDEXNOW_KEY_DIR="$tmp/cles" INDEXNOW_KEY_BASE="http://127.0.0.1:$port" "$here/host/indexnow.sh"
}

sitemap https://veilix.fr 2026-12-20 https://veilix.fr/pricing 2026-12-20 https://veilix.fr/faq 2026-12-20 > "$tmp/avant.xml"
sitemap https://veilix.fr 2026-12-20 https://veilix.fr/pricing 2026-12-21 https://veilix.fr/faq 2026-12-20 https://veilix.fr/blog/nouvel-article 2026-12-21 https://ailleurs.example/page 2026-12-21 > "$tmp/apres.xml"
sitemap https://veilix.fr 2026-12-22 https://veilix.fr/pricing 2026-12-21 https://veilix.fr/faq 2026-12-20 https://veilix.fr/blog/nouvel-article 2026-12-21 > "$tmp/suivant.xml"
attendu='["https://veilix.fr/blog/nouvel-article","https://veilix.fr/pricing"]'

send avant.xml > "$tmp/premier.log" || { cat "$tmp/premier.log" >&2; fail "premier passage"; }
[ ! -e "$tmp/requetes" ] || fail "pages envoyées sans sitemap de référence"
cmp -s "$tmp/avant.xml" "$tmp/etat/sitemap.xml" || fail "sitemap de référence non enregistré"
grep -q "sitemap de référence enregistré" "$tmp/premier.log" || fail "compte rendu du premier passage"

send avant.xml > "$tmp/identique.log" || fail "sitemap inchangé"
[ ! -e "$tmp/requetes" ] || fail "requête envoyée pour un sitemap inchangé"
[ ! -s "$tmp/identique.log" ] || fail "journal rempli à chaque passage sans changement"

echo 403 > "$tmp/code"
if send apres.xml > /dev/null 2>&1; then
	fail "refus d'IndexNow signalé comme réussi"
fi
[ -e "$tmp/requetes" ] || fail "aucune requête envoyée"
cmp -s "$tmp/avant.xml" "$tmp/etat/sitemap.xml" || fail "sitemap de référence remplacé malgré le refus"
echo 202 > "$tmp/code"

send apres.xml > "$tmp/envoi.log" || { cat "$tmp/envoi.log" >&2; fail "envoi des pages modifiées après un refus"; }
[ "$(wc -l < "$tmp/requetes")" = 1 ] || fail "une seule requête attendue"
body="$(cat "$tmp/requetes")"
[ "$(jq -r .host <<< "$body")" = veilix.fr ] || fail "domaine envoyé"
[ "$(jq -r .key <<< "$body")" = "$key" ] || fail "clé envoyée"
[ "$(jq -r .keyLocation <<< "$body")" = "https://veilix.fr/$key.txt" ] || fail "emplacement de la clé"
[ "$(jq -c .urlList <<< "$body")" = "$attendu" ] || fail "liste des pages : $(jq -c .urlList <<< "$body")"
grep -q "2 page(s) modifiée(s), réponse 202" "$tmp/envoi.log" || fail "compte rendu de l'envoi"
cmp -s "$tmp/apres.xml" "$tmp/etat/sitemap.xml" || fail "sitemap de référence non mis à jour après l'envoi"

send apres.xml > /dev/null || fail "passage suivant sans changement"
[ ! -e "$tmp/requetes" ] || fail "pages envoyées deux fois"

tr -d '\n' < "$tmp/suivant.xml" > "$tmp/suivant-compact.xml"
send suivant-compact.xml > /dev/null || fail "sitemap sur une seule ligne"
[ "$(jq -c .urlList < "$tmp/requetes")" = '["https://veilix.fr"]' ] || fail "pages lues dans un sitemap sur une seule ligne"

cp "$tmp/etat/sitemap.xml" "$tmp/reference.xml"
if send absent.xml > /dev/null 2>&1; then
	fail "sitemap injoignable signalé comme réussi"
fi
echo "ok" > "$tmp/casse.xml"
if send casse.xml > /dev/null 2>&1; then
	fail "sitemap illisible signalé comme réussi"
fi
[ ! -e "$tmp/requetes" ] || fail "requête envoyée avec un sitemap illisible"
cmp -s "$tmp/reference.xml" "$tmp/etat/sitemap.xml" || fail "sitemap de référence remplacé par un sitemap illisible"
[ ! -e "$tmp/etat/sitemap-nouveau.xml" ] || fail "copie temporaire laissée"

printf '<urlset><url><loc>https://veilix.fr</loc><lastmod>2026-12-22</lastmod></url><url><loc>https://veilix.fr/sans-date</loc></url></urlset>' > "$tmp/sans-date.xml"
send sans-date.xml > /dev/null 2> "$tmp/sans-date.log" || fail "sitemap avec une page sans date"
grep -q "https://veilix.fr/sans-date" "$tmp/sans-date.log" || fail "page sans date non signalée"
cp "$tmp/etat/sitemap.xml" "$tmp/reference.xml"

rm "$tmp/publie/$key.txt"
if send avant.xml > "$tmp/non-publiee.log" 2>&1; then
	fail "envoi avec une clé non publiée signalé comme réussi"
fi
[ ! -e "$tmp/requetes" ] || fail "requête envoyée avec une clé non publiée"
grep -q "clé absente de http://127.0.0.1:$port/$key.txt" "$tmp/non-publiee.log" || fail "compte rendu d'une clé non publiée"
cmp -s "$tmp/reference.xml" "$tmp/etat/sitemap.xml" || fail "sitemap de référence remplacé avec une clé non publiée"
echo "$key" > "$tmp/publie/$key.txt"

rm "$tmp/cles/$key.txt"
if send avant.xml > /dev/null 2>&1; then
	fail "envoi sans fichier de clé signalé comme réussi"
fi
[ ! -e "$tmp/requetes" ] || fail "requête envoyée sans fichier de clé"
cmp -s "$tmp/reference.xml" "$tmp/etat/sitemap.xml" || fail "sitemap de référence remplacé sans fichier de clé"

grep -qx 'DynamicUser=yes' "$here/host/veilix-indexnow.service" || fail "service lancé sans utilisateur dédié"
if grep -qE '^(User|Group|SupplementaryGroups)=' "$here/host/veilix-indexnow.service"; then fail "service rattaché à un compte ou à un groupe existant"; fi
grep -qx 'InaccessiblePaths=-/run/docker.sock' "$here/host/veilix-indexnow.service" || fail "socket Docker visible du service"
grep -qx 'ExecStart=/opt/veilix/deploy/host/indexnow.sh' "$here/host/veilix-indexnow.service" || fail "script du service"
grep -qx 'StateDirectory=veilix-indexnow' "$here/host/veilix-indexnow.service" || fail "dossier d'état du service"
grep -qx 'OnUnitActiveSec=15min' "$here/host/veilix-indexnow.timer" || fail "fréquence du minuteur"

echo "OK : sitemap de référence au premier passage, seules les pages ajoutées ou datées de nouveau envoyées et une seule fois, nouvel essai après un refus, rien envoyé ni remplacé avec un sitemap injoignable, illisible ou sans clé, page sans date signalée, clé non publiée refusée"
