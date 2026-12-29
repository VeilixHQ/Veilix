#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
image="$(sed -n 's/^[[:space:]]*image: //p' "$here/edge/compose.yml")"
python_image="$(sed -n 's/^FROM //p' "$here/../Backend/docker/Dockerfile")"
name=veilix-caddy-test
tmp="$(mktemp -d)"

cleanup() {
	docker rm -f "$name" "$name-amont" "$name-staging" "$name-mta-sts" "$name-h2" "$name-h2-amont" >/dev/null 2>&1 || true
	sudo rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

mkdir -p "$tmp/sites-enabled" "$tmp/auth"
cat > "$tmp/sites-enabled/test.caddy" <<'CADDY'
http://:8080 {
	import erreurs same-site
	import api_routes 18999
}

http://:8081 {
	import erreurs same-site
	import api_routes 18998
}

http://:8083 {
	import private
	respond "prive" 200
}

http://www.essai.test:8084 {
	import entetes same-origin
	redir https://essai.test{uri} 308
}

http://:8084 {
	import erreurs same-origin
	import site 18999
}

https://api.essai.test:8443 {
	tls internal
	import api 18999
}

https://site.essai.test:8443 {
	tls internal
	import site 18999
}

https://fixe.essai.test:8443 {
	tls internal
	respond "ok" 200
}
CADDY
cp "$here/edge/sites/mail.caddy" "$tmp/sites-enabled/"
sed 's#^staging\.veilix\.fr {#http://:8085 {#' "$here/edge/sites/staging.caddy" > "$tmp/sites-enabled/staging-reel.caddy"
grep -qF 'http://:8085 {' "$tmp/sites-enabled/staging-reel.caddy" || fail "site de staging non repris par ce test"

cat > "$tmp/amont.py" <<'PY'
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

recues = {"n": 0}
verrou = threading.Lock()


class Amont(BaseHTTPRequestHandler):
    def do_GET(self):
        corps = {"/__compteur": str(recues["n"]).encode(), "/long": b"texte " * 2000}.get(self.path, b"ok")
        self.send_response(200)
        if self.path == "/avec-entetes":
            self.send_header("Content-Security-Policy", "script-src 'nonce-essai'")
            self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
            self.send_header("Permissions-Policy", "camera=(self)")
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def do_POST(self):
        with verrou:
            recues["n"] += 1
        if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
            while True:
                taille = int(self.rfile.readline().split(b";")[0], 16)
                self.rfile.read(taille + 2)
                if taille == 0:
                    break
        else:
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.send_response(200)
        self.send_header("Strict-Transport-Security", "max-age=31536000")
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *args):
        pass


ThreadingHTTPServer.request_queue_size = 1024
ThreadingHTTPServer(("127.0.0.1", 18999), Amont).serve_forever()
PY

staging_password="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf 'veilix %s\n' "$(docker run --rm "$image" caddy hash-password --algorithm bcrypt --bcrypt-cost 14 --plaintext "$staging_password")" > "$tmp/auth/users"

docker run -d --name "$name" -p 127.0.0.1:28080:8080 -p 127.0.0.1:28081:8081 -p 127.0.0.1:28082:80 -p 127.0.0.1:28083:8083 -p 127.0.0.1:28084:8084 -p 127.0.0.1:28085:8443 -m 384m --memory-swap 384m \
	-v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" \
	-v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" \
	-v "$tmp/auth:/etc/caddy/auth:ro" \
	"$image" >/dev/null
docker run -d --name "$name-amont" --network "container:$name" -v "$tmp/amont.py:/amont.py:ro" "$python_image" python /amont.py >/dev/null
for _ in $(seq 1 30); do
	curl -s -o /dev/null http://127.0.0.1:28080/ && break
	sleep 1
done

status() {
	curl -s -o /dev/null -w '%{http_code}' "$@" || true
}

for _ in $(seq 1 30); do
	[ "$(status -X POST --data-binary 'petit' http://127.0.0.1:28080/email/inbound)" = "200" ] && break
	sleep 1
