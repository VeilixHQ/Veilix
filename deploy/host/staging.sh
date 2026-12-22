#!/usr/bin/env bash
set -euo pipefail
umask 077

prod="${VEILIX_PRODUCTION:-/opt/veilix}"
staging="${VEILIX_STAGING:-/srv/veilix-staging}"
etat="${VEILIX_ETAT:-/var/lib/veilix-update}"
signataires="${VEILIX_SIGNATAIRES:-/etc/veilix/signataires}"
signataires_agents="${VEILIX_SIGNATAIRES_AGENTS:-/etc/veilix/signataires-agents}"
commits_relus="${VEILIX_COMMITS_RELUS:-/etc/veilix/commits-relus}"
branche=veilix/staging
libre_minimum=$((8 * 1024 * 1024 * 1024))

refuser() {
	echo "Staging inchangé : $1" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || refuser "lancez cette commande avec sudo."
proprietaire="$(stat -c %U "$staging")"
maison="$(getent passwd "$proprietaire" | cut -d: -f6)"

en_proprietaire() (
	umask 022
	setpriv --reuid="$proprietaire" --regid="$(id -g "$proprietaire")" --init-groups --reset-env env HOME="$maison" "$@"
)

depot() {
	en_proprietaire git -C "$staging" -c core.hooksPath=/dev/null -c core.fsmonitor=false "$@"
}

signe() {
	git -c safe.directory='*' -C "$staging" -c gpg.program=gpg -c gpg.x509.program=false -c gpg.ssh.program=ssh-keygen \
		-c gpg.minTrustLevel=fully \
		-c gpg.ssh.allowedSignersFile="${2:-$signataires}" verify-commit "$1" > /dev/null 2>&1
}

signe_agents() {
	[ -s "$signataires_agents" ] && signe "$1" "$signataires_agents"
}

verifier_commits() {
	local commit liste relus="" refuses=()
	if [ -e "$commits_relus" ]; then
		[ "$(stat -L -c %u "$commits_relus")" = 0 ] && [ -z "$(find -L "$commits_relus" -perm /022)" ] || refuser "$commits_relus doit appartenir à root et n'être modifiable que par lui."
		relus="$(cut -d ' ' -f 1 "$commits_relus")"
	fi
	liste="$(depot rev-list "$1..$2")" || refuser "historique de $2 illisible."
	for commit in $liste; do
		signe "$commit" || signe_agents "$commit" || grep -qxF "$commit" <<< "$relus" || refuses+=("$commit")
	done
	[ "${#refuses[@]}" -gt 0 ] || return 0
	for commit in "${refuses[@]}"; do
		depot --no-pager log -1 --format='%H %an : %s' "$commit" >&2
	done
	refuser "${#refuses[@]} commit(s) ci-dessus, inclus dans $2, sans signature approuvée : relisez-les, puis ajoutez leur identifiant complet à $commits_relus."
}

fin_reservation() {
	local fin
	[ -e "$etat/staging-reserve" ] || return 1
	fin="$(cat "$etat/staging-reserve")"
	[[ "$fin" =~ ^[0-9]+$ ]] || fin=$(($(date +%s) + 3600))
	[ "$fin" -gt "$(date +%s)" ] || return 1
	date -u -d "@$fin" '+%d/%m/%Y %H:%M UTC'
}

espace_libre() {
	df --output=avail -B1 "$staging" | tail -1 | tr -d ' '
}

placer() {
	local dossier
	depot checkout --quiet --force --detach "$1"
	for dossier in Backend veilix-frontend; do
		depot clean -ffdxq -- "$dossier"
	done
	en_proprietaire mkdir -p "$staging/deploy/app" "$staging/deploy/backup"
	en_proprietaire ln -sfn "$prod/deploy/app/staging.env" "$staging/deploy/app/staging.env"
	en_proprietaire ln -sfn "$prod/deploy/backup/backup.env" "$staging/deploy/backup/backup.env"
}

deployer() {
	local sha="$1" option="${2:-}" fin approuve avant dossier contenu
	[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || refuser "donnez l'identifiant complet du commit, 40 caractères."
	[ -z "$option" ] || [ "$option" = --deploy-modifie ] || refuser "option inconnue : $option"
	exec 9> "$etat/verrou"
	flock -n 9 || refuser "un autre déploiement est en cours."
	if fin="$(fin_reservation)"; then
		refuser "staging est réservé jusqu'au $fin."
	fi
	[ "$(espace_libre)" -ge "$libre_minimum" ] || refuser "il reste moins de 8 Go libres sur le disque."
	approuve="$(cat "$etat/production-approuvee" 2> /dev/null)" || refuser "aucun commit approuvé en production."
	depot fetch --quiet origin +refs/heads/main:refs/remotes/origin/main "+refs/heads/$branche:refs/remotes/origin/$branche" \
		|| refuser "dépôt distant injoignable."
	depot merge-base --is-ancestor "$sha" "refs/remotes/origin/$branche" 2> /dev/null || refuser "$sha est absent de $branche."
	signe "$sha" || signe_agents "$sha" || refuser "$sha n'est pas signé par une clé approuvée."
	verifier_commits "$approuve" "$sha"
	for dossier in Backend veilix-frontend deploy; do
		[ "$(depot cat-file -t "$sha:$dossier" 2> /dev/null)" = tree ] || refuser "$dossier n'est pas un dossier dans $sha."
	done
	contenu="$(depot ls-tree -r "$sha" -- Backend veilix-frontend)" || refuser "contenu de $sha illisible."
	if grep -qv '^100' <<< "$contenu"; then
		refuser "$sha contient un lien ou un sous-module dans Backend ou veilix-frontend."
	fi
	if [ "$option" != --deploy-modifie ] && [ "$(depot rev-parse "$sha:deploy")" != "$(depot rev-parse "$approuve:deploy")" ]; then
		refuser "deploy/ diffère de la version approuvée en production, l'accord de l'utilisateur est nécessaire."
	fi
	avant="$(depot rev-parse HEAD)"
	placer "$sha"
	if ! VEILIX_DEPLOY="$staging/deploy" timeout -k 30 "${VEILIX_DELAI:-45m}" "$prod/deploy/host/update-images.sh" staging 8001 3001 9>&-; then
		placer "$avant"
		refuser "le déploiement de $sha a échoué, retour à $avant."
	fi
	echo "Staging déployé : $sha"
}

mkdir -p -m 700 "$etat"
case "${1:-}" in
	deployer)
		[ "$#" -ge 2 ] && [ "$#" -le 3 ] || refuser "usage : staging.sh deployer <commit> [--deploy-modifie]"
		deployer "$2" "${3:-}"
		;;
	deployer-entree)
		[ "$#" -eq 1 ] || refuser "usage : staging.sh deployer-entree, commit sur l'entrée standard"
		sha="$(head -c 200)"
		deployer "$sha"
		;;
	reserver)
		heures="${2:-24}"
		[[ "$heures" =~ ^[1-9][0-9]?$ ]] && [ "$heures" -le 72 ] || refuser "la durée va de 1 à 72 heures."
		echo "$(($(date +%s) + heures * 3600))" > "$etat/staging-reserve"
		echo "Staging réservé jusqu'au $(fin_reservation)"
		;;
	liberer)
		rm -f "$etat/staging-reserve"
		echo "Staging libre"
		;;
	etat)
		echo "Commit de staging : $(depot rev-parse HEAD)"
		echo "Commit approuvé en production : $(cat "$etat/production-approuvee" 2> /dev/null || echo aucun)"
		if fin="$(fin_reservation)"; then
			echo "Staging réservé jusqu'au $fin"
		else
			echo "Staging libre"
		fi
		echo "Espace libre : $(($(espace_libre) / 1024 / 1024 / 1024)) Go"
		;;
	*) refuser "usage : staging.sh deployer <commit> [--deploy-modifie] | reserver [heures] | liberer | etat" ;;
esac
