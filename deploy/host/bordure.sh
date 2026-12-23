#!/bin/bash
set -uo pipefail

conteneur="${VEILIX_CADDY:-veilix-edge-caddy-1}"
etat="${VEILIX_BORDURE_ETAT:-/var/lib/veilix-bordure}"
temoin="$etat/http1"

recharger() {
	for _ in $(seq 1 40); do
		if docker exec -e EDGE_PROTOCOLS="$1" "$conteneur" caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
			return 0
		fi
		sleep 0.5
	done
	echo "Caddy n’a pas pris le réglage « $1 »." >&2
	return 1
}

alerter() {
	if [ -z "${VEILIX_BORDURE_ETAT:-}" ]; then
		systemctl start --no-block "veilix-alerte@veilix-bordure.service"
	fi
}

basculer() {
	date -u +%Y-%m-%dT%H:%M:%SZ > "$temoin"
	echo "Caddy arrêté faute de mémoire : HTTP/2 coupé."
	alerter
	docker restart -t 0 "$conteneur" >/dev/null
}

surveiller() {
	while read -r evenement; do
		case "$evenement" in
			oom*) if [ ! -e "$temoin" ]; then basculer; fi ;;
			"die 137") if [ "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}} {{.State.OOMKilled}}' "$conteneur" 2>/dev/null)" = "unless-stopped true" ] && [ ! -e "$temoin" ]; then basculer; fi ;;
		esac
	done < <(exec docker events --filter type=container --filter "container=$conteneur" --filter event=oom --filter event=die --format '{{.Action}} {{.Actor.Attributes.exitCode}}')
	echo "Suivi des événements de Docker interrompu." >&2
	return 1
}

[ "$(id -u)" = 0 ] || { echo "À lancer avec sudo." >&2; exit 1; }
umask 077
mkdir -p "$etat"
case "${1:-}" in
	surveiller) surveiller ;;
	http1) date -u +%Y-%m-%dT%H:%M:%SZ > "$temoin" && recharger h1 ;;
	http2) rm -f "$temoin" && recharger "h1 h2" ;;
	etat) if [ -e "$temoin" ]; then echo "HTTP/1.1 seul depuis $(cat "$temoin")"; else echo "HTTP/2 actif"; fi ;;
	*) echo "Usage : veilix-bordure etat | http1 | http2" >&2; exit 2 ;;
esac