done
[ "$(status -X POST --data-binary 'petit' http://127.0.0.1:28080/email/inbound)" = "200" ] || fail "petite requête refusée"
head -c $((3 * 1024 * 1024)) /dev/zero > "$tmp/3mio"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary '{"a":1}' http://127.0.0.1:28080/email/events)" = "200" ] || fail "petit JSON refusé"
[ "$(status -X POST -H 'Content-Type: text/plain' --data-binary @"$tmp/3mio" http://127.0.0.1:28080/key/verify)" = "413" ] || fail "corps de 3 Mio accepté hors réception de message"
[ "$(status -X POST -H 'Content-Type: application/JSON' --data-binary @"$tmp/3mio" http://127.0.0.1:28080/key/verify)" = "413" ] || fail "JSON de 3 Mio accepté sous une autre casse"
[ "$(status -X POST -H 'Transfer-Encoding: chunked' -H 'Content-Type: text/plain' --data-binary @"$tmp/3mio" http://127.0.0.1:28080/billing/webhook)" = "413" ] || fail "corps de 3 Mio sans longueur annoncée accepté hors réception de message"
[ "$(status -X POST -H 'Content-Type: text/plain' --data-binary 'petit' http://127.0.0.1:28080/key/verify)" = "200" ] || fail "petite requête refusée hors réception de message"
head -c $((300 * 1024)) /dev/zero > "$tmp/300kio"
head -c $((200 * 1024)) /dev/zero > "$tmp/200kio"
head -c $((500 * 1024)) /dev/zero > "$tmp/500kio"
head -c $((600 * 1024)) /dev/zero > "$tmp/600kio"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/300kio" http://127.0.0.1:28080/pgp)" = "413" ] || fail "corps de 300 Kio accepté sur une route ordinaire"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/200kio" http://127.0.0.1:28080/pgp)" = "200" ] || fail "corps de 200 Kio refusé sur une route ordinaire"
for chemin in /email/inbound /email/events; do
	[ "$(status -X POST -H 'Content-Type: multipart/form-data; boundary=x' --data-binary @"$tmp/300kio" "http://127.0.0.1:28080$chemin")" = "413" ] || fail "corps de 300 Kio accepté sur une route retirée ($chemin)"
done
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/500kio" http://127.0.0.1:28080/billing/webhook)" = "200" ] || fail "webhook de 500 Kio refusé"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/600kio" http://127.0.0.1:28080/billing/webhook)" = "413" ] || fail "webhook de 600 Kio accepté"
recues() {
	docker exec "$name-amont" python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:18999/__compteur').read().decode())"
}
debut=$(date +%s)
avant="$(recues)"
exec 3<>/dev/tcp/127.0.0.1/28080
printf 'POST /key/verify HTTP/1.1\r\nHost: essai\r\nContent-Type: text/plain\r\nContent-Length: 1000\r\n\r\nincomplet' >&3
exec 4<>/dev/tcp/127.0.0.1/28080
printf 'POST /email/inbound HTTP/1.1\r\nHost: essai\r\nContent-Type: multipart/form-data; boundary=x\r\nContent-Length: 100000\r\n\r\nincomplet' >&4
sleep 3
[ "$(recues)" = "$avant" ] || fail "corps inachevé transmis à l'API avant d'être reçu en entier"
exec 4<&-
timeout 60 cat <&3 >/dev/null || true
exec 3<&-
duree=$(( $(date +%s) - debut ))
[ "$duree" -lt 50 ] || fail "connexion au corps inachevé tenue $duree s"

