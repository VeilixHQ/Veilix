#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
backend="$here/../Backend"
db_image="$(sed -n 's/^[[:space:]]*image: \(postgres:\)/\1/p' "$here/app/compose.yml")"
relay_image=ghcr.io/axllent/mailpit:v1.35.0@sha256:e8e223dffcee725fc0e54371980e4c640a8994bcc38426a381f71988ef0749ec
python_image="$(sed -n 's/^FROM //p' "$backend/docker/Dockerfile")"
api_image="${API_IMAGE:-}"
prefix=veilix-sbe
project="$prefix-mail"
prod_net="$prefix-prod-mail"
staging_net="$prefix-staging-mail"
ext_net="$prefix-ext"
mail_net="${project}_default"
tmp="$(mktemp -d)"
hostname=mx.veilix.test
domain=alias.veilix.test
staging_domain=alias.staging.veilix.test
system_domain=notifications.veilix.test
inbound_secret="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
smtp_password="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')"
staging_password="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')"

cleanup() {
	docker rm -f "$prefix-api" "$prefix-db" "$prefix-relay" "$prefix-tem" >/dev/null 2>&1 || true
	if [ -f "$tmp/mail.env" ]; then
		docker compose --project-directory "$here/mail" -f "$here/mail/compose.yml" --env-file "$tmp/mail.env" down -v >/dev/null 2>&1 || true
	fi
	docker network rm "$mail_net" "$prod_net" "$staging_net" "$ext_net" >/dev/null 2>&1 || true
	if [ -z "${API_IMAGE:-}" ]; then
		docker rmi "$prefix-api:essai" >/dev/null 2>&1 || true
	fi
	rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	for conteneur in "$prefix-api" "$project-stalwart-1" "$prefix-relay" "$prefix-tem"; do
		echo "--- $conteneur" >&2
		docker logs --tail 60 "$conteneur" >&2 2>&1 || true
	done
	exit 1
}

if [ -z "$api_image" ]; then
	api_image="$prefix-api:essai"
	docker build -q -f "$backend/docker/Dockerfile" -t "$api_image" "$backend" >/dev/null
fi

docker network create --internal "$prod_net" >/dev/null
docker network create --internal "$staging_net" >/dev/null
docker network create "$ext_net" >/dev/null
docker run -d --name "$prefix-db" --network "$ext_net" --network-alias db \
	-e POSTGRES_USER=veilix -e POSTGRES_PASSWORD=veilix -e POSTGRES_DB=veilix "$db_image" >/dev/null
docker run -d --name "$prefix-relay" --network "$ext_net" --network-alias relay "$relay_image" \
	--smtp-auth-accept-any --smtp-auth-allow-insecure >/dev/null

cat > "$tmp/mail.env" <<ENV
COMPOSE_PROJECT_NAME=$project
SMTP_PUBLISH=127.0.0.1:25025
ADMIN_PORT=28025
MEM_STALWART=512m
PROD_MAIL_NETWORK=$prod_net
STAGING_MAIL_NETWORK=$staging_net
STALWART_ADMIN_PASSWORD=$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')
MAIL_HOSTNAME=$hostname
PROD_DOMAIN=$domain
STAGING_DOMAIN=$staging_domain
STAGING_ZONE=staging.veilix.test
PROD_SYSTEM_DOMAIN=$system_domain
STAGING_SYSTEM_DOMAIN=notifications.staging.veilix.test
BOUNCE_LOCAL_PART=bounces
PROD_INBOUND_HOST=$prefix-prod-api
STAGING_INBOUND_HOST=$prefix-staging-api
INBOUND_PORT=2525
INBOUND_MEMORY_MB_PROD=480
INBOUND_MEMORY_MB_STAGING=120
INBOUND_SECRET_PROD=$inbound_secret
INBOUND_SECRET_STAGING=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
SMTP_PASSWORD_PROD=$smtp_password
SMTP_PASSWORD_STAGING=$staging_password
POSTMASTER_PASSWORD=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
RELAY_HOST=tem
RELAY_PORT=1025
RELAY_STARTTLS=optional
RELAY_INVALID_CERTS=true
MAIL_TEST=true
RELAY_USER_PROD=relais-prod
RELAY_PASSWORD_PROD=relais-prod-secret
RELAY_USER_STAGING=relais-staging
RELAY_PASSWORD_STAGING=relais-staging-secret
ACME=false
ENV

cat > "$tmp/sans-dns.yml" <<'YML'
services:
  stalwart:
    dns:
      - 127.0.0.1
YML

"$here/mail/apply.sh" "$tmp/mail.env" "$tmp/sans-dns.yml" >/dev/null
cli=(docker compose --project-directory "$here/mail" -f "$here/mail/compose.yml" -f "$tmp/sans-dns.yml" --env-file "$tmp/mail.env" --profile outils run --rm -T cli --no-color)
files="$("${cli[@]}" query MtaDeliverySchedule 2>/dev/null | awk '$2 == "local" || $2 == "remote" {print $1}')"
[ "$(printf '%s\n' "$files" | grep -c .)" = 2 ] || fail "files local et remote introuvables dans Stalwart"
for id in $files; do
	grep -q 'Time To Live: 2 d' <<< "$("${cli[@]}" get MtaDeliverySchedule "$id" 2>/dev/null)" || fail "file $id de Stalwart non limitée à 2 jours"
