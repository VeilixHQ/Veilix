#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
serveur="veilix-pf-s-$$"
client="veilix-pf-c-$$"

cleanup() {
	ip netns pids "$serveur" 2>/dev/null | xargs -r kill 2>/dev/null || true
	ip netns del "$serveur" 2>/dev/null || true
	ip netns del "$client" 2>/dev/null || true
	rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || fail "ce test crée des réseaux isolés : lancez-le en root (sudo)"
ipv6=true
[ -e /proc/sys/net/ipv6 ] || ipv6=false
ip netns add "$serveur"
ip netns add "$client"
ip -n "$serveur" link add vpf0 type veth peer name vpf1 netns "$client"
ip -n "$serveur" addr add 192.0.2.1/24 dev vpf0
if "$ipv6"; then
	ip -n "$serveur" addr add 2001:db8:ffff::1/32 dev vpf0 nodad
	for adresse in 2001:db8:1:1::1 2001:db8:1:1::2 2001:db8:1:1:abcd::3 2001:db8:1:2::1; do
		ip -n "$client" addr add "$adresse/32" dev vpf1 nodad
	done
fi
ip -n "$client" addr add 192.0.2.2/24 dev vpf1
ip -n "$client" addr add 192.0.2.3/24 dev vpf1
for espace in "$serveur" "$client"; do
	ip -n "$espace" link set lo up
done
ip -n "$serveur" link set vpf0 up
ip -n "$client" link set vpf1 up

sed 's/ct count over 256/ct count over 3/' "$here/host/firewall.nft" > "$tmp/firewall.nft"
[ "$(grep -c 'ct count over 3' "$tmp/firewall.nft")" = 2 ] || fail "plafond de connexions absent des règles"
ip netns exec "$serveur" nft -f "$tmp/firewall.nft"

cat > "$tmp/serveur.py" <<'PY'
import os
import select
import socket

prises = [socket.create_server(("0.0.0.0", 443), backlog=64)]
if socket.has_ipv6 and os.path.exists("/proc/sys/net/ipv6"):
    prises.append(socket.create_server(("::", 443), family=socket.AF_INET6, backlog=64))
ouvertes = []
while True:
    for prise in select.select(prises, [], [])[0]:
        ouvertes.append(prise.accept())
PY
cat > "$tmp/client.py" <<'PY'
import socket
import sys

cible, sources = sys.argv[1], sys.argv[2:]
prises = []
reussies = []
for source in sources:
    try:
        prises.append(socket.create_connection((cible, 443), 3, (source, 0)))
        reussies.append("1")
    except OSError:
        reussies.append("0")
print("".join(reussies))
PY
ip netns exec "$serveur" python3 -I "$tmp/serveur.py" &
essai() {
	ip netns exec "$client" python3 -I "$tmp/client.py" "$@"
}
for _ in $(seq 1 50); do
	[ "$(ip netns exec "$serveur" python3 -I "$tmp/client.py" 127.0.0.1 127.0.0.1)" = 1 ] && break
	sleep 0.1
done
sleep 1

resultat="$(essai 192.0.2.1 192.0.2.2 192.0.2.2 192.0.2.2 192.0.2.2 192.0.2.3)"
[ "$resultat" = 11101 ] || fail "plafond IPv4 non compté par adresse (attendu 11101, obtenu $resultat)"

echo "OK : connexions web plafonnées par adresse IPv4"
if ! "$ipv6"; then
	echo "Noyau sans IPv6 : plafond par réseau /64 non vérifié ici." >&2
	exit 0
fi
resultat="$(essai 2001:db8:ffff::1 2001:db8:1:1::1 2001:db8:1:1::2 2001:db8:1:1:abcd::3 2001:db8:1:1::1 2001:db8:1:1::2 2001:db8:1:2::1)"
[ "$resultat" = 111001 ] || fail "plafond IPv6 non compté par réseau /64 (attendu 111001, obtenu $resultat)"
echo "OK : connexions web plafonnées par réseau IPv6 /64, sans gêner le réseau voisin"