for chemin in /email/inbound/stalwart /email/inbound/stalwart/rcpt; do
	[ "$(status -X POST --data-binary '{}' -H 'Content-Type: application/json' "http://127.0.0.1:28080$chemin")" = "404" ] || fail "hook Stalwart joignable depuis l'extérieur ($chemin)"
done
[ "$(status -X POST --data-binary @"$tmp/3mio" http://127.0.0.1:28084/)" = "413" ] || fail "corps de 3 Mio accepté par le site"
[ "$(status -X POST --data-binary 'petit' http://127.0.0.1:28084/)" = "200" ] || fail "petite requête refusée par le site"
for chemin in /admin/beta /stats/acquisition; do
	[ "$(status "http://127.0.0.1:28080$chemin")" = "404" ] || fail "$chemin servi alors que ADMIN_ALLOWED_IPS est absente"
done

chiffre() {
	curl -sk --noproxy '*' -o /dev/null --http2 --connect-to "::127.0.0.1:28085" "$@" || true
}
[ "$(chiffre -w '%{http_code} %{http_version}' https://api.essai.test:8443/)" = "200 1.1" ] || fail "API servie autrement qu'en HTTP/1.1 : $(chiffre -w '%{http_code} %{http_version}' https://api.essai.test:8443/)"
[ "$(chiffre -w '%{http_code} %{http_version}' https://site.essai.test:8443/)" = "200 2" ] || fail "site non servi en HTTP/2"
[ "$(chiffre -w '%{http_code}' -H 'Host: api.essai.test:8443' https://site.essai.test:8443/)" = "421" ] || fail "API joignable par une connexion HTTP/2 ouverte pour le site"
if grep -qi '^content-encoding:' <<< "$(curl -sk -D - -o /dev/null -H 'Accept-Encoding: zstd, gzip' http://127.0.0.1:28084/long)"; then
	fail "Caddy compresse lui-même les pages du site"
fi

avant="$(recues)"
python3 -I - <<'PY' || fail "250 corps inachevés non tenus"
import socket
import ssl
import time

contexte = ssl.create_default_context()
contexte.check_hostname = False
contexte.verify_mode = ssl.CERT_NONE
taille = 512 * 1024
entete = f"POST /billing/webhook HTTP/1.1\r\nHost: api.essai.test:8443\r\nContent-Type: application/json\r\nContent-Length: {taille}\r\n\r\n".encode()
prises = []
for _ in range(250):
    prise = contexte.wrap_socket(socket.create_connection(("127.0.0.1", 28085), 10), server_hostname="api.essai.test")
    prise.sendall(entete + b"x" * (taille - 1))
    prises.append(prise)
time.sleep(2)
PY
[ "$(recues)" = "$avant" ] || fail "corps inachevé transmis à l'API"
[ "$(docker inspect -f '{{.State.Running}} {{.State.OOMKilled}} {{.RestartCount}}' "$name")" = "true false 0" ] || fail "Caddy tué par 250 corps inachevés d'un même client"
[ "$(status http://127.0.0.1:28080/)" = "200" ] || fail "Caddy ne répond plus après 250 corps inachevés"

cat > "$tmp/flux.py" <<'PY'
import socket
import ssl
import struct
import sys
import threading
import time

port, connexions, duree = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3])
contexte = ssl.create_default_context()
contexte.check_hostname = False
contexte.verify_mode = ssl.CERT_NONE
contexte.set_alpn_protocols(["h2"])
fin = time.monotonic() + duree
ouvertes = []


def chaine(valeur):
    taille = len(valeur)
    if taille < 127:
        return bytes([taille]) + valeur
    taille -= 127
    octets = bytearray([127])
    while taille >= 128:
        octets.append(taille % 128 + 128)
        taille //= 128
    octets.append(taille)
    return bytes(octets) + valeur


def trame(genre, drapeaux, flux, corps):
    return struct.pack(">I", len(corps))[1:] + bytes([genre, drapeaux]) + struct.pack(">I", flux) + corps


entete = b"\x82\x87\x04" + chaine(b"/long") + b"\x01" + chaine(b"site.essai.test:8443") + b"\x00" + chaine(b"x-poids") + chaine(b"a" * 3000)
charge = b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n" + trame(4, 0, 0, struct.pack(">HI", 4, 0))
charge += b"".join(trame(1, 5, 2 * rang + 1, entete) for rang in range(250))


def client():
    while time.monotonic() < fin:
        try:
            with contexte.wrap_socket(socket.create_connection(("127.0.0.1", port), 10), server_hostname="site.essai.test") as prise:
                if prise.selected_alpn_protocol() != "h2":
                    return
                prise.sendall(charge)
                ouvertes.append(1)
                prise.settimeout(1)
                while time.monotonic() < fin:
                    try:
                        if not prise.recv(65536):
                            break
                    except TimeoutError:
                        pass
        except OSError:
            time.sleep(0.2)


fils = [threading.Thread(target=client) for _ in range(connexions)]
for fil in fils:
    fil.start()
for fil in fils:
    fil.join()