done
securite="$("${cli[@]}" get Security singleton --json 2>/dev/null)"
for duree in abuseBanPeriod authBanPeriod loiterBanPeriod scanBanPeriod; do
	grep -qE "\"$duree\": ?2592000000" <<< "$securite" || fail "adresses IP bannies gardées plus de 30 jours ($duree) : $(grep -oE "\"$duree\": ?[^,}]*" <<< "$securite")"
done
quotas="$("${cli[@]}" query MtaQueueQuota --json 2>/dev/null)"
for plafond in '"messages":16000,"size":4294967296' '"messages":4000,"size":1073741824'; do
	grep -qF "$plafond" <<< "$quotas" || fail "file de Stalwart sans plafond séparé ($plafond) : $quotas"
done
docker network connect "$mail_net" "$prefix-relay" --alias relay

cat > "$tmp/tem.py" <<'PY'
import smtplib
import time
from email import message_from_bytes, policy

from aiosmtpd.controller import Controller
from aiosmtpd.smtp import SMTP, AuthResult

ACCEPTES = {"text/plain", "text/html", "application/pdf", "image/png", "image/jpeg", "message/rfc822", "message/delivery-status", "text/rfc822-headers"}
MARQUE = "Refus du relais"


def feuilles(partie):
    if partie.get_content_maintype() == "multipart":
        for enfant in partie.get_payload() if isinstance(partie.get_payload(), list) else []:
            yield from feuilles(enfant)
        return
    yield partie.get_content_type()


class Serveur(SMTP):
    line_length_limit = 1 << 22


class Relais(Controller):
    def factory(self):
        return Serveur(self.handler, data_size_limit=60_000_000, enable_SMTPUTF8=True, authenticator=lambda *a: AuthResult(success=True), auth_require_tls=False)


class Tem:
    async def handle_DATA(self, server, session, envelope):
        donnees = envelope.original_content or envelope.content
        message = message_from_bytes(donnees, policy=policy.default)
        refuses = [type_mime for type_mime in feuilles(message) if type_mime not in ACCEPTES]
        if MARQUE in str(message.get("Subject", "")):
            refuses = refuses or ["application/x-essai"]
        if refuses:
            print(f"refus {refuses[0]} {message.get('Subject', '')}", flush=True)
            return f"501 5.6.0 '{refuses[0]}' is not allowed. Please refer to https://mimetypes.tem.scaleway.com"
        with smtplib.SMTP("relay", 1025, timeout=120) as suite:
            options = [option for option in envelope.mail_options if option.upper().startswith(("BODY=", "SMTPUTF8"))]
            suite.sendmail(envelope.mail_from, envelope.rcpt_tos, donnees, options)
        return "250 2.0.0 OK"


Relais(Tem(), hostname="0.0.0.0", port=1025).start()
print("pret", flush=True)
while True:
    time.sleep(3600)
PY
docker run -d --name "$prefix-tem" --network "$mail_net" --network-alias tem -v "$tmp/tem.py:/tem.py:ro" --entrypoint python "$api_image" -u /tem.py >/dev/null
for _ in $(seq 1 30); do
	grep -q pret <<< "$(docker logs "$prefix-tem" 2>&1)" && break
	sleep 1
done
grep -q pret <<< "$(docker logs "$prefix-tem" 2>&1)" || fail "faux relais Scaleway indisponible"

docker create --name "$prefix-api" --memory 768m --network "$prod_net" --network-alias "$prefix-prod-api" \
	-e DATABASE_URL=postgresql://veilix:veilix@db:5432/veilix \
	-e APP_ENV=development \
	-e DOMAIN="$domain" -e REPLY_DOMAIN="$domain" -e BRAND_DOMAIN=veilix.test \
	-e FRONTEND_URL=https://app.veilix.test -e CORS_ORIGINS=https://app.veilix.test \
	-e ENCRYPTION_KEY="$(head -c 32 /dev/urandom | base64 | tr '+/' '-_')" \
	-e HMAC_SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" \
	-e KEK_PROVIDER=local \
	-e STALWART_SMTP_HOST=stalwart -e STALWART_SMTP_PORT=587 \
	-e STALWART_SMTP_USER="bounces@$domain" -e STALWART_SMTP_PASSWORD="$smtp_password" \
	-e STALWART_INBOUND_SECRET="$inbound_secret" -e STALWART_INBOUND_HOST="$prefix-prod-api" -e STALWART_AUTHSERV_ID="$hostname" \
	-e BOUNCE_ADDRESS="bounces@$domain" \
	-e SYSTEM_DOMAIN="$system_domain" \
	-e CUSTOM_DOMAINS_ENABLED=true -e CUSTOM_DOMAINS_MX_HOST="$hostname" \
	-e BETA_SCHEDULER_ENABLED=false -e BETA_PRIVATE_OPENS_AT= -e BETA_PRIVATE_SIGNUPS_CLOSE_AT= \
	-e BETA_PRIVATE_ENDS_AT= -e PUBLIC_BETA_AT= -e DMARC_ENFORCEMENT=false \
	"$api_image" >/dev/null
docker network connect "$ext_net" "$prefix-api"
docker start "$prefix-api" >/dev/null
for _ in $(seq 1 60); do
	docker exec "$prefix-api" python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/')" >/dev/null 2>&1 && break
	sleep 1
done
docker exec "$prefix-api" python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/')" >/dev/null 2>&1 || fail "API indisponible"

cat > "$tmp/alias.py" <<'PY'
import json
import secrets
import sys
import time
import urllib.request

from fastapi.testclient import TestClient

