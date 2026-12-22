#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

mkdir -p "$tmp/bin"
cat > "$tmp/bin/docker" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAUX_DOCKER_DIR/appels"
args=" $* "
if [[ "$args" == *" apply --stdin "* ]]; then
	cat > "$FAUX_DOCKER_DIR/plan"
	exit "${FAUX_APPLY_CODE:-0}"
fi
if [[ "$args" == *" get "*" --json "* ]]; then
	exec python3 -I - "$FAUX_DOCKER_DIR/plan" "$*" <<'PY'
import json, os, sys
plan, appel = sys.argv[1], sys.argv[2].split()
objet = appel[appel.index("get") + 1]
etat = {"id": "singleton"}
for ligne in open(plan).read().splitlines():
    operation = json.loads(ligne) if ligne.strip() else {}
    if operation.get("object") == objet and operation.get("@type") == "update":
        for nom, valeur in operation["value"].items():
            if isinstance(valeur, dict) and "else" in valeur:
                valeur = {"match": valeur.get("match", {}), "else": valeur["else"]}
            if isinstance(valeur, str) and valeur.startswith("#"):
                valeur = "b"
            etat[nom] = valeur
if objet == os.environ.get("FAUX_DIVERGENCE"):
    nom = sorted(k for k in etat if k != "id")[0]
    etat[nom] = {"match": {}, "else": "autre"}
print(json.dumps(etat))
PY
fi
exit 0
SH
chmod +x "$tmp/bin/docker"

password() {
	head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'
}

sed -E \
	-e "s/^STALWART_ADMIN_PASSWORD=$/STALWART_ADMIN_PASSWORD=$(password)/" \
	-e "s/^INBOUND_SECRET_(PROD|STAGING)=$/INBOUND_SECRET_\1=$(password)/" \
	-e "s/^SMTP_PASSWORD_(PROD|STAGING)=$/SMTP_PASSWORD_\1=$(password)/" \
	-e "s/^POSTMASTER_PASSWORD=$/POSTMASTER_PASSWORD=$(password)/" \
	-e "s/^RELAY_USER_(PROD|STAGING)=$/RELAY_USER_\1=projet-essai/" \
	-e "s/^RELAY_PASSWORD_(PROD|STAGING)=$/RELAY_PASSWORD_\1=$(password)/" \
	"$here/mail/env.example" > "$tmp/mail.env"

run_apply() {
	local env_file="$1"
	shift
	: > "$tmp/appels"
	rm -f "$tmp/plan"
	env PATH="$tmp/bin:$PATH" FAUX_DOCKER_DIR="$tmp" "$@" "$here/mail/apply.sh" "$env_file" > "$tmp/sortie" 2>&1
}

variant() {
	local name="$1" expression="$2"
	sed -E "$expression" "$tmp/mail.env" > "$tmp/$name.env"
	echo "$tmp/$name.env"
}

refused_before_docker() {
	local env_file="$1" reason="$2"
	if run_apply "$env_file"; then
		fail "$reason accepté"
	fi
	[ ! -s "$tmp/appels" ] || fail "$reason : Docker appelé avant le refus"
}

run_apply "$tmp/mail.env" || fail "gabarit complété refusé : $(cat "$tmp/sortie")"
[ -s "$tmp/plan" ] || fail "aucun plan transmis à la CLI"
! grep -q '\${' "$tmp/plan" || fail "variable non remplacée dans le plan transmis"
python3 -I - "$tmp/plan" <<'PY' || fail "plan transmis illisible ou mémoire tampon de Stalwart mal calculée"
import json, sys
operations = [json.loads(ligne) for ligne in open(sys.argv[1]) if ligne.strip()]
reglages = [o["value"] for o in operations if o["object"] == "SystemSettings"]
assert reglages and reglages[0]["maxBufferedMemory"] == 512 * 1024 * 1024 // 4, reglages
PY
grep -q " get DmarcReportSettings --json" "$tmp/appels" || fail "réglages de Stalwart non relus après l'application"

refused_before_docker "$(variant tls-optionnel 's/^RELAY_STARTTLS=.*/RELAY_STARTTLS=optional/')" "STARTTLS facultatif vers le relais"
refused_before_docker "$(variant certificats 's/^RELAY_INVALID_CERTS=.*/RELAY_INVALID_CERTS=true/')" "certificat invalide du relais"
refused_before_docker "$(variant admin-court 's/^STALWART_ADMIN_PASSWORD=.*/STALWART_ADMIN_PASSWORD=court12345/')" "mot de passe d'administration de 10 caractères"
refused_before_docker "$(variant smtp-court 's/^SMTP_PASSWORD_PROD=.*/SMTP_PASSWORD_PROD=abcdefghijklmnopqrstuvwxyz12/')" "mot de passe SMTP de 28 caractères"
refused_before_docker "$(variant memoire 's/^MEM_STALWART=.*/MEM_STALWART=beaucoup/')" "MEM_STALWART illisible"

essai="$(variant essai 's/^RELAY_STARTTLS=.*/RELAY_STARTTLS=optional/; s/^RELAY_INVALID_CERTS=.*/RELAY_INVALID_CERTS=true/')"
printf 'MAIL_TEST=true\n' >> "$essai"
run_apply "$essai" || fail "TLS faible refusé malgré MAIL_TEST=true : $(cat "$tmp/sortie")"

if run_apply "$tmp/mail.env" FAUX_DIVERGENCE=DmarcReportSettings; then
	fail "réglage non appliqué par Stalwart non détecté"
fi
grep -q "DmarcReportSettings" "$tmp/sortie" || fail "réglage divergent non nommé : $(cat "$tmp/sortie")"

if run_apply "$tmp/mail.env" FAUX_APPLY_CODE=1; then
	fail "échec de la CLI ignoré"
fi
! grep -q " restart stalwart" "$tmp/appels" || fail "Stalwart redémarré après un plan en échec"

echo "OK : apply.sh refuse un TLS faible hors test, des mots de passe courts et une mémoire illisible avant tout appel à Docker"
echo "OK : mémoire tampon de Stalwart tirée de MEM_STALWART, réglages relus après l'application et divergence signalée"