print(len(ouvertes))
PY
memoire="$(sed -n 's/.*mem_limit: ${MEM_CADDY:-\([0-9a-z]*\)}.*/\1/p' "$here/edge/compose.yml")"
tas="$(sed -n 's/.*GOMEMLIMIT_CADDY:-\([0-9A-Za-z]*\)}.*/\1/p' "$here/edge/compose.yml")"
[ -n "$memoire" ] && [ -n "$tas" ] || fail "limites de Caddy introuvables"
servi() {
	curl -sk --noproxy '*' -m "$1" -o /dev/null -w '%{http_code} %{http_version}' --http2 --connect-to "::127.0.0.1:28086" "$2" || true
}
bordure() {
	sudo env VEILIX_CADDY="$name-h2" VEILIX_BORDURE_ETAT="$tmp/bordure" "$here/host/bordure.sh" "$@"
}
mkdir -p "$tmp/bordure"
docker run -d --name "$name-h2" --restart unless-stopped -p 127.0.0.1:28086:8443 -m "$memoire" --memory-swap "$memoire" -e GOMEMLIMIT="$tas" \
	-v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" -v "$tmp/auth:/etc/caddy/auth:ro" \
	-v "$here/edge/demarrer.sh:/etc/caddy/demarrer.sh:ro" -v "$tmp/bordure:/etc/caddy/bordure:ro" \
	"$image" sh /etc/caddy/demarrer.sh >/dev/null
docker run -d --name "$name-h2-amont" --network "container:$name-h2" -v "$tmp/amont.py:/amont.py:ro" "$python_image" python /amont.py >/dev/null
for _ in $(seq 1 30); do
	[ "$(servi 2 https://fixe.essai.test:8443/)" = "200 2" ] && break
	sleep 1
done
[ "$(bordure etat)" = "HTTP/2 actif" ] || fail "état initial de la bordure"
bordure surveiller > "$tmp/bordure.txt" 2>&1 &
garde=$!
sleep 1
python3 -I "$tmp/flux.py" 28086 200 45 > "$tmp/flux.txt" &
attaque=$!
debut="$(date +%s)"
for _ in $(seq 1 60); do
	grep -q "HTTP/2 coupé" "$tmp/bordure.txt" && break
	sleep 0.5
done
grep -q "HTTP/2 coupé" "$tmp/bordure.txt" || fail "HTTP/2 non coupé après l’arrêt de Caddy faute de mémoire"
for _ in $(seq 1 40); do
	[ "$(servi 2 https://fixe.essai.test:8443/)" = "200 1.1" ] && break
	sleep 0.5
done
echo "Attaque HTTP/2 : service rendu en HTTP/1.1 au bout de $(( $(date +%s) - debut )) s"
relances="$(docker inspect -f '{{.RestartCount}}' "$name-h2")"
sleep 5
for _ in 1 2 3 4 5; do
	[ "$(servi 5 https://fixe.essai.test:8443/)" = "200 1.1" ] || fail "service non rendu pendant la suite de l’attaque"
done
wait "$attaque"
[ "$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$name-h2")" = "true $relances" ] || fail "Caddy encore tué après la coupure de HTTP/2"
docker restart -t 1 "$name-h2" >/dev/null
sleep 3
[ "$(servi 5 https://fixe.essai.test:8443/)" = "200 1.1" ] || fail "HTTP/2 revenu seul après une relance de Caddy"
grep -q '^HTTP/1.1 seul depuis ' <<< "$(bordure etat)" || fail "état de la bordure après la coupure"
bordure http2 || fail "retour à HTTP/2 refusé"
[ "$(servi 5 https://fixe.essai.test:8443/)" = "200 2" ] || fail "HTTP/2 non rétabli par veilix-bordure http2"
sudo pkill -P "$garde" 2>/dev/null || true
sudo kill "$garde" 2>/dev/null || true
wait "$garde" 2>/dev/null || true
docker rm -f "$name-h2-amont" "$name-h2" >/dev/null

entetes() {
	curl -s -D - -o /dev/null "$1" | tr -d '\r'
}
repli="$(entetes http://127.0.0.1:28084/)"
for attendu in \
	"Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" \
	"Cross-Origin-Resource-Policy: same-origin" \
	"Cross-Origin-Opener-Policy: same-origin" \
	"X-Content-Type-Options: nosniff" \
	"X-Frame-Options: DENY" \
	"Referrer-Policy: no-referrer"; do
	grep -qixF "$attendu" <<< "$repli" || fail "en-tête de repli absent du site : $attendu"
done
grep -qi '^permissions-policy: .*camera=()' <<< "$repli" || fail "Permissions-Policy de repli absente du site"
propres="$(entetes http://127.0.0.1:28084/avec-entetes)"
[ "$(printf '%s\n' "$propres" | grep -ci '^content-security-policy:')" = "1" ] || fail "CSP du site doublée par le repli"
grep -qixF "Content-Security-Policy: script-src 'nonce-essai'" <<< "$propres" || fail "CSP du site remplacée par le repli"
grep -qixF "Cross-Origin-Resource-Policy: cross-origin" <<< "$propres" || fail "CORP du site remplacé par le repli"
grep -qixF "Permissions-Policy: camera=(self)" <<< "$propres" || fail "Permissions-Policy du site remplacée par le repli"

