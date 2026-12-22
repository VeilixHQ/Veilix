#!/usr/bin/env bash
set -euo pipefail
umask 077

prod="${VEILIX_PRODUCTION:-/opt/veilix}"
etat="${VEILIX_ETAT:-/var/lib/veilix-update}"
signataires="${VEILIX_SIGNATAIRES:-/etc/veilix/signataires}"

refuser() {
	echo "Production inchangée : $1" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || refuser "lancez cette commande avec sudo."
proprietaire="$(stat -c %U "$prod")"
maison="$(getent passwd "$proprietaire" | cut -d: -f6)"

depot() {
	setpriv --reuid="$proprietaire" --regid="$(id -g "$proprietaire")" --init-groups --reset-env env HOME="$maison" \
		git -C "$prod" -c core.hooksPath=/dev/null -c core.fsmonitor=false "$@"
}

signe() {
	git -c safe.directory='*' -C "$prod" -c gpg.ssh.program=ssh-keygen -c gpg.minTrustLevel=fully \
		-c gpg.ssh.allowedSignersFile="$signataires" verify-commit "$1" > /dev/null 2>&1
}

deployer() {
	local sha="$1"
	[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || refuser "donnez l'identifiant complet du commit, 40 caractères."
	exec 9> "$etat/verrou"
	flock -n 9 || refuser "un autre déploiement est en cours."
	[ -z "$(depot status --porcelain --untracked-files=no)" ] || refuser "$prod a été modifié localement."
	depot fetch --quiet origin +refs/heads/main:refs/remotes/origin/main || refuser "dépôt distant injoignable."
	depot merge-base --is-ancestor "$sha" refs/remotes/origin/main 2> /dev/null || refuser "$sha est absent de main."
	depot merge-base --is-ancestor HEAD "$sha" || refuser "$sha est plus ancien que le code en place."
	signe "$sha" || refuser "$sha n'est pas signé par une clé approuvée."
	depot merge --quiet --ff-only "$sha"
	VEILIX_DEPLOY="$prod/deploy" "$prod/deploy/host/update-images.sh" prod 8000 3000
	echo "$sha" > "$etat/production-approuvee.nouveau"
	mv "$etat/production-approuvee.nouveau" "$etat/production-approuvee"
	echo "Production déployée et approuvée : $sha"
}

mkdir -p -m 700 "$etat"
case "${1:-}" in
	deployer)
		[ "$#" -eq 2 ] || refuser "usage : production.sh deployer <commit>"
		deployer "$2"
		;;
	etat)
		echo "Code en place : $(depot rev-parse HEAD)"
		echo "Dernier commit approuvé : $(cat "$etat/production-approuvee" 2> /dev/null || echo aucun)"
		;;
	*) refuser "usage : production.sh deployer <commit> | etat" ;;
esac
