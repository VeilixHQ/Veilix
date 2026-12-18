#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
image="$(sed -n 's/^[[:space:]]*image: //p' "$here/edge/compose.yml")"
python_image="$(sed -n 's/^FROM //p' "$here/../Backend/docker/Dockerfile")"
name=veilix-caddy-test
tmp="$(mktemp -d)"

cleanup() {
	docker rm -f "$name" "$name-amont" "$name-staging" "$name-mta-sts" >/dev/null 2>&1 || true
	rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

mkdir -p "$tmp/sites-enabled" "$tmp/auth"
cat > "$tmp/sites-enabled/test.caddy" <<'CADDY'
http://:8080 {
	import api 18999
}

http://:8081 {
	import api 18998
}

http://:8083 {
	import private
	respond "prive" 200
}

http://:8084 {
	import site 18999
}
CADDY
cp "$here/edge/sites/mail.caddy" "$tmp/sites-enabled/"

cat > "$tmp/amont.py" <<'PY'
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

recues = {"n": 0}
verrou = threading.Lock()


class Amont(BaseHTTPRequestHandler):
    def do_GET(self):
        corps = str(recues["n"]).encode() if self.path == "/__compteur" else b"ok"
        self.send_response(200)
        if self.path == "/avec-entetes":
            self.send_header("Content-Security-Policy", "script-src 'nonce-essai'")
            self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
            self.send_header("Permissions-Policy", "camera=(self)")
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


ThreadingHTTPServer(("127.0.0.1", 18999), Amont).serve_forever()
PY

staging_password="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf 'veilix %s\n' "$(docker run --rm "$image" caddy hash-password --algorithm bcrypt --bcrypt-cost 14 --plaintext "$staging_password")" > "$tmp/auth/users"

docker run -d --name "$name" -p 127.0.0.1:58080:8080 -p 127.0.0.1:58081:8081 -p 127.0.0.1:58082:80 -p 127.0.0.1:58083:8083 -p 127.0.0.1:58084:8084 \
	-v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" \
	-v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" \
	-v "$tmp/auth:/etc/caddy/auth:ro" \
	"$image" >/dev/null
docker run -d --name "$name-amont" --network "container:$name" -v "$tmp/amont.py:/amont.py:ro" "$python_image" python /amont.py >/dev/null
for _ in $(seq 1 30); do
	curl -s -o /dev/null http://127.0.0.1:58080/ && break
	sleep 1
done

status() {
	curl -s -o /dev/null -w '%{http_code}' "$@" || true
}

for _ in $(seq 1 30); do
	[ "$(status -X POST --data-binary 'petit' http://127.0.0.1:58080/email/inbound)" = "200" ] && break
	sleep 1