erreur_protegee() {
	local attendu="$1" ressource="$2" recus
	shift 2
	recus="$(curl -s -D - -o /dev/null "$@" | tr -d '\r')"
	head -1 <<< "$recus" | grep -q " $attendu" || fail "réponse de Caddy : $(head -1 <<< "$recus") au lieu de $attendu"
	for ligne in "$expected_hsts" "Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" \
		"Cross-Origin-Resource-Policy: $ressource" "Referrer-Policy: no-referrer" "X-Content-Type-Options: nosniff" "X-Frame-Options: DENY"; do
		[ "$(grep -cixF "$ligne" <<< "$recus")" = 1 ] || fail "réponse $attendu de Caddy sans « $ligne »"
	done
	if [ "$attendu" -lt 500 ] && grep -qi '^server:' <<< "$recus"; then fail "réponse $attendu de Caddy avec l'en-tête Server"; fi
}

hsts() {
	curl -s -D - -o /dev/null -X POST --data-binary 'petit' "$1" | tr -d '\r' | grep -i '^strict-transport-security:' || true
}
expected_hsts="Strict-Transport-Security: max-age=31536000; includeSubDomains"
for url in http://127.0.0.1:28080/email/inbound http://127.0.0.1:28080/email/inbound/stalwart http://127.0.0.1:28084/; do
	[ "$(hsts "$url")" = "$expected_hsts" ] || fail "HSTS inattendu sur $url : $(hsts "$url" | tr '\n' '|')"
done
erreur_protegee 404 same-site http://127.0.0.1:28080/email/inbound/stalwart
erreur_protegee 413 same-site -X POST --data-binary @"$tmp/3mio" http://127.0.0.1:28080/alias
erreur_protegee 413 same-origin -X POST --data-binary @"$tmp/3mio" http://127.0.0.1:28084/
erreur_protegee 502 same-site http://127.0.0.1:28081/alias
erreur_protegee 308 same-origin -H 'Host: www.essai.test' http://127.0.0.1:28084/page
[ "$(grep -c "import erreurs same-origin" "$here/edge/sites/prod.caddy" "$here/edge/sites/staging.caddy" | grep -c ":1$")" = 2 ] || fail "site sans en-têtes sur les erreurs de Caddy"
grep -qF 'import entetes same-origin' <<< "$(sed -n '/^www\.veilix\.fr {/,/^}/p' "$here/edge/sites/prod.caddy")" || fail "redirection de www sans en-têtes de sécurité"
if grep -qi preload <<< "$(hsts http://127.0.0.1:28080/email/inbound)"; then fail "HSTS en preload"; fi
[ "$(status -H 'Host: mx.veilix.fr' http://127.0.0.1:28082/)" = "404" ] || fail "site mx.veilix.fr ouvert au-delà du défi ACME"
[ "$(status -H 'Host: mx.veilix.fr' http://127.0.0.1:28082/.well-known/acme-challenge/jeton)" != "404" ] || fail "défi ACME de mx.veilix.fr non transmis à Stalwart"

for site in prod staging mail; do
	mkdir -p "$tmp/reels"
	cp "$here/edge/sites/$site.caddy" "$tmp/reels/"
done
[ "$(ls "$here/edge/sites")" = "$(printf 'mail.caddy\nmta-sts.caddy\nprod.caddy\nstaging.caddy')" ] || fail "site ajouté sans être chargé par ce test : $(ls "$here/edge/sites" | tr '\n' ' ')"
cp "$here/edge/sites/mta-sts.caddy" "$tmp/reels/"
docker run --rm -v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$tmp/reels:/etc/caddy/sites-enabled:ro" -v "$tmp/auth:/etc/caddy/auth:ro" "$image" caddy adapt --config /etc/caddy/Caddyfile > "$tmp/reels.json" 2> "$tmp/reels.err" || fail "sites réels refusés par Caddy : $(cat "$tmp/reels.err")"
python3 -I - "$tmp/reels.json" <<'PY' || fail "sites réels mal configurés"
import json
import sys

