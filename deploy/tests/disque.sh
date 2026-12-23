#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
projet="veilix-disque-essai"
trap 'docker rm -f "$projet-staging" "$projet-prod" > /dev/null 2>&1 || true; rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || fail "à lancer avec sudo"
image="$(sed -n 's/^[[:space:]]*image: \(postgres:\)/\1/p' "$here/app/compose.yml")"
mkdir "$tmp/bin"
cat > "$tmp/bin/df" <<'EOS'
#!/bin/sh
printf 'Avail\n%s\n' "$(cat "$LIBRE")"
EOS
chmod +x "$tmp/bin/df"

disque() {
	env PATH="$tmp/bin:$PATH" LIBRE="$tmp/libre" VEILIX_DISQUE_PROJET="$projet" VEILIX_DISQUE_ETAT="$tmp/etat" "$here/host/disque.sh" "$@"
}
tourne() {
	[ "$(docker inspect -f '{{.State.Running}}' "$projet-$1")" = true ]
}
go=$((1024 * 1024 * 1024))

docker run -d --name "$projet-staging" --label "com.docker.compose.project=$projet" --restart unless-stopped "$image" sleep 600 > /dev/null
docker run -d --name "$projet-prod" --label "com.docker.compose.project=$projet-prod" "$image" sleep 600 > /dev/null

echo $((10 * go)) > "$tmp/libre"
disque verifier
tourne staging || fail "staging arrêté alors qu'il reste de la place"
[ ! -e "$tmp/etat/plein" ] || fail "disque signalé plein à tort"

echo $((2 * go)) > "$tmp/libre"
disque verifier | grep "staging arrêté" > /dev/null || fail "arrêt de staging non signalé"
! tourne staging || fail "staging tourne encore alors que le disque est presque plein"
tourne prod || fail "production arrêtée avec staging"
disque etat | grep "presque plein depuis" > /dev/null || fail "état incorrect"

echo $((4 * go)) > "$tmp/libre"
disque verifier
[ -e "$tmp/etat/plein" ] || fail "alerte réarmée trop tôt"
echo $((7 * go)) > "$tmp/libre"
disque verifier
[ ! -e "$tmp/etat/plein" ] || fail "alerte non réarmée une fois la place revenue"

echo illisible > "$tmp/libre"
if disque verifier; then fail "espace libre illisible pris pour une situation normale"; fi
echo "Staging arrêté seul quand le disque est presque plein."
