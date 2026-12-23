#!/usr/bin/env bash
set -euo pipefail
umask 077

prod="${VEILIX_PRODUCTION:-/opt/veilix}"
etat="${VEILIX_ETAT:-/var/lib/veilix-update}"
signataires="${VEILIX_SIGNATAIRES:-/etc/veilix/signataires}"
signataires_agents="${VEILIX_SIGNATAIRES_AGENTS:-/etc/veilix/signataires-agents}"
commits_relus="${VEILIX_COMMITS_RELUS:-/etc/veilix/commits-relus}"

refuser() {
	echo "Production inchangée : $1" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || refuser "lancez cette commande avec sudo."
proprietaire="$(stat -c %U "$prod")"
maison="$(getent passwd "$proprietaire" | cut -d: -f6)"

depot() (
	umask 022
	setpriv --reuid="$proprietaire" --regid="$(id -g "$proprietaire")" --init-groups --reset-env env HOME="$maison" \
		git -C "$prod" -c core.hooksPath=/dev/null -c core.fsmonitor=false "$@"
)

signe() {
	git -c safe.directory='*' -C "$prod" -c gpg.program=gpg -c gpg.x509.program=false -c gpg.ssh.program=ssh-keygen \
		-c gpg.minTrustLevel=fully \
		-c gpg.ssh.allowedSignersFile="${2:-$signataires}" verify-commit "$1" > /dev/null 2>&1
}

signe_agents() {
	[ -s "$signataires_agents" ] && signe "$1" "$signataires_agents"
}

verifier_commits() {
	local commit liste relus="" refuses=() agents=()
	if [ -e "$commits_relus" ]; then
		[ "$(stat -L -c %u "$commits_relus")" = 0 ] && [ -z "$(find -L "$commits_relus" -perm /022)" ] || refuser "$commits_relus doit appartenir à root et n'être modifiable que par lui."
		relus="$(cut -d ' ' -f 1 "$commits_relus")"
	fi
	liste="$(depot rev-list "$1..$2")" || refuser "historique de $2 illisible."
	for commit in $liste; do
		if signe_agents "$commit"; then
			agents+=("$commit")
			continue
		fi
		signe "$commit" || grep -qxF "$commit" <<< "$relus" || refuses+=("$commit")
	done
	if [ "${#agents[@]}" -gt 0 ]; then
		echo "Commits signés par les agents, inclus sous la signature de $2 :"
		for commit in "${agents[@]}"; do
			depot --no-pager log -1 --format='%h %an : %s' "$commit"
		done
	fi
	[ "${#refuses[@]}" -gt 0 ] || return 0
	for commit in "${refuses[@]}"; do
		depot --no-pager log -1 --format='%H %an : %s' "$commit" >&2
	done
	refuser "${#refuses[@]} commit(s) ci-dessus, inclus dans $2, sans signature approuvée : relisez-les, puis ajoutez leur identifiant complet à $commits_relus."
}

executer() {
	local sha="$1" modifications avant
	[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || refuser "donnez l'identifiant complet du commit, 40 caractères."
	exec 9> "$etat/verrou"
	flock -n 9 || refuser "un autre déploiement est en cours."
	modifications="$(depot status --porcelain --untracked-files=no && depot status --porcelain --untracked-files=all -- Backend veilix-frontend deploy)" || refuser "dépôt $prod illisible."
	[ -z "$modifications" ] || refuser "$prod a été modifié localement."
	depot fetch --quiet origin +refs/heads/main:refs/remotes/origin/main || refuser "dépôt distant injoignable."
	depot merge-base --is-ancestor "$sha" refs/remotes/origin/main 2> /dev/null || refuser "$sha est absent de main."
	depot merge-base --is-ancestor HEAD "$sha" || refuser "$sha est plus ancien que le code en place."
	! signe_agents "$sha" || refuser "$sha est signé par les agents : la production demande un commit signé par votre clé."
	signe "$sha" || refuser "$sha n'est pas signé par une clé approuvée."
	avant="$(depot rev-parse HEAD)"
	verifier_commits "$avant" "$sha"
	echo "Fichiers modifiés dans deploy/ depuis $avant :"
	depot --no-pager diff --stat "$avant" "$sha" -- deploy
	depot merge --quiet --ff-only "$sha"
	if ! VEILIX_DEPLOY="$prod/deploy" "$prod/deploy/host/update-images.sh" prod 8000 3000; then
		depot reset --quiet --keep "$avant"
		refuser "le déploiement de $sha a échoué, code revenu à $avant."
	fi
	echo "$sha" > "$etat/production-approuvee.nouveau"
	mv "$etat/production-approuvee.nouveau" "$etat/production-approuvee"
	echo "Production déployée et approuvée : $sha"
}

mkdir -p -m 700 "$etat"
case "${1:-}" in
	deployer)
		[ "$#" -eq 2 ] || refuser "usage : production.sh deployer <commit>"
		code=0
		systemd-run --quiet --collect --wait --unit=veilix-production "$(readlink -f "$0")" executer "$2" || code=$?
		journalctl -u veilix-production --since -1h -n 30 --no-pager -o cat
		exit "$code"
		;;
	executer)
		[ "$#" -eq 2 ] || refuser "usage : production.sh deployer <commit>"
		executer "$2"
		;;
	etat)
		echo "Code en place : $(depot rev-parse HEAD)"
		echo "Dernier commit approuvé : $(cat "$etat/production-approuvee" 2> /dev/null || echo aucun)"
		;;
	*) refuser "usage : production.sh deployer <commit> | etat" ;;
esac