config = json.load(open(sys.argv[1]))
routes = [route for serveur in config["apps"]["http"]["servers"].values() for route in serveur["routes"]]
hotes = {hote: json.dumps(route) for route in routes for regle in route.get("match", []) for hote in regle.get("host", [])}
attendus = {"veilix.fr": "127.0.0.1:3000", "api.veilix.fr": "127.0.0.1:8000", "staging.veilix.fr": "127.0.0.1:8001"}
for hote, amont in attendus.items():
    if amont not in hotes.get(hote, ""):
        sys.exit(f"{hote} n'est pas servi par {amont}")
if "http_basic" not in hotes["staging.veilix.fr"]:
    sys.exit("staging servi sans mot de passe")
for hote in ("api.veilix.fr", "staging.veilix.fr"):
    if "/email/inbound/stalwart" not in hotes[hote]:
        sys.exit(f"{hote} : réception interne ouverte")
if "127.0.0.1:8000" in hotes["staging.veilix.fr"] or "127.0.0.1:8001" in hotes["veilix.fr"] + hotes["api.veilix.fr"]:
    sys.exit("staging et production mélangés")
PY

gateway="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}' "$name")"
docker run -d --name "$name-staging" -p 127.0.0.1:28093:8083 -p 127.0.0.1:28096:8085 -e STAGING_ALLOWED_IPS="192.0.2.0/24 $gateway/32" \
	-v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" \
	-v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" \
	-v "$tmp/auth:/etc/caddy/auth:ro" \
	"$image" >/dev/null
for _ in $(seq 1 30); do
	[ "$(status http://127.0.0.1:28093/)" = "401" ] && break
	sleep 1
done
[ "$(status http://127.0.0.1:28083/)" = "000" ] || fail "staging ouvert à une adresse hors de STAGING_ALLOWED_IPS"
[ "$(status -u "veilix:$staging_password" http://127.0.0.1:28083/)" = "000" ] || fail "staging ouvert avec le mot de passe à une adresse non autorisée"
[ "$(status http://127.0.0.1:28083/robots.txt)" = "000" ] || fail "staging répond à une adresse non autorisée"
debut=$(date +%s%N)
for essai in $(seq 1 10); do
	status -u "veilix:mauvais-$essai" http://127.0.0.1:28083/ >/dev/null