done
[ "$(status -X POST --data-binary 'petit' http://127.0.0.1:58080/email/inbound)" = "200" ] || fail "petite requête refusée"
head -c $((40 * 1024 * 1024)) /dev/zero > "$tmp/40mio"
[ "$(status -X POST -H 'Content-Type: multipart/form-data; boundary=x' --data-binary @"$tmp/40mio" http://127.0.0.1:58080/email/inbound)" = "200" ] || fail "message de 40 Mio refusé"
head -c $((43 * 1024 * 1024)) /dev/zero > "$tmp/43mio"
[ "$(status -X POST -H 'Content-Type: multipart/form-data; boundary=x' --data-binary @"$tmp/43mio" http://127.0.0.1:58080/email/inbound)" = "413" ] || fail "corps de 43 Mio accepté"
[ "$(status -X POST -H 'Transfer-Encoding: chunked' -H 'Content-Type: multipart/form-data; boundary=x' --data-binary @"$tmp/43mio" http://127.0.0.1:58080/email/inbound)" = "413" ] || fail "corps de 43 Mio sans longueur annoncée accepté"
head -c $((3 * 1024 * 1024)) /dev/zero > "$tmp/3mio"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/3mio" http://127.0.0.1:58080/email/inbound)" = "413" ] || fail "JSON de 3 Mio accepté"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary '{"a":1}' http://127.0.0.1:58080/email/events)" = "200" ] || fail "petit JSON refusé"
[ "$(status -X POST -H 'Content-Type: text/plain' --data-binary @"$tmp/3mio" http://127.0.0.1:58080/key/verify)" = "413" ] || fail "corps de 3 Mio accepté hors réception de message"
[ "$(status -X POST -H 'Content-Type: application/JSON' --data-binary @"$tmp/3mio" http://127.0.0.1:58080/key/verify)" = "413" ] || fail "JSON de 3 Mio accepté sous une autre casse"
[ "$(status -X POST -H 'Transfer-Encoding: chunked' -H 'Content-Type: text/plain' --data-binary @"$tmp/3mio" http://127.0.0.1:58080/billing/webhook)" = "413" ] || fail "corps de 3 Mio sans longueur annoncée accepté hors réception de message"
[ "$(status -X POST -H 'Content-Type: text/plain' --data-binary 'petit' http://127.0.0.1:58080/key/verify)" = "200" ] || fail "petite requête refusée hors réception de message"
head -c $((300 * 1024)) /dev/zero > "$tmp/300kio"
head -c $((200 * 1024)) /dev/zero > "$tmp/200kio"
head -c $((900 * 1024)) /dev/zero > "$tmp/900kio"
head -c $((1536 * 1024)) /dev/zero > "$tmp/1500kio"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/300kio" http://127.0.0.1:58080/pgp)" = "413" ] || fail "corps de 300 Kio accepté sur une route ordinaire"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/200kio" http://127.0.0.1:58080/pgp)" = "200" ] || fail "corps de 200 Kio refusé sur une route ordinaire"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/900kio" http://127.0.0.1:58080/billing/webhook)" = "200" ] || fail "webhook de 900 Kio refusé"
[ "$(status -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/1500kio" http://127.0.0.1:58080/billing/webhook)" = "413" ] || fail "webhook de 1,5 Mio accepté"
recues() {
	docker exec "$name-amont" python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:18999/__compteur').read().decode())"
}
debut=$(date +%s)
avant="$(recues)"
exec 3<>/dev/tcp/127.0.0.1/58080
printf 'POST /key/verify HTTP/1.1\r\nHost: essai\r\nContent-Type: text/plain\r\nContent-Length: 1000\r\n\r\nincomplet' >&3
exec 4<>/dev/tcp/127.0.0.1/58080
printf 'POST /email/inbound HTTP/1.1\r\nHost: essai\r\nContent-Type: multipart/form-data; boundary=x\r\nContent-Length: 100000\r\n\r\nincomplet' >&4
sleep 3
[ "$(recues)" = "$avant" ] || fail "corps inachevé transmis à l'API avant d'être reçu en entier"
exec 4<&-
timeout 60 cat <&3 >/dev/null || true
exec 3<&-
duree=$(( $(date +%s) - debut ))
[ "$duree" -lt 50 ] || fail "connexion au corps inachevé tenue $duree s"

for chemin in /email/inbound/stalwart /email/inbound/stalwart/rcpt; do
	[ "$(status -X POST --data-binary '{}' -H 'Content-Type: application/json' "http://127.0.0.1:58080$chemin")" = "404" ] || fail "hook Stalwart joignable depuis l'extérieur ($chemin)"
done
[ "$(status -X POST --data-binary @"$tmp/3mio" http://127.0.0.1:58084/)" = "413" ] || fail "corps de 3 Mio accepté par le site"
[ "$(status -X POST --data-binary 'petit' http://127.0.0.1:58084/)" = "200" ] || fail "petite requête refusée par le site"
for chemin in /admin/beta /stats/acquisition; do
	[ "$(status "http://127.0.0.1:58080$chemin")" = "200" ] || fail "$chemin refusé alors que ADMIN_ALLOWED_IPS est vide"
done

entetes() {
	curl -s -D - -o /dev/null "$1" | tr -d '\r'
}
repli="$(entetes http://127.0.0.1:58084/)"
for attendu in \
	"Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" \
	"Cross-Origin-Resource-Policy: same-origin" \
	"Cross-Origin-Opener-Policy: same-origin" \
	"X-Content-Type-Options: nosniff" \
	"X-Frame-Options: DENY" \
	"Referrer-Policy: no-referrer"; do
	printf '%s\n' "$repli" | grep -qixF "$attendu" || fail "en-tête de repli absent du site : $attendu"
done
printf '%s\n' "$repli" | grep -qi '^permissions-policy: .*camera=()' || fail "Permissions-Policy de repli absente du site"
propres="$(entetes http://127.0.0.1:58084/avec-entetes)"
[ "$(printf '%s\n' "$propres" | grep -ci '^content-security-policy:')" = "1" ] || fail "CSP du site doublée par le repli"
printf '%s\n' "$propres" | grep -qixF "Content-Security-Policy: script-src 'nonce-essai'" || fail "CSP du site remplacée par le repli"
printf '%s\n' "$propres" | grep -qixF "Cross-Origin-Resource-Policy: cross-origin" || fail "CORP du site remplacé par le repli"
printf '%s\n' "$propres" | grep -qixF "Permissions-Policy: camera=(self)" || fail "Permissions-Policy du site remplacée par le repli"

hsts() {
	curl -s -D - -o /dev/null -X POST --data-binary 'petit' "$1" | tr -d '\r' | grep -i '^strict-transport-security:' || true
}
expected_hsts="Strict-Transport-Security: max-age=31536000; includeSubDomains"
for url in http://127.0.0.1:58080/email/inbound http://127.0.0.1:58080/email/inbound/stalwart http://127.0.0.1:58084/; do
	[ "$(hsts "$url")" = "$expected_hsts" ] || fail "HSTS inattendu sur $url : $(hsts "$url" | tr '\n' '|')"
done
if hsts http://127.0.0.1:58080/email/inbound | grep -qi preload; then fail "HSTS en preload"; fi
[ "$(status -H 'Host: mx.veilix.fr' http://127.0.0.1:58082/)" = "404" ] || fail "site mx.veilix.fr ouvert au-delà du défi ACME"
[ "$(status -H 'Host: mx.veilix.fr' http://127.0.0.1:58082/.well-known/acme-challenge/jeton)" != "404" ] || fail "défi ACME de mx.veilix.fr non transmis à Stalwart"

gateway="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}' "$name")"
docker run -d --name "$name-staging" -p 127.0.0.1:58093:8083 -e STAGING_ALLOWED_IPS="192.0.2.0/24 $gateway/32" \
	-v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" \
	-v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" \
	-v "$tmp/auth:/etc/caddy/auth:ro" \
	"$image" >/dev/null
for _ in $(seq 1 30); do
	[ "$(status http://127.0.0.1:58093/)" = "401" ] && break
	sleep 1
done
[ "$(status http://127.0.0.1:58083/)" = "000" ] || fail "staging ouvert à une adresse hors de STAGING_ALLOWED_IPS"
[ "$(status -u "veilix:$staging_password" http://127.0.0.1:58083/)" = "000" ] || fail "staging ouvert avec le mot de passe à une adresse non autorisée"
[ "$(status http://127.0.0.1:58083/robots.txt)" = "000" ] || fail "staging répond à une adresse non autorisée"
debut=$(date +%s%N)
for essai in $(seq 1 10); do
	status -u "veilix:mauvais-$essai" http://127.0.0.1:58083/ >/dev/null
done
duree=$(( ($(date +%s%N) - debut) / 1000000 ))
[ "$duree" -lt 1000 ] || fail "10 mots de passe refusés hors liste en $duree ms : le hachage est calculé avant le filtre d'adresse"
[ "$(status http://127.0.0.1:58093/)" = "401" ] || fail "mot de passe non demandé à une adresse autorisée"
[ "$(status -u veilix:mauvais http://127.0.0.1:58093/)" = "401" ] || fail "mauvais mot de passe accepté"
[ "$(status -u "veilix:$staging_password" http://127.0.0.1:58093/)" = "200" ] || fail "bon mot de passe refusé à une adresse autorisée"
[ "$(status http://127.0.0.1:58093/robots.txt)" = "200" ] || fail "robots.txt de staging non servi à une adresse autorisée"

policy() {
	curl -s -H "Host: $1" "http://127.0.0.1:$2/.well-known/mta-sts.txt" || true
}
if policy mta-sts.alias.veilix.fr 58082 | grep -q STSv1; then fail "politique MTA-STS servie sans MTA_STS_SITES"; fi
docker run -d --name "$name-mta-sts" -p 127.0.0.1:58094:80 -p 127.0.0.1:58095:8080 -e MTA_STS_SITES="http://mta-sts.alias.veilix.test, http://mta-sts.alias.staging.veilix.test" -e ADMIN_ALLOWED_IPS="192.0.2.0/24" \
	-v "$here/edge/Caddyfile:/etc/caddy/Caddyfile:ro" \
	-v "$tmp/sites-enabled:/etc/caddy/sites-enabled:ro" \
	-v "$tmp/auth:/etc/caddy/auth:ro" \
	"$image" >/dev/null
for _ in $(seq 1 30); do
	policy mta-sts.alias.veilix.test 58094 | grep -q STSv1 && break
	sleep 1
done
expected="$(printf 'version: STSv1\nmode: testing\nmx: mx.veilix.fr\nmax_age: 86400')"
[ "$(policy mta-sts.alias.veilix.test 58094)" = "$expected" ] || fail "politique MTA-STS incorrecte : $(policy mta-sts.alias.veilix.test 58094)"
[ "$(policy mta-sts.alias.staging.veilix.test 58094)" = "$expected" ] || fail "politique MTA-STS absente pour le second domaine"
curl -s -o /dev/null -w '%{content_type}' -H 'Host: mta-sts.alias.veilix.test' http://127.0.0.1:58094/.well-known/mta-sts.txt | grep -q '^text/plain' || fail "politique MTA-STS servie sans text/plain"
[ "$(status -H 'Host: mta-sts.alias.veilix.test' http://127.0.0.1:58094/)" = "404" ] || fail "site MTA-STS ouvert au-delà de la politique"
for chemin in /admin /admin/beta /stats/acquisition /%61dmin/beta //admin/beta; do
	[ "$(status "http://127.0.0.1:58095$chemin")" = "404" ] || fail "$chemin servi à une adresse absente de ADMIN_ALLOWED_IPS"
done
[ "$(status http://127.0.0.1:58095/aliases)" = "502" ] || fail "route ordinaire filtrée par ADMIN_ALLOWED_IPS"

status -H 'X-Veilix-Key-Id: canari-identifiant' -H 'Authorization: Bearer canari-jeton' "http://127.0.0.1:58081/aliases?q=canari-requete" >/dev/null
sleep 1
logs="$(docker logs "$name" 2>&1)"
grep -q '"status":502' <<<"$logs" || fail "erreur 502 absente du journal"
if grep -q 'canari' <<<"$logs"; then fail "le journal contient l'URI ou un en-tête de la requête"; fi
if grep -qE '"(remote_ip|client_ip|remote_port)"' <<<"$logs"; then fail "le journal contient l'adresse du client"; fi

if docker exec "$name-amont" python -c "import socket, sys; s = socket.socket(); s.settimeout(3); sys.exit(0 if s.connect_ex(('127.0.0.1', 2019)) == 0 else 1)"; then
	fail "API d'administration de Caddy joignable en TCP sur la boucle locale"
fi
docker exec "$name" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || fail "caddy reload impossible"
[ "$(status http://127.0.0.1:58080/)" != "000" ] || fail "Caddy ne répond plus après caddy reload"

echo "OK : API d'administration seulement sur une socket Unix du conteneur, caddy reload fonctionnel"
echo "OK : HSTS avec includeSubDomains (sans preload) sur le site et l'API, en remplacement de l'en-tête de l'application"
echo "OK : corps reçus en entier par Caddy avant d'atteindre l'API, routes d'administration et de statistiques fermées hors ADMIN_ALLOWED_IPS"
echo "OK : en-têtes de sécurité de repli sur le site sans remplacer ceux de l'application, corps limités (40 Mio acceptés pour un message, 43 Mio et JSON de 3 Mio refusés, 256 Kio ailleurs, 1 Mio pour les webhooks et le site, corps inachevé coupé), staging fermé hors STAGING_ALLOWED_IPS avant tout calcul de mot de passe, politique MTA-STS servie seulement si MTA_STS_SITES est renseigné, hook Stalwart fermé, seul le défi ACME de mx.veilix.fr transmis, journal d'erreurs sans IP, URI ni en-têtes"