from app.core.keys import stored_key_id
from app.db.session import SessionLocal
from app.main import app
from app.models.custom_domain import CustomDomain
from app.models.key import Key
from app.services import domain_service
from app.services.access_service import generate_codes

destination = sys.argv[1]
session = SessionLocal()
code = generate_codes(session, "private", 1, 30)[0]
key_id = secrets.token_hex(32)
client = TestClient(app)
reponse = client.post("/key/register", json={"key_id": key_id, "access_code": code, "contact_email": f"contact-{secrets.token_hex(4)}@example.com", "accept_terms": True})
assert reponse.status_code == 200, reponse.text
session.query(Key).filter(Key.key_id == stored_key_id(key_id)).update({Key.plan: "pack", Key.status: "active"})
session.commit()
alias = client.post("/alias", headers={"X-Veilix-Key-Id": key_id}, json={"destination_email": destination}).json()
jeton = None
for _ in range(60):
    trouves = json.load(urllib.request.urlopen(f"http://relay:8025/api/v1/search?query=to:{destination}"))["messages"]
    if trouves:
        texte = json.load(urllib.request.urlopen(f"http://relay:8025/api/v1/message/{trouves[0]['ID']}"))["Text"]
        jeton = texte.split("#token=", 1)[1].split()[0]
        break
    time.sleep(1)
assert jeton, "confirmation non reçue"
assert client.post("/destination/confirm", json={"token": jeton}).status_code == 200
domaine = CustomDomain(key_id=session.query(Key).filter(Key.key_id == stored_key_id(key_id)).one().id, domain="client.test", verification_token=secrets.token_hex(16), verified_at=domain_service._utc_now())
domain_service.ensure_dkim(session, domaine)
session.add(domaine)
session.commit()
perso = client.post("/alias", headers={"X-Veilix-Key-Id": key_id}, json={"destination_email": destination, "domain_id": domaine.id, "local_part": "contact"}).json()
assert perso.get("alias_email") == "contact@client.test", perso
print(alias["alias_email"])
PY
docker cp "$tmp/alias.py" "$prefix-api:/tmp/alias.py"
alias_email="$(docker exec -w /app -e PYTHONPATH=/app "$prefix-api" python -W ignore /tmp/alias.py alice@example.com)" || fail "création de l'alias impossible"

cat > "$tmp/reprise.py" <<'PY'
import json
import os
import smtplib
import sys
import time
import urllib.request
from email.message import EmailMessage

etape, alias, sujet = sys.argv[1:4]
if etape == "envoi":
    m = EmailMessage()
    m["From"] = "Jean Dupont <jean.dupont@example.org>"
    m["To"] = alias
    m["Subject"] = sujet
    m["Message-ID"] = f"<{sujet}@example.org>"
    m.set_content("Bonjour pendant la maintenance.")
    with smtplib.SMTP("stalwart", 25, local_hostname="mta.example.org", timeout=120) as smtp:
        smtp.ehlo("mta.example.org")
        if smtp.mail(f"{sujet}@example.org")[0] != 250 or smtp.rcpt(alias)[0] != 250:
            sys.exit(1)
        open("/partage/destinataire-accepte", "w").close()
        for _ in range(60):
            if os.path.exists("/partage/api-arretee"):
                break
            time.sleep(0.2)
        else:
            sys.exit(1)
        code, _ = smtp.data(m.as_bytes())
    sys.exit(0 if code == 250 else 1)
for _ in range(int(sys.argv[4])):
    messages = json.load(urllib.request.urlopen("http://relay:8025/api/v1/messages?limit=200"))["messages"]
    if any(sujet in m["Subject"] for m in messages):
        sys.exit(0)
    time.sleep(1)
sys.exit(1)
PY
reprise() {
	local adresse="$1" partage="$tmp/partage-$2" sujet envoi debut duree
	mkdir -p "$partage"
	chmod 777 "$partage"
	sujet="reprise-$2-$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')"
	docker run --rm --network "$mail_net" -v "$tmp/reprise.py:/reprise.py:ro" -v "$partage:/partage" "$python_image" python -I /reprise.py envoi "$adresse" "$sujet" &
	envoi=$!
	for _ in $(seq 1 60); do
		[ -e "$partage/destinataire-accepte" ] && break
		sleep 0.5
	done
	[ -e "$partage/destinataire-accepte" ] || fail "destinataire du message de reprise refusé par Stalwart ($2)"
	docker stop "$prefix-api" >/dev/null
	touch "$partage/api-arretee"
	debut="$(date +%s)"
	wait "$envoi" || fail "message de reprise refusé par Stalwart ($2)"
	if [ "$3" = file ]; then
		grep -qF "\"returnPath\":\"$sujet@example.org\"" <<< "$("${cli[@]}" query QueuedMessage --json 2>/dev/null)" || fail "message de reprise absent de la file de Stalwart ($2)"
	fi
	sleep 3
	docker start "$prefix-api" >/dev/null
	if [ "$3" = file ]; then
		for _ in $(seq 1 90); do
			grep -qF "\"returnPath\":\"$sujet@example.org\"" <<< "$("${cli[@]}" query QueuedMessage --json 2>/dev/null)" || break
			sleep 1
		done
		! grep -qF "\"returnPath\":\"$sujet@example.org\"" <<< "$("${cli[@]}" query QueuedMessage --json 2>/dev/null)" || fail "message encore en attente de l'API après son retour ($2)"
	else
		docker run --rm --network "$mail_net" -v "$tmp/reprise.py:/reprise.py:ro" "$python_image" python -I /reprise.py attente "$adresse" "$sujet" 120 || fail "message non relayé après le retour de l'API ($2)"
	fi
	duree=$(( $(date +%s) - debut ))
	[ "$duree" -le 60 ] || fail "message relayé $duree s après une indisponibilité de 3 s de l'API, reprise trop lente ($2)"
	for _ in $(seq 1 60); do
		docker exec "$prefix-api" python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/')" >/dev/null 2>&1 && return
		sleep 1
	done
	fail "API indisponible après la reprise ($2)"
}
reprise "$alias_email" alias relais
reprise contact@client.test domaine file