done
duree=$(( ($(date +%s%N) - debut) / 1000000 ))
[ "$duree" -lt 1000 ] || fail "10 mots de passe refusés hors liste en $duree ms : le hachage est calculé avant le filtre d'adresse"
[ "$(status http://127.0.0.1:28093/)" = "401" ] || fail "mot de passe non demandé à une adresse autorisée"
[ "$(status -u veilix:mauvais http://127.0.0.1:28093/)" = "401" ] || fail "mauvais mot de passe accepté"
[ "$(status -u "veilix:$staging_password" http://127.0.0.1:28093/)" = "200" ] || fail "bon mot de passe refusé à une adresse autorisée"
[ "$(status http://127.0.0.1:28093/robots.txt)" = "200" ] || fail "robots.txt de staging non servi à une adresse autorisée"
appareil="Authorization: Bearer vlx_essai"
for chemin in /api/key/me /api/alias /api/alias/3/sites /api/domains /api/extension/session; do
	[ "$(status -H "$appareil" "http://127.0.0.1:28096$chemin")" = "502" ] || fail "$chemin fermé à l'extension sur staging"
	[ "$(status "http://127.0.0.1:28096$chemin")" = "401" ] || fail "$chemin de staging ouvert sans jeton ni mot de passe"
	[ "$(status -H "Authorization: Bearer autre" "http://127.0.0.1:28096$chemin")" = "401" ] || fail "$chemin de staging ouvert avec un autre jeton"
done
for chemin in / /extension /api/admin/beta /api/key/register /api/destinations /api/extension/devices /api/alias/../admin/beta; do
	[ "$(status --path-as-is -H "$appareil" "http://127.0.0.1:28096$chemin")" = "401" ] || fail "$chemin de staging ouvert par un jeton de l'extension"
done

policy() {
	curl -s -H "Host: $1" "http://127.0.0.1:$2/.well-known/mta-sts.txt" || true
}
if grep -q STSv1 <<< "$(policy mta-sts.alias.veilix.fr 28082)"; then fail "politique MTA-STS servie sans MTA_STS_SITES"; fi
[ "$(docker run --rm -e ADMIN_ALLOWED_IPS=192.0.2.0/24 -v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" -v "$tmp/auth:/etc/caddy/auth:ro" "$image" caddy adapt --config /etc/caddy/Caddyfile 2>/dev/null | grep -c '192.0.2.0/24')" = 1 ] || fail "ADMIN_ALLOWED_IPS non lue par le Caddyfile"
docker run -d --name "$name-mta-sts" -p 127.0.0.1:28094:80 -p 127.0.0.1:28095:8080 -e MTA_STS_SITES="http://mta-sts.alias.veilix.test, http://mta-sts.alias.staging.veilix.test" -e ADMIN_ALLOWED_IPS="192.0.2.0/24" \
	-v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" \
	-v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" \
	-v "$tmp/auth:/etc/caddy/auth:ro" \
	"$image" >/dev/null
for _ in $(seq 1 30); do
	grep -q STSv1 <<< "$(policy mta-sts.alias.veilix.test 28094)" && break
	sleep 1
done
expected="$(printf 'version: STSv1\nmode: testing\nmx: mx.veilix.fr\nmax_age: 86400')"
[ "$(policy mta-sts.alias.veilix.test 28094)" = "$expected" ] || fail "politique MTA-STS incorrecte : $(policy mta-sts.alias.veilix.test 28094)"
[ "$(policy mta-sts.alias.staging.veilix.test 28094)" = "$expected" ] || fail "politique MTA-STS absente pour le second domaine"
curl -s -o /dev/null -w '%{content_type}' -H 'Host: mta-sts.alias.veilix.test' http://127.0.0.1:28094/.well-known/mta-sts.txt | grep -q '^text/plain' || fail "politique MTA-STS servie sans text/plain"
[ "$(status -H 'Host: mta-sts.alias.veilix.test' http://127.0.0.1:28094/)" = "404" ] || fail "site MTA-STS ouvert au-delà de la politique"
for chemin in /admin /admin/beta /stats/acquisition /%61dmin/beta //admin/beta; do
	[ "$(status "http://127.0.0.1:28095$chemin")" = "404" ] || fail "$chemin servi à une adresse absente de ADMIN_ALLOWED_IPS"
done
[ "$(status http://127.0.0.1:28095/aliases)" = "502" ] || fail "route ordinaire filtrée par ADMIN_ALLOWED_IPS"

status -H 'X-Veilix-Key-Id: canari-identifiant' -H 'Authorization: Bearer canari-jeton' "http://127.0.0.1:28081/aliases?q=canari-requete" >/dev/null
sleep 1
logs="$(docker logs "$name" 2>&1)"
grep -q '"status":502' <<<"$logs" || fail "erreur 502 absente du journal"
if grep -q 'canari' <<<"$logs"; then fail "le journal contient l'URI ou un en-tête de la requête"; fi
if grep -qE '"(remote_ip|client_ip|remote_port)"' <<<"$logs"; then fail "le journal contient l'adresse du client"; fi

if docker exec "$name-amont" python -c "import socket, sys; s = socket.socket(); s.settimeout(3); sys.exit(0 if s.connect_ex(('127.0.0.1', 2019)) == 0 else 1)"; then
	fail "API d'administration de Caddy joignable en TCP sur la boucle locale"
fi
docker exec "$name" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || fail "caddy reload impossible"
[ "$(status http://127.0.0.1:28080/)" != "000" ] || fail "Caddy ne répond plus après caddy reload"

echo "OK : API d'administration seulement sur une socket Unix du conteneur, caddy reload fonctionnel"
echo "OK : HSTS avec includeSubDomains (sans preload) sur le site et l'API, en remplacement de l'en-tête de l'application"
echo "OK : API en HTTP/1.1 seulement, même par une connexion ouverte pour le site, et aucune compression faite par Caddy"
echo "OK : corps reçus en entier par Caddy avant d'atteindre l'API, routes d'administration et de statistiques fermées hors ADMIN_ALLOWED_IPS"
echo "OK : en-têtes de sécurité de repli sur le site sans remplacer ceux de l'application, corps limités (256 Kio sur l'API, 512 Kio pour le webhook de paiement, 1 Mio pour le site, corps inachevé coupé, 250 corps inachevés tenus sous 384 Mio), staging fermé hors STAGING_ALLOWED_IPS avant tout calcul de mot de passe, politique MTA-STS servie seulement si MTA_STS_SITES est renseigné, hook Stalwart fermé, seul le défi ACME de mx.veilix.fr transmis, journal d'erreurs sans IP, URI ni en-têtes"
