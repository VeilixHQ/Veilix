#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
agents="$here/host/agents.sh"
regles="$here/host/agents.sudoers"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

grep -q "VEILIX_ORDRE_SIGNATURE" "$here/signature/signer-commit.sh" || fail "signature impossible avec la clé des agents"
[ -x "$agents" ] || fail "agents.sh absent"
sha=0123456789abcdef0123456789abcdef01234567
mkdir "$tmp/bin"
export APPELS="$tmp/appels"
for commande in sudo nc; do
	cat > "$tmp/bin/$commande" <<'EOS'
#!/bin/sh
echo "$(basename "$0") $*" >> "$APPELS"
case "$*" in *deployer-entree) cat >> "$APPELS" ;; esac
EOS
	chmod +x "$tmp/bin/$commande"
done

lancer() {
	: > "$APPELS"
	(cd "$tmp" && PATH="$tmp/bin:$PATH" SSH_ORIGINAL_COMMAND="$1" "$agents") > "$tmp/sortie" 2>&1
}

accepte() {
	lancer "$1" || fail "ordre refusé : $1"
	[ "$(cat "$APPELS")" = "$2" ] || fail "« $1 » a lancé « $(cat "$APPELS") » au lieu de « $2 »"
}
accepte signer "sudo -n /usr/local/sbin/veilix-sign-agents"
accepte sante "sudo -n /usr/local/sbin/veilix-sante"
accepte "staging etat" "sudo -n /usr/local/sbin/veilix-staging etat"
accepte "staging deployer $sha" "sudo -n /usr/local/sbin/veilix-staging deployer-entree"$'\n'"$sha"
accepte "tester site" "nc -N 127.0.0.1 3001"
accepte "tester api" "nc -N 127.0.0.1 8001"

refus=(
	"" id bash "staging etat; id" "staging etat " " staging etat" "staging  etat" "signer; id" $'staging etat\nid'
	"staging deployer" "staging deployer main" "staging deployer ${sha:0:39}" "staging deployer ${sha}0" "staging deployer $sha --deploy-modifie"
	"staging deployer \$(touch $tmp/piege)" "staging deployer \`touch $tmp/piege\`" "staging deployer $sha"$'\nid' "staging deployer *"
	"staging reserver" "staging liberer" "production deployer $sha" "production etat"
	"tester 8000" "tester prod" "tester site 3000" "sante --help" "sudo -n /usr/local/sbin/veilix-staging etat"
	"scp -t /tmp" "internal-sftp" "SIGNER"
)
for ordre in "${refus[@]}"; do
	lancer "$ordre" && fail "ordre accepté : $ordre"
	[ ! -s "$APPELS" ] || fail "« $ordre » a lancé « $(cat "$APPELS") »"
done
[ ! -e "$tmp/piege" ] || fail "commande exécutée depuis l'ordre reçu"
if (cd "$tmp" && env -u SSH_ORIGINAL_COMMAND "$agents") > /dev/null 2>&1; then
	fail "session interactive acceptée"
fi

mkdir "$tmp/cles" "$tmp/signature"
for nom in key agents; do
	ssh-keygen -q -t ed25519 -N '' -f "$tmp/cles/$nom"
done
for nom in veilix-sign veilix-sign-agents; do
	install -m 755 "$here/signature/veilix-sign" "$tmp/signature/$nom"
done
signature_de() {
	echo essai | VEILIX_CLES="$tmp/cles" "$tmp/signature/$1" > "$tmp/essai.sig"
	printf 'cle %s\n' "$(cat "$tmp/cles/$2.pub")" > "$tmp/essai.signataires"
	echo essai | ssh-keygen -q -Y verify -n git -I cle -f "$tmp/essai.signataires" -s "$tmp/essai.sig" > /dev/null 2>&1
}
signature_de veilix-sign key || fail "le propriétaire ne signe pas avec sa clé"
signature_de veilix-sign-agents agents || fail "les agents ne signent pas avec leur clé"
signature_de veilix-sign-agents key && fail "les agents signent avec la clé du propriétaire"

[ "$(id -u)" = 0 ] || fail "la suite vérifie les règles sudo : lancez ce test en root (sudo)"
visudo -cqf "$regles" || fail "règles sudo invalides"
compte=veilix-agents
cree=""
fichier=/etc/sudoers.d/veilix-agents-essai
nettoyer() {
	rm -f "$fichier"
	[ -z "$cree" ] || userdel "$compte" 2> /dev/null || true
	rm -rf "$tmp"
}
trap nettoyer EXIT
if [ ! -e /etc/sudoers.d/veilix-agents ]; then
	if ! id "$compte" > /dev/null 2>&1; then
		useradd --system --no-create-home --shell /bin/sh "$compte"
		cree=oui
	fi
	install -m 440 -o root -g root "$regles" "$fichier"
	for binaire in veilix-sign veilix-sign-agents veilix-sante veilix-staging veilix-production; do
		[ -e "/usr/local/sbin/$binaire" ] || touch "$tmp/absent-$binaire"
	done
	permis() {
		setpriv --reuid="$compte" --regid="$(id -g "$compte")" --init-groups env HOME=/ sudo -n "$@" < /dev/null > /dev/null 2>&1
	}
	creer_binaires() {
		local binaire
		for binaire in veilix-sign veilix-sign-agents veilix-sante veilix-staging veilix-production; do
			[ ! -e "$tmp/absent-$binaire" ] || install -m 755 /bin/true "/usr/local/sbin/$binaire"
		done
	}
	supprimer_binaires() {
		local binaire
		for binaire in veilix-sign veilix-sign-agents veilix-sante veilix-staging veilix-production; do
			[ ! -e "$tmp/absent-$binaire" ] || rm -f "/usr/local/sbin/$binaire"
		done
	}
	trap 'supprimer_binaires; nettoyer' EXIT
	creer_binaires
	permis /usr/local/sbin/veilix-sign-agents || fail "signature refusée par sudo"
	permis /usr/local/sbin/veilix-sign && fail "signature avec la clé du propriétaire permise aux agents"
	permis /usr/local/sbin/veilix-sante || fail "état du serveur refusé par sudo"
	permis /usr/local/sbin/veilix-staging etat || fail "état de staging refusé par sudo"
	permis /usr/local/sbin/veilix-staging deployer-entree || fail "déploiement de staging refusé par sudo"
	permis /usr/local/sbin/veilix-staging deployer "$sha" --deploy-modifie && fail "modification de deploy/ permise par sudo"
	permis /usr/local/sbin/veilix-staging deployer-entree --deploy-modifie && fail "argument permis au déploiement de staging"
	permis /usr/local/sbin/veilix-staging deployer "$sha" && fail "déploiement avec argument permis par sudo"
	permis /usr/local/sbin/veilix-staging deployer main && fail "nom de branche permis par sudo"
	permis /usr/local/sbin/veilix-staging liberer && fail "libération de staging permise par sudo"
	permis /usr/local/sbin/veilix-production deployer "$sha" && fail "production permise par sudo"
	permis /usr/local/sbin/veilix-sign-agents autre && fail "argument permis à la signature"
	permis /bin/sh -c true && fail "terminal root permis par sudo"
fi

echo "OK : accès des agents limité à signer, sante, staging etat, staging deployer <commit>, tester site et tester api, dans la commande SSH comme dans sudo"