cat > "$tmp/scenarios.py" <<'PY'
import email
import json
import smtplib
import ssl
import sys
import time
import urllib.request
from email.message import EmailMessage
from email.utils import parseaddr

alias, domaine, hote, domaine_staging, mot_de_passe_staging, domaine_systeme, mot_de_passe_prod = sys.argv[1:8]
alias_client = "contact@client.test"
RELAIS = "http://relay:8025/api/v1"
destination = "alice@example.com"


def echec(message):
    print(f"ÉCHEC : {message}", file=sys.stderr)
    sys.exit(1)


def api(chemin):
    return json.load(urllib.request.urlopen(f"{RELAIS}/{chemin}"))


def brut(identifiant):
    return urllib.request.urlopen(f"{RELAIS}/message/{identifiant}/raw").read()


def attendre(sujet, presents=1, delai=60):
    for _ in range(delai):
        trouves = [m for m in api("messages?limit=200")["messages"] if sujet in m["Subject"]]
        if len(trouves) >= presents:
            return trouves
        time.sleep(1)
    return []


def message(expediteur, destinataire, sujet, entetes=(), corps="Bonjour depuis l'extérieur."):
    m = EmailMessage()
    for nom, valeur in entetes:
        m[nom] = valeur
    m["From"] = expediteur
    m["To"] = destinataire
    m["Subject"] = sujet
    m["Message-ID"] = f"<{sujet.replace(' ', '-')}@example.org>"
    m.set_content(corps)
    return m.as_bytes()


def envoyer(enveloppe, destinataires, donnees, options=()):
    time.sleep(1)
    with smtplib.SMTP("stalwart", 25, local_hostname="mta.example.org", timeout=120) as smtp:
        return smtp.sendmail(enveloppe, destinataires, donnees, list(options))


def recu_seul(sujet):
    trouves = attendre(sujet) or echec(f"message non relayé : {sujet}")
    return api(f"message/{trouves[0]['ID']}")


def refuse(enveloppe, destinataires, donnees, code):
    try:
        envoyer(enveloppe, destinataires, donnees)
    except smtplib.SMTPRecipientsRefused as exc:
        return all(c == code for c, _ in exc.recipients.values())
    except (smtplib.SMTPSenderRefused, smtplib.SMTPDataError) as exc:
        return exc.smtp_code == code
    return False


faux_resultats = f"{hote}; dkim=pass header.d=example.org; spf=pass smtp.mailfrom=jean@example.org; dmarc=pass header.from=example.org"
envoyer("jean@example.org", [alias], message("Jean <jean@example.org>", alias, "Relais simple", [("Authentication-Results", faux_resultats)]))
[relaye] = attendre("Relais simple") or echec("message non relayé vers la destination")
contenu = brut(relaye["ID"])
recu = api(f"message/{relaye['ID']}")
if [a["Address"] for a in recu["To"]] != [destination]:
    echec("mauvais destinataire")
if parseaddr(recu["From"]["Address"])[1] != alias or "via Veilix" not in recu["From"]["Name"]:
    echec("expéditeur relayé incorrect")
if not recu["Subject"].startswith("[Expéditeur non vérifié] "):
    echec("le faux Authentication-Results a été cru")
if recu["ReplyTo"]:
    echec("réponse proposée pour un expéditeur non authentifié")
retour = recu["ReturnPath"]
if not (retour.startswith("bounces+") and retour.endswith(f"@{domaine}")):
    echec(f"enveloppe de rebond incorrecte : {retour}")
if f"d={domaine};".encode() not in contenu.replace(b" ", b""):
    echec("signature DKIM absente ou d= incorrect")
for interdit in (b"jean@example.org>\r\nReceived", b"mta.example.org", b"Authentication-Results"):
    if interdit in contenu:
        echec(f"en-tête d'origine conservé : {interdit!r}")

latin = "Café à Noël, déjà reçu « ½ » ; coût réglé."
octets = (
    f"From: Jean <jean@example.org>\r\nTo: {alias}\r\nSubject: Accents latin-1\r\nMessage-ID: <latin1@example.org>\r\n"
    "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: 8bit\r\n\r\n"
).encode("ascii") + latin.encode("iso-8859-1") + b"\r\n"
envoyer("jean@example.org", [alias], octets, ["BODY=8BITMIME"])
if latin not in recu_seul("Accents latin-1")["Text"]:
    echec("message 8 bits iso-8859-1 altéré")

for numero, champ in enumerate(("a@attaquant.example, b@attaquant.example", "pdg@banque.example <a@attaquant.example>")):
    sujet = f"From illisible {numero}"
    donnees = f"From: {champ}\r\nTo: {alias}\r\nSubject: {sujet}\r\nMessage-ID: <illisible-{numero}@attaquant.example>\r\n\r\nPayez.\r\n".encode()
    envoyer("pdg@banque.example", [alias], donnees)
    usurpe = recu_seul(sujet)
    if not usurpe["Subject"].startswith("[Expéditeur non vérifié] ") or usurpe["ReplyTo"]:
        echec(f"From illisible traité comme vérifié : {champ}")
    if "banque" in usurpe["From"]["Name"] or "illisible" not in usurpe["From"]["Name"]:
        echec(f"From illisible remplacé par l'enveloppe : {usurpe['From']['Name']}")

