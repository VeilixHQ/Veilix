#!/bin/bash
set -uo pipefail

projet="${VEILIX_DISQUE_PROJET:-veilix-staging}"
etat="${VEILIX_DISQUE_ETAT:-/var/lib/veilix-disque}"
plancher="${VEILIX_DISQUE_PLANCHER:-$((3 * 1024 * 1024 * 1024))}"
retour="${VEILIX_DISQUE_RETOUR:-$((6 * 1024 * 1024 * 1024))}"
temoin="$etat/plein"

espace_libre() {
	df --output=avail -B1 /var/lib/docker | tail -1 | tr -d ' '
}

alerter() {
	if [ -z "${VEILIX_DISQUE_ETAT:-}" ]; then
		systemctl start --no-block "veilix-alerte@veilix-disque.service"
	fi
}

arreter_staging() {
	local conteneurs
	mapfile -t conteneurs < <(docker ps -q --filter "label=com.docker.compose.project=$projet")
	[ "${#conteneurs[@]}" -gt 0 ] || return 0
	docker stop -t 5 "${conteneurs[@]}" > /dev/null
	echo "Disque presque plein : staging arrêté."
}

verifier() {
	local libre
	libre="$(espace_libre)"
	[[ "$libre" =~ ^[0-9]+$ ]] || return 1
	if [ "$libre" -lt "$plancher" ]; then
		arreter_staging
		if [ ! -e "$temoin" ]; then
			date -u +%Y-%m-%dT%H:%M:%SZ > "$temoin"
			alerter
		fi
	elif [ "$libre" -ge "$retour" ]; then
		rm -f "$temoin"
	fi
}

[ "$(id -u)" = 0 ] || { echo "À lancer avec sudo." >&2; exit 1; }
umask 077
mkdir -p "$etat"
case "${1:-}" in
	surveiller) while verifier; do sleep 5; done; echo "Espace libre illisible." >&2; exit 1 ;;
	verifier) verifier ;;
	etat)
		echo "Espace libre : $(($(espace_libre) / 1024 / 1024 / 1024)) Go"
		if [ -e "$temoin" ]; then echo "Disque presque plein depuis $(cat "$temoin"), staging arrêté"; else echo "Rien à signaler"; fi
		;;
	*) echo "Usage : veilix-disque etat | verifier" >&2; exit 2 ;;
esac