time.sleep(1)
forge = f"{hote}; spf=pass smtp.mailfrom=pdg@banque.example; dkim=pass header.d=banque.example; dmarc=pass header.from=banque.example"
with smtplib.SMTP("stalwart", 587, local_hostname="staging", timeout=120) as smtp:
    smtp.login(f"bounces@{domaine_staging}", mot_de_passe_staging)
    smtp.sendmail(f"bounces@{domaine_staging}", [alias], message("PDG <pdg@banque.example>", alias, "Entre piles", [("Authentication-Results", forge)]))
entre_piles = recu_seul("Entre piles")


def expediteur_refuse(compte, mot_de_passe, enveloppe):
    time.sleep(1)
    with smtplib.SMTP("stalwart", 587, local_hostname="veilix-api", timeout=120) as smtp:
        if compte:
            smtp.login(compte, mot_de_passe)
        code, _ = smtp.mail(enveloppe)
    return code


compte_staging = f"bounces@{domaine_staging}"
compte_prod = f"bounces@{domaine}"
for compte, mot_de_passe, enveloppe, attendu in (
    (compte_staging, mot_de_passe_staging, f"bounces+x@{domaine}", 550),
    (compte_staging, mot_de_passe_staging, f"direct+x@{domaine}", 550),
    (compte_staging, mot_de_passe_staging, f"bounces+x@{domaine_systeme}", 550),
    (compte_staging, mot_de_passe_staging, "", 550),
    (compte_prod, mot_de_passe_prod, f"bounces+x@{domaine_staging}", 550),
    (compte_prod, mot_de_passe_prod, "pdg@banque.example", 550),
    (compte_prod, mot_de_passe_prod, "", 550),
    (None, None, f"x@{domaine}", 503),
):
    code = expediteur_refuse(compte, mot_de_passe, enveloppe)
    if code != attendu:
        echec(f"port 587 : {compte or 'sans authentification'} avec l'enveloppe « {enveloppe} » : {code} au lieu de {attendu}")
with smtplib.SMTP("stalwart", 587, local_hostname="veilix-api", timeout=120) as smtp:
    smtp.ehlo("veilix-api")
    if not smtp.has_extn("dsn"):
        echec("port 587 : extension DSN absente, les copies de relais ne seraient pas effacées à la remise")
with smtplib.SMTP("stalwart", 25, local_hostname="mta.example.org", timeout=120) as smtp:
    smtp.ehlo("mta.example.org")
    if smtp.has_extn("dsn"):
        echec("port 25 : extension DSN proposée aux expéditeurs extérieurs")
with smtplib.SMTP("stalwart", 25, local_hostname="mta.example.org", timeout=120) as smtp:
    smtp.starttls(context=ssl._create_unverified_context())
    smtp.ehlo("mta.example.org")
    if smtp.has_extn("requiretls"):
        echec("port 25 : REQUIRETLS proposé alors que la remise à l'API se fait sans TLS, ces messages seraient perdus")
    code = smtp.mail("jean@example.org", ["REQUIRETLS"])[0]
    if code != 501:
        echec(f"port 25 : MAIL avec REQUIRETLS : {code} au lieu de 501")
if [a["Address"] for a in entre_piles["To"]] != [alias] or not entre_piles["ReturnPath"].endswith(f"@{domaine_staging}"):
    echec("message d'une autre pile remis sans passer par le relais sortant")

if not refuse("jean@example.org", [f"inconnu@{domaine}"], message("jean@example.org", f"inconnu@{domaine}", "Alias inconnu"), 550):
    echec("alias inconnu accepté au lieu d'être refusé")
if not refuse("jean@example.org", ["inconnu@client.test"], message("jean@example.org", "inconnu@client.test", "Client inconnu"), 550):
    echec("adresse inconnue d'un domaine client acceptée")
envoyer("jean@example.org", [alias_client], message("Jean <jean@example.org>", alias_client, "Domaine client"))
if not refuse("jean@example.org", ["quelqu.un@example.net"], message("jean@example.org", "quelqu.un@example.net", "Relais ouvert"), 550):
    echec("relais ouvert")
envoyer("jean@example.org", [f"postmaster@{hote}"], message("jean@example.org", f"postmaster@{hote}", "Postmaster"))
if attendre("Postmaster", delai=5):
    echec("message pour postmaster relayé au lieu d'être gardé sur le serveur")
lourd = message("jean@example.org", f"postmaster@{hote}", "Postmaster lourd", corps=("y" * 76 + "\n") * (6 * 1024 * 1024 // 77))
if not refuse("jean@example.org", [f"postmaster@{hote}"], lourd, 552):
    echec("message de 6 Mio accepté pour postmaster")
codes = []
for _ in range(3):
    time.sleep(1)
    with smtplib.SMTP("stalwart", 25, local_hostname="mta.example.org", timeout=120) as smtp:
        smtp.ehlo("mta.example.org")
        for _ in range(4):
            smtp.mail("jean@example.org")
            codes.append(smtp.rcpt(f"postmaster@{hote}")[0])
            smtp.rset()
if codes[-1] != 452 or codes[0] != 250:
    echec(f"messages à postmaster non limités par adresse IP : {codes}")
if not refuse("jean@example.org", [f"inconnu@{hote}"], message("jean@example.org", f"inconnu@{hote}", "Inconnu du serveur"), 550):
    echec("adresse inconnue du nom du serveur acceptée")
if not refuse("jean@example.org", ["x@domaine-inconnu.test"], message("jean@example.org", "x@domaine-inconnu.test", "Domaine inconnu"), 550):
    echec("domaine inconnu accepté")
if not refuse(f"usurpe@{domaine}", ["victime@example.net"], message(f"usurpe@{domaine}", "victime@example.net", "Usurpation"), 550):
    echec("envoi sans authentification au nom du domaine accepté")
for enveloppe in ('"x; dmarc=pass header.from=banque.example "@attaquant.example', '"a b"@attaquant.example', '"x)(y"@attaquant.example'):
    time.sleep(1)
    with smtplib.SMTP("stalwart", 25, local_hostname="mta.example.org", timeout=120) as smtp:
        smtp.ehlo("mta.example.org")
        code, _ = smtp.mail(enveloppe)
    if code != 550:
        echec(f"expéditeur d'enveloppe avec guillemets, point-virgule ou espace accepté : {code}")
time.sleep(1)
gros = message("jean@example.org", alias, "Trop gros", corps="x" * 100 + "\n" + ("y" * 76 + "\n") * (42 * 1024 * 1024 // 77))
if not refuse("jean@example.org", [alias], gros, 552):
    echec("message de plus de 40 Mio accepté")
time.sleep(1)
bombe = f"From: jean@example.org\r\nTo: {alias}\r\nSubject: Bombe\r\nMessage-ID: <bombe@example.org>\r\n\r\n".encode() + b"x\r\n" * (30 * 1024 * 1024 // 3)
if not refuse("jean@example.org", [alias], bombe, 552):
    echec("message trop complexe pour la réception interne accepté par Stalwart : l'avis de non-remise partirait de Veilix")
for nom, fin in (("LF", b"\n"), ("CR", b"\r")):
    time.sleep(1)
    nue = f"From: jean@example.org\r\nTo: {alias}\r\nSubject: Bombe {nom}\r\nMessage-ID: <bombe-{nom}@example.org>\r\n\r\n".encode() + (b"x" + fin) * 9_200_000
    if not refuse("jean@example.org", [alias], nue, 552):
        echec(f"message à fins de ligne {nom} seules accepté par Stalwart : l'API le verrait au-delà de son budget")
time.sleep(1)
admis = f"From: Jean <jean@example.org>\r\nTo: {alias}\r\nSubject: Lignes courtes admises\r\nMessage-ID: <admis@example.org>\r\n\r\n".encode() + b"x\r\n" * (2 * 1024 * 1024)
envoyer("jean@example.org", [alias], admis)
if len(brut(recu_seul("Lignes courtes admises")["ID"])) < 6 * 1024 * 1024:
    echec("message à lignes courtes dans le budget de la réception interne tronqué")

sept_z = EmailMessage()
sept_z["From"] = "Jean <jean@example.org>"
sept_z["To"] = alias
sept_z["Subject"] = "Piece 7z"
sept_z["Message-ID"] = "<piece-7z@example.org>"
sept_z.set_content("Archive jointe.")
sept_z.add_attachment(b"7z\xbc\xaf\x27\x1c" + bytes(256), maintype="application", subtype="x-7z-compressed", filename="archive.7z")
envoyer("jean@example.org", [alias], sept_z.as_bytes())
envoyer("jean@example.org", [alias], message("Jean <jean@example.org>", alias, "Refus du relais"))

rapport = "\r\n".join([
    "From: Mail Delivery System <MAILER-DAEMON@mta.example.org>",
    f"To: <{retour}>",
    "Subject: Undelivered Mail Returned to Sender",
    "Message-ID: <rebond-1@mta.example.org>",
    "MIME-Version: 1.0",
    'Content-Type: multipart/report; report-type=delivery-status; boundary="limite"',
    "",
    "--limite",
    "Content-Type: text/plain",
    "",
    "Remise impossible.",
    "--limite",
    "Content-Type: message/delivery-status",
    "",
    "Reporting-MTA: dns; mta.example.org",
    "",
    f"Final-Recipient: rfc822; {destination}",
    "Action: failed",
    "Status: 5.1.1",
    "",
    "--limite",
    "Content-Type: text/rfc822-headers",
    "",
    f"From: {recu['From']['Name']} <{alias}>",
    f"To: {destination}",
    "",
    "--limite--",
    "",
]).encode()
envoyer("", [retour], rapport)

time.sleep(5)
sujets = [m["Subject"] for m in api("messages?limit=200")["messages"]]
for sujet in ("Alias inconnu", "Client inconnu", "Domaine client", "Relais ouvert", "Domaine inconnu", "Usurpation", "Trop gros", "Undelivered", "Injection", "Bombe", "Piece 7z", "Refus du relais", "pas pu être remis"):
    if any(sujet in s for s in sujets):
        echec(f"message inattendu remis : {sujet}")
systeme = 0
for resume in api("messages?limit=200")["messages"]:
    if resume["Subject"] == "Entre piles":
        continue
    attendu = domaine
    if resume["From"]["Address"].lower().endswith("@" + domaine_systeme):
        attendu = domaine_systeme
        systeme += 1
        if not api(f"message/{resume['ID']}")["ReturnPath"].lower().endswith("@" + domaine_systeme):
            echec(f"enveloppe d'un courriel du service hors de son domaine : {resume['Subject']}")
    source = brut(resume["ID"])
    if f"d={attendu};".encode() not in source.replace(b" ", b""):
        echec(f"message sortant sans signature DKIM du domaine : {resume['Subject']}")
    entetes = email.message_from_bytes(source.split(b"\r\n\r\n", 1)[0] + b"\r\n\r\n")
    if not str(entetes.get("Message-ID", "")).strip().lower().endswith(f"@{attendu}>"):
        echec(f"Message-ID hors du domaine d'envoi : {resume['Subject']}")
if not systeme:
    echec("aucun courriel du service envoyé depuis son domaine")
print("ok")
PY
docker run --rm --network "$mail_net" -v "$tmp/scenarios.py:/scenarios.py:ro" "$python_image" python -I /scenarios.py "$alias_email" "$domain" "$hostname" "$staging_domain" "$staging_password" "$system_domain" "$smtp_password" || fail "scénarios SMTP"
if grep -q "trop complexe" <<< "$(docker logs "$prefix-api" 2>&1)"; then fail "message trop complexe transmis par Stalwart à la réception interne"; fi
direct=""
for _ in $(seq 1 60); do
	direct="$(docker compose --project-directory "$here/mail" -f "$here/mail/compose.yml" --env-file "$tmp/mail.env" --profile outils run --rm -T cli --no-color query QueuedMessage --json 2>/dev/null | grep -c '"returnPath":"direct+' || true)"
	[ "$direct" -ge 4 ] && break
	sleep 1
done
[ "$direct" -eq 4 ] || fail "remises directes attendues : domaine client, reprise du domaine client, format refusé par le relais, renvoi après refus (obtenu : $direct)"
refus="$(docker logs "$prefix-tem" 2>&1 | grep '^refus ' || true)"
[ "$(grep -c . <<<"$refus")" = 1 ] && grep -q "Refus du relais" <<<"$refus" || fail "refus du faux relais inattendus : $refus"
docker exec "$prefix-api" python -c "from app.db.session import SessionLocal; from app.models.relay_copy import RelayCopy; from app.models.alias import Alias; s = SessionLocal(); assert sum(a.undelivered_count for a in s.query(Alias).all()) == 0" || fail "message renvoyé compté comme non remis"
avis="$(docker compose --project-directory "$here/mail" -f "$here/mail/compose.yml" --env-file "$tmp/mail.env" --profile outils run --rm -T cli --no-color query QueuedMessage --json 2>/dev/null | grep -c '"returnPath":"<>"' || true)"
[ "$avis" -eq 0 ] || fail "avis de non-remise mis en file par Stalwart ($avis)"

cat > "$tmp/remise.py" <<'PY'
import json
import smtplib
import sys
import time
import urllib.request
from email.message import EmailMessage

from app.db.session import SessionLocal
from app.models.relay_copy import RelayCopy
from app.services import relay_service, stalwart_service

alias, destination = sys.argv[1:3]
sujet = "Avis de remise"
copies = []
options = []
garder = relay_service.keep
envoyer = smtplib.SMTP.sendmail


def keep(*args, **kwargs):
    lookup = garder(*args, **kwargs)
    copies.append(lookup)
    return lookup


def sendmail(self, *args, **kwargs):
    options.append(tuple(kwargs.get("rcpt_options", ())))
    return envoyer(self, *args, **kwargs)


relay_service.keep = keep
smtplib.SMTP.sendmail = sendmail
message = EmailMessage()
message["From"] = f"Jean via Veilix <{alias}>"
message["To"] = destination
message["Subject"] = sujet
message["Message-ID"] = "<avis-de-remise@veilix.test>"
message.set_content("Copie effacée dès la remise.")
debut = time.monotonic()
stalwart_service.send_mime(destination, message.as_bytes())
if len(copies) != 1 or not copies[0]:
    sys.exit("ÉCHEC : aucune copie chiffrée gardée pour le message relayé")
if not any("NOTIFY=SUCCESS" in option for envoi in options for option in envoi):
    sys.exit(f"ÉCHEC : message soumis sans NOTIFY=SUCCESS sur le port 587 (options : {options})")
efface = False
for _ in range(90):
    with SessionLocal() as db:
        if db.get(RelayCopy, copies[0]) is None:
            efface = True
            break
    time.sleep(1)
if not efface:
    sys.exit("ÉCHEC : copie chiffrée encore présente 90 s après la remise : l'avis de remise n'est pas revenu à l'API")
trouves = json.load(urllib.request.urlopen(f"http://relay:8025/api/v1/search?query=subject:%22{sujet.replace(' ', '%20')}%22"))["messages"]
if len(trouves) != 1:
    sys.exit(f"ÉCHEC : message « {sujet} » remis {len(trouves)} fois au lieu d'une")
print(f"{time.monotonic() - debut:.1f}")
PY
docker cp "$tmp/remise.py" "$prefix-api:/tmp/remise.py"
delai_remise="$(docker exec -w /app -e PYTHONPATH=/app "$prefix-api" python -W ignore /tmp/remise.py "$alias_email" alice@example.com)" || fail "avis de remise réussie non traité par l'API"
avis="$(docker compose --project-directory "$here/mail" -f "$here/mail/compose.yml" --env-file "$tmp/mail.env" --profile outils run --rm -T cli --no-color query QueuedMessage --json 2>/dev/null | grep -c '"returnPath":"<>"' || true)"
[ "$avis" -eq 0 ] || fail "avis de remise resté en file dans Stalwart ($avis)"
if grep -q "Avis de remise non reconnu" <<< "$(docker logs "$prefix-api" 2>&1)"; then fail "avis de remise refusé par l'API : jeton d'enveloppe invalide"; fi
[ "$(docker inspect -f '{{.State.OOMKilled}} {{.State.Running}}' "$prefix-api")" = "false true" ] || fail "API arrêtée par manque de mémoire"

cat > "$tmp/admin.py" <<'PY'
import sys
import urllib.error
import urllib.request


def statut(url):
    try:
        return urllib.request.urlopen(url, timeout=10).status
    except urllib.error.HTTPError as exc:
        return exc.code
    except OSError:
        return 0


base = sys.argv[1]
for chemin in ("/healthz/live", "/api/principal", "/login", "/"):
    if statut(base + chemin) not in (0, 403):
        sys.exit(f"ÉCHEC : administration de Stalwart joignable ({base}{chemin})")
if statut(base + "/.well-known/acme-challenge/essai") in (0, 403):
    sys.exit(f"ÉCHEC : défi ACME bloqué ({base})")
PY
for net in "$prod_net" "$staging_net"; do
	docker run --rm --network "$net" -v "$tmp/admin.py:/admin.py:ro" "$python_image" python -I /admin.py http://stalwart:8080 || fail "administration de Stalwart joignable depuis $net"
done
docker run --rm --network host -v "$tmp/admin.py:/admin.py:ro" "$python_image" python -I /admin.py http://127.0.0.1:28025 || fail "administration de Stalwart joignable par le port publié"

cat > "$tmp/reception.py" <<'PY'
import smtplib
import sys

with smtplib.SMTP(sys.argv[1], 2525, local_hostname="intrus", timeout=30) as smtp:
    smtp.ehlo("intrus")
    if smtp.mail("x@example.org")[0] != 530:
        sys.exit("ÉCHEC : réception interne ouverte sans authentification")
    smtp.rset()
    try:
        smtp.login("stalwart", "mauvais-secret")
        sys.exit("ÉCHEC : faux secret accepté par la réception interne")
    except smtplib.SMTPAuthenticationError:
        pass
PY
docker run --rm --network "$prod_net" -v "$tmp/reception.py:/reception.py:ro" "$python_image" python -I /reception.py "$prefix-prod-api" || fail "réception interne mal protégée"
ext_ip="$(docker inspect -f "{{(index .NetworkSettings.Networks \"$ext_net\").IPAddress}}" "$prefix-api")"
docker run --rm --network "$ext_net" "$python_image" python -I -c "import socket, sys; s = socket.socket(); s.settimeout(5); sys.exit(0 if s.connect_ex((sys.argv[1], 2525)) else 1)" "$ext_ip" || fail "réception interne joignable depuis le réseau de la base"
route="$(docker exec "$prefix-api" python -c "import urllib.request, urllib.error
try:
    urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8000/email/inbound/stalwart', data=b'{}', headers={'Content-Type': 'application/json'}))
    print(200)
except urllib.error.HTTPError as exc:
    print(exc.code)")"
[ "$route" = "404" ] || [ "$route" = "405" ] || fail "route HTTP du hook encore présente ($route)"

state=""
for _ in $(seq 1 30); do
	state="$(docker exec "$prefix-api" python -c "from app.db.session import SessionLocal; from app.models.delivery import DestinationHealth; print(','.join(h.state for h in SessionLocal().query(DestinationHealth).all()))")"
	[ "$state" = "suspended" ] && break
	sleep 1
done
[ "$state" = "suspended" ] || fail "avis de non-remise non traité (état : ${state:-aucun})"

logs="$(docker compose --project-directory "$here/mail" -f "$here/mail/compose.yml" --env-file "$tmp/mail.env" logs --no-color stalwart 2>&1)"
for fragment in example.org example.com "$alias_email" "$domain" 172. 127.0.0.1; do
	if grep -qF "$fragment" <<<"$logs"; then fail "le journal de Stalwart contient « $fragment »"; fi
done
api_logs="$(docker logs "$prefix-api" 2>&1)"
for fragment in example.org attaquant.example banque.example "$alias_email" 172. 127.0.0.1; do
	if grep -qF "$fragment" <<<"$api_logs"; then fail "le journal de l'API contient « $fragment »"; fi
done

echo "OK : files de remise limitées à 2 jours, relais vers un alias actif, format refusé par le relais envoyé directement, refus 5.6.0 du relais renvoyé par l'envoi direct sans avis au titulaire, message 8 bits iso-8859-1 intact, From illisible non vérifié, alias inconnu ignoré, relais ouvert, domaine inconnu, usurpation, enveloppe à guillemets, message de plus de 40 Mio refusé, message à lignes très courtes refusé par Stalwart dès DATA sans avis de non-remise, lignes courtes dans le budget admises, sans dépasser 768 Mo, faux Authentication-Results ignoré (port 25 et autre pile), réception interne authentifiée et fermée hors du réseau de messagerie, administration de Stalwart fermée aux API et au port publié (défi ACME seul), avis de non-remise traité, DSN annoncé sur le port 587 et pas sur le port 25, avis de remise réussie revenu à l'API et copie chiffrée effacée en ${delai_remise} s, reprise en quelques secondes après une indisponibilité de l'API (alias et domaine client), DKIM d=$domain, courriels du service signés d=$system_domain avec un Message-ID du même domaine, journaux sans adresse ni IP"
